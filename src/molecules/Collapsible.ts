/**
 * Collapsible — a trigger that shows and hides a panel.
 *
 *   Collapsible({ children: () => html`
 *     ${CollapsibleTrigger({ children: "Show more" })}
 *     ${CollapsibleContent({ children: "…" })}
 *   ` })
 *
 * As Radix's, the closed panel is not shown: it carries `hidden`, which the
 * server writes too, so it is neither painted, tabbable nor read, and the
 * caller's classes sit on the panel itself.
 *
 * The panel can animate, as Radix's does: it measures itself on each toggle and
 * publishes `--radix-collapsible-content-height` and `-width` through the
 * CSSOM (a strict CSP allows that, not a `style` attribute), stays shown until
 * its exit animation ends, and skips the animation when it is open at first
 * render. `data-open:animate-accordion-down data-closed:animate-accordion-up`
 * with `[--radix-accordion-content-height:var(--radix-collapsible-content-height)]`
 * is how Trace uses it. A panel without animation classes closes at once.
 *
 * The root and the trigger carry no classes of their own, as upstream: what
 * they look like depends on where they sit. A trigger styled as a button takes
 * `buttonVariants` in its `class`.
 */

import {
	component,
	createContext,
	effect,
	html,
	inject,
	onMount,
	onUnmount,
	provide,
	signal,
} from "@c9up/aurora";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import { layerSection } from "../primitives/layerSurface.js";
import { onExitFinished } from "../primitives/presence.js";

interface CollapsibleApi {
	readonly triggerId: string;
	readonly contentId: string;
	readonly open: () => boolean;
	readonly disabled: () => boolean;
	toggle(): void;
}

const CollapsibleContext = createContext<CollapsibleApi>("Collapsible");

export interface CollapsibleProps {
	open?: Reactive<boolean>;
	defaultOpen?: boolean;
	disabled?: Reactive<boolean>;
	onOpenChange?: (open: boolean) => void;
	class?: Reactive<string>;
	children?: Parts;
	/** `data-slot`, `collapsible` by default. A part built on it renames it. */
	dataSlot?: string;
}

export const Collapsible = component<CollapsibleProps>((props) => {
	const state = controllable<boolean>({
		value: props.open,
		initial: props.defaultOpen ?? false,
		onChange: props.onOpenChange,
	});

	const contentId = uid("collapsible-content");
	const triggerId = uid("collapsible-trigger");

	provide<CollapsibleApi>(CollapsibleContext, {
		triggerId,
		contentId,
		open: () => state.current(),
		disabled: () => readOr(props.disabled, false),
		toggle() {
			if (readOr(props.disabled, false)) return;
			state.set(!state.current());
		},
	});

	return html`<div
		data-slot="${props.dataSlot ?? "collapsible"}"
		data-state="${() => (state.current() ? "open" : "closed")}"
		data-disabled="${() => (readOr(props.disabled, false) ? "" : undefined)}"
		class="${() => cn(read(props.class))}"
	>${props.children?.()}</div>`;
});

export interface CollapsibleTriggerProps {
	children?: Slot;
	class?: Reactive<string>;
	/** `data-slot`, `collapsible-trigger` by default. */
	dataSlot?: string;
}

export const CollapsibleTrigger = component<CollapsibleTriggerProps>(
	(props) => {
		const collapsible = inject(CollapsibleContext);
		return html`<button
			type="button"
			data-slot="${props.dataSlot ?? "collapsible-trigger"}"
			id="${collapsible.triggerId}"
			data-state="${() => (collapsible.open() ? "open" : "closed")}"
			aria-expanded="${() => (collapsible.open() ? "true" : "false")}"
			aria-controls="${collapsible.contentId}"
			data-disabled="${() => (collapsible.disabled() ? "" : undefined)}"
			?disabled="${() => collapsible.disabled()}"
			class="${() => cn(read(props.class))}"
			@click="${() => collapsible.toggle()}"
		>${slot(props.children)}</button>`;
	},
);

export interface CollapsibleContentProps {
	children?: Slot;
	class?: Reactive<string>;
	/** `data-slot`, `collapsible-content` by default. */
	dataSlot?: string;
}

/** The custom properties Radix publishes on the panel, read by keyframes. */
const HEIGHT = "--radix-collapsible-content-height";
const WIDTH = "--radix-collapsible-content-width";

export const CollapsibleContent = component<CollapsibleContentProps>(
	(props) => {
		const collapsible = inject(CollapsibleContext);
		// Leads `hidden`: still true while the exit animation plays.
		const shown = signal(collapsible.open());
		let panel: HTMLElement | null = null;
		let cancelExit: (() => void) | undefined;
		let queued = false;
		let frame: number | undefined;
		// Open at first render: shown at once, server markup included, as Radix
		// skips the mount animation. Cleared after the first frame.
		let mountAnimationPrevented = collapsible.open();
		let original:
			| { animationName: string; transitionDuration: string }
			| undefined;
		let stop: (() => void) | undefined;

		/**
		 * Publish the panel's natural size, as Radix's layout effect does: the
		 * animation and any transition are paused while measuring, then given
		 * back, unless the mount animation is still being prevented.
		 */
		function measure(element: HTMLElement): void {
			original ??= {
				animationName: element.style.animationName,
				transitionDuration: element.style.transitionDuration,
			};
			element.style.transitionDuration = "0s";
			element.style.animationName = "none";
			const rect = element.getBoundingClientRect();
			if (rect.height > 0)
				element.style.setProperty(HEIGHT, `${rect.height}px`);
			if (rect.width > 0) element.style.setProperty(WIDTH, `${rect.width}px`);
			if (!mountAnimationPrevented) {
				element.style.transitionDuration = original.transitionDuration;
				element.style.animationName = original.animationName;
			}
		}

		/**
		 * Measure and, on a close, wait for the exit. A microtask after the
		 * toggle: aurora applies the bindings once the effect returns, and the
		 * measure needs the panel shown and the exit check needs its new
		 * `data-state`. Still before the next frame, so nothing flashes.
		 */
		function settle(): void {
			queued = false;
			if (panel === null) return;
			if (collapsible.open()) {
				measure(panel);
				return;
			}
			if (!shown() || cancelExit !== undefined) return;
			measure(panel);
			cancelExit = onExitFinished(panel, () => {
				cancelExit = undefined;
				shown(false);
			});
		}

		const drawn = layerSection(collapsible.contentId, collapsible.open);
		onMount(() => {
			if (drawn) return;
			panel = document.getElementById(collapsible.contentId);
			if (panel === null) return;
			const element = panel;
			if (collapsible.open()) measure(element);
			frame = requestAnimationFrame(() => {
				mountAnimationPrevented = false;
			});
			// The first run only subscribes.
			let first = true;
			stop = effect(() => {
				const open = collapsible.open();
				if (first) {
					first = false;
					return;
				}
				if (open) {
					cancelExit?.();
					cancelExit = undefined;
					shown(true);
				}
				if (queued) return;
				queued = true;
				queueMicrotask(settle);
			});
		});
		onUnmount(() => {
			stop?.();
			cancelExit?.();
			if (frame !== undefined) cancelAnimationFrame(frame);
			panel = null;
		});

		return html`<div
			data-slot="${props.dataSlot ?? "collapsible-content"}"
			id="${collapsible.contentId}"
			data-state="${() => (collapsible.open() ? "open" : "closed")}"
			data-disabled="${() => (collapsible.disabled() ? "" : undefined)}"
			?hidden="${() => !(drawn ? drawn.shown() : shown())}"
			class="${() =>
				cn(
					read(props.class),
					// Open at first render: there at once, as in a browser.
					drawn && !drawn.moved() && "animate-none!",
				)}"
		>${slot(props.children)}</div>`;
	},
);

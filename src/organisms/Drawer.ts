/**
 * Drawer — a panel from an edge that you can swipe away.
 *
 * shadcn's drawer is vaul's, and this follows vaul's behaviour, read from its
 * source (1.1.2):
 *
 * - Half a second each way on the curve iOS sheets use, for the panel and the
 *   backdrop alike (`drawerTiming`).
 * - Drag the panel toward its edge and it follows the finger while the
 *   backdrop fades with it. Dragged the other way, it resists: the distance
 *   is damped, and a strip of the panel's colour past its edge keeps a gap
 *   from showing.
 * - Released fast (0.4 px/ms) or past a quarter of its size, it closes from
 *   where it is; short of that, it springs back.
 * - A drag never starts from a field, from a `[data-drawer-no-drag]` part,
 *   over selected text, from a list scrolled away from its top, nor while the
 *   entrance still plays: those presses belong to the content.
 *
 * Everything the drag does, the close button, Escape and the backdrop already
 * do: a gesture must never be the only way out of a modal surface.
 */

import {
	component,
	createContext,
	html,
	inject,
	provide,
	type TemplateResult,
} from "@c9up/aurora";
import type { Child, Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { drawerSlide, drawerTiming } from "../lib/motion.js";
import { type Reactive, read } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import { layerState } from "../primitives/layerSurface.js";
import { modalSurface } from "../primitives/modalSurface.js";
import { dialogBackdropClasses } from "./Dialog.js";

export type DrawerDirection = "top" | "right" | "bottom" | "left";

/** vaul's: a release this fast closes, however short the drag (px/ms). */
const VELOCITY_THRESHOLD = 0.4;
/** vaul's: dragged past this share of its size, the panel closes. */
const CLOSE_THRESHOLD = 0.25;
/** vaul's: while the entrance plays, a vertical press scrolls, never drags. */
const ENTRANCE_MS = 500;

/**
 * shadcn's placement per edge, keyed on vaul's `data-vaul-drawer-direction`.
 * `touch-none`, `outline-none`, `transition-transform` and the `after:` strip
 * are vaul's own stylesheet, which shadcn gets from the library.
 */
const panelBaseClasses =
	"group/drawer-content fixed z-50 flex h-auto flex-col bg-popover text-sm text-popover-foreground data-[vaul-drawer-direction=bottom]:inset-x-0 data-[vaul-drawer-direction=bottom]:bottom-0 data-[vaul-drawer-direction=bottom]:mt-24 data-[vaul-drawer-direction=bottom]:max-h-[80vh] data-[vaul-drawer-direction=bottom]:rounded-t-xl data-[vaul-drawer-direction=bottom]:border-t data-[vaul-drawer-direction=left]:inset-y-0 data-[vaul-drawer-direction=left]:left-0 data-[vaul-drawer-direction=left]:w-3/4 data-[vaul-drawer-direction=left]:rounded-r-xl data-[vaul-drawer-direction=left]:border-r data-[vaul-drawer-direction=right]:inset-y-0 data-[vaul-drawer-direction=right]:right-0 data-[vaul-drawer-direction=right]:w-3/4 data-[vaul-drawer-direction=right]:rounded-l-xl data-[vaul-drawer-direction=right]:border-l data-[vaul-drawer-direction=top]:inset-x-0 data-[vaul-drawer-direction=top]:top-0 data-[vaul-drawer-direction=top]:mb-24 data-[vaul-drawer-direction=top]:max-h-[80vh] data-[vaul-drawer-direction=top]:rounded-b-xl data-[vaul-drawer-direction=top]:border-b data-[vaul-drawer-direction=left]:sm:max-w-sm data-[vaul-drawer-direction=right]:sm:max-w-sm touch-none outline-none transition-transform after:absolute after:bg-inherit";

/** vaul's strip of the panel's colour past its edge. */
const PANEL_CLASSES: Record<DrawerDirection, string> = {
	top: "after:inset-x-0 after:bottom-full after:h-[200%]",
	bottom: "after:inset-x-0 after:top-full after:h-[200%]",
	right: "after:inset-y-0 after:left-full after:w-[200%]",
	left: "after:inset-y-0 after:right-full after:w-[200%]",
};

/** vaul's damping for a drag away from the edge. */
function dampen(distance: number): number {
	return 8 * (Math.log(distance + 1) - 2);
}

function isField(element: Element): boolean {
	return (
		element.closest(
			"input, textarea, select, [contenteditable]:not([contenteditable='false'])",
		) !== null
	);
}

interface RegisteredContent {
	readonly body: Child;
	readonly showHandle: boolean;
	readonly disableDrag: boolean;
	readonly class?: Reactive<string>;
}

interface DrawerApi {
	readonly triggerId: string;
	readonly panelId: string;
	readonly titleId: string;
	readonly descriptionId: string;
	readonly open: () => boolean;
	setOpen(next: boolean): void;
	declareTitle(): void;
	declareDescription(): void;
	register(content: RegisteredContent): void;
}

const DrawerContext = createContext<DrawerApi>("Drawer");

export interface DrawerProps {
	open?: Reactive<boolean>;
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	/** The edge it comes from, and swipes back to. Default `"bottom"`. */
	direction?: DrawerDirection;
	children?: Parts;
}

export const Drawer = component<DrawerProps>((props) => {
	const triggerId = uid("drawer-trigger");
	const panelId = uid("drawer-panel");
	const titleId = uid("drawer-title");
	const descriptionId = uid("drawer-description");
	const direction = props.direction ?? "bottom";
	const vertical = direction === "top" || direction === "bottom";
	// +1 when closing moves the panel toward larger coordinates.
	const sign = direction === "bottom" || direction === "right" ? 1 : -1;
	let hasTitle = false;
	let hasDescription = false;
	let content: RegisteredContent | undefined;
	let openedAt = 0;

	const state = controllable<boolean>({
		value: props.open,
		initial: props.defaultOpen ?? false,
		onChange: props.onOpenChange,
	});

	function overlayOf(panel: HTMLElement): HTMLElement | null {
		const overlay = panel.parentElement?.querySelector(
			":scope > [data-slot='drawer-overlay']",
		);
		return overlay instanceof HTMLElement ? overlay : null;
	}

	/** Whether this press, moving this way, may drag the panel (vaul's rules). */
	function mayDrag(
		target: Element,
		panel: HTMLElement,
		closing: boolean,
	): boolean {
		if (target.closest("[data-drawer-no-drag]") !== null) return false;
		// NAMED DEVIATION — vaul only spares a `<select>`. A press in any field
		// is the start of a text selection or a caret move, never a swipe.
		if (isField(target)) return false;
		if (!vertical) return true;
		if (performance.now() - openedAt < ENTRANCE_MS) return false;
		const selected = window.getSelection()?.toString() ?? "";
		if (selected.length > 0) return false;
		// Away from the edge, the press scrolls the content.
		if (!closing) return false;
		let element: Element | null = target;
		while (element !== null && element !== panel.parentElement) {
			if (
				element.scrollHeight > element.clientHeight &&
				element.scrollTop !== 0
			) {
				return false;
			}
			element = element.parentElement;
		}
		return true;
	}

	function onPointerDown(event: PointerEvent): void {
		if (!event.isPrimary || event.button !== 0) return;
		const panel = document.getElementById(panelId);
		const target = event.target;
		if (panel === null || !(target instanceof Element)) return;
		const overlay = overlayOf(panel);
		const box = panel.getBoundingClientRect();
		const size = vertical ? box.height : box.width;
		const start = vertical ? event.clientY : event.clientX;
		const startedAt = performance.now();
		let dragging = false;
		let offset = 0;
		// On the pressed element, as vaul: the drag goes on outside the panel,
		// and a click still lands where it was pressed.
		target.setPointerCapture(event.pointerId);

		const onMove = (move: PointerEvent): void => {
			const position = vertical ? move.clientY : move.clientX;
			const toward = (position - start) * sign;
			if (!dragging) {
				if (toward === 0 || !mayDrag(target, panel, toward > 0)) return;
				dragging = true;
				panel.style.transition = "none";
				if (overlay !== null) overlay.style.transition = "none";
			}
			offset = toward > 0 ? toward : -Math.max(0, dampen(-toward));
			const shift = offset * sign;
			panel.style.transform = vertical
				? `translate3d(0, ${shift}px, 0)`
				: `translate3d(${shift}px, 0, 0)`;
			if (overlay !== null && size > 0) {
				overlay.style.opacity = String(1 - Math.max(0, offset) / size);
			}
		};

		const onUp = (up: PointerEvent): void => {
			if (target.hasPointerCapture(event.pointerId)) {
				target.releasePointerCapture(event.pointerId);
			}
			panel.removeEventListener("pointermove", onMove);
			panel.removeEventListener("pointerup", onUp);
			panel.removeEventListener("pointercancel", onUp);
			if (!dragging) return;

			// The classes' transition again, so either outcome moves.
			panel.style.transition = "";
			if (overlay !== null) overlay.style.transition = "";
			const moved = Math.abs((vertical ? up.clientY : up.clientX) - start);
			const velocity = moved / Math.max(1, performance.now() - startedAt);
			const closes =
				offset > 0 &&
				(velocity > VELOCITY_THRESHOLD || offset >= size * CLOSE_THRESHOLD);
			if (closes) {
				// The inline offset stays: the exit keyframes have only an end,
				// so the slide out starts where the finger let go.
				state.set(false);
				return;
			}
			panel.style.transform = "";
			if (overlay !== null) overlay.style.opacity = "";
		};

		panel.addEventListener("pointermove", onMove);
		panel.addEventListener("pointerup", onUp);
		panel.addEventListener("pointercancel", onUp);
	}

	provide<DrawerApi>(DrawerContext, {
		triggerId,
		panelId,
		titleId,
		descriptionId,
		open: () => state.current(),
		setOpen: (next) => state.set(next),
		declareTitle() {
			hasTitle = true;
		},
		declareDescription() {
			hasDescription = true;
		},
		register(registered) {
			content = registered;
		},
	});

	const parts = props.children?.();

	if (content !== undefined) {
		const registered = content;
		if (!hasTitle) {
			console.warn(
				"nebula: a Drawer has no DrawerTitle. It will be announced only as \u201cdialog\u201d.",
			);
		}
		modalSurface({
			layer: { panelId, triggerId },
			open: () => state.current(),
			onClose: () => state.set(false),
			panel: (root) => root.querySelector(`#${CSS.escape(panelId)}`),
			returnFocus: () => document.getElementById(triggerId),
			onOpened: (panel) => {
				openedAt = performance.now();
				// Reopened mid-exit after a swipe: the offset it left goes.
				panel.style.removeProperty("transform");
				panel.style.removeProperty("transition");
				overlayOf(panel)?.style.removeProperty("opacity");
			},
			content: () =>
				renderSurface(registered, {
					panelId,
					direction,
					titleId: hasTitle ? titleId : undefined,
					descriptionId: hasDescription ? descriptionId : undefined,
					onPointerDown: registered.disableDrag ? undefined : onPointerDown,
				}),
		});
	}

	return html`${parts}`;
});

export interface DrawerTriggerProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const DrawerTrigger = component<DrawerTriggerProps>((props) => {
	const drawer = inject(DrawerContext);
	return html`<button
		type="button"
		data-slot="drawer-trigger"
		id="${drawer.triggerId}"
		aria-haspopup="dialog"
		aria-expanded="${() => (drawer.open() ? "true" : "false")}"
		data-state="${() => (drawer.open() ? "open" : "closed")}"
		class="${() => cn(read(props.class))}"
		@click="${() => drawer.setOpen(true)}"
	>${slot(props.children)}</button>`;
});

export interface DrawerCloseProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const DrawerClose = component<DrawerCloseProps>((props) => {
	const drawer = inject(DrawerContext);
	return html`<button
		type="button"
		data-slot="drawer-close"
		class="${() => cn(read(props.class))}"
		@click="${() => drawer.setOpen(false)}"
	>${slot(props.children)}</button>`;
});

export interface DrawerOverlayProps {
	class?: Reactive<string>;
}

export const DrawerOverlay = component<DrawerOverlayProps>(
	(props) => html`<div
		data-slot="drawer-overlay"
		class="${() => cn(dialogBackdropClasses, "transition-opacity", drawerTiming, read(props.class))}"
	></div>`,
);

export interface DrawerContentProps {
	children?: Parts;
	/** The grab bar, on a bottom drawer. Decorative: see the Drawer's notes. */
	showHandle?: boolean;
	/** Turn off drag-to-dismiss — for a drawer holding a scrollable list. */
	disableDrag?: boolean;
	class?: Reactive<string>;
}

export const DrawerContent = component<DrawerContentProps>((props) => {
	const drawer = inject(DrawerContext);
	drawer.register({
		body: props.children?.(),
		showHandle: props.showHandle !== false,
		disableDrag: props.disableDrag === true,
		class: props.class,
	});
	return html``;
});

export interface DrawerSectionProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const DrawerHeader = component<DrawerSectionProps>(
	(props) => html`<div
		data-slot="drawer-header"
		class="${() =>
			cn(
				"flex flex-col gap-0.5 p-4 group-data-[vaul-drawer-direction=bottom]/drawer-content:text-center group-data-[vaul-drawer-direction=top]/drawer-content:text-center md:gap-0.5 md:text-left",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`,
);

export const DrawerFooter = component<DrawerSectionProps>(
	(props) => html`<div
		data-slot="drawer-footer"
		class="${() => cn("mt-auto flex flex-col gap-2 p-4", read(props.class))}"
	>${slot(props.children)}</div>`,
);

export const DrawerTitle = component<DrawerSectionProps>((props) => {
	const drawer = inject(DrawerContext);
	drawer.declareTitle();
	return html`<h2
		id="${drawer.titleId}"
		data-slot="drawer-title"
		class="${() =>
			cn(
				"font-heading text-base font-medium text-foreground",
				read(props.class),
			)}"
	>${slot(props.children)}</h2>`;
});

export const DrawerDescription = component<DrawerSectionProps>((props) => {
	const drawer = inject(DrawerContext);
	drawer.declareDescription();
	return html`<p
		id="${drawer.descriptionId}"
		data-slot="drawer-description"
		class="${() => cn("text-sm text-muted-foreground", read(props.class))}"
	>${slot(props.children)}</p>`;
});

interface SurfaceIds {
	readonly panelId: string;
	readonly direction: DrawerDirection;
	readonly titleId: string | undefined;
	readonly descriptionId: string | undefined;
	readonly onPointerDown: ((event: PointerEvent) => void) | undefined;
}

function renderSurface(
	registered: RegisteredContent,
	ids: SurfaceIds,
): TemplateResult {
	const handle =
		registered.showHandle && ids.direction === "bottom"
			? html`<div
					data-slot="drawer-handle"
					aria-hidden="true"
					class="mx-auto mt-4 hidden h-1 w-[100px] shrink-0 rounded-full bg-muted group-data-[vaul-drawer-direction=bottom]/drawer-content:block"
				></div>`
			: null;
	return html`<div data-slot="drawer-portal" class="fixed inset-0 z-50">
		<div
			data-slot="drawer-overlay"
			data-state="${layerState()}"
			class="${cn(dialogBackdropClasses, "transition-opacity", drawerTiming)}"
		></div>
		<div
			data-slot="drawer-content"
			data-state="${layerState()}"
			data-direction="${ids.direction}"
			data-vaul-drawer-direction="${ids.direction}"
			id="${ids.panelId}"
			role="dialog"
			aria-modal="true"
			aria-labelledby="${ids.titleId}"
			aria-describedby="${ids.descriptionId}"
			tabindex="-1"
			class="${cn(
				panelBaseClasses,
				PANEL_CLASSES[ids.direction],
				drawerSlide(ids.direction),
				read(registered.class),
			)}"
			@pointerdown="${ids.onPointerDown}"
		>${handle}${registered.body}</div>
	</div>`;
}

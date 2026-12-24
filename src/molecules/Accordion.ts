/**
 * Accordion — a stack of collapsible sections.
 *
 *   Accordion({ type: "single", collapsible: true, children: () => html`
 *     ${AccordionItem({ value: "a", children: () => html`
 *       ${AccordionTrigger({ children: "Shipping" })}
 *       ${AccordionContent({ children: "Two to four days." })}
 *     ` })}
 *   ` })
 *
 * `type: "single"` needs to know about every section at once, which is what
 * the context carries: the group owns the open SET and each item asks whether
 * it is in it. Radix does the same, for the same reason.
 *
 * The keyboard is Radix's: every header is a tab stop, and the arrows along
 * the orientation, Home and End move between headers, wrapping at the ends
 * and skipping disabled ones.
 *
 * A closed panel carries `hidden`, which the server writes too, as Radix's
 * Collapsible does. It opens and closes with nova's `accordion-down` and
 * `accordion-up` keyframes, which run between 0 and
 * `--radix-accordion-content-height`: the panel measures itself before each
 * move and sets that variable through the CSSOM, which a strict CSP allows,
 * and stays shown until the closing animation ends.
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
import { ChevronDownIcon, ChevronUpIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import { forward } from "../primitives/direction.js";
import {
	type FocusRow,
	focusRow,
	type RowPart,
} from "../primitives/focusRow.js";
import { platform } from "../primitives/platform.js";
import { presence } from "../primitives/presence.js";

type Orientation = "vertical" | "horizontal";

interface AccordionApi {
	readonly orientation: Orientation;
	/** Whether the open section of a single accordion may close. */
	readonly collapsible: boolean;
	readonly disabled: () => boolean;
	/** The arrows, where there is no DOM. */
	readonly row: FocusRow;
	isOpen(value: string): boolean;
	toggle(value: string): void;
}

const AccordionContext = createContext<AccordionApi>("Accordion");

interface AccordionItemApi {
	/** What the header binds for the arrows, where there is no DOM. */
	readonly part: RowPart;
	readonly value: string;
	readonly triggerId: string;
	readonly panelId: string;
	readonly disabled: () => boolean;
	readonly open: () => boolean;
	toggle(): void;
}

const AccordionItemContext = createContext<AccordionItemApi>("AccordionItem");

const KEYS = ["Home", "End", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"];

export interface AccordionProps {
	children?: Parts;
	/** `"single"` closes the open section when another opens. Default `"single"`. */
	type?: "single" | "multiple";
	/**
	 * The open section(s), controlled. When it reads as something other than
	 * `undefined`, it wins over the accordion's own state.
	 */
	value?: Reactive<string | readonly string[] | undefined>;
	/** Open at first render. A string, or several for `type: "multiple"`. */
	defaultValue?: string | readonly string[];
	/**
	 * In `"single"` mode, whether the open section can be closed, leaving none
	 * open. Default `false`, as Radix.
	 */
	collapsible?: boolean;
	/** Disables every section. */
	disabled?: Reactive<boolean>;
	/** Which arrows move between headers. Default `"vertical"`. */
	orientation?: Orientation;
	onValueChange?: (open: readonly string[]) => void;
	class?: Reactive<string>;
}

export const Accordion = component<AccordionProps>((props) => {
	const type = props.type ?? "single";
	const orientation = props.orientation ?? "vertical";
	const collapsible = type === "multiple" || props.collapsible === true;
	const controlled = props.value;
	const state = controllable<readonly string[]>({
		value:
			controlled === undefined
				? undefined
				: () => {
						const value = read(controlled);
						return value === undefined ? undefined : normalise(value);
					},
		initial: normalise(props.defaultValue),
		onChange: props.onValueChange,
	});
	const disabled = (): boolean => readOr(props.disabled, false);
	const row = focusRow();

	provide<AccordionApi>(AccordionContext, {
		row,
		orientation,
		collapsible,
		disabled,
		isOpen: (value) => state.current().includes(value),
		toggle(value) {
			const current = state.current();
			const next = nextOpenSet(current, value, type, collapsible);
			if (next !== current) state.set(next);
		},
	});

	function onKeyDown(event: KeyboardEvent): void {
		if (disabled() || !KEYS.includes(event.key)) return;
		if (row.answers(event, orientation)) return;
		const root = event.currentTarget;
		if (!(root instanceof HTMLElement)) return;
		// Only this accordion's headers: a nested one handles its own.
		const triggers = [
			...root.querySelectorAll<HTMLButtonElement>(
				"[data-slot='accordion-trigger']",
			),
		].filter(
			(trigger) =>
				!trigger.disabled &&
				trigger.closest("[data-slot='accordion']") === root,
		);
		const target = event.target;
		const index =
			target instanceof HTMLButtonElement ? triggers.indexOf(target) : -1;
		if (index === -1) return;
		event.preventDefault();
		const last = triggers.length - 1;
		let next = index;
		const step = (by: number): void => {
			next = (index + by + triggers.length) % triggers.length;
		};
		if (event.key === "Home") next = 0;
		else if (event.key === "End") next = last;
		else if (orientation === "vertical") {
			if (event.key === "ArrowDown") step(1);
			if (event.key === "ArrowUp") step(-1);
		} else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
			step(forward(event.key, root));
		}
		triggers[next]?.focus();
	}

	return html`<div
		data-slot="accordion"
		data-orientation="${orientation}"
		class="${() => cn("flex w-full flex-col", read(props.class))}"
		@keydown="${onKeyDown}"
	>${props.children?.()}</div>`;
});

export interface AccordionItemProps {
	/** Stable key. Used for the open-state set and for the ARIA ids. */
	value: string;
	disabled?: boolean;
	class?: Reactive<string>;
	children?: Parts;
}

/**
 * One section.
 *
 * Provides a second context of its own, so the trigger and the panel inside it
 * share their ids without the caller repeating the value on each.
 */
export const AccordionItem = component<AccordionItemProps>((props) => {
	const accordion = inject(AccordionContext);
	const triggerId = uid("accordion-trigger");
	const panelId = uid("accordion-panel");
	const open = (): boolean => accordion.isOpen(props.value);
	const disabled = (): boolean =>
		accordion.disabled() || props.disabled === true;

	provide<AccordionItemApi>(AccordionItemContext, {
		value: props.value,
		part: accordion.row.part(disabled, triggerId),
		triggerId,
		panelId,
		disabled,
		open,
		toggle: () => {
			if (!disabled()) accordion.toggle(props.value);
		},
	});

	return html`<div
		data-slot="accordion-item"
		data-state="${() => (open() ? "open" : "closed")}"
		data-orientation="${accordion.orientation}"
		data-disabled="${() => (disabled() ? "" : undefined)}"
		class="${() => cn("not-last:border-b", read(props.class))}"
	>${props.children?.()}</div>`;
});

export interface AccordionTriggerProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const AccordionTrigger = component<AccordionTriggerProps>((props) => {
	const accordion = inject(AccordionContext);
	const item = inject(AccordionItemContext);
	const state = (): string => (item.open() ? "open" : "closed");
	const disabled = (): string | undefined => (item.disabled() ? "" : undefined);
	return html`<h3
		class="flex"
		data-state="${state}"
		data-orientation="${accordion.orientation}"
		data-disabled="${disabled}"
	><button
			type="button"
			data-slot="accordion-trigger"
			data-state="${state}"
			data-orientation="${accordion.orientation}"
			data-disabled="${disabled}"
			id="${item.triggerId}"
			aria-expanded="${() => (item.open() ? "true" : "false")}"
			aria-controls="${item.panelId}"
			aria-disabled="${() =>
				item.open() && !accordion.collapsible ? "true" : undefined}"
			?disabled="${() => item.disabled()}"
			class="${() =>
				cn(
					"group/accordion-trigger relative flex flex-1 items-start justify-between rounded-lg border border-transparent py-2.5 text-left text-sm font-medium transition-all outline-none hover:underline focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:after:border-ring disabled:pointer-events-none disabled:opacity-50 **:data-[slot=accordion-trigger-icon]:ml-auto **:data-[slot=accordion-trigger-icon]:size-4 **:data-[slot=accordion-trigger-icon]:text-muted-foreground",
					read(props.class),
				)}"
			@click="${() => item.toggle()}"
			@focus="${item.part.focus}"
			@blur="${item.part.blur}"
		>${slot(props.children)}${ChevronDownIcon({
			slot: "accordion-trigger-icon",
			class:
				"pointer-events-none shrink-0 group-aria-expanded/accordion-trigger:hidden",
		})}${ChevronUpIcon({
			slot: "accordion-trigger-icon",
			class:
				"pointer-events-none hidden shrink-0 group-aria-expanded/accordion-trigger:inline",
		})}</button></h3>`;
});

export interface AccordionContentProps {
	children?: Slot;
	class?: Reactive<string>;
}

const HEIGHT = "--radix-accordion-content-height";

export const AccordionContent = component<AccordionContentProps>((props) => {
	const accordion = inject(AccordionContext);
	const item = inject(AccordionItemContext);
	const motion = presence(item.open());
	// The keyframes apply from the first toggle on: a section open at first
	// render shows at once, server markup included, as Radix skips the mount
	// animation.
	const moved = signal(false);
	let stop: (() => void) | undefined;

	// Without a DOM the section opens and closes at once.
	const animated = platform().layers === null;
	onMount(() => {
		if (!animated) return;
		const panel = document.getElementById(item.panelId);
		if (panel === null) return;
		motion.attach(panel);
		// The first run only subscribes.
		let first = true;
		stop = effect(() => {
			const open = item.open();
			if (first) {
				first = false;
				return;
			}
			moved(true);
			// Signals written in an effect reach the DOM once it returns: the
			// panel is shown, and carries the keyframes, only after this run.
			if (open) {
				motion.open();
				queueMicrotask(() => {
					measure(panel);
					release(panel, item.open);
				});
			} else {
				measure(panel);
				queueMicrotask(() => {
					if (!item.open()) motion.close();
				});
			}
		});
	});
	onUnmount(() => {
		stop?.();
		motion.dispose();
	});

	return html`<div
		data-slot="accordion-content"
		id="${item.panelId}"
		role="region"
		aria-labelledby="${item.triggerId}"
		data-state="${() => (item.open() ? "open" : "closed")}"
		data-orientation="${accordion.orientation}"
		data-disabled="${() => (item.disabled() ? "" : undefined)}"
		?hidden="${() => !(animated ? motion.mounted() : item.open())}"
		class="${() =>
			moved()
				? "overflow-hidden text-sm data-open:animate-accordion-down data-closed:animate-accordion-up motion-reduce:animate-none"
				: "overflow-hidden text-sm"}"
	><div
			class="${() =>
				cn(
					"h-(--radix-accordion-content-height) pt-0 pb-2.5 [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground [&_p:not(:last-child)]:mb-4",
					read(props.class),
				)}"
		>${slot(props.children)}</div></div>`;
});

/**
 * Write the panel's natural height into the variable the keyframes read.
 *
 * As Radix, the animation is paused while measuring, and the old height is
 * dropped first: the inner box is sized from it, so leaving it would measure
 * the previous content.
 */
function measure(panel: HTMLElement): void {
	const animation = panel.style.animationName;
	panel.style.animationName = "none";
	panel.style.removeProperty(HEIGHT);
	const height = panel.getBoundingClientRect().height;
	if (height > 0) panel.style.setProperty(HEIGHT, `${height}px`);
	panel.style.animationName = animation;
}

/**
 * Drop the height once the opening keyframes end, so the open panel follows
 * its content again: the inner box is sized from the variable, and a fixed
 * height would clip text that reflows later.
 */
function release(panel: HTMLElement, open: () => boolean): void {
	const done = (): void => {
		panel.removeEventListener("animationend", done);
		panel.removeEventListener("animationcancel", done);
		if (open()) panel.style.removeProperty(HEIGHT);
	};
	if (getComputedStyle(panel).animationName === "none") {
		done();
		return;
	}
	panel.addEventListener("animationend", done);
	panel.addEventListener("animationcancel", done);
}

function normalise(
	value: string | readonly string[] | undefined,
): readonly string[] {
	if (value === undefined) return [];
	return typeof value === "string" ? [value] : value;
}

/**
 * The open set after activating `value`.
 *
 * `collapsible: false` on a single accordion is what stops the last open
 * section from closing — the pattern used when one section must always be
 * showing, and the reason this is not simply a toggle. The same set comes
 * back unchanged then, so nothing is reported.
 */
function nextOpenSet(
	current: readonly string[],
	value: string,
	type: "single" | "multiple",
	collapsible: boolean,
): readonly string[] {
	const isOpen = current.includes(value);

	if (type === "multiple") {
		return isOpen
			? current.filter((entry) => entry !== value)
			: [...current, value];
	}
	if (isOpen) return collapsible ? [] : current;
	return [value];
}

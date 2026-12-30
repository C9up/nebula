/**
 * Stepper — where a journey in several steps stands, and the way between them.
 *
 *   Stepper({ defaultValue: 1, linear: true, children: () => html`
 *     ${StepperItem({ step: 1, children: () => html`
 *       ${StepperTrigger({ children: html`${StepperIndicator()}${StepperTitle({ children: "Cart" })}` })}
 *       ${StepperSeparator()}
 *     ` })}
 *     ${StepperItem({ step: 2, children: () => html`
 *       ${StepperTrigger({ children: html`${StepperIndicator()}${StepperTitle({ children: "Shipping" })}` })}
 *     ` })}
 *     ${StepperContent({ step: 1, children: … })}
 *     ${StepperContent({ step: 2, children: … })}
 *   ` })
 *
 * The parts share the current step through context, as Tabs' do: a trigger,
 * its title and its content find each other through the step number, and the
 * ids are minted once per step by the root. Horizontal, the items make a row
 * and the contents wrap under it (`basis-full`); vertical, the items stack and
 * a content may sit inside its item.
 *
 * Each step is upcoming, active, completed or in error, written to
 * `data-state`. The active trigger carries `aria-current="step"`; a completed
 * or failing step says so in words to a screen reader and in its glyph on
 * screen (a check, a cross), so no state rests on colour alone.
 *
 * `linear` keeps an upcoming step out of reach while any step before it is
 * not `valid`; its trigger is `aria-disabled` (still focusable, so it can be
 * found) and a refused move calls `onInvalidStep` with the step at fault,
 * where an app shows that step's errors. Going back is always allowed.
 *
 * Moving to a step moves focus to its title — the first heading of its
 * content, else the content itself, named by the step's title — and a polite
 * live region announces "Step 2 of 3: Shipping". Focus never moves on first
 * render.
 *
 * Before the script runs, every content is shown, in order: a form split in
 * steps is one long form that still submits. The contents hide once mounted,
 * and `StepperPrevious` and `StepperNext`, which do nothing without a script,
 * appear only then.
 */

import {
	component,
	createContext,
	effect,
	html,
	inject,
	onMount,
	provide,
	type Ref,
	ref,
	signal,
	untrack,
} from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { CheckIcon, XIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";

/** Where a step stands: to come, current, done, or in error. */
export type StepState = "upcoming" | "active" | "completed" | "error";

type Orientation = "horizontal" | "vertical";

interface StepIds {
	readonly title: string;
	readonly description: string;
	readonly content: string;
}

/**
 * A step's elements, held by `ref`: the part that renders one binds it, and
 * arriving at the step reads them.
 */
interface StepElements {
	readonly trigger: Ref<HTMLButtonElement>;
	readonly title: Ref<HTMLElement>;
	readonly content: Ref<HTMLDivElement>;
}

interface StepRecord {
	readonly valid: () => boolean;
	readonly completed: () => boolean | undefined;
	readonly error: () => boolean;
	readonly disabled: () => boolean;
}

interface StepperApi {
	readonly orientation: Orientation;
	readonly current: () => number;
	/** False on the server and during hydration. */
	readonly mounted: () => boolean;
	readonly completedLabel: string;
	readonly errorLabel: string;
	ids(step: number): StepIds;
	elements(step: number): StepElements;
	register(step: number, record: StepRecord): void;
	stateOf(step: number): StepState;
	reachable(step: number): boolean;
	/** Move to a step, if allowed. Answers whether it moved. */
	go(step: number): boolean;
	/** The step after the current one, or `undefined` on the last. */
	following(): number | undefined;
	/** The step before the current one, or `undefined` on the first. */
	preceding(): number | undefined;
}

const StepperContext = createContext<StepperApi>("Stepper");

interface StepperItemApi {
	readonly step: number;
}

/** `null` outside an item: a horizontal stepper's contents sit beside them. */
const StepperItemContext = createContext<StepperItemApi | null>(
	"StepperItem",
	null,
);

function stepOf(position: number, total: number, title: string): string {
	return title === ""
		? `Step ${position} of ${total}`
		: `Step ${position} of ${total}: ${title}`;
}

export interface StepperProps {
	/** The current step, controlled. */
	value?: Reactive<number | undefined>;
	/** The step an uncontrolled stepper starts on. Default `1`. */
	defaultValue?: number;
	onValueChange?: (step: number) => void;
	/** Default `"horizontal"`. Read once, at setup. */
	orientation?: Orientation;
	/**
	 * An upcoming step is out of reach while a step before it is not `valid`.
	 * Default `false`: every step can be reached.
	 */
	linear?: boolean;
	/** A move was refused in a linear stepper: this step is not valid. */
	onInvalidStep?: (step: number) => void;
	/** Read after a completed step's title. Default `"Completed"`. */
	completedLabel?: string;
	/** Read after a failing step's title. Default `"Error"`. */
	errorLabel?: string;
	/**
	 * What the live region says on arriving at a step, given its position
	 * among the steps and its title's text. Default `"Step 2 of 3: Shipping"`.
	 */
	announcement?: (position: number, total: number, title: string) => string;
	/** The stepper's accessible name, making it a named group. */
	label?: string;
	class?: Reactive<string>;
	children?: Parts;
}

export const Stepper = component<StepperProps>((props) => {
	const orientation = props.orientation ?? "horizontal";
	const linear = props.linear === true;
	const state = controllable<number>({
		value: props.value,
		initial: props.defaultValue ?? 1,
		onChange: props.onValueChange,
	});
	const current = (): number => state.current();
	const mounted = signal(false);
	const announced = signal("");
	const records = new Map<number, StepRecord>();
	/** Bumped on every registration, so what counts the steps follows. */
	const registered = signal(0);
	const idsByStep = new Map<number, StepIds>();

	function steps(): number[] {
		registered();
		return [...records.keys()].sort((a, b) => a - b);
	}

	function valid(step: number): boolean {
		return records.get(step)?.valid() ?? true;
	}

	function ids(step: number): StepIds {
		let found = idsByStep.get(step);
		if (found === undefined) {
			const base = uid("stepper-step");
			found = {
				title: `${base}-title`,
				description: `${base}-description`,
				content: `${base}-content`,
			};
			idsByStep.set(step, found);
		}
		return found;
	}

	const elementsByStep = new Map<number, StepElements>();

	function elements(step: number): StepElements {
		let found = elementsByStep.get(step);
		if (found === undefined) {
			found = { trigger: ref(), title: ref(), content: ref() };
			elementsByStep.set(step, found);
		}
		return found;
	}

	function reachable(step: number): boolean {
		if (records.get(step)?.disabled() === true) return false;
		if (!linear || step <= current()) return true;
		return steps().every((other) => other >= step || valid(other));
	}

	function go(step: number): boolean {
		if (step === current()) return true;
		if (!records.has(step)) return false;
		if (!reachable(step)) {
			const fault = linear
				? steps().find((other) => other < step && !valid(other))
				: undefined;
			if (fault !== undefined) props.onInvalidStep?.(fault);
			return false;
		}
		state.set(step);
		return true;
	}

	/** Focus the new step's title and say where the person now is. */
	function arrive(step: number): void {
		const found = elements(step);
		const panel = found.content();
		// The heading comes from the app, inside a panel already held.
		const heading = panel?.querySelector<HTMLElement>("h1, h2, h3, h4, h5, h6");
		if (heading !== null && heading !== undefined) {
			if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
			heading.focus();
		} else {
			(panel ?? found.trigger())?.focus();
		}
		const all = steps();
		const title = found.title()?.textContent?.trim() ?? "";
		announced(
			(props.announcement ?? stepOf)(all.indexOf(step) + 1, all.length, title),
		);
	}

	onMount(() => {
		mounted(true);
		let previous = untrack(() => current());
		return effect(() => {
			const step = current();
			if (step === previous) return;
			previous = step;
			// Once the panels have swapped: a hidden panel takes no focus.
			queueMicrotask(() => arrive(step));
		});
	});

	provide<StepperApi>(StepperContext, {
		orientation,
		current,
		mounted,
		completedLabel: props.completedLabel ?? "Completed",
		errorLabel: props.errorLabel ?? "Error",
		ids,
		elements,
		register(step, record) {
			records.set(step, record);
			registered(untrack(() => registered()) + 1);
		},
		stateOf(step) {
			const record = records.get(step);
			if (record?.error() === true) return "error";
			if (step === current()) return "active";
			const completed = record?.completed();
			if (completed !== undefined) return completed ? "completed" : "upcoming";
			return step < current() && valid(step) ? "completed" : "upcoming";
		},
		reachable,
		go,
		following() {
			return steps().find((step) => step > current());
		},
		preceding() {
			return steps()
				.reverse()
				.find((step) => step < current());
		},
	});

	return html`<div
		data-slot="stepper"
		data-orientation="${orientation}"
		role="${props.label === undefined ? undefined : "group"}"
		aria-label="${props.label}"
		class="${() =>
			cn(
				"group/stepper flex w-full data-horizontal:flex-row data-horizontal:flex-wrap data-horizontal:items-center data-horizontal:gap-x-2 data-horizontal:gap-y-6 data-vertical:flex-col",
				read(props.class),
			)}"
	>${props.children?.()}<span
			data-slot="stepper-announcer"
			role="status"
			aria-live="polite"
			class="sr-only"
		>${announced}</span></div>`;
});

export interface StepperItemProps {
	/** This step's number; steps are ordered by it. */
	step: number;
	/**
	 * Whether this step allows moving past it in a linear stepper. Default
	 * `true`.
	 */
	valid?: Reactive<boolean>;
	/**
	 * Shown as completed. Left out, a step is completed once it is behind the
	 * current one and valid.
	 */
	completed?: Reactive<boolean>;
	/** Shown in error: a cross, the error label, and `data-state="error"`. */
	error?: Reactive<boolean>;
	/** Out of reach, whatever else holds. */
	disabled?: Reactive<boolean>;
	class?: Reactive<string>;
	children?: Parts;
}

export const StepperItem = component<StepperItemProps>((props) => {
	const stepper = inject(StepperContext);
	stepper.register(props.step, {
		valid: () => readOr(props.valid, true),
		completed: () => read(props.completed),
		error: () => readOr(props.error, false),
		disabled: () => readOr(props.disabled, false),
	});
	provide<StepperItemApi | null>(StepperItemContext, { step: props.step });

	return html`<div
		data-slot="stepper-item"
		data-step="${String(props.step)}"
		data-state="${() => stepper.stateOf(props.step)}"
		data-orientation="${stepper.orientation}"
		class="${() =>
			cn(
				"group/stepper-item relative flex data-horizontal:items-center data-horizontal:gap-2 data-horizontal:has-[>[data-slot=stepper-separator]]:flex-1 data-vertical:flex-col data-vertical:items-start data-vertical:gap-2 data-vertical:pb-6 data-vertical:last-of-type:pb-0",
				read(props.class),
			)}"
	>${props.children?.()}</div>`;
});

/** The step of the item this part is in. */
function useStep(part: string): number {
	const item = inject(StepperItemContext);
	if (item === null) {
		throw new Error(`nebula: a ${part} must sit inside a StepperItem.`);
	}
	return item.step;
}

export interface StepperPartProps {
	children?: Slot;
	class?: Reactive<string>;
}

/**
 * The button that moves to the step.
 *
 * Every trigger is a tab stop, as Accordion's headers. One out of reach is
 * `aria-disabled` rather than `disabled`, so it can still be focused and
 * read.
 */
export const StepperTrigger = component<StepperPartProps>((props) => {
	const stepper = inject(StepperContext);
	const step = useStep("StepperTrigger");
	const status = (): string => {
		const state = stepper.stateOf(step);
		if (state === "completed") return stepper.completedLabel;
		if (state === "error") return stepper.errorLabel;
		return "";
	};

	return html`<button
		type="button"
		data-slot="stepper-trigger"
		ref=${stepper.elements(step).trigger}
		data-state="${() => stepper.stateOf(step)}"
		aria-current="${() => (stepper.current() === step ? "step" : undefined)}"
		aria-disabled="${() => (stepper.reachable(step) ? undefined : "true")}"
		class="${() =>
			cn(
				"inline-grid grid-flow-col grid-rows-[auto_auto] items-center justify-start gap-x-2 rounded-md text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-disabled:cursor-not-allowed aria-disabled:opacity-60 *:data-[slot=stepper-indicator]:row-span-2",
				read(props.class),
			)}"
		@click="${() => stepper.go(step)}"
	>${slot(props.children)} <span class="sr-only">${status}</span></button>`;
});

/**
 * The round mark: the step's number, a check once completed, a cross in
 * error. Hidden from a screen reader, which hears the state from the trigger.
 */
export const StepperIndicator = component<StepperPartProps>((props) => {
	const stepper = inject(StepperContext);
	const step = useStep("StepperIndicator");
	const state = (): StepState => stepper.stateOf(step);

	return html`<span
		data-slot="stepper-indicator"
		data-state="${state}"
		aria-hidden="true"
		class="${() =>
			cn(
				"flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium tabular-nums [&_svg]:size-3.5",
				"data-[state=upcoming]:border-border data-[state=upcoming]:bg-muted data-[state=upcoming]:text-muted-foreground",
				"data-[state=active]:border-primary data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:ring-3 data-[state=active]:ring-primary/25",
				"data-[state=completed]:border-primary data-[state=completed]:bg-primary data-[state=completed]:text-primary-foreground",
				"data-[state=error]:border-destructive data-[state=error]:bg-destructive data-[state=error]:text-white",
				read(props.class),
			)}"
	>${() => {
		if (props.children !== undefined) return slot(props.children)();
		const now = state();
		if (now === "completed") return CheckIcon();
		if (now === "error") return XIcon();
		return String(step);
	}}</span>`;
});

/** The step's name. Its id names the step's content. */
export const StepperTitle = component<StepperPartProps>((props) => {
	const stepper = inject(StepperContext);
	const step = useStep("StepperTitle");
	return html`<span
		data-slot="stepper-title"
		id="${stepper.ids(step).title}"
		ref=${stepper.elements(step).title}
		class="${() =>
			cn(
				"block text-sm font-medium group-data-[state=active]/stepper-item:font-semibold",
				read(props.class),
			)}"
	>${slot(props.children)}</span>`;
});

export const StepperDescription = component<StepperPartProps>((props) => {
	const stepper = inject(StepperContext);
	const step = useStep("StepperDescription");
	return html`<span
		data-slot="stepper-description"
		id="${stepper.ids(step).description}"
		class="${() => cn("block text-xs text-muted-foreground", read(props.class))}"
	>${slot(props.children)}</span>`;
});

/** The line to the next step, drawn in the primary colour once completed. */
export const StepperSeparator = component<{ class?: Reactive<string> }>(
	(props) => {
		const stepper = inject(StepperContext);
		const step = useStep("StepperSeparator");
		return html`<span
			data-slot="stepper-separator"
			data-state="${() => stepper.stateOf(step)}"
			data-orientation="${stepper.orientation}"
			aria-hidden="true"
			class="${() =>
				cn(
					"block bg-border data-[state=completed]:bg-primary data-horizontal:h-px data-horizontal:min-w-6 data-horizontal:flex-1 data-vertical:absolute data-vertical:start-3 data-vertical:top-8 data-vertical:bottom-1 data-vertical:w-px",
					read(props.class),
				)}"
		></span>`;
	},
);

export interface StepperContentProps extends StepperPartProps {
	/** The step it belongs to. Inside a `StepperItem`, that item's. */
	step?: number;
}

/**
 * What the step holds.
 *
 * Shown for the current step only once mounted; before, every content is
 * shown, so the page works as one long form. A hidden content stays in the
 * DOM, and its fields still post.
 */
export const StepperContent = component<StepperContentProps>((props) => {
	const stepper = inject(StepperContext);
	const item = inject(StepperItemContext);
	const step = props.step ?? item?.step;
	if (step === undefined) {
		throw new Error(
			"nebula: a StepperContent needs a `step`, or must sit inside a StepperItem.",
		);
	}
	const ids = stepper.ids(step);
	const active = (): boolean => stepper.current() === step;

	return html`<div
		data-slot="stepper-content"
		id="${ids.content}"
		ref=${stepper.elements(step).content}
		role="group"
		aria-labelledby="${ids.title}"
		tabindex="-1"
		data-state="${() => (active() ? "active" : "inactive")}"
		data-orientation="${stepper.orientation}"
		?hidden="${() => stepper.mounted() && !active()}"
		class="${() =>
			cn(
				"text-sm outline-none data-horizontal:basis-full in-data-[slot=stepper-item]:ps-8",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`;
});

export interface StepperNavProps extends StepperPartProps {
	/** Default `"outline"` for Previous, `"default"` for Next. */
	variant?: "default" | "outline" | "secondary" | "ghost";
}

/**
 * Back one step. Shown once mounted: without a script it could do nothing,
 * and every step is on screen anyway.
 */
export const StepperPrevious = component<StepperNavProps>((props) => {
	const stepper = inject(StepperContext);
	return html`<button
		type="button"
		data-slot="stepper-previous"
		?hidden="${() => !stepper.mounted()}"
		?disabled="${() => stepper.preceding() === undefined}"
		class="${() =>
			cn(
				buttonVariants({ variant: props.variant ?? "outline" }),
				read(props.class),
			)}"
		@click="${() => {
			const step = stepper.preceding();
			if (step !== undefined) stepper.go(step);
		}}"
	>${props.children === undefined ? "Back" : slot(props.children)}</button>`;
});

/**
 * On to the next step, if the current one is valid in a linear stepper.
 * Shown once mounted, as `StepperPrevious`.
 */
export const StepperNext = component<StepperNavProps>((props) => {
	const stepper = inject(StepperContext);
	return html`<button
		type="button"
		data-slot="stepper-next"
		?hidden="${() => !stepper.mounted()}"
		?disabled="${() => stepper.following() === undefined}"
		class="${() =>
			cn(
				buttonVariants({ variant: props.variant ?? "default" }),
				read(props.class),
			)}"
		@click="${() => {
			const step = stepper.following();
			if (step !== undefined) stepper.go(step);
		}}"
	>${props.children === undefined ? "Next" : slot(props.children)}</button>`;
});

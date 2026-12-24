/**
 * Rating — give a score out of a few stars, or show one.
 *
 *   Rating({ name: "score", defaultValue: 3 })
 *   Rating({ name: "score", allowHalf: true, clearable: true })
 *   Rating({ value: 4.5, readOnly: true })
 *
 * One real `<input type="radio">` per value, sharing a `name`, as RadioGroup:
 * the browser makes them one group, the arrow keys move between them, and the
 * score posts with a plain HTML form before any script has run. Each radio is
 * transparent and lies over its star (over half of it with `allowHalf`), so a
 * click on the star is a click on the radio, and each is named by `itemLabel`
 * ("3 stars out of 5") since a star says nothing to a screen reader.
 *
 * Read-only, the rating is no control at all: one `role="img"` named by
 * `valueLabel` ("Rating: 4.5 out of 5"), its stars hidden from the reader.
 *
 * Pointing at a star previews the score it would give; leaving the stars
 * shows the chosen one again. Clicking the chosen value again clears it only
 * when `clearable` — otherwise a stray second click would undo a choice.
 *
 * The radios' checked state is the DOM's, not a binding's. The server writes
 * the `checked` attribute for the starting value, and on mount the rating
 * adopts whatever radio is checked by then: a person who chose before the
 * script ran keeps their choice (a `.checked` binding would overwrite it at
 * hydration). From then on an effect keeps the radios on the value.
 */

import {
	byId,
	component,
	effect,
	html,
	onMount,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import { cn } from "../lib/cn.js";
import type { IconProps } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { accessor, type Reactive, read, readOr } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import { platform } from "../primitives/platform.js";

/** Lucide's star, inlined here: the shared icon set has none. */
function StarIcon(props: IconProps = {}): TemplateResult {
	return html`<svg
		xmlns="http://www.w3.org/2000/svg"
		width="24"
		height="24"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
		class="${props.class}"
		data-slot="${props.slot}"
		aria-hidden="true"
	><path
			d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"
		/></svg>`;
}

/** How much of one star a value covers. */
export type RatingFill = "full" | "half" | "empty";

const ITEM_SIZES = {
	sm: "size-4",
	default: "size-5",
	lg: "size-6",
} as const;

/** The default name of one radio: "3 stars out of 5". */
function starsOutOf(value: number, max: number): string {
	return `${value} ${value === 1 ? "star" : "stars"} out of ${max}`;
}

/** The default name of a read-only rating: "Rating: 4.5 out of 5". */
function ratedOutOf(value: number, max: number): string {
	return `Rating: ${value} out of ${max}`;
}

/**
 * How much of the star at `position` (1-based) a value fills.
 *
 * A value is rounded to the nearest half first, so a read-only 4.2 shows four
 * stars and a read-only 4.3 four and a half.
 */
export function ratingFill(value: number, position: number): RatingFill {
	const rounded = Math.round(value * 2) / 2;
	if (rounded >= position) return "full";
	if (rounded >= position - 0.5) return "half";
	return "empty";
}

const FILL_WIDTH: Record<RatingFill, string> = {
	full: "w-full",
	half: "w-1/2",
	empty: "w-0",
};

export interface RatingProps {
	/** What the score posts under. Leave it out for a rating no form reads. */
	name?: string;
	/** Put on the group; a `Field`'s `ids.control`. */
	id?: string;
	/** The score, controlled. `0` is no score. */
	value?: Reactive<number | undefined>;
	/** The score an uncontrolled rating starts at. Default `0`, none. */
	defaultValue?: number;
	/** How many stars. Default `5`. Read once, at setup. */
	max?: number;
	/** Scores by half a star: each star is two radios. Default `false`. */
	allowHalf?: boolean;
	/** Choosing the chosen value again clears the score. Default `false`. */
	clearable?: boolean;
	/** Shows the score as an image, with no controls. Read once, at setup. */
	readOnly?: boolean;
	disabled?: Reactive<boolean>;
	/** Puts `required` on the radios, so a native form refuses no score. */
	required?: boolean;
	/** Marks the group as failing validation, through `aria-invalid`. */
	invalid?: Reactive<boolean>;
	/**
	 * The glyph, drawn twice per star: an outline, and over it a filled copy
	 * cut to the score. Any nebula icon fits. Default a star.
	 */
	icon?: (props: IconProps) => TemplateResult;
	/** Default `"default"`. */
	size?: keyof typeof ITEM_SIZES;
	/** The group's accessible name, when nothing on the page labels it. */
	label?: Reactive<string | undefined>;
	/** The id of what labels the group; a `Field`'s `ids.label`. */
	labelledBy?: string;
	/** A `Field`'s `ids.describedBy`. */
	describedBy?: string;
	/**
	 * The name of the radio for one value. Default `"3 stars out of 5"`,
	 * `"1 star out of 5"`.
	 */
	itemLabel?: (value: number, max: number) => string;
	/** A read-only rating's name. Default `"Rating: 4.5 out of 5"`. */
	valueLabel?: (value: number, max: number) => string;
	/** A value was chosen, or cleared (`0`). */
	onValueChange?: (value: number) => void;
	class?: Reactive<string>;
}

export const Rating = component<RatingProps>((props) => {
	const max = Math.max(1, Math.floor(props.max ?? 5));
	const step = props.allowHalf === true ? 0.5 : 1;
	const icon = props.icon ?? StarIcon;
	const sizeClass = ITEM_SIZES[props.size ?? "default"];
	const rootId = props.id ?? uid("rating");
	const state = controllable<number>({
		value: props.value,
		initial: props.defaultValue ?? 0,
	});
	const current = (): number => state.current();
	const disabled = accessor(props.disabled, false);
	/** The value under the pointer, previewed until it leaves. */
	const hovered = signal<number | undefined>(undefined);
	const shown = (): number => hovered() ?? current();
	const positions = Array.from({ length: max }, (_, index) => index + 1);

	/** A star: the outline, and the filled copy cut to the shown value. */
	const star = (
		fill: () => RatingFill,
		inputs: TemplateResult | null,
	): TemplateResult => html`<span
			data-slot="rating-item"
			data-state="${fill}"
			class="${cn(
				"relative inline-flex shrink-0 rounded-sm has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
				sizeClass,
			)}"
		>${icon({ class: cn("text-muted-foreground/40", sizeClass) })}<span
				data-slot="rating-fill"
				aria-hidden="true"
				class="${() =>
					cn(
						"pointer-events-none absolute inset-y-0 start-0 overflow-hidden text-amber-500",
						FILL_WIDTH[fill()],
					)}"
			>${icon({ class: cn("max-w-none fill-current", sizeClass) })}</span>${inputs}</span>`;

	if (props.readOnly === true) {
		const valueLabel = props.valueLabel ?? ratedOutOf;
		return html`<span
			data-slot="rating"
			data-readonly=""
			id="${rootId}"
			role="img"
			aria-label="${() => valueLabel(current(), max)}"
			aria-describedby="${props.describedBy}"
			class="${() => cn("inline-flex items-center gap-1", read(props.class))}"
		>${positions.map((position) =>
			star(() => ratingFill(current(), position), null),
		)}${
			props.name === undefined
				? null
				: html`<input type="hidden" name="${props.name}" value="${() => String(current())}" />`
		}</span>`;
	}

	const name = props.name ?? uid("rating-name");
	const itemLabel = props.itemLabel ?? starsOutOf;
	const initial = untrack(() => current());
	let radios: HTMLInputElement[] = [];

	/** Check the radio of the current value, and only it. */
	function sync(): void {
		const value = current();
		for (const radio of radios) radio.checked = Number(radio.value) === value;
	}

	function choose(next: number): void {
		hovered(undefined);
		state.set(next);
		props.onValueChange?.(next);
		// A controlled value the caller left put: the radios go back to it.
		untrack(() => sync());
	}

	const drawn = platform().layers !== null;
	/** Without a DOM, `change` comes before the `click` that made it. */
	let changed = false;

	onMount(() => {
		if (drawn) return;
		const root = byId(rootId);
		radios =
			root === null
				? []
				: [...root.querySelectorAll("input")].filter(
						(input) => input.type === "radio",
					);
		// Chosen before the script ran: the DOM holds the person's choice.
		const checked = radios.find((radio) => radio.checked);
		const picked = checked === undefined ? 0 : Number(checked.value);
		if (picked !== untrack(() => current())) choose(picked);
		return effect(sync);
	});

	const radio = (value: number, half: "start" | "end" | "whole") => html`<input
		type="radio"
		data-slot="rating-radio"
		name="${name}"
		value="${String(value)}"
		aria-label="${itemLabel(value, max)}"
		?checked="${drawn ? () => current() === value : initial === value}"
		?required="${props.required === true}"
		?disabled="${disabled}"
		class="${cn(
			"absolute inset-y-0 z-10 m-0 cursor-pointer appearance-none opacity-0 outline-none disabled:cursor-not-allowed",
			half === "whole" ? "inset-x-0" : "w-1/2",
			half === "start" ? "start-0" : "",
			half === "end" ? "end-0" : "",
		)}"
		@pointerenter="${() => {
			if (!disabled()) hovered(value);
		}}"
		@click="${(event: Event) => {
			// Before `change`: the radio was already the chosen one.
			const chosen = changed;
			changed = false;
			if (props.clearable !== true || current() !== value || chosen) return;
			if (drawn) {
				choose(0);
				return;
			}
			const target = event.target;
			if (target instanceof HTMLInputElement) target.checked = false;
			choose(0);
		}}"
		@change="${() => {
			changed = drawn;
			choose(value);
		}}"
	/>`;

	return html`<div
		data-slot="rating"
		id="${rootId}"
		role="radiogroup"
		aria-label="${accessor(props.label, undefined)}"
		aria-labelledby="${props.labelledBy}"
		aria-describedby="${props.describedBy}"
		aria-required="${props.required === true ? "true" : undefined}"
		aria-invalid="${() => (readOr(props.invalid, false) ? "true" : undefined)}"
		aria-disabled="${() => (disabled() ? "true" : undefined)}"
		data-disabled="${() => (disabled() ? "" : undefined)}"
		data-hover="${() => (hovered() === undefined ? undefined : "")}"
		class="${() =>
			cn(
				"inline-flex w-fit items-center gap-1 rounded-md data-disabled:opacity-50 aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
				read(props.class),
			)}"
		@pointerleave="${() => hovered(undefined)}"
	>${positions.map((position) =>
		star(
			() => ratingFill(shown(), position),
			step === 0.5
				? html`${radio(position - 0.5, "start")}${radio(position, "end")}`
				: radio(position, "whole"),
		),
	)}</div>`;
});

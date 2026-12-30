/**
 * Slider — pick a number from a range.
 *
 * shadcn's parts — a root, a muted track, the primary range filling it up to
 * the value, a thumb — around a native `<input type="range">` that does the
 * work. Radix builds its own from a div and pointer maths because it supports
 * multiple thumbs; nebula does not, and for the single-thumb case the native
 * control already brings keyboard support (arrows, Page Up/Down, Home/End),
 * the correct ARIA role and value announcements, and touch behaviour that no
 * reimplementation gets right for free.
 *
 * The input lies over the track, transparent, so only its thumb shows. The
 * thumb can only be reached through the two vendor pseudo-elements; both are
 * written out, as literals — see `sliderClasses`.
 *
 * The range is an SVG `<rect>` moved by its `transform` ATTRIBUTE, as in
 * Progress: a `style` attribute is blocked by a Content-Security-Policy
 * without `'unsafe-inline'`, and a `.style` property is not in the server's
 * markup. The range starts at the track's start and ends at the value, while
 * the native thumb stays inside the track: Radix places both the same way.
 *
 * Controlled with `value`, or left to itself with `defaultValue`, as Radix's.
 * A controlled slider the caller does not update snaps back to its value.
 *
 * `orientation: "vertical"` stands the native input up with
 * `writing-mode: vertical-lr` and `direction: rtl`, so its minimum is at the
 * bottom, as Radix's vertical slider. The arrows keep their meaning: Up and
 * Right raise the value.
 *
 * Dragging is the native input's own, not aurora's `@pan`: a press jumps to the
 * point at once, where `@pan` waits for 10 px of travel, and `@pan` would not
 * bring the keyboard or the value announcements.
 *
 * A thumb moved before the page was hydrated is kept: the slider takes its
 * value on mount and reports it, as if it had just been moved. A controlled
 * slider follows its `value` unless the caller takes the reported one.
 */

import { component, html, onMount, ref } from "@c9up/aurora";
import { cn } from "../lib/cn.js";
import { accessor, type Reactive, read, readOr } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";

// Every thumb variant is written out, and the repetition is the point.
//
// Tailwind finds class names by SCANNING this file as text — it never runs it.
// A variant built at runtime, `[&::-webkit-slider-thumb]:${THUMB.split(...)}`,
// is never a literal here, so no rule is generated for it and the attribute
// ends up naming classes that do not exist. Nothing throws and the markup looks
// right; the thumb simply falls back to the browser's default.
//
// The two vendor pseudo-elements cannot be folded into one selector either: a
// browser drops an entire rule containing a pseudo-element it does not know.
const THUMB_CLASSES = cn(
	"[&::-webkit-slider-thumb]:block [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:shrink-0 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-ring [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:ring-ring/50 [&::-webkit-slider-thumb]:transition-[color,box-shadow]",
	"[&::-moz-range-thumb]:block [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:shrink-0 [&::-moz-range-thumb]:appearance-none [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-ring [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:ring-ring/50 [&::-moz-range-thumb]:transition-[color,box-shadow]",
	"hover:[&::-webkit-slider-thumb]:ring-3 focus-visible:[&::-webkit-slider-thumb]:ring-3 active:[&::-webkit-slider-thumb]:ring-3",
	"hover:[&::-moz-range-thumb]:ring-3 focus-visible:[&::-moz-range-thumb]:ring-3 active:[&::-moz-range-thumb]:ring-3",
);

/** The native input's classes: a transparent overlay that shows only its thumb. */
export const sliderClasses = cn(
	"absolute inset-x-0 top-1/2 m-0 h-3 w-full -translate-y-1/2 cursor-pointer appearance-none bg-transparent outline-none select-none disabled:pointer-events-none",
	THUMB_CLASSES,
);

/** The same overlay, stood up: the minimum at the bottom. */
const VERTICAL_INPUT_CLASSES = cn(
	"absolute inset-y-0 left-1/2 m-0 h-full w-3 -translate-x-1/2 cursor-pointer appearance-none bg-transparent outline-none select-none [direction:rtl] [writing-mode:vertical-lr] disabled:pointer-events-none",
	THUMB_CLASSES,
);

export interface SliderProps {
	id?: string;
	name?: string;
	/** Controlled: the slider shows this and only asks to change it. */
	value?: Reactive<number | undefined>;
	/** The value an uncontrolled slider starts at. Default `min`. */
	defaultValue?: number;
	min?: Reactive<number>;
	max?: Reactive<number>;
	step?: Reactive<number>;
	disabled?: Reactive<boolean>;
	label?: Reactive<string | undefined>;
	/**
	 * The value as words, for `aria-valuetext`: `(210) => "hue 210°"`. Left
	 * out, a screen reader reads the bare number.
	 */
	valueText?: (value: number) => string;
	/**
	 * A row, or a column filled from the bottom. Default `"horizontal"`, as
	 * Radix's. Written to `data-orientation`. Read once, at setup.
	 */
	orientation?: "horizontal" | "vertical";
	/** Merged last into the root's classes: size the slider here. */
	class?: Reactive<string>;
	/** Every movement of the thumb. */
	onValueChange?: (value: number, event: Event) => void;
	/** Once the thumb is let go, or a key has moved it: the input's `change`. */
	onValueCommit?: (value: number, event: Event) => void;
}

function inputValue(event: Event): number {
	const target = event.target;
	return target instanceof HTMLInputElement ? Number(target.value) : 0;
}

/**
 * Whether the input was moved away from what its markup says. The markup's
 * value is compared as the input would hold it, snapped to the step.
 */
function movedByUser(input: HTMLInputElement): boolean {
	const untouched = input.ownerDocument.createElement("input");
	untouched.type = "range";
	untouched.min = input.min;
	untouched.max = input.max;
	untouched.step = input.step;
	untouched.value = input.defaultValue;
	return input.value !== untouched.value;
}

export const Slider = component<SliderProps>((props) => {
	const min = accessor(props.min, 0);
	const max = accessor(props.max, 100);
	const disabled = accessor(props.disabled, false);
	const orientation = props.orientation ?? "horizontal";
	const vertical = orientation === "vertical";

	// Each change is reported with its own event, so the handler is called here
	// rather than handed to `controllable`.
	const state = controllable<number>({
		value: props.value,
		initial: props.defaultValue ?? readOr(props.min, 0),
	});

	/** The value kept inside the range, as the native input keeps its own. */
	const current = (): number =>
		Math.min(Math.max(state.current(), min()), max());

	const percent = (): number => {
		const span = max() - min();
		return span > 0 ? ((current() - min()) / span) * 100 : 0;
	};

	const input = ref<HTMLInputElement>();

	function accept(
		next: number,
		event: Event,
		target: EventTarget | null,
	): void {
		state.set(next);
		props.onValueChange?.(next, event);
		// A controlled value the caller left put: the thumb goes back to it.
		if (target instanceof HTMLInputElement) target.value = String(current());
	}

	function change(event: Event): void {
		accept(inputValue(event), event, event.target);
	}

	// What was moved before the script ran had its events with nobody to hear
	// them: they are reported now.
	onMount(() => {
		const element = input();
		if (element === null || !movedByUser(element)) return;
		const next = Number(element.value);
		const event = new Event("change");
		accept(next, event, element);
		props.onValueCommit?.(next, event);
	});

	return html`<span
		data-slot="slider"
		data-orientation="${orientation}"
		data-disabled="${() => (disabled() ? "" : undefined)}"
		aria-disabled="${() => (disabled() ? "true" : undefined)}"
		class="${() =>
			cn(
				"relative flex w-full touch-none items-center select-none data-disabled:opacity-50 data-vertical:h-full data-vertical:min-h-40 data-vertical:w-auto data-vertical:flex-col",
				// The thumb is the input's, out of the flow: this keeps its height,
				// or its width when vertical.
				vertical ? "data-vertical:w-3" : "h-3",
				read(props.class),
			)}"
	><span
			data-slot="slider-track"
			data-orientation="${orientation}"
			class="relative grow overflow-hidden rounded-full bg-muted data-horizontal:h-1 data-horizontal:w-full data-vertical:h-full data-vertical:w-1"
		><svg
				data-slot="slider-range"
				data-orientation="${orientation}"
				aria-hidden="true"
				focusable="false"
				viewBox="${vertical ? "0 0 1 100" : "0 0 100 1"}"
				preserveAspectRatio="none"
				class="absolute inset-0 block size-full fill-primary select-none"
			><rect
					width="${vertical ? "1" : "100"}"
					height="${vertical ? "100" : "1"}"
					transform="${() =>
						vertical
							? `translate(0 ${100 - percent()})`
							: `translate(${percent() - 100} 0)`}"
				/></svg></span><input
			ref=${input}
			type="range"
			data-slot="slider-thumb"
			id="${props.id}"
			name="${props.name}"
			min="${min}"
			max="${max}"
			step="${accessor(props.step, 1)}"
			value="${() => String(current())}"
			aria-label="${accessor(props.label, undefined)}"
			aria-valuetext="${() => props.valueText?.(current())}"
			aria-orientation="${vertical ? "vertical" : undefined}"
			?disabled="${disabled}"
			.value="${() => String(current())}"
			class="${vertical ? VERTICAL_INPUT_CLASSES : sliderClasses}"
			@input="${change}"
			@change="${(event: Event) => props.onValueCommit?.(inputValue(event), event)}"
		/></span>`;
});

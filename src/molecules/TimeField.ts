/**
 * TimeField — a time of day, typed one segment at a time.
 *
 * shadcn has no time field; React Aria's `TimeField` is the reference, and
 * the native `<input type=time>` is what it must behave like for a keyboard:
 *
 * - The segments are hours, minutes, (seconds) and (AM/PM), in the order and
 *   with the separators `Intl.DateTimeFormat` gives the locale: `14:05` in
 *   French, `2:05 PM` in American English, `오후 2:05` in Korean. `hourCycle`
 *   forces 12 or 24 hours whatever the locale says.
 * - Each segment is a `spinbutton`. Up and Down step it and wrap round, the
 *   minutes by `step`; typed digits fill it and move on as soon as no further
 *   digit could follow ("3" in the hours of a 24-hour clock is 03); Backspace
 *   empties it, and in an empty segment goes back to the previous one.
 * - The value is `HH:mm` or `HH:mm:ss`, on a 24-hour clock whatever the
 *   display, and `""` while a segment is empty. A hidden input carries it.
 *
 * Each segment is a real `<input>` with the `spinbutton` role rather than a
 * focusable `<span>`: an input is what opens the numeric keypad on a phone,
 * and what a `<label for>` can point at — the field's `id` goes on the first
 * segment, so clicking a `FieldLabel` focuses it.
 *
 * BEFORE THE SCRIPT — the server renders a native `<input type=time>` with
 * the same `id`, `name`, `min`, `max` and `step`, so a form posts a time
 * before the page is hydrated. Once mounted, the segments take its place and
 * keep what was typed into it.
 */

import {
	component,
	effect,
	html,
	onMount,
	onUnmount,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import { inputClasses } from "../atoms/Input.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { accessor, type Reactive, read, readOr } from "../lib/props.js";
import { platform } from "../primitives/platform.js";

/** The words the field says itself: each segment's name, and an empty one. */
export interface TimeFieldLabels {
	/** Default `"Hour"`. */
	hour: string;
	/** Default `"Minute"`. */
	minute: string;
	/** Default `"Second"`. */
	second: string;
	/** The AM/PM segment. Default `"AM/PM"`. */
	dayPeriod: string;
	/** What a reader hears for a segment with nothing in it. Default `"Empty"`. */
	empty: string;
}

const DEFAULT_LABELS: TimeFieldLabels = {
	hour: "Hour",
	minute: "Minute",
	second: "Second",
	dayPeriod: "AM/PM",
	empty: "Empty",
};

export interface TimeFieldProps {
	/**
	 * On the first segment, and on the native input before the script: what a
	 * `<label for>` points at. Inside a `Field`, pass `ids.control`.
	 */
	id?: string;
	/** The hidden input's `name`. Its value is `HH:mm[:ss]`, or empty. */
	name?: string;
	/** The time, controlled: `HH:mm` or `HH:mm:ss`, `""` for none. */
	value?: Reactive<string | undefined>;
	/** The time at first render, when the field holds it. */
	defaultValue?: string;
	/** `"second"` adds a seconds segment. Default `"minute"`. */
	granularity?: "minute" | "second";
	/** Force a 12- or a 24-hour clock. Default: the locale's. */
	hourCycle?: 12 | 24;
	/** The order, separators and AM/PM words. Default: the browser's. */
	locale?: string;
	/** Earliest time, `HH:mm[:ss]`. A time before it marks the field invalid. */
	min?: string;
	/** Latest time, `HH:mm[:ss]`. A time after it marks the field invalid. */
	max?: string;
	/** Minutes the arrows move the minute segment by, from 1 to 59. Default `1`. */
	step?: number;
	disabled?: Reactive<boolean>;
	readonly?: Reactive<boolean>;
	required?: boolean;
	/** Sets `aria-invalid`, which the border and ring key off. */
	invalid?: Reactive<boolean>;
	/** Names the description and the error, for screen readers. */
	describedBy?: Reactive<string | undefined>;
	/** The group's accessible name, when no `<label for>` names the field. */
	label?: string;
	/** The id of the element naming the group. Found from a `<label for>` if left out. */
	labelledBy?: string;
	labels?: Partial<TimeFieldLabels>;
	class?: Reactive<string>;
	/** The time changed: `HH:mm[:ss]`, or `""` once a segment is emptied. */
	onValueChange?: (value: string) => void;
	/** Focus left the whole field — where a form marks it touched. */
	onBlur?: (event: FocusEvent) => void;
}

// ─── time helpers ────────────────────────────────────────────────────

/** A time of day on a 24-hour clock. */
export interface TimeOfDay {
	readonly hours: number;
	readonly minutes: number;
	readonly seconds: number;
}

/** `HH:mm` or `HH:mm:ss` (a fraction of a second is dropped), or `undefined`. */
export function parseTime(text: string): TimeOfDay | undefined {
	const match = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/.exec(text.trim());
	if (match === null) return undefined;
	const hours = Number(match[1]);
	const minutes = Number(match[2]);
	const seconds = Number(match[3] ?? "0");
	if (hours > 23 || minutes > 59 || seconds > 59) return undefined;
	return { hours, minutes, seconds };
}

const pad = (value: number): string => String(value).padStart(2, "0");

/** `HH:mm`, or `HH:mm:ss` when `withSeconds`. */
export function formatTime(time: TimeOfDay, withSeconds: boolean): string {
	const base = `${pad(time.hours)}:${pad(time.minutes)}`;
	return withSeconds ? `${base}:${pad(time.seconds)}` : base;
}

const secondsOf = (time: TimeOfDay): number =>
	time.hours * 3600 + time.minutes * 60 + time.seconds;

// ─── layout ──────────────────────────────────────────────────────────

type SegmentType = "hour" | "minute" | "second" | "dayPeriod";

type LayoutPart =
	| { readonly type: SegmentType }
	| { readonly type: "literal"; readonly text: string };

/** 14:05:06 UTC: an afternoon hour and minutes that cannot be mistaken. */
const SAMPLE = new Date(Date.UTC(2000, 0, 1, 14, 5, 6));

/** The locale's own clock: 12 hours for `en-US`, 24 for `fr-CH`. */
export function localeHourCycle(locale?: string): 12 | 24 {
	const cycle = new Intl.DateTimeFormat(locale, {
		hour: "numeric",
	}).resolvedOptions().hourCycle;
	return cycle === "h11" || cycle === "h12" ? 12 : 24;
}

function timeFormat(
	locale: string | undefined,
	cycle: 12 | 24,
	withSeconds: boolean,
): Intl.DateTimeFormat {
	const options: Intl.DateTimeFormatOptions = {
		hour: "numeric",
		minute: "2-digit",
		hourCycle: cycle === 12 ? "h12" : "h23",
		timeZone: "UTC",
	};
	if (withSeconds) options.second = "2-digit";
	return new Intl.DateTimeFormat(locale, options);
}

/** The segments in the locale's order, with its separators between them. */
function timeLayout(
	locale: string | undefined,
	cycle: 12 | 24,
	withSeconds: boolean,
): LayoutPart[] {
	const parts: LayoutPart[] = [];
	let pending = "";
	for (const part of timeFormat(locale, cycle, withSeconds).formatToParts(
		SAMPLE,
	)) {
		if (
			part.type === "hour" ||
			part.type === "minute" ||
			part.type === "second" ||
			part.type === "dayPeriod"
		) {
			// Text before the first segment or after the last is dropped: only
			// what separates two segments is drawn.
			if (pending !== "" && parts.length > 0)
				parts.push({ type: "literal", text: pending });
			pending = "";
			parts.push({ type: part.type });
		} else {
			pending += part.value;
		}
	}
	return parts;
}

/** The locale's words for the morning and the afternoon. */
function dayPeriodNames(locale: string | undefined): readonly [string, string] {
	const format = timeFormat(locale, 12, false);
	const name = (hours: number, fallback: string): string =>
		format
			.formatToParts(new Date(Date.UTC(2000, 0, 1, hours)))
			.find((part) => part.type === "dayPeriod")?.value ?? fallback;
	return [name(9, "AM"), name(21, "PM")];
}

// ─── segment state ───────────────────────────────────────────────────

/** What each segment holds, as displayed: hours 1–12 on a 12-hour clock. */
interface Segments {
	readonly hour?: number;
	readonly minute?: number;
	readonly second?: number;
	/** `0` for AM, `1` for PM. */
	readonly dayPeriod?: number;
}

function toSegments(time: TimeOfDay | undefined, cycle: 12 | 24): Segments {
	if (time === undefined) return {};
	if (cycle === 24)
		return { hour: time.hours, minute: time.minutes, second: time.seconds };
	return {
		hour: time.hours % 12 === 0 ? 12 : time.hours % 12,
		minute: time.minutes,
		second: time.seconds,
		dayPeriod: time.hours >= 12 ? 1 : 0,
	};
}

function toTime(
	segments: Segments,
	cycle: 12 | 24,
	withSeconds: boolean,
): TimeOfDay | undefined {
	const { hour, minute, dayPeriod } = segments;
	const second = withSeconds ? segments.second : 0;
	if (hour === undefined || minute === undefined || second === undefined)
		return undefined;
	if (cycle === 24) return { hours: hour, minutes: minute, seconds: second };
	if (dayPeriod === undefined) return undefined;
	return {
		hours: (hour % 12) + (dayPeriod === 1 ? 12 : 0),
		minutes: minute,
		seconds: second,
	};
}

const segmentClasses =
	"box-content h-6 rounded-sm bg-transparent px-0.5 text-center tabular-nums caret-transparent outline-none placeholder:text-muted-foreground focus:bg-accent focus:text-accent-foreground disabled:cursor-not-allowed";

const groupClasses =
	"flex h-8 w-full min-w-0 items-center rounded-lg border border-input bg-transparent px-2 py-1 text-base transition-colors outline-none focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-[disabled=true]:cursor-not-allowed data-[disabled=true]:bg-input/50 data-[disabled=true]:opacity-50 md:text-sm dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40";

export const TimeField = component<TimeFieldProps>((props) => {
	const id = props.id ?? uid("time-field");
	const groupId = `${id}-group`;
	const withSeconds = props.granularity === "second";
	const cycle = props.hourCycle ?? localeHourCycle(props.locale);
	const layout = timeLayout(props.locale, cycle, withSeconds);
	const segmentTypes = layout.flatMap((part) =>
		part.type === "literal" ? [] : [part.type],
	);
	const periods = dayPeriodNames(props.locale);
	const labels: TimeFieldLabels = { ...DEFAULT_LABELS, ...props.labels };
	const minuteStep =
		props.step !== undefined && props.step >= 1 && props.step < 60
			? Math.floor(props.step)
			: 1;
	const min = props.min === undefined ? undefined : parseTime(props.min);
	const max = props.max === undefined ? undefined : parseTime(props.max);

	const initialTime = parseTime(
		untrack(() => read(props.value)) ?? props.defaultValue ?? "",
	);
	const initialText =
		initialTime === undefined ? "" : formatTime(initialTime, withSeconds);

	/** False on the server and through hydration: the native input shows. */
	const mounted = signal(platform().layers !== null);
	const segments = signal<Segments>(toSegments(initialTime, cycle));
	const labelledBy = signal<string | undefined>(props.labelledBy);
	let emitted = initialText;

	const value = (): string => {
		const time = toTime(segments(), cycle, withSeconds);
		return time === undefined ? "" : formatTime(time, withSeconds);
	};

	const outOfRange = (): boolean => {
		const time = toTime(segments(), cycle, withSeconds);
		if (time === undefined) return false;
		const at = secondsOf(time);
		return (
			(min !== undefined && at < secondsOf(min)) ||
			(max !== undefined && at > secondsOf(max))
		);
	};
	const invalid = (): "true" | undefined =>
		readOr(props.invalid, false) || outOfRange() ? "true" : undefined;
	const disabled = accessor(props.disabled, false);
	const readonly = accessor(props.readonly, false);
	const describedBy = accessor(props.describedBy, undefined);

	function range(type: SegmentType): readonly [number, number] {
		if (type === "hour") return cycle === 12 ? [1, 12] : [0, 23];
		if (type === "dayPeriod") return [0, 1];
		return [0, 59];
	}

	function commit(next: Segments): void {
		segments(next);
		const current = untrack(() => value());
		if (current === emitted) return;
		emitted = current;
		props.onValueChange?.(current);
	}

	function write(type: SegmentType, next: number | undefined): void {
		commit({ ...untrack(() => segments()), [type]: next });
	}

	function segmentInputs(): HTMLInputElement[] {
		const group = document.getElementById(groupId);
		if (group === null) return [];
		const found: HTMLInputElement[] = [];
		for (const node of group.querySelectorAll("input[data-segment]")) {
			if (node instanceof HTMLInputElement) found.push(node);
		}
		return found;
	}

	/** The first one has the field's `id`: a label's `for` leads to it. */
	const segmentId = (index: number): string =>
		index === 0 ? id : `${id}-${segmentTypes[index]}`;

	/**
	 * Without a DOM, the segment asked to take the focus and that has not said
	 * so yet: a key typed meanwhile, still sent to the last one, is for it.
	 */
	let ahead: SegmentType | undefined;

	/** Focus the segment `offset` away from `type`, if there is one. */
	function focusSibling(type: SegmentType, offset: number): void {
		const index = segmentTypes.indexOf(type) + offset;
		if (platform().layers !== null) {
			const to = segmentTypes[index];
			if (to === undefined) return;
			ahead = to;
			platform().focus(segmentId(index));
			return;
		}
		segmentInputs()[index]?.focus();
	}

	// Digits typed into the focused segment so far: "1" may still become "12".
	let typed = "";

	function typeDigit(type: SegmentType, digit: number): void {
		const [low, high] = range(type);
		let text = `${typed}${digit}`;
		if (Number(text) > high) text = String(digit);
		const number = Number(text);
		typed = text;
		// A 12-hour clock has no hour 0, but "0" may still become "09".
		if (number >= low) write(type, number);
		if (text.length >= 2 || number * 10 > high) {
			typed = "";
			focusSibling(type, 1);
		}
	}

	function stepSegment(type: SegmentType, direction: 1 | -1): void {
		const [low, high] = range(type);
		const current = untrack(() => segments())[type];
		const step = type === "minute" ? minuteStep : 1;
		let next: number;
		if (current === undefined) {
			next = direction === 1 ? low : Math.floor(high / step) * step;
		} else if (direction === 1) {
			next = (Math.floor(current / step) + 1) * step;
			if (next > high) next = low;
		} else {
			next = (Math.ceil(current / step) - 1) * step;
			if (next < low) next = Math.floor(high / step) * step;
		}
		if (type === "hour" && cycle === 12 && next === 0) next = 12;
		write(type, next);
	}

	function erase(type: SegmentType): void {
		typed = "";
		if (untrack(() => segments())[type] === undefined) {
			focusSibling(type, -1);
			return;
		}
		write(type, undefined);
	}

	function choosePeriod(type: SegmentType, key: string): boolean {
		const lower = key.toLowerCase();
		const [am, pm] = periods;
		let period: number | undefined;
		if (lower === "a" || am.toLowerCase().startsWith(lower)) period = 0;
		else if (lower === "p" || pm.toLowerCase().startsWith(lower)) period = 1;
		if (period === undefined) return false;
		write(type, period);
		focusSibling(type, 1);
		return true;
	}

	function onKeyDown(on: SegmentType, event: KeyboardEvent): void {
		if (untrack(() => disabled())) return;
		const type = ahead ?? on;
		const key = event.key;
		if (key === "ArrowLeft" || key === "ArrowRight") {
			event.preventDefault();
			typed = "";
			focusSibling(type, key === "ArrowRight" ? 1 : -1);
			return;
		}
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		if (untrack(() => readonly())) {
			// Nothing to edit, but the text must not change either.
			if (key.length === 1 || key === "Backspace" || key === "Delete")
				event.preventDefault();
			return;
		}
		if (key === "ArrowUp" || key === "ArrowDown") {
			event.preventDefault();
			typed = "";
			stepSegment(type, key === "ArrowUp" ? 1 : -1);
			return;
		}
		if (key === "Home" || key === "End") {
			event.preventDefault();
			typed = "";
			const [low, high] = range(type);
			write(type, key === "Home" ? low : high);
			return;
		}
		if (key === "Backspace" || key === "Delete") {
			event.preventDefault();
			erase(type);
			return;
		}
		if (key.length !== 1) return;
		// Every other printable key is ours: a segment never holds free text.
		event.preventDefault();
		if (type === "dayPeriod") {
			choosePeriod(type, key);
			return;
		}
		if (/^\d$/.test(key)) typeDigit(type, Number(key));
	}

	/**
	 * A key no `keydown` reported — a phone's keyboard sends `Unidentified` —
	 * still lands here. The digits or letters are taken as if typed, and the
	 * segment is put back to what it holds.
	 */
	function onInput(type: SegmentType, event: Event): void {
		const target = event.target;
		if (!(target instanceof HTMLInputElement)) return;
		if (!untrack(() => disabled()) && !untrack(() => readonly())) {
			if (event instanceof InputEvent && event.inputType.startsWith("delete")) {
				erase(type);
			} else {
				const data = event instanceof InputEvent ? (event.data ?? "") : "";
				for (const character of data) {
					if (type === "dayPeriod") choosePeriod(type, character);
					else if (/^\d$/.test(character)) typeDigit(type, Number(character));
				}
			}
		}
		target.value = display(type);
	}

	/** A whole time pasted into any segment fills them all. */
	function onPaste(event: ClipboardEvent): void {
		event.preventDefault();
		if (untrack(() => disabled()) || untrack(() => readonly())) return;
		const time = parseTime(event.clipboardData?.getData("text") ?? "");
		if (time !== undefined) commit(toSegments(time, cycle));
	}

	function display(type: SegmentType): string {
		const current = segments()[type];
		if (current === undefined) return "";
		if (type === "dayPeriod") return periods[current] ?? "";
		return pad(current);
	}

	// A controlled value is written into the segments; a value equal to the
	// one last reported is the caller echoing it back, and leaves a half-typed
	// time alone.
	let stop: (() => void) | undefined;
	let unlisten: (() => void) | undefined;

	/** Write a controlled value into the segments, each time it changes. */
	function follow(): void {
		const controlled = props.value;
		if (controlled === undefined) return;
		stop = effect(() => {
			const next = read(controlled);
			if (next === undefined || next === emitted) return;
			const time = parseTime(next);
			emitted = time === undefined ? "" : formatTime(time, withSeconds);
			segments(toSegments(time, cycle));
		});
	}

	onMount(() => {
		if (platform().layers !== null) {
			follow();
			return;
		}
		// What was typed into the native input before the script ran.
		const native = document.getElementById(id);
		const hadFocus = native !== null && native === document.activeElement;
		if (
			native instanceof HTMLInputElement &&
			native.value !== native.defaultValue
		) {
			commit(toSegments(parseTime(native.value), cycle));
		}

		// A `<label for>` names the group and, clicked, focuses the first segment
		// (it does that alone for an input, but says nothing of the group).
		if (props.labelledBy === undefined) {
			const label = document.querySelector(`label[for="${CSS.escape(id)}"]`);
			if (label !== null && label.id !== "") labelledBy(label.id);
		}

		mounted(true);
		if (hadFocus) segmentInputs()[0]?.focus();

		follow();

		const group = (): HTMLElement | null => document.getElementById(groupId);
		const onFocusOut = (event: FocusEvent): void => {
			const next = event.relatedTarget;
			if (next instanceof Node && group()?.contains(next) === true) return;
			typed = "";
			props.onBlur?.(event);
		};
		const root = group();
		root?.addEventListener("focusout", onFocusOut);
		unlisten = () => root?.removeEventListener("focusout", onFocusOut);
	});
	onUnmount(() => {
		stop?.();
		unlisten?.();
		clearTimeout(leaving);
	});

	/**
	 * A segment where there is no DOM: a box with the keyboard rather than a
	 * field, whose letters would show before anything could refuse them.
	 */
	function drawnSegment(type: SegmentType, index: number): TemplateResult {
		const [low, high] = range(type);
		return html`<div
			id="${segmentId(index)}"
			role="spinbutton"
			data-slot="time-field-segment"
			data-segment="${type}"
			tabindex="${() => (disabled() ? undefined : "0")}"
			aria-label="${labels[type]}"
			aria-valuemin="${low}"
			aria-valuemax="${high}"
			aria-valuenow="${() => segments()[type]}"
			aria-valuetext="${() => display(type) || labels.empty}"
			aria-invalid="${invalid}"
			aria-describedby="${describedBy}"
			aria-required="${props.required === true ? "true" : undefined}"
			aria-readonly="${() => (readonly() ? "true" : undefined)}"
			aria-disabled="${() => (disabled() ? "true" : undefined)}"
			class="${() =>
				cn(
					"mx-1 flex h-6 min-w-6 cursor-default items-center justify-center rounded-sm px-0.5 outline-none focus:bg-accent focus:text-accent-foreground",
					display(type) === "" && "text-muted-foreground",
				)}"
			@focus="${() => {
				if (ahead !== type) typed = "";
				ahead = undefined;
			}}"
			@click="${() => {
				if (!disabled()) platform().focus(segmentId(index));
			}}"
			@keydown="${(event: KeyboardEvent) => onKeyDown(type, event)}"
		>${() => display(type) || "--"}</div>`;
	}

	/** Without a DOM: from one segment to another, the focus stays inside. */
	let leaving: ReturnType<typeof setTimeout> | undefined;
	const onLeave = (event: FocusEvent): void => {
		clearTimeout(leaving);
		leaving = setTimeout(() => {
			typed = "";
			props.onBlur?.(event);
		});
	};

	function segment(type: SegmentType, index: number): TemplateResult {
		if (platform().layers !== null) return drawnSegment(type, index);
		const [low, high] = range(type);
		const width =
			type === "dayPeriod"
				? Math.max(periods[0].length, periods[1].length, 2)
				: 2;
		return html`<input
			type="text"
			id="${segmentId(index)}"
			role="spinbutton"
			data-slot="time-field-segment"
			data-segment="${type}"
			inputmode="${type === "dayPeriod" ? "text" : "numeric"}"
			autocomplete="off"
			spellcheck="false"
			size="${width}"
			placeholder="--"
			aria-label="${labels[type]}"
			aria-valuemin="${low}"
			aria-valuemax="${high}"
			aria-valuenow="${() => segments()[type]}"
			aria-valuetext="${() => display(type) || labels.empty}"
			aria-invalid="${invalid}"
			aria-describedby="${describedBy}"
			aria-required="${props.required === true ? "true" : undefined}"
			aria-readonly="${() => (readonly() ? "true" : undefined)}"
			?disabled="${disabled}"
			.value="${() => display(type)}"
			class="${cn(segmentClasses, type === "dayPeriod" ? "field-sizing-content min-w-[2ch]" : "w-[2ch]")}"
			@focus="${() => {
				typed = "";
			}}"
			@keydown="${(event: KeyboardEvent) => onKeyDown(type, event)}"
			@input="${(event: Event) => onInput(type, event)}"
			@paste="${onPaste}"
		/>`;
	}

	function scripted(): TemplateResult {
		let index = 0;
		return html`<div
			id="${groupId}"
			role="group"
			data-slot="time-field-group"
			aria-labelledby="${labelledBy}"
			aria-label="${props.label}"
			aria-invalid="${invalid}"
			data-disabled="${() => (disabled() ? "true" : undefined)}"
			class="${groupClasses}"
			@focusin="${platform().layers === null ? undefined : () => clearTimeout(leaving)}"
			@focusout="${platform().layers === null ? undefined : onLeave}"
			@mousedown="${(event: MouseEvent) => {
				// A press on the box, between segments: the first empty one, or the first.
				if (event.target !== event.currentTarget || untrack(() => disabled()))
					return;
				event.preventDefault();
				const inputs = segmentInputs();
				(inputs.find((input) => input.value === "") ?? inputs[0])?.focus();
			}}"
		>${layout.map((part) => {
			if (part.type === "literal")
				return html`<span aria-hidden="true" class="whitespace-pre text-muted-foreground">${part.text}</span>`;
			const built = segment(part.type, index);
			index += 1;
			return built;
		})}</div><input type="hidden" name="${props.name}" .value="${value}" />`;
	}

	function native(): TemplateResult {
		// The native step counts seconds: 60 hides the seconds, 1 shows them.
		const step =
			props.step !== undefined ? minuteStep * 60 : withSeconds ? 1 : undefined;
		return html`<input
			type="time"
			id="${id}"
			name="${props.name}"
			data-slot="time-field-input"
			value="${initialText}"
			min="${min === undefined ? undefined : formatTime(min, withSeconds)}"
			max="${max === undefined ? undefined : formatTime(max, withSeconds)}"
			step="${step}"
			aria-label="${props.label}"
			aria-labelledby="${props.labelledBy}"
			aria-invalid="${() => (readOr(props.invalid, false) ? "true" : undefined)}"
			aria-describedby="${describedBy}"
			?required="${props.required === true}"
			?disabled="${disabled}"
			?readonly="${readonly}"
			class="${inputClasses}"
			@blur="${props.onBlur}"
		/>`;
	}

	return html`<div
		data-slot="time-field"
		class="${() => cn("w-full", read(props.class))}"
	>${() => (mounted() ? untrack(() => scripted()) : untrack(() => native()))}</div>`;
});

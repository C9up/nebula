/**
 * DateTimePicker — a moment (an appointment, a deadline): a day on a
 * Calendar and a time in a TimeField, in one popover, in one time zone.
 *
 * The trigger and the popup are DatePicker's: a button showing the moment in
 * full through `Intl.DateTimeFormat`, a non-modal popover, focus back on the
 * trigger when it closes. Below the calendar sits a `TimeField`.
 *
 * Picking a day while the time is still empty moves focus to the hours, so
 * the two halves are filled in one go; picking a day once a time is set closes
 * the popup, like DatePicker. Typing a time never closes it.
 *
 * TIME ZONE — the day and the time are wall-clock values in `timeZone` (the
 * browser's by default), and the value is the instant they name, in ISO 8601
 * with that zone's offset on that day: `2026-03-29T10:00:00+02:00`. The
 * offset is worked out from the day chosen, not from today, so 10:00 stays
 * 10:00 across a daylight-saving switch. The two times a switch makes awkward
 * follow Temporal's `"compatible"` rule: a time skipped by the spring switch
 * (02:30 in Zurich on 29 March 2026) moves forward by the gap (03:30), and a
 * time the autumn switch repeats takes the earlier of the two (summer time).
 *
 * BEFORE THE SCRIPT — the server renders a native
 * `<input type=datetime-local>` with the same `id` and `name`. What it posts
 * is a wall-clock time with no offset (`2026-03-29T10:00`), which a server
 * reads in the zone it rendered the field for; once mounted, the picker takes
 * its place and keeps what was typed into it.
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
import { buttonVariants } from "../atoms/Button.js";
import { inputClasses } from "../atoms/Input.js";
import { cn } from "../lib/cn.js";
import { ChevronDownIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { accessor, type Reactive, read, readOr } from "../lib/props.js";
import {
	formatTime,
	parseTime,
	TimeField,
	type TimeFieldLabels,
} from "../molecules/TimeField.js";
import { floatingSurface } from "../primitives/floatingSurface.js";
import { focusSilently } from "../primitives/focusable.js";
import { layerState, layerSurface } from "../primitives/layerSurface.js";
import { platform } from "../primitives/platform.js";
import { Calendar, type CalendarProps } from "./Calendar.js";
import {
	type DatePickerLabels,
	datePickerSurface,
	toISODate,
} from "./DatePicker.js";

/** The calendar's and the time field's words, and the popup's. */
export interface DateTimePickerLabels
	extends DatePickerLabels,
		TimeFieldLabels {
	/** The time field's name in the popup. Default `"Time"`. */
	time: string;
}

export interface DateTimePickerProps {
	/** On the trigger, and on the native input before the script. */
	id?: string;
	/** The hidden input's `name`. Its value is ISO 8601 with an offset, or empty. */
	name?: string;
	/**
	 * The moment, controlled: a string `Date` parses, `""` for none. It is
	 * shown in `timeZone`, whatever offset it was written with.
	 */
	value?: Reactive<string | undefined>;
	/** The moment at first render, when the picker holds it. */
	defaultValue?: string;
	/** The IANA zone the day and the time are read in. Default: the browser's. */
	timeZone?: string;
	locale?: string;
	/** `"second"` adds a seconds segment. Default `"minute"`. */
	granularity?: "minute" | "second";
	/** Force a 12- or a 24-hour clock. Default: the locale's. */
	hourCycle?: 12 | 24;
	/** Minutes the arrows move the minute segment by. Default `1`. */
	step?: number;
	/** Earliest moment. Days before it cannot be picked; a time before it marks the picker invalid. */
	min?: Date;
	/** Latest moment. Days after it cannot be picked; a time after it marks the picker invalid. */
	max?: Date;
	placeholder?: string;
	/** The calendar's title, like DatePicker's. */
	captionLayout?: CalendarProps["captionLayout"];
	disabled?: Reactive<boolean>;
	required?: boolean;
	invalid?: Reactive<boolean>;
	/** Names the description and the error, for screen readers. */
	describedBy?: Reactive<string | undefined>;
	/** The id of the element naming the trigger. Found from a `<label for>` if left out. */
	labelledBy?: string;
	labels?: Partial<DateTimePickerLabels>;
	class?: Reactive<string>;
	/** The moment changed: ISO 8601 with an offset, or `""` while a half is missing. */
	onValueChange?: (value: string) => void;
	/** The popup opened or closed — closing is where a form marks it touched. */
	onOpenChange?: (open: boolean) => void;
}

// ─── time zone helpers ───────────────────────────────────────────────

const DAY = 86_400_000;

/** A wall-clock reading: what a clock on the wall of that zone shows. */
interface WallClock {
	readonly year: number;
	readonly month: number;
	readonly day: number;
	readonly hours: number;
	readonly minutes: number;
	readonly seconds: number;
}

const zoneFormats = new Map<string, Intl.DateTimeFormat>();

function zoneFormat(timeZone: string): Intl.DateTimeFormat {
	let format = zoneFormats.get(timeZone);
	if (format === undefined) {
		format = new Intl.DateTimeFormat("en-US", {
			timeZone,
			hourCycle: "h23",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
		});
		zoneFormats.set(timeZone, format);
	}
	return format;
}

function wallClock(epoch: number, timeZone: string): WallClock {
	const values: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
	for (const part of zoneFormat(timeZone).formatToParts(epoch)) {
		if (part.type !== "literal") values[part.type] = Number(part.value);
	}
	return {
		year: values.year ?? 1970,
		month: values.month ?? 1,
		day: values.day ?? 1,
		// Some engines still write midnight as 24 on an h23 clock.
		hours: (values.hour ?? 0) % 24,
		minutes: values.minute ?? 0,
		seconds: values.second ?? 0,
	};
}

const asUTC = (clock: WallClock): number =>
	Date.UTC(
		clock.year,
		clock.month - 1,
		clock.day,
		clock.hours,
		clock.minutes,
		clock.seconds,
	);

/** The zone's offset from UTC at that instant, in milliseconds. */
function offsetAt(epoch: number, timeZone: string): number {
	const whole = epoch - (((epoch % 1000) + 1000) % 1000);
	return asUTC(wallClock(whole, timeZone)) - whole;
}

/** The browser's IANA zone. */
export function localTimeZone(): string {
	return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * The instant a wall-clock day (`YYYY-MM-DD`) and time (`HH:mm[:ss]`) name in
 * `timeZone`. A time a spring switch skips moves forward by the gap; a time an
 * autumn switch repeats takes the earlier instant — Temporal's `"compatible"`.
 */
export function zonedTimeToInstant(
	date: string,
	time: string,
	timeZone: string,
): Date | undefined {
	const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
	const clock = parseTime(time);
	if (day === null || clock === undefined) return undefined;
	const wall = Date.UTC(
		Number(day[1]),
		Number(day[2]) - 1,
		Number(day[3]),
		clock.hours,
		clock.minutes,
		clock.seconds,
	);
	// The offsets either side of that day: the same, or the two of a switch.
	const before = offsetAt(wall - DAY, timeZone);
	const after = offsetAt(wall + DAY, timeZone);
	const fits = [wall - before, wall - after].filter(
		(epoch) => epoch + offsetAt(epoch, timeZone) === wall,
	);
	if (fits.length > 0) return new Date(Math.min(...fits));
	// Skipped: read with the offset in force before the switch, which lands
	// the same distance past it.
	return new Date(wall - before);
}

const pad = (value: number, width = 2): string =>
	String(value).padStart(width, "0");

/** `2026-03-29T10:00:00+02:00`: the instant, written the way a clock in `timeZone` reads it. */
export function toISOWithOffset(instant: Date, timeZone: string): string {
	const epoch = instant.getTime();
	const clock = wallClock(epoch, timeZone);
	const minutes = Math.round(offsetAt(epoch, timeZone) / 60_000);
	const sign = minutes < 0 ? "-" : "+";
	const offset = `${sign}${pad(Math.floor(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}`;
	return `${pad(clock.year, 4)}-${pad(clock.month)}-${pad(clock.day)}T${pad(clock.hours)}:${pad(clock.minutes)}:${pad(clock.seconds)}${offset}`;
}

/** The day and the time an instant reads in `timeZone`. */
function wallParts(
	instant: Date,
	timeZone: string,
	withSeconds: boolean,
): { date: string; time: string } {
	const clock = wallClock(instant.getTime(), timeZone);
	return {
		date: `${pad(clock.year, 4)}-${pad(clock.month)}-${pad(clock.day)}`,
		time: formatTime(clock, withSeconds),
	};
}

/** A `YYYY-MM-DD` at local midnight, the form Calendar works in. */
function localDay(date: string): Date | undefined {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
	if (match === null) return undefined;
	return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function parseInstant(text: string): Date | undefined {
	if (text.trim() === "") return undefined;
	const epoch = Date.parse(text);
	return Number.isNaN(epoch) ? undefined : new Date(epoch);
}

export const DateTimePicker = component<DateTimePickerProps>((props) => {
	const triggerId = props.id ?? uid("date-time-picker-trigger");
	const valueId = `${triggerId}-value`;
	const contentId = uid("date-time-picker-content");
	const timeLabelId = `${contentId}-time`;
	const gridId = `${contentId}-grid`;
	/** Its first segment has it. */
	const clockId = `${contentId}-clock`;
	const timeZone = props.timeZone ?? localTimeZone();
	const withSeconds = props.granularity === "second";
	const labels = props.labels ?? {};

	const initial = parseInstant(
		untrack(() => read(props.value)) ?? props.defaultValue ?? "",
	);
	const start =
		initial === undefined
			? { date: "", time: "" }
			: wallParts(initial, timeZone, withSeconds);

	/** False on the server and through hydration: the native input shows. */
	const mounted = signal(platform().layers !== null);
	const open = signal(false);
	const day = signal(start.date);
	const time = signal(start.time);
	const labelledBy = signal<string | undefined>(
		props.labelledBy === undefined
			? undefined
			: `${props.labelledBy} ${valueId}`,
	);

	const instant = (): Date | undefined => {
		const date = day();
		const clock = time();
		if (date === "" || clock === "") return undefined;
		return zonedTimeToInstant(date, clock, timeZone);
	};
	const value = (): string => {
		const at = instant();
		return at === undefined ? "" : toISOWithOffset(at, timeZone);
	};
	let emitted = untrack(() => value());

	function report(): void {
		const current = untrack(() => value());
		if (current === emitted) return;
		emitted = current;
		props.onValueChange?.(current);
	}

	function setOpen(next: boolean): void {
		if (untrack(() => open()) === next) return;
		open(next);
		props.onOpenChange?.(next);
	}

	const outOfRange = (): boolean => {
		const at = instant();
		if (at === undefined) return false;
		return (
			(props.min !== undefined && at < props.min) ||
			(props.max !== undefined && at > props.max)
		);
	};
	const disabled = accessor(props.disabled, false);
	const describedBy = accessor(props.describedBy, undefined);

	/** A bound, the day it falls on in the zone, for the calendar. */
	const boundDay = (bound: Date | undefined): Date | undefined =>
		bound === undefined
			? undefined
			: localDay(wallParts(bound, timeZone, false).date);
	/** A bound, written the way `datetime-local` takes it, for the native input. */
	const boundLocal = (bound: Date | undefined): string | undefined => {
		if (bound === undefined) return undefined;
		const parts = wallParts(bound, timeZone, withSeconds);
		return `${parts.date}T${parts.time}`;
	};

	const hour12 =
		props.hourCycle === undefined ? undefined : props.hourCycle === 12;
	const dayFormat = new Intl.DateTimeFormat(props.locale, {
		dateStyle: "long",
	});
	const momentOptions: Intl.DateTimeFormatOptions = {
		timeZone,
		year: "numeric",
		month: "long",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	};
	if (withSeconds) momentOptions.second = "2-digit";
	if (hour12 !== undefined) momentOptions.hour12 = hour12;
	// A zone given on purpose is named: "10:00 CEST" is not the reader's 10:00.
	if (props.timeZone !== undefined) momentOptions.timeZoneName = "short";
	const momentFormat = new Intl.DateTimeFormat(props.locale, momentOptions);

	function label(): string {
		const at = instant();
		if (at !== undefined) return momentFormat.format(at);
		const picked = localDay(day());
		if (picked === undefined)
			return props.placeholder ?? "Pick a date and time";
		return `${dayFormat.format(picked)} --:--`;
	}

	function trigger(): HTMLElement | null {
		return document.getElementById(triggerId);
	}

	function chooseDay(date: Date): void {
		day(toISODate(date));
		report();
		if (untrack(() => time()) === "") {
			// The other half: straight to the hours.
			platform().focus(clockId);
			return;
		}
		setOpen(false);
		platform().focus(triggerId);
	}

	function chooseTime(next: string): void {
		time(next);
		report();
	}

	/** Escape, where no `dismissable` listens to the document. */
	function onKeyDown(event: KeyboardEvent): void {
		if (platform().layers === null || event.key !== "Escape") return;
		event.preventDefault();
		event.stopPropagation();
		setOpen(false);
	}
	const panel = () =>
		html`<div
				data-slot="date-time-picker-content"
				data-state="${layerState()}"
				id="${contentId}"
				role="dialog"
				aria-label="${labels.dialog ?? "Choose a date and time"}"
				@keydown="${onKeyDown}"
				class="${datePickerSurface}"
			>
				${Calendar({
					gridId,
					value: () => localDay(day()),
					defaultMonth: localDay(untrack(() => day())),
					min: boundDay(props.min),
					max: boundDay(props.max),
					locale: props.locale,
					captionLayout: props.captionLayout,
					labels,
					onValueChange: chooseDay,
				})}
				<div
					data-slot="date-time-picker-time"
					class="flex items-center gap-3 border-t px-3 py-2.5"
				>
					<span id="${timeLabelId}" class="text-sm font-medium">${labels.time ?? "Time"}</span>
					${TimeField({
						id: clockId,
						value: () => time(),
						granularity: props.granularity,
						hourCycle: props.hourCycle,
						locale: props.locale,
						step: props.step,
						labelledBy: timeLabelId,
						labels,
						class: "w-auto flex-1",
						onValueChange: chooseTime,
					})}
				</div>
			</div>`;

	const surface = {
		open: () => open(),
		onClose: () => setOpen(false),
		placement: "bottom-start",
		offset: 4,
		content: panel,
	} as const;
	const wired = layerSurface({
		...surface,
		anchor: () => triggerId,
		triggerId,
		panelId: contentId,
		onShown: () => platform().layers?.focusIn(gridId),
	});
	if (!wired)
		floatingSurface({
			...surface,
			anchor: trigger,
			autoFocus: true,
			outsideFocus: true,
			initialFocus: (content) => content.querySelector("[data-cursor]"),
		});

	let stop: (() => void) | undefined;
	/** Take in a controlled value, each time it changes. */
	function follow(): void {
		const controlled = props.value;
		if (controlled === undefined) return;
		stop = effect(() => {
			const next = read(controlled);
			if (next === undefined || next === emitted) return;
			const at = parseInstant(next);
			const parts =
				at === undefined
					? { date: "", time: "" }
					: wallParts(at, timeZone, withSeconds);
			day(parts.date);
			time(parts.time);
			emitted = untrack(() => value());
		});
	}
	onMount(() => {
		if (platform().layers !== null) {
			follow();
			return;
		}
		// What was typed into the native input before the script ran.
		const native = document.getElementById(triggerId);
		const hadFocus = native !== null && native === document.activeElement;
		if (
			native instanceof HTMLInputElement &&
			native.value !== native.defaultValue
		) {
			const [date = "", clock = ""] = native.value.split("T");
			const parsed = parseTime(clock);
			day(localDay(date) === undefined ? "" : date);
			time(parsed === undefined ? "" : formatTime(parsed, withSeconds));
			report();
		}

		// The label names the trigger, and the moment it shows is read after it.
		if (props.labelledBy === undefined) {
			const found = document.querySelector(
				`label[for="${CSS.escape(triggerId)}"]`,
			);
			if (found !== null && found.id !== "")
				labelledBy(`${found.id} ${valueId}`);
		}

		mounted(true);
		if (hadFocus) focusSilently(trigger());

		follow();
	});
	onUnmount(() => stop?.());

	function scripted(): TemplateResult {
		return html`<button
			type="button"
			id="${triggerId}"
			data-slot="date-time-picker-trigger"
			aria-haspopup="dialog"
			aria-expanded="${() => (open() ? "true" : "false")}"
			aria-controls="${() => (open() ? contentId : undefined)}"
			aria-labelledby="${labelledBy}"
			aria-describedby="${describedBy}"
			aria-invalid="${() => (readOr(props.invalid, false) || outOfRange() ? "true" : undefined)}"
			?disabled="${disabled}"
			data-empty="${() => (instant() === undefined && day() === "" ? "true" : "false")}"
			class="${buttonVariants({
				variant: "outline",
				class:
					"w-full justify-between text-left font-normal data-[empty=true]:text-muted-foreground",
			})}"
			@click="${() => setOpen(!untrack(() => open()))}"
		>
			<span id="${valueId}">${label}</span>
			${ChevronDownIcon()}
		</button><input type="hidden" name="${props.name}" .value="${value}" />`;
	}

	function native(): TemplateResult {
		const step =
			props.step !== undefined
				? Math.max(1, Math.floor(props.step)) * 60
				: withSeconds
					? 1
					: undefined;
		return html`<input
			type="datetime-local"
			id="${triggerId}"
			name="${props.name}"
			data-slot="date-time-picker-input"
			value="${start.date === "" || start.time === "" ? "" : `${start.date}T${start.time}`}"
			min="${boundLocal(props.min)}"
			max="${boundLocal(props.max)}"
			step="${step}"
			aria-labelledby="${props.labelledBy}"
			aria-invalid="${() => (readOr(props.invalid, false) ? "true" : undefined)}"
			aria-describedby="${describedBy}"
			?required="${props.required === true}"
			?disabled="${disabled}"
			class="${inputClasses}"
		/>`;
	}

	return html`<div
		data-slot="date-time-picker"
		class="${() => cn("inline-flex", read(props.class))}"
	>${() => (mounted() ? untrack(() => scripted()) : untrack(() => native()))}</div>`;
});

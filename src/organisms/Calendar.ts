/**
 * Calendar — a month grid for picking a date.
 *
 * shadcn wraps `react-day-picker`, which brings `date-fns` with it. nebula
 * uses `Date` and `Intl`, which cover everything this needs: month lengths and
 * leap years come from `Date`, and weekday and month names come from
 * `Intl.DateTimeFormat` in the user's locale for free — which is more than a
 * hardcoded English array would give.
 *
 * Dates are handled at local midnight throughout. A calendar cell means "this
 * day", not "this instant", and mixing the two is how a date picker ends up
 * off by one for users west of UTC: `new Date("2026-03-14")` parses as UTC
 * midnight, which is the 13th in New York.
 *
 * The keyboard model is the WAI-ARIA grid pattern, and it is what makes the
 * control usable at all without a pointer: arrows move a day, PageUp/PageDown
 * move a month, Home and End jump to the ends of the week. Only one cell is
 * ever tabbable — the focused day — so Tab leaves the grid instead of walking
 * through thirty-one buttons.
 */

import { component, html, memo, ref, signal } from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import { type Child, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import {
	ChevronDownIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
} from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";

/**
 * A span of days. `to` is absent while the second end is still being picked —
 * that half-open state is what the hover preview renders against, so it is
 * part of the type rather than something the component hides internally.
 */
export interface DateRange {
	readonly from: Date;
	readonly to?: Date;
}

/**
 * The words the calendar writes itself — react-day-picker's `labels`.
 *
 * Month and weekday names come from `Intl` in `locale`; these two do not, and
 * a screen reader would read them in English in the middle of a French page.
 */
export interface CalendarLabels {
	/** The previous-month arrow. Default `"Previous month"`. */
	previousMonth: string;
	/** The next-month arrow. Default `"Next month"`. */
	nextMonth: string;
	/** The month dropdown. Default `"Choose the Month"`. */
	monthDropdown: string;
	/** The year dropdown. Default `"Choose the Year"`. */
	yearDropdown: string;
	/** The week-number column's header, and each number's prefix. Default `"Week"`. */
	weekNumber?: string;
}

/**
 * A rule picking out days, as react-day-picker's `Matcher`: a boolean, one
 * `Date`, a list of them, a span (`{ from, to }`, ends included), the days
 * before or after a date (`{ before }`, `{ after }`), the days strictly
 * between two dates (`{ after, before }`), the days of the week
 * (`{ dayOfWeek }`, `0` Sunday) or a function.
 */
export type DateMatcher =
	| boolean
	| Date
	| readonly Date[]
	| { readonly from?: Date; readonly to?: Date }
	| { readonly before: Date; readonly after?: Date }
	| { readonly after: Date; readonly before?: Date }
	| { readonly dayOfWeek: number | readonly number[] }
	| ((date: Date) => boolean);

/** A day as the calendar draws it. */
export interface CalendarDay {
	/** Local midnight. */
	readonly date: Date;
	/** The first day of the month whose grid holds this cell. */
	readonly displayMonth: Date;
	/** The cell belongs to a neighbouring month. */
	readonly outside: boolean;
}

/**
 * What is true of a day right now, as react-day-picker's `modifiers`. Each
 * one is read live: read them inside a template accessor and they follow.
 */
export interface DayModifiers {
	readonly selected: boolean;
	readonly today: boolean;
	readonly outside: boolean;
	readonly disabled: boolean;
	readonly focused: boolean;
	readonly range_start: boolean;
	readonly range_middle: boolean;
	readonly range_end: boolean;
}

/**
 * What a day's button receives. Pass it on whole (`{ ...props, children }`)
 * to `CalendarDayButton` from a replacement `components.DayButton`.
 */
export interface CalendarDayButtonProps {
	day: CalendarDay;
	modifiers: DayModifiers;
	locale?: string;
	class?: Reactive<string>;
	/** The day's content. Defaults to the day of the month. */
	children?: Slot;
	/** The day's full date, its accessible name. */
	ariaLabel?: string;
	/** `0` on the one day in the tab order, `-1` elsewhere. */
	tabIndex?: Reactive<number>;
	disabled?: Reactive<boolean>;
	onClick?: () => void;
	onFocus?: () => void;
	onBlur?: () => void;
	onPointerEnter?: () => void;
}

/** Parts of the calendar a caller may replace, as react-day-picker's `components`. */
export interface CalendarComponents {
	DayButton?: (props: CalendarDayButtonProps) => Child;
}

export interface CalendarProps {
	/**
	 * `"range"` picks a span in two clicks. Default `"single"`.
	 *
	 * The two modes carry their value in separate props rather than one union.
	 * A union would make every read of `value` a narrowing exercise for the
	 * caller as much as for this file, and the two `onChange` shapes genuinely
	 * differ — a range handler that receives a bare `Date` has no way to say
	 * which end moved.
	 */
	mode?: "single" | "range" | "multiple";
	/** Selected day, in `"single"` mode. Local midnight. */
	value?: Reactive<Date | undefined>;
	defaultValue?: Date;
	/** Selected days, in `"multiple"` mode. Click order. */
	values?: Reactive<readonly Date[] | undefined>;
	defaultValues?: readonly Date[];
	/**
	 * Fewest and most days in `"multiple"` mode. react-day-picker calls these
	 * `min` and `max`; here those two are the first and last day of the
	 * calendar, as they are for DatePicker. At the most, the other days are
	 * disabled; at the fewest, a selected day cannot be removed.
	 */
	minSelected?: number;
	maxSelected?: number;
	/** Selected span, in `"range"` mode. */
	range?: Reactive<DateRange | undefined>;
	defaultRange?: DateRange;
	/** Month shown at first render. Defaults to the selection, then today. */
	defaultMonth?: Date;
	min?: Date;
	max?: Date;
	/**
	 * Rule out days — weekends, holidays, taken slots — by a matcher or a list
	 * of them. A plain `(date) => boolean` is still a matcher.
	 */
	disabled?: DateMatcher | readonly DateMatcher[];
	/** How many months sit side by side (stacked on a small screen). Default `1`. */
	numberOfMonths?: number;
	/** Draw the days of the neighbouring months in the grid's edges. Default `true`. */
	showOutsideDays?: boolean;
	/** A column of week numbers (ISO weeks, counted on each row's Thursday). Default `false`. */
	showWeekNumber?: boolean;
	/** Replace parts of the calendar, such as the day's button. */
	components?: CalendarComponents;
	/** `0` Sunday, `1` Monday. Defaults to the locale's own first day. */
	weekStartsOn?: number;
	/**
	 * The month's title: `"label"` (default), or dropdowns to jump to a month,
	 * a year, or both, as react-day-picker's `captionLayout`. Without `min`,
	 * the years run from a hundred years back; without `max`, to this year.
	 */
	captionLayout?: "label" | "dropdown" | "dropdown-months" | "dropdown-years";
	/** Always six weeks, so the height never changes. Default `false`. */
	fixedWeeks?: boolean;
	locale?: string;
	labels?: Partial<CalendarLabels>;
	class?: Reactive<string>;
	/** `"single"` mode. */
	onValueChange?: (date: Date) => void;
	/** `"multiple"` mode. The selection after each click. */
	onValuesChange?: (dates: Date[]) => void;
	/** `"range"` mode. Fires on both clicks — `to` is absent after the first. */
	onRangeChange?: (range: DateRange) => void;
}

// ─── date helpers ────────────────────────────────────────────────────

/** Local midnight of the given day — the canonical form for a calendar date. */
export function startOfDay(date: Date): Date {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function isSameDay(a: Date, b: Date): boolean {
	return (
		a.getFullYear() === b.getFullYear() &&
		a.getMonth() === b.getMonth() &&
		a.getDate() === b.getDate()
	);
}

export function addDays(date: Date, days: number): Date {
	// Day-of-month arithmetic through the Date constructor, which normalises
	// overflow — the 32nd of March becomes the 1st of April, leap years and
	// month lengths included. Adding milliseconds would not: a day is not
	// always 86 400 000 ms across a daylight-saving boundary.
	return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function addMonths(date: Date, months: number): Date {
	const target = new Date(date.getFullYear(), date.getMonth() + months, 1);
	// Clamp the day: 31 January plus one month is 28 February, not 3 March.
	const lastDay = new Date(
		target.getFullYear(),
		target.getMonth() + 1,
		0,
	).getDate();
	return new Date(
		target.getFullYear(),
		target.getMonth(),
		Math.min(date.getDate(), lastDay),
	);
}

/**
 * The weeks covering a month.
 *
 * Six weeks, 42 cells, when `fixedWeeks` holds (the default here): a grid that
 * never changes height. Otherwise only the weeks the month touches, four to
 * six, as react-day-picker draws them by default.
 */
export function monthGrid(
	month: Date,
	weekStartsOn: number,
	fixedWeeks = true,
): Date[] {
	const first = new Date(month.getFullYear(), month.getMonth(), 1);
	const lead = (first.getDay() - weekStartsOn + 7) % 7;
	const start = addDays(first, -lead);
	const length = new Date(
		month.getFullYear(),
		month.getMonth() + 1,
		0,
	).getDate();
	const cells = fixedWeeks ? 42 : Math.ceil((lead + length) / 7) * 7;
	return Array.from({ length: cells }, (_unused, index) =>
		addDays(start, index),
	);
}

/**
 * A weekday's name in two letters, as react-day-picker writes it (`cccccc`):
 * `Mo`, `lu`, `Mo`. Intl has no such width; its short name trimmed of its
 * period and cut to two letters gives the same in the locales we checked
 * (en `Mon`, fr `lun.`, de `Mo.`, es `lun`). The full name goes to the
 * header's accessible name.
 */
function twoLetters(short: string): string {
	return [...short.replace(/\.$/u, "")].slice(0, 2).join("");
}

/**
 * `Intl.Locale.getWeekInfo` — present at runtime in current engines, absent
 * from the TypeScript DOM lib. Declared here and reached through a guard, so
 * the call is checked rather than asserted.
 */
interface WithWeekInfo {
	getWeekInfo(): { firstDay: number };
}

function hasWeekInfo(value: object): value is WithWeekInfo {
	return "getWeekInfo" in value && typeof value.getWeekInfo === "function";
}

/** The locale's first day of the week, or Monday where it cannot be read. */
function localeWeekStart(locale: string | undefined): number {
	const resolved = new Intl.Locale(locale ?? navigator.language);
	if (!hasWeekInfo(resolved)) return 1;
	// `firstDay` is 1–7 with 7 for Sunday; the Date API uses 0–6 with 0 Sunday.
	return resolved.getWeekInfo().firstDay % 7;
}

// ─── matchers (pure) ─────────────────────────────────────────────────

function isDayOfWeek(
	matcher: object,
): matcher is { dayOfWeek: number | readonly number[] } {
	return "dayOfWeek" in matcher;
}

function isList<T>(value: object): value is readonly T[] {
	return Array.isArray(value);
}

/** Whether a matcher, or any of a list of them, picks out a day. */
export function matchesDate(
	date: Date,
	matcher: DateMatcher | readonly DateMatcher[] | undefined,
): boolean {
	if (matcher === undefined) return false;
	if (typeof matcher === "boolean") return matcher;
	if (typeof matcher === "function") return matcher(date) === true;
	if (matcher instanceof Date) return isSameDay(matcher, date);
	if (isList(matcher)) {
		// A list of matchers; a `Date` among them is a matcher too.
		return matcher.some((item) => matchesDate(date, item));
	}
	if (isDayOfWeek(matcher)) {
		const days =
			typeof matcher.dayOfWeek === "number"
				? [matcher.dayOfWeek]
				: matcher.dayOfWeek;
		return days.includes(date.getDay());
	}
	if ("from" in matcher || "to" in matcher) {
		const { from, to } = matcher;
		if (from !== undefined && to !== undefined) {
			// react-day-picker reads a reversed span as the same span.
			const [first, last] = from <= to ? [from, to] : [to, from];
			return date >= startOfDay(first) && date <= startOfDay(last);
		}
		if (from !== undefined) return isSameDay(from, date);
		if (to !== undefined) return isSameDay(to, date);
		return false;
	}
	const before = "before" in matcher ? matcher.before : undefined;
	const after = "after" in matcher ? matcher.after : undefined;
	if (before !== undefined && after !== undefined) {
		// Both: the days strictly between the two.
		return after < before
			? date > startOfDay(after) && date < startOfDay(before)
			: date < startOfDay(before) || date > startOfDay(after);
	}
	if (before !== undefined) return date < startOfDay(before);
	if (after !== undefined) return date > startOfDay(after);
	return false;
}

/**
 * The ISO week number of the week whose Thursday is `thursday`. Counting on
 * the Thursday is what makes a week belong to the year holding most of it.
 */
export function weekNumberOf(thursday: Date): number {
	const day = startOfDay(thursday);
	const jan1 = new Date(day.getFullYear(), 0, 1);
	const index = Math.round((day.getTime() - jan1.getTime()) / 86_400_000);
	return Math.floor(index / 7) + 1;
}

// ─── keyboard reach ──────────────────────────────────────────────────

/** Steps a key takes past disabled days before giving up, as react-day-picker's. */
const SEARCH_LIMIT = 365;
/** Months `PageUp` and `PageDown` look through for a day to land on. */
const PAGE_LIMIT = 12;

// ─── range logic (pure) ──────────────────────────────────────────────

/** Where a day sits within a span. `"single"` is a span of one day. */
export type RangePosition = "single" | "start" | "end" | "middle" | "none";

/**
 * Place a day relative to a span.
 *
 * `end` is passed in rather than read off the range because it may be the
 * *preview* end — wherever the pointer is, before the second click. Keeping
 * that decision at the call site is what lets this stay a pure function over
 * three dates, which is the part worth testing exhaustively.
 */
export function rangePosition(
	date: Date,
	range: DateRange | undefined,
	end: Date | undefined,
): RangePosition {
	if (range === undefined) return "none";
	if (end === undefined) {
		return isSameDay(date, range.from) ? "single" : "none";
	}

	// Ordered, because the preview end can sit before the fixed start while the
	// pointer sweeps backwards.
	const [lo, hi] = range.from <= end ? [range.from, end] : [end, range.from];
	// A one-day span is both ends at once, and squaring either side of it would
	// leave a lone cell with a flat edge against nothing.
	if (isSameDay(lo, hi)) return isSameDay(date, lo) ? "single" : "none";
	if (isSameDay(date, lo)) return "start";
	if (isSameDay(date, hi)) return "end";
	return date > lo && date < hi ? "middle" : "none";
}

/**
 * The span after clicking `date`.
 *
 * A click before the fixed start restarts the span rather than producing an
 * inverted one. Silently swapping the ends would be the other option, and it
 * is worse: the user who clicked the 3rd after the 10th almost always meant to
 * start again, not to select the week between them.
 */
export function nextRange(
	current: DateRange | undefined,
	date: Date,
): DateRange {
	if (
		current === undefined ||
		current.to !== undefined ||
		date < current.from
	) {
		return { from: date };
	}
	return { from: current.from, to: date };
}

// ─── component ───────────────────────────────────────────────────────

export const Calendar = component<CalendarProps>((props) => {
	/** The calendar's own element, to find the day under the cursor in it. */
	const root = ref<HTMLElement>();
	const labelId = uid("calendar-label");
	const locale = props.locale;
	const weekStartsOn = props.weekStartsOn ?? safeWeekStart(locale);

	const isRange = props.mode === "range";
	const isMultiple = props.mode === "multiple";
	const count = Math.max(1, Math.floor(props.numberOfMonths ?? 1));
	const today = startOfDay(new Date());
	const initial =
		props.defaultValue ??
		props.defaultValues?.[0] ??
		props.defaultRange?.from ??
		props.defaultMonth ??
		today;
	const month = signal(new Date(initial.getFullYear(), initial.getMonth(), 1));
	/** The day the keyboard is on. Only this cell is tabbable. */
	const cursor = signal(startOfDay(initial));

	// The day held by the calendar itself when `value` is absent or reads
	// `undefined`, as react-day-picker keeps its own `selected` without one.
	const selection = controllable<Date | undefined>({
		value: props.value,
		initial: props.defaultValue,
	});
	const selected = (): Date | undefined => selection.current();

	/** The days held in `"multiple"` mode, in click order. */
	const multiple = controllable<readonly Date[] | undefined>({
		value: props.values,
		initial: props.defaultValues,
	});
	const selectedList = (): readonly Date[] => multiple.current() ?? [];
	const isPicked = (date: Date): boolean =>
		selectedList().some((day) => isSameDay(day, date));
	/** At the most days: the others cannot be added. */
	const atMost = (): boolean =>
		props.maxSelected !== undefined &&
		selectedList().length >= props.maxSelected;

	/** The span being built, when the caller does not control it. */
	const draft = signal<DateRange | undefined>(props.defaultRange);
	/** The day under the pointer, for the preview half of an open range. */
	const hovered = signal<Date | undefined>(undefined);

	const activeRange = (): DateRange | undefined => read(props.range) ?? draft();

	/**
	 * The far end of the span as currently drawn.
	 *
	 * While only one end is fixed, that is wherever the pointer is — which is
	 * what makes the range visibly follow the cursor before the second click.
	 * Keyboard users get no preview, and that is fine: for them the span
	 * appears on Enter, and a preview tied to the roving cursor would announce
	 * a selection that has not happened.
	 */
	function rangeEnd(): Date | undefined {
		const current = activeRange();
		if (current === undefined) return undefined;
		return current.to ?? hovered();
	}

	type RangePosition = "single" | "start" | "end" | "middle" | "none";

	function rangePositionOf(date: Date): RangePosition {
		const current = activeRange();
		if (current === undefined) return "none";

		const end = rangeEnd();
		if (end === undefined) {
			return isSameDay(date, current.from) ? "single" : "none";
		}

		// Ordered, because the preview end can sit before the fixed start while
		// the pointer sweeps backwards.
		const [lo, hi] =
			current.from <= end ? [current.from, end] : [end, current.from];
		// A one-day span is both ends at once, and squaring either side of it
		// would leave a lone cell with a flat edge against nothing.
		if (isSameDay(lo, hi)) return isSameDay(date, lo) ? "single" : "none";
		if (isSameDay(date, lo)) return "start";
		if (isSameDay(date, hi)) return "end";
		return date > lo && date < hi ? "middle" : "none";
	}

	const monthLabel = new Intl.DateTimeFormat(locale, {
		month: "long",
		year: "numeric",
	});
	const weekdayLabel = new Intl.DateTimeFormat(locale, { weekday: "short" });
	const weekdayName = new Intl.DateTimeFormat(locale, { weekday: "long" });
	// shadcn's calendar formats the month dropdown short (`nov.`), the title long.
	const monthShort = new Intl.DateTimeFormat(locale, { month: "short" });
	const yearLabel = new Intl.DateTimeFormat(locale, { year: "numeric" });
	const fullDate = new Intl.DateTimeFormat(locale, { dateStyle: "full" });

	function isDisabled(date: Date): boolean {
		if (props.min !== undefined && date < startOfDay(props.min)) return true;
		if (props.max !== undefined && date > startOfDay(props.max)) return true;
		return matchesDate(date, props.disabled);
	}

	const monthIndex = (date: Date): number =>
		date.getFullYear() * 12 + date.getMonth();
	/** The first day of the month `offset` months after the first one shown. */
	const shown = (offset: number): Date => {
		const first = month();
		return new Date(first.getFullYear(), first.getMonth() + offset, 1);
	};

	/**
	 * Show the month containing `date`, if it is not already showing.
	 *
	 * The guard is load-bearing. `month` is a signal the whole grid is derived
	 * from, so writing a fresh `Date` for the month already on screen rebuilds
	 * all 42 cells — destroying the one the user just clicked, and with it the
	 * focus that was on it.
	 */
	function showMonthOf(date: Date): void {
		const first = monthIndex(month());
		const at = monthIndex(date);
		// Already on screen, in any of the months shown: leave it alone.
		if (at >= first && at < first + count) return;
		month(
			at < first
				? new Date(date.getFullYear(), date.getMonth(), 1)
				: new Date(date.getFullYear(), date.getMonth() - (count - 1), 1),
		);
	}

	function choose(date: Date): void {
		if (isDisabled(date)) return;
		cursor(date);
		showMonthOf(date);
		if (isRange) {
			chooseInRange(date);
			return;
		}
		if (isMultiple) {
			chooseInMultiple(date);
			return;
		}
		// NAMED DEVIATION — react-day-picker clears the selection when the
		// selected day is clicked again (unless `required`). Here the day stays:
		// `onValueChange` hands back a `Date`, DatePicker relies on that type,
		// and a cleared value would need `Date | undefined` across its callers.
		selection.set(date);
		props.onValueChange?.(date);
	}

	function chooseInMultiple(date: Date): void {
		const list = selectedList();
		const picked = list.some((day) => isSameDay(day, date));
		let next: Date[];
		if (picked) {
			if (props.minSelected !== undefined && list.length <= props.minSelected) {
				return;
			}
			next = list.filter((day) => !isSameDay(day, date));
		} else {
			if (atMost()) return;
			next = [...list, date];
		}
		multiple.set(next);
		props.onValuesChange?.(next);
	}

	function chooseInRange(date: Date): void {
		const next = nextRange(activeRange(), date);
		draft(next);
		// Drop the preview: it belonged to the span that just closed, and leaving
		// it would paint a band to wherever the pointer happens to rest.
		hovered(undefined);
		props.onRangeChange?.(next);
	}

	/** Whether a day's button is disabled, so that it cannot take the focus. */
	function isBlocked(date: Date): boolean {
		return isDisabled(date) || (isMultiple && atMost() && !isPicked(date));
	}

	/**
	 * The first day the focus can go to, `days` days at a time from `from`:
	 * a disabled button cannot take it, so the key passes over it, as
	 * react-day-picker does.
	 */
	function seek(from: Date, days: number): Date | undefined {
		let day = from;
		for (let step = 0; step < SEARCH_LIMIT; step++) {
			day = addDays(day, days);
			// Nothing lies further on past `min` or `max`.
			if (days < 0 && props.min !== undefined && day < startOfDay(props.min)) {
				return undefined;
			}
			if (days > 0 && props.max !== undefined && day > startOfDay(props.max)) {
				return undefined;
			}
			if (!isBlocked(day)) return day;
		}
		return undefined;
	}

	/**
	 * For `Home` and `End`: the reachable day nearest the end of the week that
	 * lies `distance` days from `from`, short of `from` itself.
	 */
	function seekInWeek(from: Date, distance: number): Date | undefined {
		for (let left = distance; left !== 0; left -= Math.sign(left)) {
			const day = addDays(from, left);
			if (!isBlocked(day)) return day;
		}
		return undefined;
	}

	/**
	 * A month on or back: the same day, or the nearest reachable one in that
	 * month. A month with none is passed over.
	 */
	function seekMonth(from: Date, direction: 1 | -1): Date | undefined {
		for (let months = 1; months <= PAGE_LIMIT; months++) {
			const target = addMonths(from, direction * months);
			for (let gap = 0; gap < 31; gap++) {
				for (const offset of [gap * direction, -gap * direction]) {
					const day = addDays(target, offset);
					if (day.getMonth() === target.getMonth() && !isBlocked(day)) {
						return day;
					}
				}
			}
		}
		return undefined;
	}

	function moveCursor(next: Date): void {
		cursor(next);
		// Follow the cursor out of the months shown, otherwise arrowing off the
		// end of the grid moves focus to a cell that is not on screen.
		showMonthOf(next);
		focusCursor();
	}

	function focusCursor(): void {
		// After the signal write, so the new cell exists and carries tabindex 0.
		queueMicrotask(() => {
			// Searched under our own element: the day's button may be the app's.
			root()
				?.querySelector<HTMLElement>("[data-cursor]")
				?.focus({ preventScroll: true });
		});
	}

	// The grid's keys share one dispatcher, written by hand: arrows, paging,
	// Home, End, Enter and Space all act on the same focused day.
	function onKeyDown(event: KeyboardEvent): void {
		// The day that holds focus: after the arrows or the dropdowns moved the
		// month, Tab lands on the month's first day while the cursor stays
		// behind, and Enter would pick a day that is not on screen.
		const from = focused() ?? cursor();
		const inWeek = (from.getDay() - weekStartsOn + 7) % 7;
		const moves: Record<string, () => Date | undefined> = {
			ArrowLeft: () => seek(from, -1),
			ArrowRight: () => seek(from, 1),
			ArrowUp: () => seek(from, -7),
			ArrowDown: () => seek(from, 7),
			PageUp: () => seekMonth(from, -1),
			PageDown: () => seekMonth(from, 1),
			Home: () => seekInWeek(from, -inWeek),
			End: () => seekInWeek(from, 6 - inWeek),
		};

		const move = moves[event.key];
		if (move !== undefined) {
			event.preventDefault();
			const next = move();
			if (next !== undefined) moveCursor(next);
			return;
		}
		if (event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			choose(from);
		}
	}

	// The headers are divs, where react-day-picker draws <th>s that browsers
	// centre by default; their `text-center` stands in for that.
	const weekdays = Array.from(
		{ length: 7 },
		(_unused, index) => new Date(2024, 0, 7 + ((weekStartsOn + index) % 7)),
	);

	/** The day whose button holds focus, for the cell's `data-focused` ring. */
	const focused = signal<Date | undefined>(undefined);

	const firstMonth = (date: Date | undefined): Date | undefined =>
		date === undefined
			? undefined
			: new Date(date.getFullYear(), date.getMonth(), 1);
	const layout = props.captionLayout ?? "label";
	const yearDropdown = layout === "dropdown" || layout === "dropdown-years";
	// The months the calendar can show, as react-day-picker's `getNavMonths`:
	// `min` and `max`, or, with a year dropdown, a hundred years back to the
	// end of this year.
	const navStart =
		firstMonth(props.min) ??
		(yearDropdown ? new Date(today.getFullYear() - 100, 0, 1) : undefined);
	const navEnd =
		firstMonth(props.max) ??
		(yearDropdown ? new Date(today.getFullYear(), 11, 1) : undefined);
	// The arrows stop at those months.
	const atStart = (): boolean => navStart !== undefined && month() <= navStart;
	const atEnd = (): boolean =>
		navEnd !== undefined && shown(count - 1) >= navEnd;

	/**
	 * The first month to show, kept so that every month shown lies between the
	 * first and the last month there is.
	 */
	function clampMonth(next: Date): Date {
		if (navEnd !== undefined) {
			const last = addMonths(navEnd, -(count - 1));
			if (next > last) next = last;
		}
		if (navStart !== undefined && next < navStart) return navStart;
		return next;
	}

	/**
	 * The day Tab lands on: the cursor while its month shows and it can take the
	 * focus, else the first day on screen that can. Paging with the arrows
	 * leaves the cursor behind, and a grid whose only tabbable day is off screen
	 * or disabled has none.
	 */
	const tabStop = memo((): Date => {
		const day = cursor();
		const first = monthIndex(month());
		const at = monthIndex(day);
		if (at >= first && at < first + count && !isBlocked(day)) return day;
		for (
			let next = month();
			monthIndex(next) < first + count;
			next = addDays(next, 1)
		) {
			if (!isBlocked(next)) return next;
		}
		return month();
	});

	/**
	 * A native `<select>` laid invisibly over its label, as react-day-picker's
	 * dropdowns are: the browser's own picker, keyboard and screen reader
	 * support, and a label drawn like the rest of the calendar.
	 *
	 * Built once: only its value and the options' `disabled` follow the month.
	 * A select rebuilt on every change took the focus with it, and a keyboard
	 * user who picked a year in a date picker's popup was left on the page
	 * body, one Tab away from closing the popup.
	 */
	function dropdown(
		label: string,
		options: readonly {
			value: number;
			text: string;
			disabled: () => boolean;
		}[],
		current: () => number,
		onPick: (value: number) => void,
	): Child {
		return html`<span
			data-slot="calendar-dropdown-root"
			class="relative rounded-(--cell-radius) border border-input has-focus:border-ring has-focus:ring-3 has-focus:ring-ring/50"
		><select
				aria-label="${label}"
				class="absolute inset-0 bg-popover opacity-0"
				.value="${() => String(current())}"
				@change="${(event: Event) => {
					const target = event.target;
					if (target instanceof HTMLSelectElement) onPick(Number(target.value));
				}}"
			>${options.map(
				(option) =>
					html`<option value="${String(option.value)}" ?disabled="${option.disabled}">${option.text}</option>`,
			)}</select><span
				aria-hidden="true"
				class="flex h-6 items-center gap-1 rounded-(--cell-radius) pr-1 pl-1.5 text-sm font-medium select-none [&>svg]:size-3.5 [&>svg]:text-muted-foreground"
			>${() => options.find((option) => option.value === current())?.text}${ChevronDownIcon({ class: "size-4" })}</span></span>`;
	}

	/** The first month to show so that month `offset` shows `target`. */
	const firstFor = (target: Date, offset: number): Date =>
		clampMonth(new Date(target.getFullYear(), target.getMonth() - offset, 1));

	function monthDropdown(offset: number): Child {
		const options = Array.from({ length: 12 }, (_unused, index) => ({
			value: index,
			text: monthShort.format(new Date(2024, index, 1)),
			disabled: (): boolean => {
				const first = new Date(shown(offset).getFullYear(), index, 1);
				return (
					(navStart !== undefined && first < navStart) ||
					(navEnd !== undefined && first > navEnd)
				);
			},
		}));
		return dropdown(
			props.labels?.monthDropdown ?? "Choose the Month",
			options,
			() => shown(offset).getMonth(),
			(index) =>
				month(
					firstFor(new Date(shown(offset).getFullYear(), index, 1), offset),
				),
		);
	}

	function yearsDropdown(offset: number): Child {
		const from = (navStart ?? shown(offset)).getFullYear();
		const to = (navEnd ?? shown(offset)).getFullYear();
		const options = Array.from({ length: to - from + 1 }, (_unused, index) => ({
			value: from + index,
			text: yearLabel.format(new Date(from + index, 0, 1)),
			disabled: () => false,
		}));
		return dropdown(
			props.labels?.yearDropdown ?? "Choose the Year",
			options,
			() => shown(offset).getFullYear(),
			(year) =>
				month(firstFor(new Date(year, shown(offset).getMonth(), 1), offset)),
		);
	}

	/** The title of the month `offset` places after the first: a label, or dropdowns. */
	function caption(offset: number): Child {
		const title = html`<span
			id="${labelId}-${offset}"
			aria-live="polite"
			class="${layout === "label" ? "font-medium select-none text-sm" : "sr-only"}"
		>${() => monthLabel.format(shown(offset))}</span>`;
		if (layout === "label") return title;
		return html`${title}<div
			data-slot="calendar-dropdowns"
			class="flex h-(--cell-size) w-full items-center justify-center gap-1.5 text-sm font-medium"
		>${
			layout === "dropdown-years"
				? html`<span>${() => monthShort.format(shown(offset))}</span>`
				: monthDropdown(offset)
		}${
			layout === "dropdown-months"
				? html`<span>${() => yearLabel.format(shown(offset))}</span>`
				: yearsDropdown(offset)
		}</div>`;
	}

	const navButton = (): string =>
		cn(
			buttonVariants({ variant: "ghost" }),
			"size-(--cell-size) p-0 select-none aria-disabled:opacity-50",
		);

	const weekWord = props.labels?.weekNumber ?? "Week";
	const showWeeks = props.showWeekNumber === true;
	const showOutside = props.showOutsideDays !== false;
	// The Thursday of a row, which gives the row its ISO week.
	const thursdayAt = (4 - weekStartsOn + 7) % 7;

	function renderMonth(offset: number): Child {
		return html`<div data-slot="calendar-month" class="flex w-full flex-col gap-4">
			<div class="flex h-(--cell-size) w-full items-center justify-center px-(--cell-size)">${caption(offset)}</div>
			<div
				role="grid"
				aria-labelledby="${labelId}-${offset}"
				class="w-full border-collapse"
				@keydown="${onKeyDown}"
			>
				<div role="row" class="flex">
					${
						showWeeks
							? html`<div
								role="columnheader"
								aria-label="${weekWord}"
								class="w-(--cell-size) shrink-0"
							></div>`
							: null
					}
					${weekdays.map(
						(day) => html`<div
							role="columnheader"
							aria-label="${weekdayName.format(day)}"
							class="flex-1 rounded-(--cell-radius) text-center text-[0.8rem] font-normal text-muted-foreground select-none"
						>${twoLetters(weekdayLabel.format(day))}</div>`,
					)}
				</div>
				${() =>
					weeksOf(
						monthGrid(shown(offset), weekStartsOn, props.fixedWeeks === true),
					).map((days) => renderWeek(days, offset))}
			</div>
		</div>`;
	}

	return html`<div
		ref=${root}
		data-slot="calendar"
		class="${() =>
			cn(
				"group/calendar bg-background p-2 [--cell-radius:var(--radius-md)] [--cell-size:--spacing(7)] in-data-[slot=card-content]:bg-transparent in-data-[slot=popover-content]:bg-transparent",
				"w-fit",
				read(props.class),
			)}"
	>
		<div class="relative flex flex-col gap-4 md:flex-row">
			<div class="absolute inset-x-0 top-0 flex w-full items-center justify-between gap-1">
				<button
					type="button"
					aria-label="${props.labels?.previousMonth ?? "Previous month"}"
					aria-disabled="${() => (atStart() ? "true" : undefined)}"
					class="${navButton()}"
					@click="${() => {
						if (!atStart()) month(addMonths(month(), -1));
					}}"
				>${ChevronLeftIcon({ class: "rtl:rotate-180 size-4" })}</button>
				<button
					type="button"
					aria-label="${props.labels?.nextMonth ?? "Next month"}"
					aria-disabled="${() => (atEnd() ? "true" : undefined)}"
					class="${navButton()}"
					@click="${() => {
						if (!atEnd()) month(addMonths(month(), 1));
					}}"
				>${ChevronRightIcon({ class: "rtl:rotate-180 size-4" })}</button>
			</div>
			${Array.from({ length: count }, (_unused, offset) => renderMonth(offset))}
		</div>
	</div>`;

	function renderWeek(days: Date[], offset: number): Child {
		const thursday = days[thursdayAt];
		const week = thursday === undefined ? undefined : weekNumberOf(thursday);
		return html`<div role="row" class="mt-2 flex w-full">${
			showWeeks
				? html`<div
					role="rowheader"
					aria-label="${weekWord} ${week}"
					class="flex w-(--cell-size) shrink-0 items-center justify-center text-[0.8rem] text-muted-foreground select-none"
				>${week}</div>`
				: null
		}${days.map((date) => renderDay(date, offset))}</div>`;
	}

	/**
	 * One day: a grid cell holding a button, as react-day-picker draws it.
	 *
	 * The cell carries the selection state (`aria-selected`, `data-selected`)
	 * and the range band; the button carries focus and the filled look. The
	 * band lives on the cell so it runs under the gap between two buttons.
	 */
	function renderDay(date: Date, offset: number): Child {
		const displayMonth = shown(offset);
		const outside = date.getMonth() !== displayMonth.getMonth();
		// An outside day that the neighbouring month on screen already shows, or
		// that the caller turned off, leaves an empty cell: the same date twice
		// would be two buttons for one day.
		const repeated =
			outside &&
			((date < displayMonth && offset > 0) ||
				(date > displayMonth && offset < count - 1));
		if (outside && (!showOutside || repeated)) {
			return html`<div role="gridcell" aria-hidden="true" class="aspect-square w-full"></div>`;
		}
		const isToday = isSameDay(date, today);
		// Memos, so that a day's bindings follow its own answers: every day reads
		// the same selection, cursor and focus, and few days change with them.
		const position: () => RangePosition = isRange
			? memo(() => rangePositionOf(date))
			: () => "none";
		const chosen = memo((): boolean => {
			if (isRange) return position() !== "none";
			if (isMultiple) return isPicked(date);
			const current = selected();
			return current !== undefined && isSameDay(current, date);
		});
		const onCursor = memo((): boolean => isSameDay(tabStop(), date));
		const hasFocus = memo((): boolean => {
			const day = focused();
			return day !== undefined && isSameDay(day, date);
		});
		const fixedOff = isDisabled(date);
		// At the most days, the ones not picked are out of reach.
		const disabled = (): boolean =>
			fixedOff || (isMultiple && atMost() && !isPicked(date));
		const flag = (on: boolean): string | undefined => (on ? "true" : undefined);

		const modifiers: DayModifiers = {
			get selected() {
				return chosen();
			},
			today: isToday,
			outside,
			get disabled() {
				return disabled();
			},
			get focused() {
				return hasFocus();
			},
			get range_start() {
				return position() === "start";
			},
			get range_middle() {
				return position() === "middle";
			},
			get range_end() {
				return position() === "end";
			},
		};
		const buttonProps: CalendarDayButtonProps = {
			day: { date, displayMonth, outside },
			modifiers,
			locale,
			ariaLabel: fullDate.format(date),
			tabIndex: () => (onCursor() ? 0 : -1),
			disabled,
			onClick: () => choose(date),
			onFocus: () => focused(date),
			onBlur: () => {
				const day = focused();
				if (day !== undefined && isSameDay(day, date)) focused(undefined);
			},
			onPointerEnter: () => {
				if (isRange && !disabled()) hovered(date);
			},
		};
		const DayButton = props.components?.DayButton ?? CalendarDayButton;

		return html`<div
			role="gridcell"
			aria-selected="${() => (chosen() ? "true" : "false")}"
			data-selected="${() => flag(chosen())}"
			data-today="${flag(isToday)}"
			data-outside="${flag(outside)}"
			data-disabled="${() => flag(disabled())}"
			data-focused="${() => flag(hasFocus())}"
			class="${() =>
				cn(
					"group/day relative aspect-square h-full w-full rounded-(--cell-radius) p-0 text-center select-none [&:last-child[data-selected=true]_button]:rounded-r-(--cell-radius) [&:first-child[data-selected=true]_button]:rounded-l-(--cell-radius)",
					CELL_POSITION[position()],
					isToday
						? "rounded-(--cell-radius) bg-muted text-foreground data-[selected=true]:rounded-none"
						: "",
					outside
						? "text-muted-foreground aria-selected:text-muted-foreground"
						: "",
					disabled() ? "text-muted-foreground opacity-50" : "",
				)}"
		>${DayButton(buttonProps)}</div>`;
	}
});

/**
 * A day's button, as shadcn's `CalendarDayButton`: the ghost icon button that
 * `Calendar` puts in every cell, drawn from the day's modifiers. Put it in a
 * replacement `components.DayButton` to add content under the number:
 *
 *     DayButton: (props) =>
 *       CalendarDayButton({ ...props, children: [props.day.date.getDate(), price] })
 */
export const CalendarDayButton = component<CalendarDayButtonProps>((props) => {
	const modifiers = props.modifiers;
	const flag = (on: boolean): string | undefined => (on ? "true" : undefined);
	const onCursor = (): boolean => read(props.tabIndex) === 0;
	return html`<button
		type="button"
		data-slot="calendar-day"
		data-day="${props.day.date.toLocaleDateString(props.locale)}"
		data-cursor="${() => (onCursor() ? "" : undefined)}"
		data-outside="${props.day.outside ? "" : undefined}"
		data-today="${modifiers.today ? "" : undefined}"
		data-range="${() => {
			if (modifiers.range_start) return "start";
			if (modifiers.range_end) return "end";
			if (modifiers.range_middle) return "middle";
			return modifiers.selected ? "single" : undefined;
		}}"
		data-selected-single="${() =>
			flag(
				modifiers.selected &&
					!modifiers.range_start &&
					!modifiers.range_end &&
					!modifiers.range_middle,
			)}"
		data-range-start="${() => flag(modifiers.range_start)}"
		data-range-end="${() => flag(modifiers.range_end)}"
		data-range-middle="${() => flag(modifiers.range_middle)}"
		aria-label="${props.ariaLabel}"
		aria-current="${modifiers.today ? "date" : undefined}"
		tabindex="${() => read(props.tabIndex) ?? -1}"
		?disabled="${() => read(props.disabled) === true}"
		class="${() =>
			cn(
				buttonVariants({ variant: "ghost", size: "icon" }),
				"relative isolate z-10 flex aspect-square size-auto w-full min-w-(--cell-size) flex-col gap-1 border-0 leading-none font-normal group-data-[focused=true]/day:relative group-data-[focused=true]/day:z-10 group-data-[focused=true]/day:border-ring group-data-[focused=true]/day:ring-[3px] group-data-[focused=true]/day:ring-ring/50 data-[range-end=true]:rounded-(--cell-radius) data-[range-end=true]:rounded-r-(--cell-radius) data-[range-end=true]:bg-primary data-[range-end=true]:text-primary-foreground data-[range-middle=true]:rounded-none data-[range-middle=true]:bg-muted data-[range-middle=true]:text-foreground data-[range-start=true]:rounded-(--cell-radius) data-[range-start=true]:rounded-l-(--cell-radius) data-[range-start=true]:bg-primary data-[range-start=true]:text-primary-foreground data-[selected-single=true]:bg-primary data-[selected-single=true]:text-primary-foreground dark:hover:text-foreground [&>span]:text-xs [&>span]:opacity-70",
				read(props.class),
			)}"
		@click="${() => props.onClick?.()}"
		@focus="${() => props.onFocus?.()}"
		@blur="${() => props.onBlur?.()}"
		@pointerenter="${() => props.onPointerEnter?.()}"
	>${slot(props.children ?? props.day.date.getDate())}</button>`;
});

/**
 * The range band on a day's cell. The ends get a half-cell `after:` strip
 * towards the middle, so the band reads as one piece across the row.
 */
const CELL_POSITION: Record<RangePosition, string> = {
	none: "",
	single: "",
	start:
		"relative isolate z-0 rounded-l-(--cell-radius) bg-muted after:absolute after:inset-y-0 after:right-0 after:w-4 after:bg-muted",
	middle: "rounded-none",
	end: "relative isolate z-0 rounded-r-(--cell-radius) bg-muted after:absolute after:inset-y-0 after:left-0 after:w-4 after:bg-muted",
};

/** The grid's days, a row of seven per week. */
function weeksOf(days: Date[]): Date[][] {
	return Array.from({ length: days.length / 7 }, (_unused, week) =>
		days.slice(week * 7, week * 7 + 7),
	);
}

/**
 * `Intl.Locale.getWeekInfo` is not available everywhere yet, and neither is
 * `navigator` on the server. Monday is the fallback — the ISO week start, and
 * the right answer for most of the world.
 */
function safeWeekStart(locale: string | undefined): number {
	try {
		if (typeof navigator === "undefined" && locale === undefined) return 1;
		return localeWeekStart(locale);
	} catch {
		return 1;
	}
}

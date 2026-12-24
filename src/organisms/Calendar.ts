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

import { component, html, signal } from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import type { Child } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import {
	ChevronDownIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
} from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import { platform } from "../primitives/platform.js";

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
	mode?: "single" | "range";
	/** The `id` of the grid of days, for what gives it the focus. */
	gridId?: string;
	/** Selected day, in `"single"` mode. Local midnight. */
	value?: Reactive<Date | undefined>;
	defaultValue?: Date;
	/** Selected span, in `"range"` mode. */
	range?: Reactive<DateRange | undefined>;
	defaultRange?: DateRange;
	/** Month shown at first render. Defaults to the selection, then today. */
	defaultMonth?: Date;
	min?: Date;
	max?: Date;
	/** Rule out individual days — weekends, holidays, taken slots. */
	disabled?: (date: Date) => boolean;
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
	const gridId = props.gridId ?? uid("calendar-grid");
	const labelId = uid("calendar-label");
	const locale = props.locale;
	const weekStartsOn = props.weekStartsOn ?? safeWeekStart(locale);

	const isRange = props.mode === "range";
	const today = startOfDay(new Date());
	const initial =
		props.defaultValue ??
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
		return props.disabled?.(date) === true;
	}

	/**
	 * Show the month containing `date`, if it is not already showing.
	 *
	 * The guard is load-bearing. `month` is a signal the whole grid is derived
	 * from, so writing a fresh `Date` for the month already on screen rebuilds
	 * all 42 cells — destroying the one the user just clicked, and with it the
	 * focus that was on it.
	 */
	function showMonthOf(date: Date): void {
		const current = month();
		if (
			current.getFullYear() === date.getFullYear() &&
			current.getMonth() === date.getMonth()
		) {
			return;
		}
		month(new Date(date.getFullYear(), date.getMonth(), 1));
	}

	function choose(date: Date): void {
		if (isDisabled(date)) return;
		cursor(date);
		showMonthOf(date);
		if (isRange) {
			chooseInRange(date);
			return;
		}
		// NAMED DEVIATION — react-day-picker clears the selection when the
		// selected day is clicked again (unless `required`). Here the day stays:
		// `onValueChange` hands back a `Date`, DatePicker relies on that type,
		// and a cleared value would need `Date | undefined` across its callers.
		selection.set(date);
		props.onValueChange?.(date);
	}

	function chooseInRange(date: Date): void {
		const next = nextRange(activeRange(), date);
		draft(next);
		// Drop the preview: it belonged to the span that just closed, and leaving
		// it would paint a band to wherever the pointer happens to rest.
		hovered(undefined);
		props.onRangeChange?.(next);
	}

	function moveCursor(next: Date): void {
		cursor(next);
		// Follow the cursor across a month boundary, otherwise arrowing off the
		// end of the grid moves focus to a cell that is not on screen.
		if (
			next.getMonth() !== month().getMonth() ||
			next.getFullYear() !== month().getFullYear()
		) {
			month(new Date(next.getFullYear(), next.getMonth(), 1));
		}
		focusCursor();
	}

	function focusCursor(): void {
		// After the signal write, so the new cell exists and carries tabindex 0.
		queueMicrotask(() => {
			const { layers } = platform();
			// Its one Tab stop is the cursor.
			if (layers !== null) return layers.focusIn(gridId);
			const grid = document.getElementById(gridId);
			grid
				?.querySelector<HTMLElement>("[data-cursor]")
				?.focus({ preventScroll: true });
		});
	}

	function onKeyDown(event: KeyboardEvent): void {
		// The day that holds focus: after the arrows or the dropdowns moved the
		// month, Tab lands on the month's first day while the cursor stays
		// behind, and Enter would pick a day that is not on screen.
		const from = focused() ?? cursor();
		const moves: Record<string, () => Date> = {
			ArrowLeft: () => addDays(from, -1),
			ArrowRight: () => addDays(from, 1),
			ArrowUp: () => addDays(from, -7),
			ArrowDown: () => addDays(from, 7),
			PageUp: () => addMonths(from, -1),
			PageDown: () => addMonths(from, 1),
			Home: () => addDays(from, -((from.getDay() - weekStartsOn + 7) % 7)),
			End: () => addDays(from, 6 - ((from.getDay() - weekStartsOn + 7) % 7)),
		};

		const move = moves[event.key];
		if (move !== undefined) {
			event.preventDefault();
			moveCursor(move());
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
	const atEnd = (): boolean => navEnd !== undefined && month() >= navEnd;

	/** `month`, kept between the first and the last month there is. */
	function clampMonth(next: Date): Date {
		if (navStart !== undefined && next < navStart) return navStart;
		if (navEnd !== undefined && next > navEnd) return navEnd;
		return next;
	}

	/**
	 * The day Tab lands on: the cursor while its month shows, else the first
	 * day of the month on screen. Paging with the arrows leaves the cursor
	 * behind, and a grid whose only tabbable day is off screen has none.
	 */
	const tabStop = (): Date => {
		const day = cursor();
		const shown = month();
		return day.getFullYear() === shown.getFullYear() &&
			day.getMonth() === shown.getMonth()
			? day
			: shown;
	};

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

	function monthDropdown(): Child {
		const options = Array.from({ length: 12 }, (_unused, index) => ({
			value: index,
			text: monthShort.format(new Date(2024, index, 1)),
			disabled: (): boolean => {
				const first = new Date(month().getFullYear(), index, 1);
				return (
					(navStart !== undefined && first < navStart) ||
					(navEnd !== undefined && first > navEnd)
				);
			},
		}));
		return dropdown(
			props.labels?.monthDropdown ?? "Choose the Month",
			options,
			() => month().getMonth(),
			(index) => month(clampMonth(new Date(month().getFullYear(), index, 1))),
		);
	}

	function yearsDropdown(): Child {
		const from = (navStart ?? month()).getFullYear();
		const to = (navEnd ?? month()).getFullYear();
		const options = Array.from({ length: to - from + 1 }, (_unused, index) => ({
			value: from + index,
			text: yearLabel.format(new Date(from + index, 0, 1)),
			disabled: () => false,
		}));
		return dropdown(
			props.labels?.yearDropdown ?? "Choose the Year",
			options,
			() => month().getFullYear(),
			(year) => month(clampMonth(new Date(year, month().getMonth(), 1))),
		);
	}

	/** The month's title: a label, or react-day-picker's dropdowns. */
	function caption(): Child {
		const title = html`<span
			id="${labelId}"
			aria-live="polite"
			class="${layout === "label" ? "font-medium select-none text-sm" : "sr-only"}"
		>${() => monthLabel.format(month())}</span>`;
		if (layout === "label") return title;
		return html`${title}<div
			data-slot="calendar-dropdowns"
			class="flex h-(--cell-size) w-full items-center justify-center gap-1.5 text-sm font-medium"
		>${
			layout === "dropdown-years"
				? html`<span>${() => monthShort.format(month())}</span>`
				: monthDropdown()
		}${
			layout === "dropdown-months"
				? html`<span>${() => yearLabel.format(month())}</span>`
				: yearsDropdown()
		}</div>`;
	}

	const navButton = (): string =>
		cn(
			buttonVariants({ variant: "ghost" }),
			"size-(--cell-size) p-0 select-none aria-disabled:opacity-50",
		);

	return html`<div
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
			<div class="flex w-full flex-col gap-4">
				<div class="flex h-(--cell-size) w-full items-center justify-center px-(--cell-size)">${caption()}</div>
				<div
					role="grid"
					id="${gridId}"
					aria-labelledby="${labelId}"
					class="w-full border-collapse"
					@keydown="${onKeyDown}"
				>
					<div role="row" class="flex">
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
							monthGrid(month(), weekStartsOn, props.fixedWeeks === true),
						).map(renderWeek)}
				</div>
			</div>
		</div>
	</div>`;

	function renderWeek(days: Date[]): Child {
		return html`<div role="row" class="mt-2 flex w-full">${days.map(renderDay)}</div>`;
	}

	/**
	 * One day: a grid cell holding a button, as react-day-picker draws it.
	 *
	 * The cell carries the selection state (`aria-selected`, `data-selected`)
	 * and the range band; the button carries focus and the filled look. The
	 * band lives on the cell so it runs under the gap between two buttons.
	 */
	function renderDay(date: Date): Child {
		const outside = date.getMonth() !== month().getMonth();
		const isToday = isSameDay(date, today);
		const position = (): RangePosition =>
			isRange ? rangePositionOf(date) : "none";
		const chosen = (): boolean => {
			if (isRange) return position() !== "none";
			const current = selected();
			return current !== undefined && isSameDay(current, date);
		};
		const onCursor = (): boolean => isSameDay(tabStop(), date);
		const hasFocus = (): boolean => {
			const day = focused();
			return day !== undefined && isSameDay(day, date);
		};
		const disabled = isDisabled(date);
		const flag = (on: boolean): string | undefined => (on ? "true" : undefined);

		return html`<div
			role="gridcell"
			aria-selected="${() => (chosen() ? "true" : "false")}"
			data-selected="${() => flag(chosen())}"
			data-today="${flag(isToday)}"
			data-outside="${flag(outside)}"
			data-disabled="${flag(disabled)}"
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
					disabled ? "text-muted-foreground opacity-50" : "",
				)}"
		><button
			type="button"
			data-slot="calendar-day"
			data-day="${date.toLocaleDateString(locale)}"
			data-cursor="${() => (onCursor() ? "" : undefined)}"
			data-outside="${outside ? "" : undefined}"
			data-today="${isToday ? "" : undefined}"
			data-range="${() => {
				const at = position();
				return at === "none" ? undefined : at;
			}}"
			data-selected-single="${() =>
				flag(isRange ? position() === "single" : chosen())}"
			data-range-start="${() => flag(position() === "start")}"
			data-range-end="${() => flag(position() === "end")}"
			data-range-middle="${() => flag(position() === "middle")}"
			aria-label="${fullDate.format(date)}"
			aria-current="${isToday ? "date" : undefined}"
			tabindex="${() => (onCursor() ? 0 : -1)}"
			?disabled="${disabled}"
			class="${cn(
				buttonVariants({ variant: "ghost", size: "icon" }),
				"relative isolate z-10 flex aspect-square size-auto w-full min-w-(--cell-size) flex-col gap-1 border-0 leading-none font-normal group-data-[focused=true]/day:relative group-data-[focused=true]/day:z-10 group-data-[focused=true]/day:border-ring group-data-[focused=true]/day:ring-[3px] group-data-[focused=true]/day:ring-ring/50 data-[range-end=true]:rounded-(--cell-radius) data-[range-end=true]:rounded-r-(--cell-radius) data-[range-end=true]:bg-primary data-[range-end=true]:text-primary-foreground data-[range-middle=true]:rounded-none data-[range-middle=true]:bg-muted data-[range-middle=true]:text-foreground data-[range-start=true]:rounded-(--cell-radius) data-[range-start=true]:rounded-l-(--cell-radius) data-[range-start=true]:bg-primary data-[range-start=true]:text-primary-foreground data-[selected-single=true]:bg-primary data-[selected-single=true]:text-primary-foreground dark:hover:text-foreground [&>span]:text-xs [&>span]:opacity-70",
			)}"
			@click="${() => choose(date)}"
			@focus="${() => focused(date)}"
			@blur="${() => {
				const day = focused();
				if (day !== undefined && isSameDay(day, date)) focused(undefined);
			}}"
			@pointerenter="${() => {
				if (isRange && !disabled) hovered(date);
			}}"
		>${date.getDate()}</button></div>`;
	}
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

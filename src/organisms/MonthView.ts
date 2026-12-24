/**
 * MonthView — a month of dated entries, and the day that is looked at.
 *
 * `Calendar` picks a date; this one shows what the dates hold: tasks at their
 * due date, posts to publish, bookings of a small team. For the hours of a day
 * there is `Agenda`.
 *
 * **Days are text.** `"2026-03-14"`, never a `Date`: a task due on the 14th is
 * due on the 14th wherever the page is rendered, and a server in UTC hydrating
 * for a browser in Zurich must draw the same grid. A month is `"2026-03"`.
 *
 * **One day is looked at.** Its entries are listed under the grid, in full,
 * with what can be done with them. The grid itself is an overview: where there
 * is room a day shows its first entries, on a phone it shows a dot for each.
 * Which of the two depends on the width of the component, not of the screen.
 *
 * **Months.** The arrows, or a day of the next month, change the month and
 * call `onMonthChange` with the days now in view, so the caller can fetch what
 * they hold. A `month` given by the caller has the last word: the view turns
 * once it does.
 *
 * **Controlled.** Moving an entry calls `onMove` with the day it was given; the
 * view never moves it itself. The caller updates `entries` (at once, or once
 * the server agrees) or does not, and the entry stays where it was. A refused
 * move therefore needs no undo.
 *
 * **Moving.** With a mouse, an entry is dragged to another day. Everywhere, its
 * "Move" button takes it, and the next day chosen is where it goes: tapped, or
 * reached with the arrows then Enter, in this month or in another. It asks for
 * no drag (WCAG 2.5.7), which a phone has no room for, and leaves a finger free
 * to scroll. Escape gives the entry back.
 *
 * **Keyboard.** The grid is one tab stop, on the day that is looked at. The
 * arrows go from day to day, Home and End to the ends of the week, PageUp and
 * PageDown to the same day of another month, and Enter to the entries of the
 * day. The entries drawn in the grid are for a pointer: they are the same as in
 * the list below, which is where a keyboard and a screen reader meet them.
 */

import {
	component,
	each,
	effect,
	html,
	memo,
	onMount,
	onUnmount,
	type ReadSignal,
	signal,
} from "@c9up/aurora";
import { Button } from "../atoms/Button.js";
import type { Child } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import {
	CalendarIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
} from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { weekStart } from "../lib/week.js";
import { controllable } from "../primitives/controllable.js";
import { forward } from "../primitives/direction.js";

/**
 * What a colour says. One meaning each, never decoration: an app maps its own
 * states onto these.
 */
export type MonthViewTone =
	| "default"
	| "primary"
	| "success"
	| "warning"
	| "danger"
	| "muted";

export interface MonthViewEntry {
	key: string;
	/** `YYYY-MM-DD`. An entry whose date is not one is not drawn. */
	date: string;
	/** Names the entry, for a screen reader as well as on the grid. */
	title: string;
	/** Written before the title, as the caller wants it read: `"14:30"`. */
	time?: string;
	detail?: string;
	tone?: MonthViewTone;
	/** Drawn struck through: done, cancelled. */
	struck?: boolean;
	/** `false` for an entry that stays on its day. */
	movable?: boolean;
}

/** An entry given another day. */
export interface MonthViewChange {
	entry: MonthViewEntry;
	/** `YYYY-MM-DD`. */
	date: string;
}

/** The days a month shows, those of its neighbours included. */
export interface MonthViewRange {
	/** `YYYY-MM-DD`, the first. */
	from: string;
	/** `YYYY-MM-DD`, the last. */
	to: string;
}

/**
 * The words the view writes itself. `{title}` and `{date}` are replaced where
 * they appear.
 */
export interface MonthViewLabels {
	previousMonth: string;
	nextMonth: string;
	/** The button that goes back to the current day. */
	today: string;
	/** How many entries a day has, read after its date. */
	count: (count: number) => string;
	/** What a day has no room to show. */
	more: (count: number) => string;
	/** A day without entries. */
	empty: string;
	/** The button that takes an entry to move it. */
	move: string;
	/** Shown, and announced, while an entry waits for its day. */
	moving: string;
	/** The button that gives it back. */
	cancel: string;
	/** Announced when it is given another day. */
	moved: string;
	/** Announced when it is given back. */
	cancelled: string;
}

const DEFAULT_LABELS: MonthViewLabels = {
	previousMonth: "Previous month",
	nextMonth: "Next month",
	today: "Today",
	count: (count) => (count === 1 ? "1 entry" : `${count} entries`),
	more: (count) => `${count} more`,
	empty: "Nothing on this day",
	move: "Move {title}",
	moving: "Choose a day for {title}.",
	cancel: "Cancel",
	moved: "{title} moved to {date}.",
	cancelled: "{title} put back.",
};

export interface MonthViewProps {
	/** The view's accessible name. */
	label: string;
	/** In the order they have within a day. */
	entries: Reactive<readonly MonthViewEntry[]>;
	/** The month shown, `YYYY-MM`. */
	month?: Reactive<string | undefined>;
	/** The month at first. Default: that of the day looked at, then of today. */
	defaultMonth?: string;
	/** The day looked at, `YYYY-MM-DD`. */
	day?: Reactive<string | undefined>;
	/**
	 * The day at first. Without one, and each time the month turns: today when
	 * the month has it, else the first.
	 */
	defaultDay?: string;
	/**
	 * The current day, `YYYY-MM-DD`, where the reader's is not the browser's.
	 * Default: the browser's own, followed past midnight.
	 */
	today?: Reactive<string | undefined>;
	/** `0` Sunday, `1` Monday. Defaults to the locale's own first day. */
	weekStartsOn?: number;
	/** Always six weeks, so the height never changes. Default `false`. */
	fixedWeeks?: boolean;
	/** Entries a day shows where there is room for them. Default `3`. */
	maxPerDay?: number;
	/** BCP 47 locale for the dates. Default: the runtime's own. */
	locale?: string;
	labels?: Partial<MonthViewLabels>;
	class?: Reactive<string>;
	/** Whether an entry may go to a day. Default: to any. */
	canMove?: (entry: MonthViewEntry, date: string) => boolean;
	/** The month turned: what to show, and the days it has in view. */
	onMonthChange?: (month: string, range: MonthViewRange) => void;
	/** A day chosen. Not called for the one a new month opens on. */
	onDayChange?: (day: string) => void;
	/** An entry given another day. Without it, no entry moves. */
	onMove?: (change: MonthViewChange) => void;
	/** An entry chosen. Without it, the entries of the list are plain text. */
	onActivate?: (entry: MonthViewEntry) => void;
	/** The content of an entry in the list, instead of its time, title and detail. */
	renderEntry?: (entry: ReadSignal<MonthViewEntry>) => Child;
	/** Controls at the end of an entry in the list, before its "Move" button. */
	renderActions?: (entry: ReadSignal<MonthViewEntry>) => Child;
	/** Controls beside the day looked at: a button that adds an entry to it. */
	renderDayActions?: (day: () => string) => Child;
	/** Controls at the end of the header, after the month's own. */
	renderHeaderActions?: () => Child;
}

// ─── days (pure) ─────────────────────────────────────────────────────

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The instant that stands for a day: its midnight in UTC, never shown. */
function instant(day: string): Date {
	return new Date(`${day}T00:00:00Z`);
}

function textOf(date: Date): string {
	return date.toISOString().slice(0, 10);
}

/** Whether `text` is a day there is: `2026-02-30` is not. */
export function isDay(text: string): boolean {
	if (!DAY.test(text)) return false;
	const date = instant(text);
	return !Number.isNaN(date.getTime()) && textOf(date) === text;
}

/** The month of a day. */
export function monthOf(day: string): string {
	return day.slice(0, 7);
}

export function shiftDay(day: string, days: number): string {
	const date = instant(day);
	date.setUTCDate(date.getUTCDate() + days);
	return textOf(date);
}

export function shiftMonth(month: string, months: number): string {
	const date = instant(`${month}-01`);
	date.setUTCMonth(date.getUTCMonth() + months);
	return monthOf(textOf(date));
}

/** The same day of another month, or its last one when it is shorter. */
export function dayInMonth(day: string, month: string): string {
	const last = shiftDay(`${shiftMonth(month, 1)}-01`, -1);
	const same = `${month}-${day.slice(8)}`;
	return same < last ? same : last;
}

/** The weeks a month touches, whole: four to six, or always six. */
export function weeksOfMonth(
	month: string,
	weekStartsOn: number,
	fixedWeeks = false,
): string[][] {
	const first = `${month}-01`;
	const lead = (instant(first).getUTCDay() - weekStartsOn + 7) % 7;
	const start = shiftDay(first, -lead);
	const next = `${shiftMonth(month, 1)}-01`;
	const weeks: string[][] = [];
	for (
		let week = start;
		fixedWeeks ? weeks.length < 6 : week < next;
		week = shiftDay(week, 7)
	)
		weeks.push(
			Array.from({ length: 7 }, (_unused, index) => shiftDay(week, index)),
		);
	return weeks;
}

/** The day it is on this computer's own clock. */
function currentDay(): string {
	const now = new Date();
	return textOf(
		new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())),
	);
}

/** Replace `{name}` placeholders. */
function fill(
	template: string,
	values: Readonly<Record<string, string>>,
): string {
	return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
		Object.hasOwn(values, name) ? (values[name] ?? whole) : whole,
	);
}

const ENTRY_TONES: Record<MonthViewTone, string> = {
	default: "bg-muted border-muted-foreground/40",
	primary: "bg-primary/15 border-primary",
	success: "bg-emerald-500/15 border-emerald-600 dark:border-emerald-400",
	warning: "bg-amber-500/15 border-amber-600 dark:border-amber-400",
	danger: "bg-destructive/15 border-destructive",
	muted: "bg-muted/50 border-muted-foreground/40 text-muted-foreground",
};

const DOT_TONES: Record<MonthViewTone, string> = {
	default: "bg-foreground/40",
	primary: "bg-primary",
	success: "bg-emerald-600 dark:bg-emerald-400",
	warning: "bg-amber-600 dark:bg-amber-400",
	danger: "bg-destructive",
	muted: "bg-muted-foreground/40",
};

// Written whole, and not through `cn`: Aurora's drops `border-s-2` next to a
// border colour, and `ring-2` next to `ring-inset`.
const PILL =
	"truncate rounded-sm border-s-2 px-1.5 py-0.5 text-xs leading-4 data-held:opacity-50";
const CELL = [
	"flex min-h-14 min-w-0 cursor-pointer flex-col items-center gap-1 border-s border-t p-1 outline-none select-none first:border-s-0 @2xl:min-h-28 @2xl:items-stretch @2xl:p-1.5",
	"data-outside:bg-muted/40 data-picked:bg-primary/5 data-refused:cursor-not-allowed data-refused:opacity-40",
	"focus-visible:ring-ring focus-visible:ring-2 focus-visible:ring-inset",
	"data-over:ring-primary data-over:bg-primary/10 data-over:ring-2 data-over:ring-inset",
].join(" ");

/** Dots a day has room for on a phone. The count is read, not seen. */
const DOTS = 4;

/** How far a mouse goes before a press is a drag. */
const SLOP = 4;

/** How long the focus waits for a month the caller has yet to show. */
const PATIENCE = 5000;

/** An entry taken, and the day it would go to. */
interface Held {
	key: string;
	/** Dragged: the day under the pointer. Otherwise the day looked at. */
	over?: string | null;
}

/** A mouse pressed on an entry. */
interface Gesture {
	key: string;
	pointer: number;
	element: HTMLElement;
	fromX: number;
	fromY: number;
	x: number;
	y: number;
	offsetX: number;
	offsetY: number;
	/** What follows it, once the entry is held. */
	copy: HTMLElement | null;
	stop: () => void;
}

// ─── component ───────────────────────────────────────────────────────

export const MonthView = component<MonthViewProps>((props) => {
	const labels: MonthViewLabels = { ...DEFAULT_LABELS, ...props.labels };
	const weekStartsOn = props.weekStartsOn ?? weekStart(props.locale);
	const maxPerDay = Math.max(1, props.maxPerDay ?? 3);
	const rootId = uid("month-view");
	const listId = uid("month-view-day");

	const ownToday = signal(currentDay());
	const today = (): string => read(props.today) ?? ownToday();

	const format = (options: Intl.DateTimeFormatOptions) => {
		const formatter = new Intl.DateTimeFormat(props.locale, {
			...options,
			timeZone: "UTC",
		});
		return (day: string): string => formatter.format(instant(day));
	};
	const monthName = format({ month: "long", year: "numeric" });
	const weekdayShort = format({ weekday: "short" });
	const weekdayLong = format({ weekday: "long" });
	const fullDate = format({ dateStyle: "full" });
	const listDate = format({ weekday: "long", day: "numeric", month: "long" });

	// ─── what is shown ───────────────────────────────────────────────

	const picked = controllable<string | undefined>({
		value: props.day,
		initial: props.defaultDay,
	});
	const ownMonth = controllable<string | undefined>({
		value: props.month,
		initial: props.defaultMonth,
	});
	const firstDay = props.defaultDay ?? read(props.day);
	const month = (): string => {
		const given = ownMonth.current();
		if (given !== undefined && isDay(`${given}-01`)) return given;
		return monthOf(
			firstDay !== undefined && isDay(firstDay) ? firstDay : today(),
		);
	};
	const weeks = (): string[][] =>
		weeksOfMonth(month(), weekStartsOn, props.fixedWeeks);

	/** The day looked at, always one of the month shown. */
	const day = (): string => {
		const chosen = picked.current();
		if (chosen !== undefined && isDay(chosen) && monthOf(chosen) === month())
			return chosen;
		return monthOf(today()) === month() ? today() : `${month()}-01`;
	};

	const byDay = (): Map<string, MonthViewEntry[]> => {
		const days = new Map<string, MonthViewEntry[]>();
		for (const entry of read(props.entries)) {
			const list = days.get(entry.date);
			if (list !== undefined) list.push(entry);
			else days.set(entry.date, [entry]);
		}
		return days;
	};
	const index = memo(byDay);
	const entriesOn = (date: string): MonthViewEntry[] => index().get(date) ?? [];
	const current = (key: string): MonthViewEntry | undefined =>
		read(props.entries).find((entry) => entry.key === key);

	function showMonth(next: string): void {
		if (next === month()) return;
		ownMonth.set(next);
		const shown = weeksOfMonth(next, weekStartsOn, props.fixedWeeks).flat();
		props.onMonthChange?.(next, {
			from: shown[0] ?? `${next}-01`,
			to: shown[shown.length - 1] ?? `${next}-01`,
		});
	}

	function look(date: string): void {
		if (date !== picked.current()) {
			picked.set(date);
			props.onDayChange?.(date);
		}
		showMonth(monthOf(date));
	}

	// ─── focus ───────────────────────────────────────────────────────

	const root = (): HTMLElement | null => document.getElementById(rootId);
	const find = (slot: string, name: string): HTMLElement | undefined =>
		[
			...(root()?.querySelectorAll<HTMLElement>(`[data-slot="${slot}"]`) ?? []),
		].find((element) => element.dataset.key === name);

	/** What takes the focus once it is drawn: another month may take a while. */
	let awaited: {
		slot: string;
		key: string;
		until: number;
		/** What has the focus meanwhile. Anything else is the reader's choice. */
		from: Element | null;
	} | null = null;

	function restoreFocus(): void {
		if (awaited === null) return;
		const { slot, key, until, from } = awaited;
		const active = document.activeElement;
		const isLeft =
			active !== null && active !== document.body && active !== from;
		if (isLeft || Date.now() > until) {
			awaited = null;
			return;
		}
		const target = find(slot, key);
		if (target === undefined) return;
		awaited = null;
		target.focus({ preventScroll: true });
		target.scrollIntoView({ block: "nearest" });
	}

	function focusOn(slot: string, key: string): void {
		const from = document.activeElement;
		awaited = { slot, key, until: Date.now() + PATIENCE, from };
		queueMicrotask(restoreFocus);
	}

	effect(() => {
		day();
		index();
		queueMicrotask(restoreFocus);
	});

	// ─── moving an entry ─────────────────────────────────────────────

	const held = signal<Held | null>(null);
	const announcement = signal("");
	const say = (template: string, values: Record<string, string>): void => {
		announcement(fill(template, values));
	};

	const isMovable = (entry: MonthViewEntry): boolean =>
		props.onMove !== undefined && entry.movable !== false;
	const mayGo = (entry: MonthViewEntry, date: string): boolean =>
		date === entry.date || props.canMove?.(entry, date) !== false;
	/** Taken by its button, and waiting for a day. */
	const waiting = (): MonthViewEntry | undefined => {
		const taken = held();
		return taken === null || taken.over !== undefined
			? undefined
			: current(taken.key);
	};
	/** The day to mark: where the held entry would go, if it goes anywhere. */
	const target = (): string | null => {
		const taken = held();
		const entry = taken === null ? undefined : current(taken.key);
		if (taken === null || entry === undefined) return null;
		const date = taken.over === undefined ? day() : taken.over;
		return date === null || date === entry.date || !mayGo(entry, date)
			? null
			: date;
	};
	const isRefused = (date: string): boolean => {
		const taken = held();
		const entry = taken === null ? undefined : current(taken.key);
		return entry !== undefined && !mayGo(entry, date);
	};

	function take(entry: MonthViewEntry): void {
		held({ key: entry.key });
		say(labels.moving, { title: entry.title });
		focusOn("month-view-cell", day());
	}

	function give(entry: MonthViewEntry, date: string): void {
		held(null);
		if (date === entry.date) {
			say(labels.cancelled, { title: entry.title });
			return;
		}
		say(labels.moved, { title: entry.title, date: fullDate(date) });
		props.onMove?.({ entry, date });
	}

	/** Give the entry back, and go back to where it is. */
	function giveBack(): void {
		const entry = waiting();
		held(null);
		if (entry === undefined) return;
		say(labels.cancelled, { title: entry.title });
		look(entry.date);
		focusOn("month-view-move", entry.key);
	}

	/** A day chosen: looked at, or given to the entry that waits for one. */
	function choose(date: string): void {
		const entry = waiting();
		if (entry !== undefined && !mayGo(entry, date)) return;
		look(date);
		if (entry !== undefined) give(entry, date);
		focusOn("month-view-cell", date);
	}

	// An entry that someone else removed is no longer held.
	effect(() => {
		const taken = held();
		if (taken === null || current(taken.key) !== undefined) return;
		endGesture();
		held(null);
	});

	// ─── keyboard ────────────────────────────────────────────────────

	function onGridKeyDown(e: KeyboardEvent): void {
		const cell =
			e.target instanceof Element
				? e.target.closest<HTMLElement>('[data-slot="month-view-cell"]')
				: null;
		const from = cell?.dataset.key;
		if (from === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
		if (e.key === "Enter" || e.key === " ") {
			e.preventDefault();
			if (waiting() !== undefined) choose(from);
			else enterDay();
			return;
		}
		const column = (instant(from).getUTCDay() - weekStartsOn + 7) % 7;
		let next: string | undefined;
		if (e.key === "ArrowUp") next = shiftDay(from, -7);
		else if (e.key === "ArrowDown") next = shiftDay(from, 7);
		else if (e.key === "ArrowLeft" || e.key === "ArrowRight")
			next = shiftDay(from, forward(e.key, cell));
		else if (e.key === "Home") next = shiftDay(from, -column);
		else if (e.key === "End") next = shiftDay(from, 6 - column);
		else if (e.key === "PageUp" || e.key === "PageDown")
			next = dayInMonth(
				from,
				shiftMonth(monthOf(from), e.key === "PageUp" ? -1 : 1),
			);
		if (next === undefined) return;
		e.preventDefault();
		look(next);
		focusOn("month-view-cell", next);
	}

	/** From a day to what it holds: its first control, or the list itself. */
	function enterDay(): void {
		const list = document.getElementById(listId);
		const first = list?.querySelector<HTMLElement>(
			"button:not(:disabled), a[href], [tabindex='0']",
		);
		(first ?? list)?.focus();
	}

	function onRootKeyDown(e: KeyboardEvent): void {
		if (e.key !== "Escape" || waiting() === undefined) return;
		// A dialog around the view stays open: Escape was for the entry.
		e.preventDefault();
		e.stopPropagation();
		giveBack();
	}

	// ─── mouse ───────────────────────────────────────────────────────

	let gesture: Gesture | null = null;
	/** A drag may end in a click: that click is not a choice. */
	let swallowClick = false;

	function dayAt(x: number, y: number): string | null {
		for (const cell of root()?.querySelectorAll<HTMLElement>(
			'[data-slot="month-view-cell"]',
		) ?? []) {
			const rect = cell.getBoundingClientRect();
			if (x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom)
				return cell.dataset.key ?? null;
		}
		return null;
	}

	function onPointerDown(entry: MonthViewEntry, e: PointerEvent): void {
		// A finger scrolls; it moves an entry with its button.
		if (e.button !== 0 || !e.isPrimary || e.pointerType === "touch") return;
		if (!isMovable(entry) || gesture !== null || held() !== null) return;
		const element = e.currentTarget;
		if (!(element instanceof HTMLElement)) return;
		const rect = element.getBoundingClientRect();
		// On the window: the entry may be redrawn while it is held.
		window.addEventListener("pointermove", onPointerMove);
		window.addEventListener("pointerup", onPointerUp);
		window.addEventListener("pointercancel", onPointerCancel);
		window.addEventListener("keydown", onWindowKeyDown, true);
		window.addEventListener("scroll", follow, true);
		gesture = {
			key: entry.key,
			pointer: e.pointerId,
			element,
			fromX: e.clientX,
			fromY: e.clientY,
			x: e.clientX,
			y: e.clientY,
			offsetX: e.clientX - rect.left,
			offsetY: e.clientY - rect.top,
			copy: null,
			stop: () => {
				window.removeEventListener("pointermove", onPointerMove);
				window.removeEventListener("pointerup", onPointerUp);
				window.removeEventListener("pointercancel", onPointerCancel);
				window.removeEventListener("keydown", onWindowKeyDown, true);
				window.removeEventListener("scroll", follow, true);
			},
		};
	}

	/** The entry is held: its title follows the pointer from here on. */
	function lift(entry: MonthViewEntry): void {
		if (gesture === null) return;
		const { element } = gesture;
		const { width } = element.getBoundingClientRect();
		const copy = document.createElement("div");
		copy.dataset.slot = "month-view-copy";
		copy.setAttribute("aria-hidden", "true");
		copy.className = cn(
			"bg-card text-card-foreground pointer-events-none fixed top-0 left-0 z-50 max-w-64 rotate-1 truncate rounded-md border px-2 py-1 text-sm font-medium shadow-lg",
		);
		copy.style.minWidth = `${Math.min(width, 128)}px`;
		copy.textContent = entry.title;
		document.body.append(copy);
		gesture.copy = copy;
		held({ key: entry.key, over: entry.date });
	}

	function follow(): void {
		if (gesture === null || gesture.copy === null) return;
		const { copy, x, y, offsetX, offsetY } = gesture;
		const left = Math.min(offsetX, copy.offsetWidth - 12);
		const top = Math.min(offsetY, copy.offsetHeight - 6);
		copy.style.transform = `translate(${x - left}px, ${y - top}px)`;
		const over = dayAt(x, y);
		if (held()?.over !== over) held({ key: gesture.key, over });
	}

	/** Forget the pointer. Whether the entry moves is the caller's to say. */
	function endGesture(): boolean {
		if (gesture === null) return false;
		const { copy, stop } = gesture;
		gesture = null;
		stop();
		copy?.remove();
		return copy !== null;
	}

	function onPointerMove(e: PointerEvent): void {
		if (gesture === null || e.pointerId !== gesture.pointer) return;
		gesture.x = e.clientX;
		gesture.y = e.clientY;
		if (gesture.copy === null) {
			const distance = Math.hypot(
				e.clientX - gesture.fromX,
				e.clientY - gesture.fromY,
			);
			if (distance < SLOP) return;
			const entry = current(gesture.key);
			if (entry === undefined) {
				endGesture();
				return;
			}
			lift(entry);
		}
		follow();
	}

	function onPointerUp(e: PointerEvent): void {
		if (gesture === null || e.pointerId !== gesture.pointer) return;
		const { key } = gesture;
		if (!endGesture()) return;
		swallowClick = true;
		setTimeout(() => {
			swallowClick = false;
		}, 0);
		const date = target();
		const entry = current(key);
		held(null);
		if (entry !== undefined) give(entry, date ?? entry.date);
	}

	function onPointerCancel(e: PointerEvent): void {
		if (gesture === null || e.pointerId !== gesture.pointer) return;
		if (endGesture()) held(null);
	}

	function onWindowKeyDown(e: KeyboardEvent): void {
		if (e.key !== "Escape" || gesture === null || gesture.copy === null) return;
		e.preventDefault();
		e.stopPropagation();
		const entry = current(gesture.key);
		endGesture();
		held(null);
		if (entry !== undefined) say(labels.cancelled, { title: entry.title });
	}

	function onEntryClick(entry: MonthViewEntry): void {
		if (swallowClick) return;
		props.onActivate?.(entry);
	}

	// ─── mount ───────────────────────────────────────────────────────

	let timer: ReturnType<typeof setInterval> | undefined;
	onMount(() => {
		if (props.today === undefined)
			timer = setInterval(() => ownToday(currentDay()), 60_000);
	});
	onUnmount(() => {
		clearInterval(timer);
		endGesture();
	});

	// ─── rendering ───────────────────────────────────────────────────

	const struck = (entry: MonthViewEntry): string =>
		entry.struck === true ? "line-through opacity-70" : "";

	/** An entry in its day, where there is room. The list below has them all. */
	function renderPill(entry: ReadSignal<MonthViewEntry>): Child {
		return html`<div
			data-slot="month-view-pill"
			data-key="${() => entry().key}"
			data-held="${() => (held()?.key === entry().key ? "" : undefined)}"
			title="${() => entry().title}"
			class="${() =>
				`${PILL} ${cn(
					ENTRY_TONES[entry().tone ?? "default"],
					struck(entry()),
					isMovable(entry()) ? "cursor-grab" : "",
				)}`}"
			@click="${() => {
				if (waiting() === undefined) onEntryClick(entry());
			}}"
			@pointerdown="${(e: PointerEvent) => onPointerDown(entry(), e)}"
		>${() => (entry().time === undefined ? null : html`<span class="tabular-nums opacity-70">${() => entry().time} </span>`)}${() => entry().title}</div>`;
	}

	function renderCell(date: string): Child {
		const own = (): MonthViewEntry[] => entriesOn(date);
		const isOutside = (): boolean => monthOf(date) !== month();
		const isToday = (): boolean => date === today();
		const isPicked = (): boolean => date === day();
		// The line that says how many more there are takes the place of one.
		const drawn = (): MonthViewEntry[] =>
			own().length > maxPerDay ? own().slice(0, maxPerDay - 1) : own();
		const flag = (on: boolean): string | undefined => (on ? "" : undefined);
		return html`<div
			role="gridcell"
			data-slot="month-view-cell"
			data-key="${date}"
			data-outside="${() => flag(isOutside())}"
			data-today="${() => flag(isToday())}"
			data-picked="${() => flag(isPicked())}"
			data-over="${() => flag(target() === date)}"
			data-refused="${() => flag(isRefused(date))}"
			tabindex="${() => (isPicked() ? 0 : -1)}"
			aria-selected="${() => (isPicked() ? "true" : "false")}"
			aria-current="${() => (isToday() ? "date" : undefined)}"
			aria-disabled="${() => (isRefused(date) ? "true" : undefined)}"
			aria-label="${() => (own().length === 0 ? fullDate(date) : `${fullDate(date)}, ${labels.count(own().length)}`)}"
			class="${CELL}"
			@click="${() => {
				if (!swallowClick) choose(date);
			}}"
		>
			<span
				aria-hidden="true"
				class="${() =>
					cn(
						"flex size-6 items-center justify-center rounded-full text-xs tabular-nums",
						isOutside() ? "text-muted-foreground" : "",
						isPicked()
							? "bg-secondary text-secondary-foreground font-semibold"
							: "",
						isToday() ? "bg-primary text-primary-foreground font-semibold" : "",
					)}"
			>${Number(date.slice(8))}</span>
			<div aria-hidden="true" data-slot="month-view-dots" class="flex h-1.5 gap-0.5 @2xl:hidden">${each(
				() => own().slice(0, DOTS),
				(entry) => entry.key,
				(entry) =>
					html`<span class="${() => cn("size-1.5 rounded-full", DOT_TONES[entry().tone ?? "default"], entry().struck === true ? "opacity-40" : "")}"></span>`,
			)}</div>
			<div aria-hidden="true" class="hidden min-w-0 flex-col gap-0.5 @2xl:flex">
				${each(drawn, (entry) => entry.key, renderPill)}
				${() => (own().length > drawn().length ? html`<span data-slot="month-view-more" class="text-muted-foreground px-1.5 text-xs">${() => labels.more(own().length - drawn().length)}</span>` : null)}
			</div>
		</div>`;
	}

	function renderEntry(entry: ReadSignal<MonthViewEntry>): Child {
		const content = (): Child =>
			props.renderEntry === undefined
				? html`<span class="flex min-w-0 items-baseline gap-2">
						${() => (entry().time === undefined ? null : html`<span class="text-muted-foreground shrink-0 text-xs tabular-nums">${() => entry().time}</span>`)}
						<span class="${() => cn("min-w-0 font-medium break-words", struck(entry()))}">${() => entry().title}</span>
					</span>
					${() => (entry().detail === undefined ? null : html`<span class="text-muted-foreground block break-words">${() => entry().detail}</span>`)}`
				: props.renderEntry(entry);
		const look = "min-w-0 flex-1 rounded-md px-1.5 py-2 text-start text-sm";
		return html`<li
			data-slot="month-view-entry"
			data-key="${() => entry().key}"
			class="flex min-w-0 items-center gap-2 px-2"
		>
			<span aria-hidden="true" class="${() => cn("size-2 shrink-0 rounded-full", DOT_TONES[entry().tone ?? "default"])}"></span>
			${
				props.onActivate === undefined
					? html`<div class="${look}" @pointerdown="${(e: PointerEvent) => onPointerDown(entry(), e)}">${content}</div>`
					: html`<button
							type="button"
							class="${cn(look, "hover:bg-muted focus-visible:ring-ring/50 outline-none focus-visible:ring-3")}"
							@click="${() => onEntryClick(entry())}"
							@pointerdown="${(e: PointerEvent) => onPointerDown(entry(), e)}"
						>${content}</button>`
			}
			${props.renderActions === undefined ? null : props.renderActions(entry)}
			${() =>
				isMovable(entry())
					? html`<button
							type="button"
							data-slot="month-view-move"
							data-key="${() => entry().key}"
							aria-label="${() => fill(labels.move, { title: entry().title })}"
							class="text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 flex size-8 shrink-0 items-center justify-center rounded-md outline-none focus-visible:ring-3 [&_svg]:size-4"
							@click="${() => take(entry())}"
						>${CalendarIcon()}</button>`
					: null}
		</li>`;
	}

	const step = (label: string, months: number, icon: Child): Child =>
		Button({
			variant: "outline",
			size: "icon-sm",
			label,
			onClick: () => showMonth(shiftMonth(month(), months)),
			children: icon,
		});

	return html`<div
		id="${rootId}"
		data-slot="month-view"
		role="group"
		aria-label="${props.label}"
		class="${() => cn("@container flex min-w-0 flex-col gap-3", read(props.class))}"
		@keydown="${onRootKeyDown}"
	>
		<div role="status" aria-live="polite" class="sr-only">${() => announcement()}</div>
		<div data-slot="month-view-header" class="flex flex-wrap items-center gap-2">
			<div aria-live="polite" class="me-auto text-base font-semibold first-letter:uppercase">${() => monthName(`${month()}-01`)}</div>
			${step(labels.previousMonth, -1, ChevronLeftIcon({ class: "rtl:rotate-180" }))}
			${Button({
				variant: "outline",
				size: "sm",
				onClick: () => look(today()),
				children: labels.today,
			})}
			${step(labels.nextMonth, 1, ChevronRightIcon({ class: "rtl:rotate-180" }))}
			${props.renderHeaderActions === undefined ? null : props.renderHeaderActions()}
		</div>
		<div
			role="grid"
			aria-label="${() => `${props.label}, ${monthName(`${month()}-01`)}`}"
			data-slot="month-view-grid"
			data-dragging="${() => (typeof held()?.over === "string" ? "" : undefined)}"
			class="overflow-hidden rounded-lg border data-dragging:[&_*]:cursor-grabbing"
			@keydown="${onGridKeyDown}"
		>
			<div role="row" class="bg-muted/50 grid grid-cols-7">${weeksOfMonth(
				"2024-01",
				weekStartsOn,
			)[0]?.map(
				(date) =>
					html`<div
						role="columnheader"
						aria-label="${weekdayLong(date)}"
						class="text-muted-foreground truncate px-1 py-1.5 text-center text-xs font-medium @2xl:px-2.5 @2xl:text-start"
					>${weekdayShort(date)}</div>`,
			)}</div>
			${each(
				weeks,
				(week) => week[0] ?? "",
				(week) =>
					html`<div role="row" class="grid grid-cols-7">${week().map(renderCell)}</div>`,
			)}
		</div>
		${() => {
			const entry = waiting();
			return entry === undefined
				? null
				: html`<div data-slot="month-view-moving" class="bg-primary/5 border-primary flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
						<span class="min-w-0 flex-1 break-words">${fill(labels.moving, { title: entry.title })}</span>
						${Button({ variant: "outline", size: "sm", onClick: giveBack, children: labels.cancel })}
					</div>`;
		}}
		<section
			id="${listId}"
			data-slot="month-view-day"
			tabindex="-1"
			aria-label="${() => fullDate(day())}"
			class="flex min-w-0 flex-col gap-1 outline-none"
		>
			<div class="flex min-h-8 items-center gap-2 px-1 text-sm">
				<span aria-hidden="true" class="font-semibold first-letter:uppercase">${() => listDate(day())}</span>
				<span class="text-muted-foreground tabular-nums">${() => (entriesOn(day()).length === 0 ? null : entriesOn(day()).length)}</span>
				<div class="ms-auto flex items-center">${props.renderDayActions === undefined ? null : props.renderDayActions(day)}</div>
			</div>
			<ul role="list" class="divide-y rounded-lg border empty:hidden">${each(
				() => entriesOn(day()),
				(entry) => entry.key,
				renderEntry,
			)}</ul>
			${() => (entriesOn(day()).length === 0 ? html`<p class="text-muted-foreground px-1 text-sm">${labels.empty}</p>` : null)}
		</section>
	</div>`;
});

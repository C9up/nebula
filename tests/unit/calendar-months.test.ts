/**
 * Calendar beyond one month and one day: several months side by side, the
 * `multiple` mode, disabled matchers, week numbers, outside days and the
 * replaceable day button.
 */

import { signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	Calendar,
	CalendarDayButton,
	matchesDate,
	weekNumberOf,
} from "../../src/organisms/Calendar.js";
import { DatePicker } from "../../src/organisms/DatePicker.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const grids = (): HTMLElement[] => [
	...document.querySelectorAll<HTMLElement>("[role=grid]"),
];

const dayIn = (
	grid: Element | undefined,
	day: number,
): HTMLButtonElement | null =>
	[...(grid?.querySelectorAll<HTMLElement>("[role=gridcell]") ?? [])]
		.filter(
			(cell) =>
				cell.getAttribute("data-outside") === null &&
				cell.textContent?.trim() === String(day),
		)[0]
		?.querySelector("button") ?? null;

const flush = (): Promise<void> => new Promise((done) => queueMicrotask(done));

describe("nebula > Calendar numberOfMonths", () => {
	it("draws each month in its own grid, one navigation for all", () => {
		mount(
			Calendar({
				numberOfMonths: 2,
				defaultMonth: new Date(2026, 10, 1),
				locale: "en",
			}),
		);
		const all = grids();
		expect(all).toHaveLength(2);
		const titles = all.map(
			(grid) =>
				document.getElementById(grid.getAttribute("aria-labelledby") ?? "")
					?.textContent,
		);
		expect(titles).toEqual(["November 2026", "December 2026"]);
		expect(document.querySelectorAll("button[aria-label$=month]")).toHaveLength(
			2,
		);

		document
			.querySelector<HTMLElement>("button[aria-label='Next month']")
			?.click();
		const after = grids().map(
			(grid) =>
				document.getElementById(grid.getAttribute("aria-labelledby") ?? "")
					?.textContent,
		);
		expect(after).toEqual(["December 2026", "January 2027"]);
	});

	it("shows a date once: the neighbouring month's days are not repeated", () => {
		mount(
			Calendar({
				numberOfMonths: 2,
				defaultMonth: new Date(2026, 10, 1),
				locale: "en",
			}),
		);
		const labels = [
			...document.querySelectorAll("[data-slot=calendar-day]"),
		].map((button) => button.getAttribute("aria-label"));
		expect(new Set(labels).size).toBe(labels.length);
		expect(document.querySelectorAll("[data-cursor]")).toHaveLength(1);
	});

	it("keeps one tab stop and moves the cursor across the months", async () => {
		mount(
			Calendar({
				numberOfMonths: 2,
				defaultValue: new Date(2026, 10, 30),
				locale: "en",
			}),
		);
		const [first, second] = grids();
		const last = dayIn(first, 30);
		expect(last?.getAttribute("tabindex")).toBe("0");
		last?.focus();
		last?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
		);
		await flush();
		// 1 December sits in the second grid, already on screen: no paging.
		expect(document.activeElement).toBe(dayIn(second, 1));
		expect(grids()[0]?.getAttribute("aria-labelledby")).toBe(
			first?.getAttribute("aria-labelledby"),
		);
	});

	it("pages when the cursor leaves the months shown", async () => {
		mount(
			Calendar({
				numberOfMonths: 2,
				defaultValue: new Date(2026, 11, 31),
				locale: "en",
			}),
		);
		const second = grids()[1];
		const button = dayIn(second, 31);
		button?.focus();
		button?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
		);
		await flush();
		const active = document.activeElement;
		expect(active?.getAttribute("aria-label")).toContain("February 1, 2027");
		const titles = grids().map(
			(grid) =>
				document.getElementById(grid.getAttribute("aria-labelledby") ?? "")
					?.textContent,
		);
		expect(titles).toEqual(["January 2027", "February 2027"]);
	});

	it("stops the arrows at max across all the months shown", () => {
		mount(
			Calendar({
				numberOfMonths: 2,
				defaultMonth: new Date(2026, 10, 1),
				max: new Date(2027, 0, 15),
				locale: "en",
			}),
		);
		const next = document.querySelector<HTMLElement>(
			"button[aria-label='Next month']",
		);
		next?.click();
		expect(next?.getAttribute("aria-disabled")).toBe("true");
		next?.click();
		const titles = grids().map(
			(grid) =>
				document.getElementById(grid.getAttribute("aria-labelledby") ?? "")
					?.textContent,
		);
		expect(titles).toEqual(["December 2026", "January 2027"]);
	});

	it("lets DatePicker open two months", async () => {
		mount(
			DatePicker({ numberOfMonths: 2, defaultValue: new Date(2026, 10, 5) }),
		);
		document
			.querySelector<HTMLElement>("[data-slot=date-picker-trigger]")
			?.click();
		await flush();
		expect(grids()).toHaveLength(2);
	});
});

describe("nebula > Calendar multiple mode", () => {
	it("toggles days and reports the list", () => {
		const reported: number[][] = [];
		mount(
			Calendar({
				mode: "multiple",
				defaultMonth: new Date(2026, 10, 1),
				onValuesChange: (dates) =>
					reported.push(dates.map((date) => date.getDate())),
			}),
		);
		const grid = grids()[0];
		dayIn(grid, 3)?.click();
		dayIn(grid, 9)?.click();
		dayIn(grid, 3)?.click();
		expect(reported).toEqual([[3], [3, 9], [9]]);
		expect(
			dayIn(grid, 9)?.closest("[role=gridcell]")?.getAttribute("aria-selected"),
		).toBe("true");
		expect(
			dayIn(grid, 3)?.closest("[role=gridcell]")?.getAttribute("aria-selected"),
		).toBe("false");
	});

	it("follows a values signal", () => {
		const values = signal<Date[] | undefined>([new Date(2026, 10, 4)]);
		mount(
			Calendar({
				mode: "multiple",
				values,
				defaultMonth: new Date(2026, 10, 1),
			}),
		);
		const grid = grids()[0];
		expect(
			dayIn(grid, 4)?.closest("[role=gridcell]")?.getAttribute("aria-selected"),
		).toBe("true");
		values([new Date(2026, 10, 5)]);
		expect(
			dayIn(grid, 4)?.closest("[role=gridcell]")?.getAttribute("aria-selected"),
		).toBe("false");
		expect(
			dayIn(grid, 5)?.closest("[role=gridcell]")?.getAttribute("aria-selected"),
		).toBe("true");
	});

	it("stops adding at maxSelected and removing at minSelected", () => {
		const reported: number[][] = [];
		mount(
			Calendar({
				mode: "multiple",
				defaultValues: [new Date(2026, 10, 2)],
				minSelected: 1,
				maxSelected: 2,
				onValuesChange: (dates) =>
					reported.push(dates.map((date) => date.getDate())),
			}),
		);
		const grid = grids()[0];
		dayIn(grid, 2)?.click();
		expect(reported).toEqual([]);
		dayIn(grid, 6)?.click();
		expect(reported).toEqual([[2, 6]]);
		expect(dayIn(grid, 7)?.disabled).toBe(true);
		dayIn(grid, 7)?.click();
		expect(reported).toHaveLength(1);
		dayIn(grid, 6)?.click();
		expect(reported).toEqual([[2, 6], [2]]);
		expect(dayIn(grid, 7)?.disabled).toBe(false);
	});
});

describe("nebula > Calendar disabled matchers", () => {
	const day = (n: number): Date => new Date(2026, 10, n);

	it("reads every matcher form", () => {
		expect(matchesDate(day(3), true)).toBe(true);
		expect(matchesDate(day(3), day(3))).toBe(true);
		expect(matchesDate(day(3), [day(4), day(3)])).toBe(true);
		expect(matchesDate(day(3), { from: day(2), to: day(4) })).toBe(true);
		expect(matchesDate(day(5), { from: day(2), to: day(4) })).toBe(false);
		expect(matchesDate(day(3), { before: day(4) })).toBe(true);
		expect(matchesDate(day(4), { before: day(4) })).toBe(false);
		expect(matchesDate(day(5), { after: day(4) })).toBe(true);
		expect(matchesDate(day(3), { after: day(2), before: day(5) })).toBe(true);
		expect(matchesDate(day(2), { after: day(2), before: day(5) })).toBe(false);
		// 3 November 2026 is a Tuesday.
		expect(matchesDate(day(3), { dayOfWeek: [2] })).toBe(true);
		expect(matchesDate(day(3), { dayOfWeek: 3 })).toBe(false);
		expect(matchesDate(day(3), (date) => date.getDate() === 3)).toBe(true);
		expect(
			matchesDate(day(3), [{ dayOfWeek: [0, 6] }, { before: day(1) }]),
		).toBe(false);
		expect(matchesDate(day(3), undefined)).toBe(false);
	});

	it("disables the matched days in the grid", () => {
		mount(
			Calendar({
				defaultMonth: new Date(2026, 10, 1),
				disabled: [
					{ dayOfWeek: [0, 6] },
					day(12),
					{ from: day(16), to: day(18) },
				],
			}),
		);
		const grid = grids()[0];
		for (const n of [1, 7, 8, 12, 16, 17, 18])
			expect(dayIn(grid, n)?.disabled).toBe(true);
		for (const n of [2, 13, 19]) expect(dayIn(grid, n)?.disabled).toBe(false);
	});
});

describe("nebula > Calendar showOutsideDays, week numbers", () => {
	it("leaves outside days empty when turned off", () => {
		mount(
			Calendar({ defaultMonth: new Date(2026, 10, 1), showOutsideDays: false }),
		);
		const outside = document.querySelectorAll(
			"[role=gridcell][data-outside=true]",
		);
		expect(outside).toHaveLength(0);
		expect(document.querySelectorAll("[data-slot=calendar-day]")).toHaveLength(
			30,
		);
	});

	it("draws a week-number column", () => {
		mount(
			Calendar({
				defaultMonth: new Date(2026, 10, 1),
				showWeekNumber: true,
				weekStartsOn: 1,
				locale: "en",
			}),
		);
		const numbers = [...document.querySelectorAll("[role=rowheader]")].map(
			(cell) => cell.textContent,
		);
		expect(numbers).toEqual(["44", "45", "46", "47", "48", "49"]);
	});

	it("numbers weeks by ISO rules", () => {
		expect(weekNumberOf(new Date(2026, 0, 1))).toBe(1);
		expect(weekNumberOf(new Date(2026, 11, 31))).toBe(53);
		expect(weekNumberOf(new Date(2027, 0, 7))).toBe(1);
	});
});

describe("nebula > Calendar components.DayButton", () => {
	it("replaces the day button and keeps the calendar's behaviour", () => {
		const picked: number[] = [];
		mount(
			Calendar({
				defaultMonth: new Date(2026, 10, 1),
				locale: "en",
				onValueChange: (date) => picked.push(date.getDate()),
				components: {
					DayButton: (props) =>
						CalendarDayButton({
							...props,
							children: [
								props.day.date.getDate(),
								props.day.outside ? null : `$${100 + props.day.date.getDate()}`,
							],
						}),
				},
			}),
		);
		const button = document.querySelector<HTMLButtonElement>(
			"[aria-label='Tuesday, November 10, 2026']",
		);
		expect(button?.textContent).toContain("$110");
		expect(button?.getAttribute("data-slot")).toBe("calendar-day");
		button?.click();
		expect(picked).toEqual([10]);
		expect(
			button?.closest("[role=gridcell]")?.getAttribute("aria-selected"),
		).toBe("true");
		expect(button?.getAttribute("data-selected-single")).toBe("true");
	});
});

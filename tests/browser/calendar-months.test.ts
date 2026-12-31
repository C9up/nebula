/**
 * Calendar in Chromium: two months side by side on a wide screen and stacked
 * on a narrow one, the keyboard crossing from one month to the next, and the
 * "price under the day" button laid out under the number.
 */

import "../../nebula.css";
import { html, render } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	Calendar,
	CalendarDayButton,
	type CalendarProps,
} from "../../src/organisms/Calendar.js";

let host: HTMLElement;
const cleanups: (() => void)[] = [];

beforeEach(() => {
	host = document.createElement("div");
	document.body.appendChild(host);
});

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
});

const frame = (): Promise<void> =>
	new Promise((resolve) => requestAnimationFrame(() => resolve()));

const grids = (): HTMLElement[] => [
	...host.querySelectorAll<HTMLElement>("[role=grid]"),
];

function mountCalendar(props: CalendarProps): void {
	cleanups.push(render(Calendar({ locale: "en", ...props }), host));
}

function press(key: string): void {
	document.activeElement?.dispatchEvent(
		new KeyboardEvent("keydown", { key, bubbles: true }),
	);
}

describe("Calendar in Chromium", () => {
	it("puts the months side by side on a wide screen, stacked on a narrow one", async () => {
		mountCalendar({ numberOfMonths: 2, defaultMonth: new Date(2026, 10, 1) });
		await frame();
		const [first, second] = grids().map((grid) => grid.getBoundingClientRect());
		if (first === undefined || second === undefined)
			throw new Error("no grids");
		const wide = window.matchMedia("(min-width: 768px)").matches;
		if (wide) {
			expect(second.left).toBeGreaterThanOrEqual(first.right - 1);
			expect(Math.abs(second.top - first.top)).toBeLessThan(2);
		} else {
			expect(second.top).toBeGreaterThanOrEqual(first.bottom - 1);
			expect(Math.abs(second.left - first.left)).toBeLessThan(2);
		}
	});

	it("moves the real focus from the last day of a month into the next", async () => {
		mountCalendar({
			numberOfMonths: 2,
			defaultValue: new Date(2026, 10, 30),
		});
		await frame();
		const stop = host.querySelector<HTMLElement>("[data-cursor]");
		expect(stop?.getAttribute("aria-label")).toContain("November 30, 2026");
		stop?.focus();
		press("ArrowRight");
		await frame();
		const active = document.activeElement;
		expect(active?.getAttribute("aria-label")).toContain("December 1, 2026");
		expect(active?.closest("[role=grid]")).toBe(grids()[1]);
		press("ArrowDown");
		await frame();
		expect(document.activeElement?.getAttribute("aria-label")).toContain(
			"December 8, 2026",
		);
		// Tab order: one stop in the whole calendar.
		expect(
			host.querySelectorAll("[data-slot=calendar-day][tabindex='0']"),
		).toHaveLength(1);
	});

	it("draws a price under the day number", async () => {
		mountCalendar({
			defaultMonth: new Date(2026, 10, 1),
			components: {
				DayButton: (props) =>
					CalendarDayButton({
						...props,
						children: [
							props.day.date.getDate(),
							props.day.outside
								? null
								: html`<span>$${100 + props.day.date.getDate()}</span>`,
						],
					}),
			},
		});
		await frame();
		const button = host.querySelector<HTMLElement>(
			"[aria-label='Tuesday, November 10, 2026']",
		);
		const price = button?.querySelector("span");
		expect(price?.textContent).toBe("$110");
		const outer = button?.getBoundingClientRect();
		const under = price?.getBoundingClientRect();
		if (outer === undefined || under === undefined)
			throw new Error("no layout");
		// The span sits inside the button, below the number's line.
		expect(under.top).toBeGreaterThan(outer.top + 4);
		expect(under.bottom).toBeLessThanOrEqual(outer.bottom + 1);
	});

	const focusedName = () =>
		document.activeElement?.getAttribute("aria-label") ?? "";

	async function focusStop(): Promise<void> {
		await frame();
		host.querySelector<HTMLElement>("[data-cursor]")?.focus();
	}

	async function keys(...pressed: string[]): Promise<string> {
		for (const key of pressed) {
			press(key);
			await frame();
		}
		return focusedName();
	}

	it("passes over a disabled day, there and back", async () => {
		mountCalendar({
			numberOfMonths: 2,
			defaultValue: new Date(2026, 10, 30),
			disabled: [new Date(2026, 11, 1)],
		});
		await focusStop();
		expect(await keys("ArrowRight")).toContain("December 2, 2026");
		expect(await keys("ArrowRight", "ArrowRight")).toContain(
			"December 4, 2026",
		);
		expect(await keys("ArrowLeft", "ArrowLeft", "ArrowLeft")).toContain(
			"November 30, 2026",
		);
	});

	it("passes over weekends and a whole month, by day and by week", async () => {
		mountCalendar({
			defaultValue: new Date(2026, 10, 27),
			disabled: [
				{ dayOfWeek: [0, 6] },
				{ from: new Date(2026, 11, 1), to: new Date(2026, 11, 31) },
			],
		});
		await focusStop();
		expect(await keys("ArrowRight")).toContain("November 30, 2026");
		expect(await keys("ArrowRight")).toContain("January 1, 2027");
		expect(await keys("ArrowLeft")).toContain("November 30, 2026");
		expect(await keys("ArrowDown")).toContain("January 4, 2027");
		expect(await keys("ArrowUp")).toContain("November 30, 2026");
	});

	it("lands Home, End, PageUp and PageDown on a day that can take the focus", async () => {
		mountCalendar({
			defaultValue: new Date(2026, 9, 14),
			weekStartsOn: 0,
			disabled: [
				{ dayOfWeek: [0, 6] },
				new Date(2026, 10, 16),
				{ from: new Date(2026, 11, 1), to: new Date(2026, 11, 31) },
			],
		});
		await focusStop();
		expect(await keys("Home")).toContain("October 12, 2026");
		expect(await keys("End")).toContain("October 16, 2026");
		expect(await keys("PageDown")).toContain("November 17, 2026");
		expect(await keys("PageDown")).toContain("January 18, 2027");
		expect(await keys("PageUp")).toContain("November 18, 2026");
	});

	it("stays put when nothing further on can take the focus", async () => {
		mountCalendar({
			defaultValue: new Date(2026, 10, 10),
			max: new Date(2026, 10, 12),
			min: new Date(2026, 10, 9),
			disabled: new Date(2026, 10, 12),
		});
		await focusStop();
		expect(await keys("ArrowRight", "ArrowRight")).toContain("November 11,");
		expect(await keys("ArrowDown", "PageDown", "End")).toContain(
			"November 11,",
		);
		expect(await keys("Home")).toContain("November 9,");
		expect(await keys("ArrowLeft", "ArrowUp", "PageUp")).toContain(
			"November 9,",
		);
	});

	it("ends its search when every day is disabled", async () => {
		mountCalendar({ defaultValue: new Date(2026, 10, 10), disabled: true });
		await frame();
		const grid = grids()[0];
		for (const key of ["ArrowRight", "ArrowUp", "PageDown", "Home", "End"]) {
			grid?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
		}
		expect(host.textContent).toContain("November 2026");
	});

	it("keeps a reachable day in the tab order", async () => {
		mountCalendar({
			defaultValue: new Date(2026, 10, 10),
			disabled: { before: new Date(2026, 10, 18) },
		});
		await frame();
		const stops = host.querySelectorAll<HTMLButtonElement>(
			"[data-slot=calendar-day][tabindex='0']",
		);
		expect(stops).toHaveLength(1);
		expect(stops[0]?.disabled).toBe(false);
		expect(stops[0]?.getAttribute("aria-label")).toContain("November 18,");
	});

	it("moves between the picked days once multiple is at its max", async () => {
		const picks: Date[][] = [];
		mountCalendar({
			mode: "multiple",
			maxSelected: 2,
			defaultValues: [new Date(2026, 10, 10), new Date(2026, 10, 20)],
			onValuesChange: (days) => picks.push(days),
		});
		await focusStop();
		expect(await keys("ArrowRight")).toContain("November 20,");
		expect(await keys("ArrowRight")).toContain("November 20,");
		expect(await keys("ArrowLeft")).toContain("November 10,");
		// Dropping a day frees the others again.
		await keys("Enter");
		expect(picks.at(-1)).toHaveLength(1);
		expect(await keys("ArrowRight")).toContain("November 11,");
	});

	it("never picks a disabled day by click, Enter or Space", async () => {
		const picks: Date[] = [];
		mountCalendar({
			defaultValue: new Date(2026, 10, 10),
			disabled: new Date(2026, 10, 11),
			onValueChange: (day) => picks.push(day),
		});
		await focusStop();
		const off = host.querySelector<HTMLButtonElement>(
			"[aria-label='Wednesday, November 11, 2026']",
		);
		off?.click();
		off?.focus();
		await keys("ArrowRight", "ArrowLeft", "Enter", " ");
		expect(off?.disabled).toBe(true);
		expect(picks.map((day) => day.getDate())).not.toContain(11);
	});
});

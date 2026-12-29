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
});

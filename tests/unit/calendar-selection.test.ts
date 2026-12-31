/**
 * Single-mode selection without a `value`: the calendar keeps the clicked day
 * itself, as react-day-picker does when it has no `selected`.
 */

import { signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import { Calendar, matchesDate } from "../../src/organisms/Calendar.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const cellOf = (day: number): Element | null =>
	[...document.querySelectorAll("[role=gridcell]")].find(
		(cell) =>
			cell.getAttribute("data-outside") === null &&
			cell.textContent?.trim() === String(day),
	) ?? null;

function click(day: number): void {
	const button = cellOf(day)?.querySelector("button");
	button?.click();
}

describe("nebula > Calendar single selection", () => {
	it("keeps the clicked day when it has no value", () => {
		mount(Calendar({ defaultMonth: new Date(2026, 10, 1) }));
		click(12);
		expect(cellOf(12)?.getAttribute("aria-selected")).toBe("true");
		click(20);
		expect(cellOf(12)?.getAttribute("aria-selected")).toBe("false");
		expect(cellOf(20)?.getAttribute("aria-selected")).toBe("true");
	});

	it("starts on defaultValue and moves away from it on a click", () => {
		mount(Calendar({ defaultValue: new Date(2026, 10, 5) }));
		expect(cellOf(5)?.getAttribute("aria-selected")).toBe("true");
		click(9);
		expect(cellOf(5)?.getAttribute("aria-selected")).toBe("false");
		expect(cellOf(9)?.getAttribute("aria-selected")).toBe("true");
	});

	it("draws the caller's value while it is defined", () => {
		const day = signal<Date | undefined>(new Date(2026, 10, 3));
		const picked: Date[] = [];
		mount(
			Calendar({
				value: day,
				defaultMonth: new Date(2026, 10, 1),
				onValueChange: (date) => picked.push(date),
			}),
		);
		click(14);
		// The caller did not write the signal back: its day stays drawn.
		expect(picked.map((date) => date.getDate())).toEqual([14]);
		expect(cellOf(3)?.getAttribute("aria-selected")).toBe("true");
		expect(cellOf(14)?.getAttribute("aria-selected")).toBe("false");
	});
});

describe("a reversed span", () => {
	it("is the same span, as in react-day-picker", () => {
		const span = { from: new Date(2026, 10, 12), to: new Date(2026, 10, 10) };
		expect(
			[9, 10, 11, 12, 13].map((day) =>
				matchesDate(new Date(2026, 10, day), span),
			),
		).toEqual([false, true, true, true, false]);
	});
});

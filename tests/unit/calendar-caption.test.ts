/**
 * The calendar as react-day-picker draws it for shadcn: two-letter weekday
 * headers, only the weeks a month touches, and the month and year dropdowns
 * of `captionLayout="dropdown"`.
 */

import { afterEach, describe, expect, it } from "vitest";
import { Calendar, monthGrid } from "../../src/organisms/Calendar.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const headers = (): string[] =>
	[...document.querySelectorAll("[role=columnheader]")].map(
		(header) => header.textContent ?? "",
	);

function select(label: string): HTMLSelectElement | null {
	const element = document.querySelector(`select[aria-label="${label}"]`);
	return element instanceof HTMLSelectElement ? element : null;
}

function pick(element: HTMLSelectElement | null, value: string): void {
	if (element === null) return;
	element.value = value;
	element.dispatchEvent(new Event("change", { bubbles: true }));
}

const caption = (): string =>
	document.querySelector("[aria-live=polite]")?.textContent ?? "";

describe("nebula > Calendar caption and grid", () => {
	it("writes the weekdays in two letters and names them in full", () => {
		mount(Calendar({ locale: "fr-CH", weekStartsOn: 1 }));
		expect(headers()).toEqual(["lu", "ma", "me", "je", "ve", "sa", "di"]);
		expect(
			document.querySelector("[role=columnheader]")?.getAttribute("aria-label"),
		).toBe("lundi");
	});

	it("draws only the weeks the month touches, unless asked for six", () => {
		// November 2026 starts on a Sunday: six Monday-first weeks, five
		// Sunday-first ones.
		expect(monthGrid(new Date(2026, 10, 1), 0, false)).toHaveLength(35);
		expect(monthGrid(new Date(2026, 10, 1), 1, false)).toHaveLength(42);
		// February 2026 starts on a Sunday and has 28 days: exactly four weeks.
		expect(monthGrid(new Date(2026, 1, 1), 0, false)).toHaveLength(28);

		mount(Calendar({ defaultMonth: new Date(2026, 1, 1), weekStartsOn: 0 }));
		expect(document.querySelectorAll("[role=gridcell]")).toHaveLength(28);
	});

	it("keeps six weeks with fixedWeeks", () => {
		mount(
			Calendar({
				defaultMonth: new Date(2026, 1, 1),
				weekStartsOn: 0,
				fixedWeeks: true,
			}),
		);
		expect(document.querySelectorAll("[role=gridcell]")).toHaveLength(42);
	});

	it("jumps to a month and a year from the dropdowns", () => {
		mount(
			Calendar({
				captionLayout: "dropdown",
				locale: "en-US",
				defaultMonth: new Date(2026, 10, 1),
			}),
		);
		pick(select("Choose the Month"), "2");
		expect(caption()).toBe("March 2026");
		pick(select("Choose the Year"), "1990");
		expect(caption()).toBe("March 1990");
	});

	it("offers a hundred years back to this year by default, or min to max", () => {
		mount(Calendar({ captionLayout: "dropdown-years" }));
		const years = select("Choose the Year");
		const thisYear = new Date().getFullYear();
		expect(years?.options[0]?.value).toBe(String(thisYear - 100));
		expect(years?.options[years.options.length - 1]?.value).toBe(
			String(thisYear),
		);
		document.body.innerHTML = "";

		mount(
			Calendar({
				captionLayout: "dropdown",
				min: new Date(2026, 3, 10),
				max: new Date(2027, 1, 5),
				defaultMonth: new Date(2026, 5, 1),
			}),
		);
		expect(
			[...(select("Choose the Year")?.options ?? [])].map((o) => o.value),
		).toEqual(["2026", "2027"]);
		// Before April 2026 is out of reach.
		expect(select("Choose the Month")?.options[2]?.disabled).toBe(true);
		expect(select("Choose the Month")?.options[3]?.disabled).toBe(false);
	});

	it("keeps the same select, and the focus, after a pick", () => {
		mount(
			Calendar({
				captionLayout: "dropdown",
				locale: "en-US",
				defaultMonth: new Date(2026, 10, 1),
			}),
		);
		const years = select("Choose the Year");
		const months = select("Choose the Month");
		years?.focus();
		pick(years, "1974");
		pick(months, "1");
		expect(caption()).toBe("February 1974");
		expect(select("Choose the Year")).toBe(years);
		expect(select("Choose the Month")).toBe(months);
		expect(document.activeElement).toBe(years);
		expect(years?.value).toBe("1974");
		expect(months?.value).toBe("1");
		// The arrows move the dropdowns' values with the month.
		document
			.querySelector<HTMLButtonElement>("button[aria-label='Previous month']")
			?.click();
		expect(caption()).toBe("January 1974");
		expect(select("Choose the Month")).toBe(months);
		expect(months?.value).toBe("0");
	});

	it("picks and moves from the day Tab lands on, not the cursor left behind", () => {
		let picked: Date | undefined;
		mount(
			Calendar({
				captionLayout: "dropdown",
				locale: "en-US",
				defaultMonth: new Date(2026, 10, 1),
				onValueChange: (date) => {
					picked = date;
				},
			}),
		);
		pick(select("Choose the Year"), "1974");
		pick(select("Choose the Month"), "1");
		const first = document.querySelector<HTMLButtonElement>(
			"[data-slot=calendar-day][tabindex='0']",
		);
		expect(first?.getAttribute("aria-label")).toContain("February 1, 1974");
		first?.focus();
		first?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
		);
		const second = document.querySelector<HTMLButtonElement>(
			"[data-slot=calendar-day][tabindex='0']",
		);
		expect(second?.getAttribute("aria-label")).toContain("February 2, 1974");
		second?.focus();
		second?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
		);
		expect(picked?.getFullYear()).toBe(1974);
		expect(picked?.getMonth()).toBe(1);
		expect(picked?.getDate()).toBe(2);
	});

	it("follows the year when it rules months out", () => {
		mount(
			Calendar({
				captionLayout: "dropdown",
				min: new Date(2026, 3, 10),
				max: new Date(2027, 1, 5),
				defaultMonth: new Date(2026, 5, 1),
			}),
		);
		const months = select("Choose the Month");
		pick(select("Choose the Year"), "2027");
		// 2027 ends in February.
		expect(months?.options[1]?.disabled).toBe(false);
		expect(months?.options[2]?.disabled).toBe(true);
		expect(months?.options[5]?.disabled).toBe(true);
	});

	it("keeps a day tabbable after the arrows page away from the cursor", () => {
		mount(Calendar({ defaultMonth: new Date(2026, 10, 1), locale: "en-US" }));
		document
			.querySelector<HTMLButtonElement>("button[aria-label='Next month']")
			?.click();
		const tabbable = document.querySelectorAll(
			"[data-slot=calendar-day][tabindex='0']",
		);
		expect(tabbable).toHaveLength(1);
		expect(tabbable[0]?.getAttribute("aria-label")).toContain("December 1");
	});
});

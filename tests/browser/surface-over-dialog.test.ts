/**
 * A surface opened from inside a Sheet, in Chromium: it is portalled out of the
 * Sheet's container, so the Sheet's focus trap used to pull the focus back and
 * the surface closed as it opened.
 */

import "../../nebula.css";
import { html, render, type TemplateResult } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { DatePicker } from "../../src/organisms/DatePicker.js";
import { DateTimePicker } from "../../src/organisms/DateTimePicker.js";
import {
	Sheet,
	SheetContent,
	SheetTitle,
	SheetTrigger,
} from "../../src/organisms/Sheet.js";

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

function find(selector: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

function openSheet(body: () => TemplateResult): void {
	cleanups.push(
		render(
			html`<button id="behind">Behind</button>${Sheet({
				children: () =>
					html`${SheetTrigger({ children: "Edit" })}${SheetContent({
						children: () => html`${SheetTitle({ children: "Edit" })}${body()}`,
					})}`,
			})}`,
			host,
		),
	);
	find("[data-slot=sheet-trigger]").click();
}

describe("a surface over a Sheet", () => {
	it.each([
		["date-time-picker", () => DateTimePicker({})],
		["date-picker", () => DatePicker({})],
	])("%s opens, takes the focus and gives it back", async (slot, picker) => {
		openSheet(picker);
		await userEvent.click(find(`[data-slot=${slot}-trigger]`));

		const content = find(`[data-slot=${slot}-content]`);
		expect(content.getAttribute("data-state")).toBe("open");
		expect(content.contains(document.activeElement)).toBe(true);

		await userEvent.keyboard("{Escape}");
		expect(content.getAttribute("data-state")).toBe("closed");
		expect(document.activeElement).toBe(find(`[data-slot=${slot}-trigger]`));
	});

	it("still keeps the focus off the page behind", async () => {
		openSheet(() => DateTimePicker({}));
		await userEvent.click(find("[data-slot=date-time-picker-trigger]"));
		find("#behind").focus();
		expect(
			find("[data-slot=sheet-content]").contains(document.activeElement),
		).toBe(true);
	});
});

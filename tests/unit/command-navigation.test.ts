/**
 * The palette's keyboard and its disabled items, as cmdk: a disabled item that
 * matches stays on screen but the highlight skips it, the arrows stop at the
 * ends unless `loop` is set, and Home and End reach the first and last match.
 */

import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "../../src/organisms/Command.js";
import { CommandDialog } from "../../src/organisms/CommandDialog.js";
import { mount, press, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

function palette(loop?: boolean) {
	return mount(
		Command({
			...(loop === undefined ? {} : { loop }),
			children: () =>
				html`${CommandInput({})}${CommandList({
					children: () =>
						html`${CommandEmpty({ children: "No results found." })}${CommandGroup(
							{
								heading: "Suggestions",
								children: () =>
									html`${CommandItem({ value: "calendar", children: "Calendar" })}${CommandItem(
										{ value: "emoji", children: "Search Emoji" },
									)}${CommandItem({
										value: "calculator",
										children: "Calculator",
										disabled: true,
									})}`,
							},
						)}`,
				})}`,
		}),
	);
}

const input = (): HTMLInputElement | null =>
	document.querySelector<HTMLInputElement>("[data-slot='command-input']");

function highlighted(): string {
	const id = input()?.getAttribute("aria-activedescendant") ?? "";
	return document.getElementById(id)?.textContent ?? "";
}

function search(text: string): void {
	const field = input();
	if (field === null) return;
	field.value = text;
	field.dispatchEvent(new Event("input", { bubbles: true }));
}

const item = (text: string): Element | undefined =>
	[...document.querySelectorAll("[data-slot='command-item']")].find(
		(element) => element.textContent === text,
	);

describe("Command > keyboard and disabled items", () => {
	it("shows a disabled item that matches, and the highlight skips it", async () => {
		palette();
		await tick();
		expect(item("Calculator")?.hasAttribute("hidden")).toBe(false);
		expect(item("Calculator")?.getAttribute("aria-disabled")).toBe("true");
		input()?.dispatchEvent(press("ArrowDown"));
		expect(highlighted()).toBe("Search Emoji");
		input()?.dispatchEvent(press("ArrowDown"));
		expect(highlighted()).toBe("Search Emoji");
	});

	it("keeps the group and hides the empty state for a disabled match", async () => {
		palette();
		await tick();
		search("calc");
		expect(item("Calculator")?.hasAttribute("hidden")).toBe(false);
		expect(
			document
				.querySelector("[data-slot='command-group']")
				?.hasAttribute("hidden"),
		).toBe(false);
		expect(
			document
				.querySelector("[data-slot='command-empty']")
				?.hasAttribute("hidden"),
		).toBe(true);
		// Nothing to highlight: Enter runs nothing.
		expect(input()?.getAttribute("aria-activedescendant")).toBeNull();
	});

	it("stops at the ends without loop", async () => {
		palette();
		await tick();
		input()?.dispatchEvent(press("ArrowUp"));
		expect(highlighted()).toBe("Calendar");
	});

	it("wraps with loop", async () => {
		palette(true);
		await tick();
		input()?.dispatchEvent(press("ArrowUp"));
		expect(highlighted()).toBe("Search Emoji");
		input()?.dispatchEvent(press("ArrowDown"));
		expect(highlighted()).toBe("Calendar");
	});

	it("reaches the first and the last match with Home and End", async () => {
		palette();
		await tick();
		input()?.dispatchEvent(press("End"));
		expect(highlighted()).toBe("Search Emoji");
		input()?.dispatchEvent(press("Home"));
		expect(highlighted()).toBe("Calendar");
	});
});

describe("CommandDialog > loop", () => {
	it("hands loop to its palette", async () => {
		// The props extend Command's, so `loop` type-checks here: dropping it
		// on the way down would leave the dialog's arrows stopped at the ends.
		const view = mount(
			CommandDialog({
				defaultOpen: true,
				loop: true,
				children: () =>
					html`${CommandInput({})}${CommandList({
						children: () =>
							html`${CommandItem({ value: "calendar", children: "Calendar" })}${CommandItem(
								{ value: "emoji", children: "Search Emoji" },
							)}`,
					})}`,
			}),
		);
		await tick();
		input()?.dispatchEvent(press("ArrowUp"));
		expect(highlighted()).toBe("Search Emoji");
		view.dispose();
	});
});

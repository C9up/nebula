/// <reference lib="dom" />
/** Popover and Select where there is no DOM to ask: an app drawn by orbit. */
import { html, signal, type TemplateResult } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "../../src/organisms/Popover.js";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectItems,
	type SelectPosition,
	SelectTrigger,
	SelectValue,
} from "../../src/organisms/Select.js";
import { orbitPlatform, usePlatform } from "../../src/primitives/platform.js";
import { press as keydown, type Mounted, mount } from "./helpers.js";
import { type PlayedOrbit, playOrbit } from "./orbit-parts.js";

let orbit: PlayedOrbit;
let view: Mounted;
const chosen = vi.fn<(value: string) => void>();

beforeEach(() => {
	chosen.mockClear();
	orbit = playOrbit();
	usePlatform(orbitPlatform(orbit));
});

afterEach(() => {
	view.dispose();
	usePlatform(null);
});

function show(template: TemplateResult): void {
	view = mount(template);
}

function get(selector: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

const focused = () => document.activeElement;
const type = (...keys: string[]) => {
	for (const key of keys) focused()?.dispatchEvent(keydown(key));
};
const option = (value: string) => get(`[data-value="${value}"]`);

function plans(
	more: () => boolean = () => false,
	position?: SelectPosition,
): TemplateResult {
	return Select({
		defaultValue: "pro",
		onValueChange: chosen,
		children: () => html`${SelectTrigger({ children: SelectValue({}) })}
			${SelectContent({
				position,
				children: () =>
					html`${SelectGroup({
						children: () =>
							html`${SelectItem({ value: "free", children: "Free" })}${SelectItem({ value: "team", children: "Team", disabled: true })}${() => (more() ? SelectItem({ value: "max", children: "Max" }) : null)}${SelectItem({ value: "pro", children: "Pro" })}`,
					})}`,
			})}`,
	});
}

describe("Popover without a DOM", () => {
	const popover = (modal = false) =>
		Popover({
			children: () => html`${PopoverTrigger({ children: "Open" })}
				${PopoverContent({ modal, children: () => html`<input />${plans()}` })}`,
		});
	const panel = () => document.querySelector("[data-slot=popover-content]");

	it("puts the focus in its first field, and gives it back on Escape", () => {
		show(popover());
		const trigger = get("[data-slot=popover-trigger]");
		trigger.click();
		expect(focused()).toBe(get("[data-slot=popover-content] input"));
		expect(orbit.places()[0]).toMatchObject({ x: expect.any(Number) });
		expect(orbit.places()[0]).not.toHaveProperty("maxHeight");
		type("Escape");
		expect(panel()).toBeNull();
		expect(focused()).toBe(trigger);
	});

	it("keeps the keyboard inside when modal", () => {
		show(popover(true));
		get("[data-slot=popover-trigger]").click();
		expect(panel()?.getAttribute("aria-modal")).toBe("true");
	});

	it("stays while the select in it is used, and closes with it", () => {
		show(popover());
		get("[data-slot=popover-trigger]").click();
		const trigger = get("[data-slot=select-trigger]");
		trigger.click();
		orbit.pressOn(option("free"));
		expect(trigger.dataset.state).toBe("open");
		type("Escape");
		expect(trigger.dataset.state).toBe("closed");
		expect(panel()).not.toBeNull();
		trigger.click();
		orbit.pressOn(get("[data-slot=popover-content] input"));
		expect(trigger.dataset.state).toBe("closed");
		expect(panel()).not.toBeNull();
		trigger.click();
		orbit.pressOn(document.body);
		expect(panel()).toBeNull();
	});
});

describe("Select without a DOM", () => {
	const trigger = () => get("[data-slot=select-trigger]");

	it("walks its options with the focus on them, and picks one", () => {
		show(plans());
		expect(orbit.places()).toEqual([null]);
		trigger().focus();
		type("Enter");
		expect(orbit.places()[0]).toMatchObject({ width: 100 });
		expect(focused()).toBe(option("pro"));
		type("ArrowUp");
		expect(focused()).toBe(option("free"));
		type("p");
		expect(focused()).toBe(option("pro"));
		type("Home", "Enter");
		expect(chosen.mock.calls).toEqual([["free"]]);
		// Where it was, for its exit to play.
		expect(orbit.places()).toMatchObject([{ width: 100, leaving: true }]);
		expect(focused()).toBe(trigger());
		expect(trigger().textContent).toContain("Free");
	});

	it("follows the mouse, not a list that slides under it", () => {
		show(plans());
		trigger().click();
		const enter = (moved: boolean) =>
			option("free").dispatchEvent(
				Object.assign(new MouseEvent("mouseenter"), { moved }),
			);
		enter(false);
		expect(focused()).toBe(option("pro"));
		enter(true);
		expect(focused()).toBe(option("free"));
		expect(option("free").dataset.highlighted).toBe("");
		option("free").click();
		expect(chosen.mock.calls).toEqual([["free"]]);
	});

	it("leaves the focus to what is pressed elsewhere", () => {
		show(html`${plans()}<input id="other" />`);
		trigger().click();
		get("#other").focus();
		orbit.pressOn(get("#other"));
		expect(trigger().dataset.state).toBe("closed");
		expect(focused()).toBe(get("#other"));
	});

	it("walks an option a signal added, in its place", () => {
		const more = signal(false);
		show(plans(more, "popper"));
		more(true);
		trigger().focus();
		type("Enter", "ArrowUp");
		expect(focused()).toBe(option("max"));
	});

	it("takes its options as data", () => {
		const items = signal(["a", "b", "c"]);
		show(
			Select({
				onValueChange: chosen,
				children: () => html`${SelectTrigger({ children: SelectValue({}) })}
					${SelectContent({
						children: () =>
							html`${SelectItem({ value: "0", children: "None" })}${SelectItems<string>(
								{
									items,
									value: (item) => item,
									group: (item) => (item === "c" ? "Last" : "First"),
								},
							)}`,
					})}`,
			}),
		);
		trigger().focus();
		type("Enter", "ArrowDown", "ArrowDown", "Enter");
		items(["a", "c", "d"]);
		type("Enter", "End", "Enter");
		expect(chosen.mock.calls).toEqual([["b"], ["d"]]);
		expect(trigger().textContent).toContain("d");
	});

	it("takes its list away with it", () => {
		show(plans());
		trigger().click();
		view.dispose();
		expect(orbit.places()).toEqual([]);
	});
});

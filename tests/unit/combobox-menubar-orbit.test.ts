/// <reference lib="dom" />
/** Combobox and Menubar where there is no DOM to ask: an app drawn by orbit. */
import { html, type TemplateResult } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	Combobox,
	ComboboxChip,
	ComboboxChips,
	ComboboxChipsInput,
	ComboboxContent,
	ComboboxInput,
	ComboboxItem,
	ComboboxList,
	ComboboxTrigger,
	ComboboxValue,
} from "../../src/organisms/Combobox.js";
import {
	Menubar,
	MenubarContent,
	MenubarItem,
	MenubarMenu,
	MenubarSub,
	MenubarSubContent,
	MenubarSubTrigger,
	MenubarTrigger,
} from "../../src/organisms/Menubar.js";
import { orbitPlatform, usePlatform } from "../../src/primitives/platform.js";
import { press as keydown, type Mounted, mount } from "./helpers.js";
import { type PlayedOrbit, playOrbit } from "./orbit-parts.js";

let orbit: PlayedOrbit;
let view: Mounted;
const chosen = vi.fn<(value: unknown) => void>();

beforeEach(() => {
	chosen.mockClear();
	orbit = playOrbit();
	usePlatform(orbitPlatform(orbit));
});

afterEach(() => {
	view.dispose();
	usePlatform(null);
});

function get<T extends HTMLElement = HTMLElement>(selector: string): T {
	const found = document.querySelector<T>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}
const focused = () => document.activeElement;
const type = (...keys: string[]) => {
	for (const key of keys) focused()?.dispatchEvent(keydown(key));
};
const field = () => get<HTMLInputElement>("input[role=combobox]");
function write(text: string): void {
	field().value = text;
	field().dispatchEvent(new Event("input", { bubbles: true }));
}
const shown = () =>
	[...document.querySelectorAll<HTMLElement>("[role=option]")]
		.filter((option) => !option.hidden)
		.map((option) => option.dataset.value);
const lit = () => get("[data-highlighted]").dataset.value;

const fruits = ["Apple", "Banana", "Cherry", "Melon"];
const items = (): TemplateResult[] =>
	fruits.map((name) =>
		ComboboxItem({ value: name, children: name, disabled: name === "Cherry" }),
	);

describe("Combobox without a DOM", () => {
	const plain = () =>
		Combobox({
			onValueChange: chosen,
			children: () =>
				html`${ComboboxInput({})}${ComboboxContent({
					children: () => ComboboxList({ children: items() }),
				})}`,
		});

	it("walks its items, scrolled into view, with the focus in the field", () => {
		view = mount(plain());
		field().focus();
		type("ArrowDown");
		expect([shown(), lit()]).toEqual([fruits, "Apple"]);
		expect(orbit.places()[0]).toMatchObject({ width: 100 });
		type("ArrowDown", "ArrowDown");
		expect([lit(), focused()]).toEqual(["Melon", field()]);
		expect(orbit.revealed.at(-1)).toBe(get("[data-highlighted]").id);
		type("Enter");
		expect(chosen.mock.calls).toEqual([["Melon"]]);
		expect([shown(), field().value, focused()]).toEqual([[], "Melon", field()]);
	});

	it("filters, closes on Escape, on Tab and on a press elsewhere", () => {
		view = mount(plain());
		field().focus();
		write("an");
		expect(shown()).toEqual(["Banana"]);
		type("Escape");
		expect([shown(), field().value]).toEqual([[], ""]);
		type("ArrowDown", "Tab");
		expect(shown()).toEqual([]);
		field().click();
		orbit.pressOn(get("[data-slot=input-group]"));
		orbit.pressOn(get("[role=option]"));
		expect(shown()).toEqual(fruits);
		orbit.pressOn(document.body);
		expect(shown()).toEqual([]);
	});

	it("picks with the mouse, and gives the field back", () => {
		view = mount(plain());
		field().click();
		const banana = get("[data-value=Banana]");
		banana.dispatchEvent(new MouseEvent("mouseenter"));
		expect(lit()).toBe("Banana");
		banana.click();
		expect(chosen.mock.calls).toEqual([["Banana"]]);
		expect(focused()).toBe(field());
	});

	it("reads a long list given as data, each time it opens", () => {
		const options = Array.from({ length: 150 }, (_unused, at) => ({
			value: `v${at}`,
			label: `Item ${at}`,
			group: at < 100 ? "First" : "Then",
		}));
		view = mount(
			Combobox({ options, defaultValue: "v149", onValueChange: chosen }),
		);
		expect(field().value).toBe("Item 149");
		field().focus();
		type("ArrowUp");
		// Not in view, so not built: the list is told to scroll there.
		expect(shown().length).toBeLessThan(80);
		expect(orbit.revealed.at(-1)).toBe("option:v149");
		type("Escape");
		write("item 14");
		expect(shown()).toHaveLength(11);
		type("ArrowDown", "Enter");
		expect(chosen.mock.calls).toEqual([["v14"]]);
		type("ArrowDown");
		expect(shown().length).toBeLessThan(80);
		expect(lit()).toBe("v14");
	});

	it("has its field in the popup, and goes back to its trigger", () => {
		view = mount(
			Combobox({
				onValueChange: chosen,
				children: () => html`${ComboboxTrigger({ children: ComboboxValue({}) })}
					${ComboboxContent({
						children: () =>
							html`${ComboboxInput({ showTrigger: false })}${ComboboxList({ children: items() })}`,
					})}`,
			}),
		);
		const trigger = get("[data-slot=combobox-trigger]");
		trigger.click();
		expect(focused()).toBe(field());
		type("ArrowDown", "Enter");
		expect(focused()).toBe(trigger);
		expect(trigger.textContent).toContain("Apple");
	});

	it("walks and removes its chips", () => {
		view = mount(
			Combobox({
				multiple: true,
				defaultValue: ["Apple", "Banana", "Melon"],
				onValueChange: chosen,
				children: () =>
					html`${ComboboxChips({
						children: html`${ComboboxValue({
							children: (values) =>
								html`${values.map((value) => ComboboxChip({ value, children: value }))}`,
						})}${ComboboxChipsInput({})}`,
					})}${ComboboxContent({
						children: () => ComboboxList({ children: items() }),
					})}`,
			}),
		);
		const chip = () => focused()?.textContent?.trim();
		field().focus();
		type("ArrowLeft");
		expect(chip()).toBe("Melon");
		type("ArrowLeft", "ArrowLeft");
		expect(chip()).toBe("Apple");
		type("ArrowRight", "Delete");
		expect(chosen).toHaveBeenLastCalledWith(["Apple", "Melon"]);
		type("x");
		expect(focused()).toBe(field());
		type("Backspace");
		expect(chosen).toHaveBeenLastCalledWith(["Apple"]);
	});
});

describe("Menubar without a DOM", () => {
	const item = (name: string) =>
		MenubarItem({ children: name, onSelect: () => chosen(name) });
	const menu = (
		name: string,
		content: () => TemplateResult,
		disabled = false,
	) =>
		MenubarMenu({
			children: () =>
				html`${MenubarTrigger({ children: name, disabled })}${MenubarContent({ children: content })}`,
		});
	const bar = () =>
		Menubar({
			children:
				() => html`${menu("File", () => html`${item("New")}${item("Open")}`)}
				${menu(
					"Edit",
					() =>
						html`${item("Undo")}${MenubarSub({
							children: () =>
								html`${MenubarSubTrigger({ children: "Find" })}${MenubarSubContent(
									{ children: () => html`${item("Next")}` },
								)}`,
						})}`,
				)}${menu("Help", () => html`${item("About")}`)}`,
		});
	const text = () => focused()?.textContent?.trim();
	const trigger = (name: string) => {
		const found = [
			...document.querySelectorAll<HTMLElement>("[data-slot=menubar-trigger]"),
		].find((element) => element.textContent?.trim() === name);
		if (found === undefined) throw new Error(`no ${name}`);
		return found;
	};
	const panels = () => orbit.places().length;

	it("walks the bar, closed and open", () => {
		view = mount(bar());
		trigger("File").focus();
		type("ArrowRight", "ArrowRight", "ArrowRight");
		expect(text()).toBe("File");
		type("ArrowDown");
		expect([text(), panels()]).toEqual(["New", 1]);
		expect(orbit.places()[0]).not.toHaveProperty("width");
		type("ArrowRight");
		expect([text(), panels()]).toEqual(["Undo", 1]);
		type("ArrowLeft", "ArrowLeft");
		expect([text(), panels()]).toEqual(["About", 1]);
		expect(trigger("Help").getAttribute("aria-expanded")).toBe("true");
		type("Escape");
		expect([text(), panels()]).toEqual(["Help", 0]);
	});

	it("leaves the arrows to a submenu first", () => {
		view = mount(bar());
		trigger("Edit").focus();
		type("Enter", "ArrowDown", "ArrowRight");
		expect([text(), panels()]).toEqual(["Next", 2]);
		type("ArrowLeft");
		expect([text(), panels()]).toEqual(["Find", 1]);
		type("ArrowLeft");
		expect(text()).toBe("New");
	});

	it("follows the mouse once open, and picks", () => {
		view = mount(bar());
		const over = (name: string) =>
			trigger(name).dispatchEvent(new MouseEvent("pointerenter"));
		over("Edit");
		expect(panels()).toBe(0);
		trigger("File").click();
		over("Edit");
		expect(trigger("Edit").dataset.state).toBe("open");
		over("File");
		type("ArrowDown", "Enter");
		expect(chosen.mock.calls).toEqual([["New"]]);
		expect([text(), panels()]).toEqual(["File", 0]);
	});
});

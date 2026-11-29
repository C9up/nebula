/**
 * The Combobox behaves as Base UI's, which shadcn's radix-nova combobox is:
 * a typed field that filters a popup list, with the highlight followed by
 * `aria-activedescendant` while focus stays in the field.
 */

import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buttonVariants } from "../../src/atoms/Button.js";
import {
	Combobox,
	ComboboxChip,
	ComboboxChips,
	ComboboxChipsInput,
	ComboboxContent,
	ComboboxEmpty,
	ComboboxGroup,
	ComboboxInput,
	ComboboxItem,
	ComboboxLabel,
	ComboboxList,
	ComboboxTrigger,
	ComboboxValue,
} from "../../src/organisms/Combobox.js";
import { type Mounted, mount, portals, press } from "./helpers.js";

let view: Mounted | undefined;

afterEach(() => {
	view?.dispose();
	view = undefined;
	document.body.innerHTML = "";
});

const FRAMEWORKS = ["Next.js", "SvelteKit", "Nuxt.js", "Remix", "Astro"];

function frameworks(
	options: {
		name?: string;
		defaultValue?: string;
		autoHighlight?: boolean;
		onValueChange?: (value: string | undefined) => void;
		showClear?: boolean;
		disabledItem?: string;
	} = {},
) {
	return Combobox({
		name: options.name,
		defaultValue: options.defaultValue,
		autoHighlight: options.autoHighlight,
		onValueChange: options.onValueChange,
		children: () =>
			html`${ComboboxInput({
				placeholder: "Select a framework",
				showClear: options.showClear,
			})}${ComboboxContent({
				children: () =>
					html`${ComboboxEmpty({ children: "No items found." })}${ComboboxList({
						children: FRAMEWORKS.map((name) =>
							ComboboxItem({
								value: name,
								children: name,
								disabled: name === options.disabledItem,
							}),
						),
					})}`,
			})}`,
	});
}

function field(): HTMLInputElement {
	const element = document.querySelector("input[role=combobox]");
	if (!(element instanceof HTMLInputElement)) throw new Error("no field");
	return element;
}

function type(text: string): void {
	const input = field();
	input.value = text;
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

function key(name: string): void {
	field().dispatchEvent(press(name));
}

function options(): HTMLElement[] {
	return [...document.querySelectorAll<HTMLElement>("[role=option]")];
}

function visible(): string[] {
	return options()
		.filter((option) => !option.hidden)
		.map((option) => option.textContent?.trim() ?? "");
}

function highlighted(): string | undefined {
	return options()
		.find((option) => option.hasAttribute("data-highlighted"))
		?.textContent?.trim();
}

function popup(): HTMLElement | null {
	return document.querySelector<HTMLElement>("[data-slot=combobox-content]");
}

describe("nebula > Combobox field", () => {
	it("is a collapsed combobox input with a list popup", () => {
		view = mount(frameworks());
		const input = field();
		expect(input.getAttribute("aria-expanded")).toBe("false");
		expect(input.getAttribute("aria-haspopup")).toBe("listbox");
		expect(input.getAttribute("aria-autocomplete")).toBe("list");
		expect(input.getAttribute("autocomplete")).toBe("off");
		expect(input.placeholder).toBe("Select a framework");
		expect(input.closest("[data-slot=input-group]")).not.toBeNull();
		// The chevron is a pointer convenience: the field has the keyboard.
		const chevron = document.querySelector("[data-slot=input-group-button]");
		expect(chevron?.getAttribute("tabindex")).toBe("-1");
		expect(popup()).toBeNull();
	});

	it("opens on a click in the field, without highlighting anything", () => {
		view = mount(frameworks());
		field().click();
		expect(field().getAttribute("aria-expanded")).toBe("true");
		const list = document.querySelector("[role=listbox]");
		expect(field().getAttribute("aria-controls")).toBe(list?.id);
		expect(visible()).toEqual(FRAMEWORKS);
		expect(highlighted()).toBeUndefined();
	});
});

describe("nebula > Combobox filtering", () => {
	it("opens on typing and keeps only the matches", () => {
		view = mount(frameworks());
		type("nu");
		expect(popup()).not.toBeNull();
		expect(visible()).toEqual(["Nuxt.js"]);
		expect(highlighted()).toBeUndefined();
	});

	it("ignores case and accents, as Base UI's collator", () => {
		view = mount(frameworks());
		type("NEXT");
		expect(visible()).toEqual(["Next.js"]);
		type("svëlte");
		expect(visible()).toEqual(["SvelteKit"]);
	});

	it("shows the empty state when nothing matches", () => {
		view = mount(frameworks());
		type("zzz");
		expect(visible()).toEqual([]);
		expect(popup()?.hasAttribute("data-empty")).toBe(true);
		const empty = document.querySelector("[data-slot=combobox-empty]");
		expect(empty?.getAttribute("role")).toBe("status");
		expect(empty?.textContent).toBe("No items found.");
		type("a");
		expect(popup()?.hasAttribute("data-empty")).toBe(false);
		// The text is there only when empty, so the live region announces it.
		expect(empty?.textContent).toBe("");
	});

	it("highlights the first match while typing with autoHighlight", () => {
		view = mount(frameworks({ autoHighlight: true }));
		type("t");
		expect(highlighted()).toBe("Next.js");
		type("ast");
		expect(highlighted()).toBe("Astro");
	});

	it("hides a group none of whose items matches", () => {
		view = mount(
			Combobox({
				children: () =>
					html`${ComboboxInput({})}${ComboboxContent({
						children: () =>
							ComboboxList({
								children: html`${ComboboxGroup({
									children: () =>
										html`${ComboboxLabel({ children: "Europe" })}${ComboboxItem({ value: "Paris", children: "Paris" })}`,
								})}${ComboboxGroup({
									children: () =>
										html`${ComboboxLabel({ children: "Asia" })}${ComboboxItem({ value: "Tokyo", children: "Tokyo" })}`,
								})}`,
							}),
					})}`,
			}),
		);
		type("tok");
		const groups = [
			...document.querySelectorAll<HTMLElement>("[data-slot=combobox-group]"),
		];
		expect(groups.map((group) => group.hidden)).toEqual([true, false]);
		const label = groups[1]?.querySelector("[data-slot=combobox-label]");
		expect(groups[1]?.getAttribute("aria-labelledby")).toBe(label?.id);
	});
});

describe("nebula > Combobox keyboard", () => {
	it("opens on ArrowDown onto the first item, ArrowUp onto the last", () => {
		view = mount(frameworks());
		key("ArrowDown");
		expect(highlighted()).toBe("Next.js");
		const option = options().find((entry) => entry.textContent === "Next.js");
		expect(field().getAttribute("aria-activedescendant")).toBe(option?.id);
		key("Escape");
		expect(popup()?.getAttribute("data-state")).not.toBe("open");
		key("ArrowUp");
		expect(highlighted()).toBe("Astro");
	});

	it("walks the matches, and goes back through the field at either end", () => {
		view = mount(frameworks());
		type("t");
		expect(visible()).toEqual(["Next.js", "SvelteKit", "Nuxt.js", "Astro"]);
		key("ArrowDown");
		expect(highlighted()).toBe("Next.js");
		key("ArrowUp");
		expect(highlighted()).toBeUndefined();
		expect(field().hasAttribute("aria-activedescendant")).toBe(false);
		key("ArrowUp");
		expect(highlighted()).toBe("Astro");
		key("ArrowDown");
		expect(highlighted()).toBeUndefined();
		key("ArrowDown");
		expect(highlighted()).toBe("Next.js");
	});

	it("picks the highlighted item on Enter and shows its label", () => {
		const onValueChange = vi.fn<(value: string | undefined) => void>();
		view = mount(frameworks({ onValueChange }));
		type("svel");
		key("ArrowDown");
		const enter = press("Enter", { cancelable: true });
		field().dispatchEvent(enter);
		expect(enter.defaultPrevented).toBe(true);
		expect(onValueChange).toHaveBeenCalledWith("SvelteKit");
		expect(field().value).toBe("SvelteKit");
		expect(portals()).toHaveLength(0);
	});

	it("closes on Enter with nothing highlighted, leaving it to the form", () => {
		const onValueChange = vi.fn<(value: string | undefined) => void>();
		view = mount(frameworks({ onValueChange }));
		field().click();
		const enter = press("Enter", { cancelable: true });
		field().dispatchEvent(enter);
		expect(enter.defaultPrevented).toBe(false);
		expect(onValueChange).not.toHaveBeenCalled();
		expect(field().getAttribute("aria-expanded")).toBe("false");
	});

	it("closes on Escape, then clears the choice on a second Escape", () => {
		const onValueChange = vi.fn<(value: string | undefined) => void>();
		view = mount(frameworks({ defaultValue: "Remix", onValueChange }));
		expect(field().value).toBe("Remix");
		field().click();
		key("Escape");
		expect(field().getAttribute("aria-expanded")).toBe("false");
		expect(onValueChange).not.toHaveBeenCalled();
		key("Escape");
		expect(onValueChange).toHaveBeenCalledWith(undefined);
		expect(field().value).toBe("");
	});

	it("skips a disabled item, which still shows and cannot be picked", () => {
		const onValueChange = vi.fn<(value: string | undefined) => void>();
		view = mount(frameworks({ disabledItem: "Next.js", onValueChange }));
		key("ArrowDown");
		expect(highlighted()).toBe("SvelteKit");
		const disabled = options().find((entry) => entry.textContent === "Next.js");
		expect(disabled?.hidden).toBe(false);
		expect(disabled?.hasAttribute("data-disabled")).toBe(true);
		disabled?.click();
		expect(onValueChange).not.toHaveBeenCalled();
	});
});

describe("nebula > Combobox selection", () => {
	it("reopens on the whole list with the chosen item highlighted", () => {
		view = mount(frameworks({ defaultValue: "Nuxt.js" }));
		field().click();
		expect(visible()).toEqual(FRAMEWORKS);
		expect(highlighted()).toBe("Nuxt.js");
		const chosen = options().find((entry) => entry.textContent === "Nuxt.js");
		expect(chosen?.getAttribute("aria-selected")).toBe("true");
		expect(
			chosen?.querySelector("[data-slot=combobox-item-indicator]"),
		).not.toBeNull();
	});

	it("puts the chosen label back when it closes on a half-typed query", () => {
		view = mount(frameworks({ defaultValue: "Astro" }));
		type("Re");
		expect(visible()).toEqual(["Remix"]);
		key("Escape");
		expect(field().value).toBe("Astro");
	});

	it("drops the choice when the field is emptied", () => {
		const onValueChange = vi.fn<(value: string | undefined) => void>();
		view = mount(frameworks({ defaultValue: "Astro", onValueChange }));
		type("");
		expect(onValueChange).toHaveBeenCalledWith(undefined);
	});

	it("clears the choice from its clear button, which shows only then", () => {
		view = mount(frameworks({ showClear: true }));
		const clearButton = (): HTMLElement | null =>
			document.querySelector<HTMLElement>("[data-slot=combobox-clear]");
		expect(clearButton()).toBeNull();
		field().click();
		options()[3]?.click();
		expect(field().value).toBe("Remix");
		expect(clearButton()?.getAttribute("aria-label")).toBe("Clear");
		clearButton()?.click();
		expect(field().value).toBe("");
		expect(clearButton()).toBeNull();
		expect(document.activeElement).toBe(field());
	});

	it("posts the chosen value under its name", () => {
		const form = document.createElement("form");
		document.body.appendChild(form);
		view = mount(frameworks({ name: "framework", defaultValue: "Remix" }));
		form.appendChild(view.host);
		expect(new FormData(form).get("framework")).toBe("Remix");
		field().click();
		options()[0]?.click();
		expect(new FormData(form).get("framework")).toBe("Next.js");
		// The visible field posts nothing of its own.
		expect([...new FormData(form).keys()]).toEqual(["framework"]);
	});

	it("builds the same parts from the options shorthand", () => {
		const onValueChange = vi.fn<(value: string) => void>();
		view = mount(
			Combobox({
				options: [
					{ value: "eur", label: "Euro", keywords: ["€"] },
					{ value: "chf", label: "Swiss franc", keywords: ["CHF"] },
				],
				placeholder: "Currency",
				emptyMessage: "No currency.",
				onValueChange,
			}),
		);
		expect(field().placeholder).toBe("Currency");
		type("chf");
		expect(visible()).toEqual(["Swiss franc"]);
		key("ArrowDown");
		key("Enter");
		expect(onValueChange).toHaveBeenCalledWith("chf");
		expect(field().value).toBe("Swiss franc");
	});
});

describe("nebula > Combobox multiple", () => {
	function chips(onValueChange?: (value: readonly string[]) => void) {
		return Combobox({
			multiple: true,
			name: "stack",
			defaultValue: ["Next.js"],
			onValueChange,
			children: () =>
				html`${ComboboxChips({
					children: html`${ComboboxValue({
						children: (values) =>
							values.map((value) => ComboboxChip({ value, children: value })),
					})}${ComboboxChipsInput({})}`,
				})}${ComboboxContent({
					children: () =>
						ComboboxList({
							children: FRAMEWORKS.map((name) =>
								ComboboxItem({ value: name, children: name }),
							),
						}),
				})}`,
		});
	}

	function chipNames(): string[] {
		return [
			...document.querySelectorAll<HTMLElement>("[data-slot=combobox-chip]"),
		].map((chip) => chip.textContent?.trim() ?? "");
	}

	it("toggles items and stays open for the next pick", () => {
		const onValueChange = vi.fn<(value: readonly string[]) => void>();
		view = mount(chips(onValueChange));
		expect(document.querySelector("[role=listbox]")).toBeNull();
		field().click();
		expect(
			document
				.querySelector("[role=listbox]")
				?.getAttribute("aria-multiselectable"),
		).toBe("true");
		options()[4]?.click();
		expect(onValueChange).toHaveBeenLastCalledWith(["Next.js", "Astro"]);
		expect(chipNames()).toEqual(["Next.js", "Astro"]);
		expect(field().getAttribute("aria-expanded")).toBe("true");
		options()[0]?.click();
		expect(chipNames()).toEqual(["Astro"]);
	});

	it("closes and clears the query after a pick from a typed search", () => {
		view = mount(chips());
		type("rem");
		key("ArrowDown");
		key("Enter");
		expect(chipNames()).toEqual(["Next.js", "Remix"]);
		expect(field().value).toBe("");
		expect(field().getAttribute("aria-expanded")).toBe("false");
	});

	it("removes a chip from its button and the last one on Backspace", () => {
		view = mount(chips());
		field().click();
		options()[1]?.click();
		options()[2]?.click();
		expect(chipNames()).toEqual(["Next.js", "SvelteKit", "Nuxt.js"]);
		const remove = document.querySelector<HTMLElement>(
			"[data-slot=combobox-chip] [data-slot=combobox-chip-remove]",
		);
		expect(remove?.getAttribute("aria-label")).toBe("Remove");
		remove?.click();
		expect(chipNames()).toEqual(["SvelteKit", "Nuxt.js"]);
		key("Backspace");
		expect(chipNames()).toEqual(["SvelteKit"]);
	});

	it("walks onto the chips with ArrowLeft and deletes one there", () => {
		view = mount(chips());
		field().click();
		options()[1]?.click();
		key("ArrowLeft");
		const chipElements = [
			...document.querySelectorAll<HTMLElement>("[data-slot=combobox-chip]"),
		];
		expect(document.activeElement).toBe(chipElements[1]);
		chipElements[1]?.dispatchEvent(press("ArrowLeft"));
		expect(document.activeElement).toBe(chipElements[0]);
		chipElements[0]?.dispatchEvent(press("Delete"));
		expect(chipNames()).toEqual(["SvelteKit"]);
	});

	it("posts every chosen value under its name", () => {
		const form = document.createElement("form");
		document.body.appendChild(form);
		view = mount(chips());
		form.appendChild(view.host);
		field().click();
		options()[3]?.click();
		expect(new FormData(form).getAll("stack")).toEqual(["Next.js", "Remix"]);
	});
});

describe("nebula > Combobox with the input inside the popup", () => {
	function countries() {
		return Combobox({
			children: () =>
				html`${ComboboxTrigger({
					class: buttonVariants({ variant: "outline", class: "w-64" }),
					children: ComboboxValue({ placeholder: "Select country" }),
				})}${ComboboxContent({
					children: () =>
						html`${ComboboxInput({ showTrigger: false, placeholder: "Search" })}${ComboboxList(
							{
								children: ["Argentina", "Brazil", "Canada"].map((name) =>
									ComboboxItem({ value: name, children: name }),
								),
							},
						)}`,
				})}`,
		});
	}

	function trigger(): HTMLElement | null {
		return document.querySelector<HTMLElement>("[data-slot=combobox-trigger]");
	}

	it("makes the trigger the control, opening a dialog", () => {
		view = mount(countries());
		expect(trigger()?.getAttribute("role")).toBe("combobox");
		expect(trigger()?.hasAttribute("tabindex")).toBe(false);
		expect(trigger()?.getAttribute("aria-haspopup")).toBe("dialog");
		expect(trigger()?.textContent).toContain("Select country");
		trigger()?.click();
		expect(popup()?.getAttribute("role")).toBe("dialog");
		expect(trigger()?.getAttribute("aria-controls")).toBe(popup()?.id);
		expect(document.activeElement).toBe(field());
	});

	it("shows the choice on the trigger and gives the focus back to it", () => {
		view = mount(countries());
		trigger()?.click();
		type("bra");
		key("ArrowDown");
		key("Enter");
		expect(trigger()?.textContent).toContain("Brazil");
		expect(document.activeElement).toBe(trigger());
		trigger()?.click();
		// The search starts empty each time.
		expect(field().value).toBe("");
		expect(visible()).toEqual(["Argentina", "Brazil", "Canada"]);
	});
});

/**
 * `ComboboxItems`: a long list of options given as data, of which only the
 * ones in view are built. The combobox filters, walks and picks every
 * option, built or not, and shows the chosen one's label before it is built.
 *
 * jsdom has no layout: the list reads no height and cannot scroll, so the
 * window stays the one `initialViewport` sets. The scrolling, and the arrows
 * that scroll to an option not built, are checked in Chromium
 * (`tests/browser/combobox.test.ts`).
 */

import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	Combobox,
	ComboboxContent,
	ComboboxEmpty,
	ComboboxInput,
	ComboboxItem,
	ComboboxItems,
	ComboboxList,
	type ComboboxOption,
	ComboboxTrigger,
	ComboboxValue,
} from "../../src/organisms/Combobox.js";
import { type Mounted, mount, press, tick } from "./helpers.js";

interface Country {
	code: string;
	name: string;
	region: string;
}

function countries(count: number): Country[] {
	const regions = ["Africa", "Americas", "Asia", "Europe", "Oceania"];
	return Array.from({ length: count }, (_, index) => ({
		code: `c${index}`,
		name: `Country ${index}`,
		// In runs of a thousand, so the labels come and go with the filter.
		region: regions[Math.floor(index / 1000) % regions.length] ?? "",
	}));
}

let view: Mounted | undefined;

afterEach(() => {
	view?.dispose();
	view = undefined;
	document.body.innerHTML = "";
});

function picker(
	options: {
		count?: number;
		defaultValue?: string;
		autoHighlight?: boolean;
		onValueChange?: (value: string | undefined) => void;
		before?: boolean;
		disabled?: (country: Country) => boolean;
	} = {},
) {
	return Combobox({
		defaultValue: options.defaultValue,
		autoHighlight: options.autoHighlight,
		onValueChange: options.onValueChange,
		children: () =>
			html`${ComboboxInput({ placeholder: "Pick a country" })}${ComboboxContent(
				{
					children: () =>
						html`${ComboboxEmpty({ children: "No country." })}${ComboboxList({
							children: () =>
								html`${
									options.before === true
										? ComboboxItem({ value: "home", children: "Home" })
										: null
								}${ComboboxItems<Country>({
									items: countries(options.count ?? 5000),
									value: (country) => country.code,
									textValue: (country) => country.name,
									keywords: (country) => [country.region],
									group: (country) => country.region,
									disabled: options.disabled,
								})}`,
						})}`,
				},
			)}`,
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

const key = (name: string): void => {
	field().dispatchEvent(press(name));
};

const options = (): HTMLElement[] => [
	...document.querySelectorAll<HTMLElement>(
		"[data-slot=combobox-items] [role=option]",
	),
];

const labels = (): string[] =>
	[...document.querySelectorAll("[data-slot=combobox-items-label]")].map(
		(label) => label.textContent ?? "",
	);

/** The option the field names, built or not: its id, and its text if built. */
function highlighted(): { id: string; text: string | undefined } {
	const id = field().getAttribute("aria-activedescendant") ?? "";
	return { id, text: document.getElementById(id)?.textContent?.trim() };
}

describe("nebula > ComboboxItems", () => {
	it("builds a window of 5,000 options in the popup, and counts them all", async () => {
		view = mount(picker());
		field().click();
		await tick();
		const built = options();
		expect(built.length).toBeGreaterThan(5);
		expect(built.length).toBeLessThan(40);
		expect(built[0]?.textContent?.trim()).toBe("Country 0");
		expect(built[0]?.getAttribute("aria-setsize")).toBe("5000");
		expect(built.map((option) => option.getAttribute("aria-posinset"))).toEqual(
			built.map((_, index) => String(index + 1)),
		);
		expect(labels()).toEqual(["Africa"]);
		// The listbox owns the options: they are inside it.
		expect(built[0]?.closest("[role=listbox]")).not.toBeNull();
	});

	it("filters every option, built or not, and drops the empty labels", async () => {
		view = mount(picker());
		type("country 4999");
		await tick();
		expect(options().map((option) => option.textContent?.trim())).toEqual([
			"Country 4999",
		]);
		expect(options()[0]?.getAttribute("aria-setsize")).toBe("1");
		expect(labels()).toEqual(["Oceania"]);

		// A keyword: the region.
		type("europe");
		await tick();
		expect(options()[0]?.textContent?.trim()).toBe("Country 3000");
		expect(options()[0]?.getAttribute("aria-setsize")).toBe("1000");
		expect(labels()).toEqual(["Europe"]);

		type("nowhere");
		await tick();
		expect(options()).toEqual([]);
		expect(
			document.querySelector("[data-slot=combobox-empty]")?.textContent,
		).toBe("No country.");
	});

	it("picks the highlighted option with Enter, and the field shows its label", async () => {
		const values: (string | undefined)[] = [];
		view = mount(
			picker({ autoHighlight: true, onValueChange: (v) => values.push(v) }),
		);
		type("country 4321");
		await tick();
		expect(highlighted().text).toBe("Country 4321");
		key("Enter");
		expect(values).toEqual(["c4321"]);
		expect(field().value).toBe("Country 4321");
	});

	it("shows the label of a chosen option before the popup ever opened", () => {
		view = mount(picker({ defaultValue: "c4777" }));
		expect(field().value).toBe("Country 4777");
	});

	it("walks from items written as parts into the data, past the window", async () => {
		const values: (string | undefined)[] = [];
		view = mount(
			picker({ before: true, onValueChange: (v) => values.push(v) }),
		);
		field().click();
		await tick();
		key("ArrowDown");
		expect(highlighted().text).toBe("Home");
		key("ArrowDown");
		expect(highlighted().text).toBe("Country 0");
		key("ArrowUp");
		expect(highlighted().text).toBe("Home");
		// Up from the first item goes back to the field, then wraps to the last
		// option, which is not built: the field still names it.
		key("ArrowUp");
		key("ArrowUp");
		expect(highlighted().id).toMatch(/combobox-item/);
		key("Enter");
		expect(values).toEqual(["c4999"]);
	});

	it("skips disabled options and will not pick them", async () => {
		const values: (string | undefined)[] = [];
		view = mount(
			picker({
				count: 6,
				disabled: (country) => country.code === "c1",
				onValueChange: (v) => values.push(v),
			}),
		);
		field().click();
		await tick();
		key("ArrowDown");
		key("ArrowDown");
		expect(highlighted().text).toBe("Country 2");
		const disabled = options()[1];
		expect(disabled?.getAttribute("aria-disabled")).toBe("true");
		disabled?.click();
		expect(values).toEqual([]);
		options()[3]?.click();
		expect(values).toEqual(["c3"]);
	});

	it("leaves a short list whole", async () => {
		view = mount(picker({ count: 6 }));
		field().click();
		await tick();
		expect(options().length).toBe(6);
		expect(
			document.querySelectorAll("[data-slot=combobox-items] > [aria-hidden]")
				.length,
		).toBe(0);
	});

	it("builds the shorthand's list this way past 100 options", async () => {
		const many: ComboboxOption[] = countries(500).map((country) => ({
			value: country.code,
			label: country.name,
			group: country.region,
		}));
		view = mount(Combobox({ options: many, defaultValue: "c444" }));
		expect(field().value).toBe("Country 444");
		field().click();
		await tick();
		expect(options().length).toBeLessThan(40);
		expect(options()[0]?.getAttribute("aria-setsize")).toBe("500");
		view.dispose();

		// A hundred or fewer: the parts, all built, as before.
		view = mount(Combobox({ options: many.slice(0, 100) }));
		field().click();
		await tick();
		expect(document.querySelector("[data-slot=combobox-items]")).toBeNull();
		expect(document.querySelectorAll("[role=option]").length).toBe(100);
	});
});

describe("nebula > typing on the closed trigger of ComboboxItems", () => {
	function triggered(options: {
		items: readonly string[];
		defaultValue?: string;
		written?: string;
		after?: boolean;
	}) {
		const written = (): ReturnType<typeof ComboboxItem> | null =>
			options.written === undefined
				? null
				: ComboboxItem({ value: options.written, children: options.written });
		const data = () =>
			ComboboxItems<string>({ items: options.items, value: (item) => item });
		const rows = () =>
			options.after === true
				? html`${data()}${written()}`
				: html`${written()}${data()}`;
		return Combobox({
			defaultValue: options.defaultValue,
			children: () =>
				html`${ComboboxTrigger({ children: ComboboxValue({}) })}${ComboboxContent(
					{
						children: () =>
							html`${ComboboxInput({})}${ComboboxList({
								children: rows,
							})}`,
					},
				)}`,
		});
	}

	const trigger = (): HTMLElement => {
		const element = document.querySelector<HTMLElement>(
			"[data-slot=combobox-trigger]",
		);
		if (element === null) throw new Error("no trigger");
		return element;
	};
	const chosen = (): string | undefined =>
		document.querySelector("[data-slot=combobox-value]")?.textContent?.trim();
	const typeOnTrigger = (letter: string): void => {
		trigger().dispatchEvent(press(letter));
	};

	async function searchThenClose(text: string): Promise<void> {
		trigger().click();
		await tick();
		type(text);
		await tick();
		key("Escape");
		await tick();
		expect(trigger().getAttribute("aria-expanded")).toBe("false");
	}

	it("walks every option after a search, not those the search kept", async () => {
		view = mount(
			triggered({
				items: ["India", "Item 7", "Zulu"],
				defaultValue: "Zulu",
			}),
		);
		await tick();
		await searchThenClose("Item 7");
		typeOnTrigger("i");
		expect(chosen()).toBe("India");
	});

	it("follows the order written when the data comes before an item", async () => {
		view = mount(
			triggered({ items: ["Alpha one"], written: "Alpha two", after: true }),
		);
		await tick();
		typeOnTrigger("a");
		expect(chosen()).toBe("Alpha one");
		typeOnTrigger("a");
		expect(chosen()).toBe("Alpha two");
	});

	it("keeps the order written once the popup opened and closed", async () => {
		view = mount(
			triggered({ items: ["Alpha one"], written: "Alpha two", after: true }),
		);
		await tick();
		await searchThenClose("two");
		typeOnTrigger("a");
		expect(chosen()).toBe("Alpha one");
	});
});

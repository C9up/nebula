/**
 * `CommandItems`: a long list of options given as data, of which only the
 * ones in view are built. The palette filters, counts and runs every option,
 * built or not.
 *
 * jsdom has no layout: the list reads no height and cannot scroll, so the
 * window stays the one `initialViewport` sets. The scrolling, and the arrows
 * that scroll to an option not built, are checked in Chromium
 * (`tests/browser/command.test.ts`).
 */

import { html, renderToString, resetIds } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandItems,
	CommandList,
} from "../../src/organisms/Command.js";
import { CommandDialog } from "../../src/organisms/CommandDialog.js";
import { mount, press, tick } from "./helpers.js";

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
		// In runs of a thousand, so the headings come and go with the filter.
		region: regions[Math.floor(index / 1000) % regions.length] ?? "",
	}));
}

afterEach(() => {
	document.body.innerHTML = "";
});

function palette(
	options: {
		count?: number;
		onSelect?: (value: string) => void;
		chosen?: (country: Country) => void;
		before?: boolean;
		matching?: "fuzzy" | "substring";
	} = {},
) {
	return mount(
		Command({
			matching: options.matching,
			onSelect: options.onSelect,
			children: () =>
				html`${CommandInput({})}${CommandList({
					children: () =>
						html`${CommandEmpty({ children: "No country." })}${
							options.before === true
								? CommandGroup({
										heading: "Recent",
										children: () =>
											html`${CommandItem({ value: "home", children: "Home" })}`,
									})
								: null
						}${CommandItems<Country>({
							items: countries(options.count ?? 5000),
							value: (country) => country.code,
							textValue: (country) => country.name,
							keywords: (country) => [country.region],
							group: (country) => country.region,
							onSelect: options.chosen,
						})}`,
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

const options = (): HTMLElement[] => [
	...document.querySelectorAll<HTMLElement>(
		"[data-slot='command-items'] [role=option]",
	),
];

const headings = (): string[] =>
	[...document.querySelectorAll("[data-slot='command-items-heading']")].map(
		(heading) => heading.textContent ?? "",
	);

describe("CommandItems", () => {
	it("builds a window of 5,000 options, and counts them all", async () => {
		palette();
		await tick();
		const built = options();
		expect(built.length).toBeGreaterThan(5);
		expect(built.length).toBeLessThan(40);
		expect(built[0]?.textContent).toBe("Country 0");
		expect(built[0]?.getAttribute("aria-setsize")).toBe("5000");
		expect(built.map((option) => option.getAttribute("aria-posinset"))).toEqual(
			built.map((_, index) => String(index + 1)),
		);
		expect(headings()).toEqual(["Africa"]);
		// The first option is highlighted, as with items written as parts.
		expect(highlighted()).toBe("Country 0");
	});

	it("filters every option, built or not, and drops the empty headings", async () => {
		palette({ matching: "substring" });
		await tick();
		search("country 4999");
		await tick();
		expect(options().map((option) => option.textContent)).toEqual([
			"Country 4999",
		]);
		expect(options()[0]?.getAttribute("aria-setsize")).toBe("1");
		expect(headings()).toEqual(["Oceania"]);
		expect(highlighted()).toBe("Country 4999");

		// A keyword: the region.
		search("europe");
		await tick();
		expect(options()[0]?.textContent).toBe("Country 3000");
		expect(options()[0]?.getAttribute("aria-setsize")).toBe("1000");
		expect(headings()).toEqual(["Europe"]);

		search("nowhere");
		await tick();
		expect(options()).toEqual([]);
		expect(
			document
				.querySelector("[data-slot='command-empty']")
				?.hasAttribute("hidden"),
		).toBe(false);
	});

	it("runs the highlighted option with Enter, and a click runs its own", async () => {
		const values: string[] = [];
		const countriesRun: string[] = [];
		palette({
			onSelect: (value) => values.push(value),
			chosen: (country) => countriesRun.push(country.name),
		});
		await tick();
		search("country 4321");
		await tick();
		input()?.dispatchEvent(press("Enter"));
		expect(values).toEqual(["c4321"]);
		expect(countriesRun).toEqual(["Country 4321"]);

		search("");
		await tick();
		options()[2]?.click();
		expect(values).toEqual(["c4321", "c2"]);
	});

	it("walks from items written as parts into the data, with the arrows", async () => {
		const values: string[] = [];
		palette({ before: true, onSelect: (value) => values.push(value) });
		await tick();
		expect(highlighted()).toBe("Home");
		input()?.dispatchEvent(press("ArrowDown"));
		expect(highlighted()).toBe("Country 0");
		input()?.dispatchEvent(press("ArrowDown"));
		expect(highlighted()).toBe("Country 1");
		input()?.dispatchEvent(press("ArrowUp"));
		input()?.dispatchEvent(press("ArrowUp"));
		expect(highlighted()).toBe("Home");
		// End reaches the last option, which is not built: the input names it,
		// and the list scrolls to build it (in a browser).
		input()?.dispatchEvent(press("End"));
		const id = input()?.getAttribute("aria-activedescendant") ?? "";
		expect(id).toMatch(/command-item/);
		input()?.dispatchEvent(press("Enter"));
		expect(values).toEqual(["c4999"]);
	});

	it("leaves a short list whole", async () => {
		palette({ count: 6 });
		await tick();
		expect(options().length).toBe(6);
		expect(
			document.querySelectorAll("[data-slot='command-items'] > [aria-hidden]")
				.length,
		).toBe(0);
	});

	it("renders each option's own content, and its check", async () => {
		mount(
			Command({
				children: () =>
					html`${CommandInput({})}${CommandList({
						children: () =>
							CommandItems<Country>({
								items: countries(3),
								value: (country) => country.code,
								textValue: (country) => country.name,
								render: (country) =>
									html`<b>${country.name}</b> <i>${country.code}</i>`,
								checked: (country) => country.code === "c1",
							}),
					})}`,
			}),
		);
		await tick();
		const built = options();
		expect(built[1]?.querySelector("b")?.textContent).toBe("Country 1");
		expect(built[1]?.querySelector("i")?.textContent).toBe("c1");
		expect(built[1]?.getAttribute("data-checked")).toBe("true");
		expect(built[0]?.hasAttribute("data-checked")).toBe(false);
	});

	it("renders the first window on the server, with no inline style", () => {
		resetIds();
		const out = renderToString(
			Command({
				children: () =>
					html`${CommandInput({})}${CommandList({
						children: () =>
							CommandItems<Country>({
								items: countries(5000),
								value: (country) => country.code,
								textValue: (country) => country.name,
							}),
					})}`,
			}),
		);
		const built = out.match(/role="option"/g) ?? [];
		expect(built.length).toBeGreaterThan(5);
		expect(built.length).toBeLessThan(40);
		expect(out).toContain('aria-setsize="5000"');
		expect(out).not.toContain("style=");
	});

	it("works inside CommandDialog", async () => {
		const values: string[] = [];
		mount(
			CommandDialog({
				open: true,
				onSelect: (value) => values.push(value),
				children: () =>
					html`${CommandInput({})}${CommandList({
						children: () =>
							CommandItems<Country>({
								items: countries(5000),
								value: (country) => country.code,
								textValue: (country) => country.name,
							}),
					})}`,
			}),
		);
		await tick();
		expect(options().length).toBeLessThan(40);
		search("country 2500");
		await tick();
		input()?.dispatchEvent(press("Enter"));
		expect(values).toEqual(["c2500"]);
	});
});

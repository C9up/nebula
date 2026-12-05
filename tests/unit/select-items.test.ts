/**
 * `SelectItems`: a long list of options given as data, of which only the
 * ones in view are built. The select walks, seeks and picks every option,
 * built or not, and its trigger shows the chosen one's label before the list
 * ever opened.
 *
 * jsdom has no layout: the list reads no height and cannot scroll, so the
 * window stays the first one. The scrolling, and the keyboard that scrolls to
 * an option not built, are checked in Chromium (`tests/browser/select.test.ts`).
 */

import { html, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectItems,
	SelectTrigger,
	SelectValue,
} from "../../src/organisms/Select.js";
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
		items?: () => readonly Country[];
		count?: number;
		defaultValue?: string;
		onValueChange?: (value: string) => void;
		before?: boolean;
		disabled?: (country: Country) => boolean;
		position?: "item-aligned" | "popper";
	} = {},
) {
	const list = countries(options.count ?? 5000);
	return Select({
		name: "country",
		defaultValue: options.defaultValue,
		onValueChange: options.onValueChange,
		children: () =>
			html`${SelectTrigger({ children: SelectValue({ placeholder: "Pick" }) })}${SelectContent(
				{
					position: options.position,
					children: () =>
						html`${
							options.before === true
								? SelectItem({ value: "home", children: "Home" })
								: null
						}${SelectItems<Country>({
							items: options.items ?? list,
							value: (country) => country.code,
							textValue: (country) => country.name,
							group: (country) => country.region,
							disabled: options.disabled,
						})}`,
				},
			)}`,
	});
}

function trigger(): HTMLElement {
	const element = document.querySelector<HTMLElement>(
		"[data-slot=select-trigger]",
	);
	if (element === null) throw new Error("no trigger");
	return element;
}

const key = (name: string): void => {
	trigger().dispatchEvent(press(name));
};

/** The options built in the open panel. */
const options = (): HTMLElement[] => [
	...document.querySelectorAll<HTMLElement>(
		"[data-slot=select-content] [data-slot=select-items] [role=option]",
	),
];

const labels = (): string[] =>
	[
		...document.querySelectorAll(
			"[data-slot=select-content] [data-slot=select-items-label]",
		),
	].map((label) => label.textContent ?? "");

/** The option the trigger names, built or not: its id, and its text if built. */
function highlighted(): { id: string; text: string | undefined } {
	const id = trigger().getAttribute("aria-activedescendant") ?? "";
	return { id, text: document.getElementById(id)?.textContent?.trim() };
}

const value = (): string =>
	document.querySelector<HTMLInputElement>("input[name=country]")?.value ?? "";

describe("nebula > SelectItems", () => {
	it("builds a window of 5,000 options in the panel, and counts them all", async () => {
		view = mount(picker());
		trigger().click();
		await tick();
		const built = options();
		expect(built.length).toBeGreaterThan(5);
		expect(built.length).toBeLessThan(120);
		expect(built[0]?.textContent?.trim()).toBe("Country 0");
		expect(built[0]?.getAttribute("aria-setsize")).toBe("5000");
		expect(built.map((option) => option.getAttribute("aria-posinset"))).toEqual(
			built.map((_, index) => String(index + 1)),
		);
		expect(labels()).toEqual(["Africa"]);
		expect(built[0]?.closest("[role=listbox]")).not.toBeNull();
		// The closed copy, outside the document, builds a few options only.
		expect(highlighted().text).toBe("Country 0");
	});

	it("shows the chosen option's label before the list ever opened", () => {
		view = mount(picker({ defaultValue: "c4777" }));
		expect(trigger().textContent).toContain("Country 4777");
		expect(value()).toBe("c4777");
	});

	it("opens on the chosen option, far down the list", async () => {
		view = mount(picker({ defaultValue: "c4321" }));
		trigger().click();
		await tick();
		// jsdom cannot scroll: the list built it to lay it on the trigger, then
		// read an offset of 0. Chromium checks that it stays in view.
		const { id } = highlighted();
		expect(id).toMatch(/select-items/);
		expect(options().length).toBeLessThan(120);
		key("Enter");
		expect(value()).toBe("c4321");
	});

	it("walks every option with the keyboard, built or not, and picks one", async () => {
		const values: string[] = [];
		view = mount(picker({ onValueChange: (v) => values.push(v) }));
		trigger().focus();
		key("ArrowDown");
		await tick();
		expect(highlighted().text).toBe("Country 0");
		key("ArrowDown");
		expect(highlighted().text).toBe("Country 1");
		// End reaches the last option: the trigger names it, built or not.
		key("End");
		expect(highlighted().id).not.toBe("");
		key("Enter");
		expect(values).toEqual(["c4999"]);
		expect(trigger().textContent).toContain("Country 4999");
		expect(value()).toBe("c4999");
	});

	it("seeks by typing across the options not built", async () => {
		const values: string[] = [];
		view = mount(
			Select({
				onValueChange: (v) => values.push(v),
				children: () =>
					html`${SelectTrigger({ children: SelectValue({}) })}${SelectContent({
						children: () =>
							SelectItems<string>({
								items: [
									...Array.from({ length: 3000 }, (_, i) => `apple ${i}`),
									"zucchini",
								],
								value: (name) => name,
							}),
					})}`,
			}),
		);
		trigger().focus();
		key("ArrowDown");
		await tick();
		key("z");
		key("Enter");
		expect(values).toEqual(["zucchini"]);
	});

	it("keeps a space typed mid-search in the search, as Radix does", async () => {
		const values: string[] = [];
		view = mount(
			Select({
				onValueChange: (v) => values.push(v),
				children: () =>
					html`${SelectTrigger({ children: SelectValue({}) })}${SelectContent({
						children: () =>
							SelectItems<string>({
								items: ["new delhi", "new york", "newark"],
								value: (name) => name,
							}),
					})}`,
			}),
		);
		trigger().focus();
		key("ArrowDown");
		await tick();
		for (const character of "new y") key(character);
		expect(values).toEqual([]);
		expect(highlighted().text).toBe("new york");
		// Out of a search, a space picks the option.
		await new Promise((resolve) => setTimeout(resolve, 1100));
		key(" ");
		expect(values).toEqual(["new york"]);
	});

	it("walks from items written as parts into the data", async () => {
		const values: string[] = [];
		view = mount(
			picker({ before: true, onValueChange: (v) => values.push(v) }),
		);
		trigger().focus();
		key("ArrowDown");
		await tick();
		expect(highlighted().text).toBe("Home");
		key("ArrowDown");
		expect(highlighted().text).toBe("Country 0");
		key("ArrowUp");
		expect(highlighted().text).toBe("Home");
		key("ArrowDown");
		key("ArrowDown");
		key("Enter");
		expect(values).toEqual(["c1"]);
	});

	it("skips disabled options and will not pick them", async () => {
		const values: string[] = [];
		view = mount(
			picker({
				count: 6,
				disabled: (country) => country.code === "c1",
				onValueChange: (v) => values.push(v),
			}),
		);
		trigger().focus();
		key("ArrowDown");
		await tick();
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
		trigger().click();
		await tick();
		expect(options().length).toBe(6);
		expect(
			document.querySelectorAll(
				"[data-slot=select-content] [data-slot=select-items] [aria-hidden]",
			).length,
		).toBe(0);
	});

	it("follows a list that changes, and drops a label gone with it", async () => {
		const list = signal<readonly Country[]>(countries(3));
		view = mount(picker({ items: list, defaultValue: "c2" }));
		expect(trigger().textContent).toContain("Country 2");
		list([{ code: "c9", name: "Nine", region: "Asia" }]);
		await tick();
		trigger().click();
		await tick();
		expect(options().map((option) => option.textContent?.trim())).toEqual([
			"Nine",
		]);
		expect(labels()).toEqual(["Asia"]);
	});

	it("renders the trigger's label on the server", () => {
		resetIds();
		const out = renderToString(picker({ defaultValue: "c1234" }));
		expect(out).toContain("Country 1234");
		expect(out).not.toContain("style=");
	});
});

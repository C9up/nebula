/**
 * `ComboboxItems` in Chromium: 5,000 options in the popup's `ComboboxList`,
 * which scrolls. The popup sits under the field as with a short list; only
 * the options in view are built; the arrows scroll to the option they
 * highlight, which is built and named by the field; typing starts the list
 * again from its top.
 */

import "../../nebula.css";
import { html, render } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	Combobox,
	ComboboxContent,
	ComboboxEmpty,
	ComboboxInput,
	ComboboxItems,
	ComboboxList,
	ComboboxTrigger,
	ComboboxValue,
} from "../../src/organisms/Combobox.js";

interface Country {
	code: string;
	name: string;
	region: string;
}

function countries(count: number, long = false): Country[] {
	const regions = ["Africa", "Americas", "Asia", "Europe", "Oceania"];
	return Array.from({ length: count }, (_, index) => ({
		code: `c${index}`,
		// Every ninth option wraps onto two lines: options of their own heights.
		name:
			long && index % 9 === 0
				? `Country ${index}, whose name is long enough to wrap onto a second line`
				: `Country ${index}`,
		region: regions[Math.floor(index / 1000) % regions.length] ?? "",
	}));
}

let host: HTMLElement;
const cleanups: (() => void)[] = [];
const errors: string[] = [];
const onError = (event: ErrorEvent): void => {
	errors.push(event.message);
};

beforeEach(() => {
	host = document.createElement("div");
	host.className = "w-[320px] p-8";
	document.body.appendChild(host);
	errors.length = 0;
	window.addEventListener("error", onError);
});

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
	window.removeEventListener("error", onError);
});

const frame = () =>
	new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function settle(frames = 3): Promise<void> {
	for (let i = 0; i < frames; i++) await frame();
}

function picker(
	options: { long?: boolean; onValueChange?: (v?: string) => void } = {},
) {
	return Combobox({
		onValueChange: options.onValueChange,
		children: () =>
			html`${ComboboxInput({ placeholder: "Pick a country" })}${ComboboxContent(
				{
					children: () =>
						html`${ComboboxEmpty({ children: "No country." })}${ComboboxList({
							children: () =>
								ComboboxItems<Country>({
									items: countries(5000, options.long),
									value: (country) => country.code,
									textValue: (country) => country.name,
									keywords: (country) => [country.region],
									group: (country) => country.region,
								}),
						})}`,
				},
			)}`,
	});
}

const field = (): HTMLInputElement => {
	const element = document.querySelector<HTMLInputElement>(
		"input[role=combobox]",
	);
	if (element === null) throw new Error("no field");
	return element;
};

const list = (): HTMLElement => {
	const box = document.querySelector<HTMLElement>("[data-slot=combobox-list]");
	if (box === null) throw new Error("no list");
	return box;
};

const options = (): HTMLElement[] => [
	...document.querySelectorAll<HTMLElement>(
		"[data-slot=combobox-items] [role=option]",
	),
];

/** The highlighted option: built, named by the field, and inside the list's box. */
function expectHighlightShown(text: string): void {
	const id = field().getAttribute("aria-activedescendant") ?? "";
	const option = document.getElementById(id);
	expect(option, `${text} is not built`).not.toBeNull();
	expect(option?.textContent?.trim()).toBe(text);
	const box = list().getBoundingClientRect();
	const rect = option?.getBoundingClientRect();
	expect(rect?.top).toBeGreaterThanOrEqual(box.top - 0.5);
	expect(rect?.bottom).toBeLessThanOrEqual(box.bottom + 0.5);
}

/** From the top of the list's box to its bottom, the rows built leave no gap. */
function expectBoxCovered(): void {
	const box = list();
	const frameBox = box.getBoundingClientRect();
	const style = getComputedStyle(box);
	const top =
		frameBox.top + box.clientTop + Number.parseFloat(style.paddingTop);
	const bottom =
		frameBox.top +
		box.clientTop +
		box.clientHeight -
		Number.parseFloat(style.paddingBottom);
	let line = top;
	for (const row of document.querySelectorAll<HTMLElement>(
		"[data-slot=combobox-items] [data-index]",
	)) {
		const rect = row.getBoundingClientRect();
		if (rect.bottom <= line) continue;
		if (rect.top >= bottom) break;
		expect(rect.top, `gap before row ${row.dataset.index}`).toBeLessThanOrEqual(
			line + 0.5,
		);
		line = rect.bottom;
	}
	expect(line, "the rows stop short of the bottom").toBeGreaterThanOrEqual(
		bottom - 0.5,
	);
}

async function key(name: string, times = 1): Promise<void> {
	for (let i = 0; i < times; i++) {
		field().dispatchEvent(
			new KeyboardEvent("keydown", { key: name, bubbles: true }),
		);
		await settle(1);
	}
	await settle(3);
}

async function type(text: string): Promise<void> {
	field().value = text;
	field().dispatchEvent(new Event("input", { bubbles: true }));
	await settle();
}

describe("ComboboxItems in a browser", () => {
	it("opens under the field and scrolls 5,000 options, building those in view", async () => {
		cleanups.push(render(picker(), host));
		await settle();
		field().focus();
		field().click();
		await settle(4);
		// Its opening animation scales it: measured before the end, it is smaller.
		await Promise.all(
			document
				.querySelector("[data-slot=combobox-content]")
				?.getAnimations({ subtree: true })
				.map((animation) => animation.finished) ?? [],
		);

		// The popup is placed as with a short list: under the field's group,
		// as wide as it, inside the window.
		const anchor = field()
			.closest("[data-slot=input-group]")
			?.getBoundingClientRect();
		const popup = document
			.querySelector("[data-slot=combobox-content]")
			?.getBoundingClientRect();
		expect(popup?.top).toBeGreaterThan((anchor?.bottom ?? 0) - 0.5);
		expect(popup?.left).toBeCloseTo(anchor?.left ?? 0, 0);
		expect(popup?.width).toBeCloseTo(anchor?.width ?? 0, 0);
		expect(popup?.bottom).toBeLessThanOrEqual(window.innerHeight);

		const box = list();
		expect(box.clientHeight).toBeGreaterThan(150);
		expect(box.scrollHeight).toBeGreaterThan(5000 * 25);
		expect(options().length).toBeLessThan(40);
		for (const offset of [0, 999, 60_000, box.scrollHeight]) {
			box.scrollTop = offset;
			await settle(3);
			expectBoxCovered();
			expect(options().length).toBeLessThan(40);
		}
		expect(options().at(-1)?.textContent?.trim()).toBe("Country 4999");
		expect(errors).toEqual([]);
	});

	it("keeps the highlight built and in view with the arrows, and picks it", async () => {
		const values: (string | undefined)[] = [];
		cleanups.push(
			render(picker({ onValueChange: (v) => values.push(v) }), host),
		);
		await settle();
		field().focus();
		await key("ArrowDown");
		expectHighlightShown("Country 0");
		await key("ArrowDown", 30);
		expectHighlightShown("Country 30");
		// Up past the first goes back to the field; once more wraps to the last.
		await key("ArrowUp", 31);
		await key("ArrowUp");
		expectHighlightShown("Country 4999");
		await key("ArrowUp", 2);
		expectHighlightShown("Country 4997");
		await key("Enter");
		expect(values).toEqual(["c4997"]);
		expect(field().value).toBe("Country 4997");
		expect(errors).toEqual([]);
	});

	it("opens the first time on a chosen value, scrolled to it", async () => {
		cleanups.push(
			render(
				Combobox({
					defaultValue: "c4321",
					children: () =>
						html`${ComboboxInput({})}${ComboboxContent({
							children: () =>
								html`${ComboboxList({
									children: () =>
										ComboboxItems<Country>({
											items: countries(5000),
											value: (country) => country.code,
											textValue: (country) => country.name,
										}),
								})}`,
						})}`,
				}),
				host,
			),
		);
		await settle();
		expect(field().value).toBe("Country 4321");
		field().focus();
		field().click();
		await settle(6);
		expectHighlightShown("Country 4321");
		expect(errors).toEqual([]);
	});

	it("opens on the chosen option, scrolled to it", async () => {
		cleanups.push(render(picker(), host));
		await settle();
		field().focus();
		await type("country 3210");
		await key("ArrowDown");
		await key("Enter");
		expect(field().value).toBe("Country 3210");
		field().click();
		await settle(6);
		expectHighlightShown("Country 3210");
		expect(errors).toEqual([]);
	});

	it("filters the whole list and starts again from its top", async () => {
		cleanups.push(render(picker(), host));
		await settle();
		field().focus();
		field().click();
		await settle(4);
		list().scrollTop = 40_000;
		await settle();
		await type("europe");
		expect(list().scrollTop).toBe(0);
		expect(options()[0]?.textContent?.trim()).toBe("Country 3000");
		expect(options()[0]?.getAttribute("aria-setsize")).toBe("1000");
		expectBoxCovered();
		await key("ArrowDown");
		expectHighlightShown("Country 3000");
	});

	it("measures options of their own heights", async () => {
		cleanups.push(render(picker({ long: true }), host));
		await settle();
		field().focus();
		field().click();
		await settle(4);
		const heights = new Set(
			options().map((option) =>
				Math.round(option.getBoundingClientRect().height),
			),
		);
		expect(heights.size).toBeGreaterThan(1);
		await key("ArrowUp");
		expectHighlightShown("Country 4999");
		for (const offset of [12_345, 80_000]) {
			list().scrollTop = offset;
			await settle(4);
			expectBoxCovered();
		}
		expect(errors).toEqual([]);
	});
});

describe("Combobox with more options than it builds at once", () => {
	const many = Array.from({ length: 150 }, (_, i) => ({
		value: `v${i}`,
		label: `Item ${i}`,
	}));

	async function chooseThird(): Promise<void> {
		field().click();
		await settle(6);
		const empty = document.querySelector("[data-slot=combobox-empty]");
		expect(empty?.textContent).toBe("");
		options()[2]?.click();
		await settle(6);
	}

	it("chooses a clicked option given as `options`, each time it opens", async () => {
		const chosen: (string | undefined)[] = [];
		cleanups.push(
			render(
				Combobox({
					options: many,
					onValueChange: (v?: string) => chosen.push(v),
				}),
				host,
			),
		);
		await chooseThird();
		expect(chosen).toEqual(["v2"]);
		expect(field().value).toBe("Item 2");
		expect(field().getAttribute("aria-expanded")).toBe("false");

		await type("Item 14");
		await settle(6);
		options()[1]?.click();
		await settle(6);
		expect(chosen).toEqual(["v2", "v140"]);
		expect(errors).toEqual([]);
	});
});

describe("typing on the closed trigger of ComboboxItems", () => {
	it("chooses among every option once a search is closed", async () => {
		const { userEvent } = await import("vitest/browser");
		const names = ["India", "Item 7", "Zulu"];
		cleanups.push(
			render(
				Combobox({
					defaultValue: "Zulu",
					children: () =>
						html`${ComboboxTrigger({ children: ComboboxValue({}) })}${ComboboxContent(
							{
								children: () =>
									html`${ComboboxInput({})}${ComboboxList({
										children: () =>
											ComboboxItems<string>({
												items: names,
												value: (name) => name,
											}),
									})}`,
							},
						)}`,
				}),
				host,
			),
		);
		await settle();
		const trigger = document.querySelector<HTMLElement>(
			"[data-slot=combobox-trigger]",
		);
		if (trigger === null) throw new Error("no trigger");
		await userEvent.click(trigger);
		await settle();
		await userEvent.keyboard("Item 7");
		await settle();
		expect(options().map((option) => option.textContent?.trim())).toEqual([
			"Item 7",
		]);
		await userEvent.keyboard("{Escape}");
		await settle(20);
		expect(document.activeElement).toBe(trigger);
		await userEvent.keyboard("i");
		await settle();
		expect(
			document.querySelector("[data-slot=combobox-value]")?.textContent,
		).toBe("India");
		expect(errors).toEqual([]);
	});
});

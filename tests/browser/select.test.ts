/**
 * `SelectItems` in Chromium: 5,000 options in the panel, which scrolls. Only
 * the options in view are built; the list opens on the chosen option, laid
 * on the trigger or scrolled to; the keyboard scrolls to the option it
 * reaches, which is built and named by the trigger, even when the list
 * scrolls under a pointer resting on it.
 */

import "../../nebula.css";
import { html, render } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	Select,
	SelectContent,
	SelectItems,
	SelectTrigger,
	SelectValue,
} from "../../src/organisms/Select.js";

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
	host.className = "p-8 pt-48";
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
	options: {
		long?: boolean;
		defaultValue?: string;
		position?: "item-aligned" | "popper";
		onValueChange?: (v: string) => void;
	} = {},
) {
	return Select({
		defaultValue: options.defaultValue,
		onValueChange: options.onValueChange,
		children: () =>
			html`${SelectTrigger({
				class: "w-56",
				children: SelectValue({ placeholder: "Pick a country" }),
			})}${SelectContent({
				position: options.position,
				children: () =>
					SelectItems<Country>({
						items: countries(5000, options.long),
						value: (country) => country.code,
						textValue: (country) => country.name,
						group: (country) => country.region,
					}),
			})}`,
	});
}

const trigger = (): HTMLElement => {
	const element = document.querySelector<HTMLElement>(
		"[data-slot=select-trigger]",
	);
	if (element === null) throw new Error("no trigger");
	return element;
};

const panel = (): HTMLElement => {
	const box = document.querySelector<HTMLElement>(
		"[data-nebula-portal] [data-slot=select-content]",
	);
	if (box === null) throw new Error("no panel");
	return box;
};

const options = (): HTMLElement[] => [
	...panel().querySelectorAll<HTMLElement>(
		"[data-slot=select-items] [role=option]",
	),
];

/** The highlighted option: built, named by the trigger, and inside the panel's box. */
function expectHighlightShown(text: string): HTMLElement {
	const id = trigger().getAttribute("aria-activedescendant") ?? "";
	const option = document.getElementById(id);
	expect(option, `${text} is not built`).not.toBeNull();
	expect(option?.textContent?.trim()).toBe(text);
	const box = panel().getBoundingClientRect();
	const rect = option?.getBoundingClientRect();
	expect(rect?.top).toBeGreaterThanOrEqual(box.top - 0.5);
	expect(rect?.bottom).toBeLessThanOrEqual(box.bottom + 0.5);
	if (option === null) throw new Error("no option");
	return option;
}

/** From the top of the panel's box to its bottom, the rows built leave no gap. */
function expectBoxCovered(): void {
	const box = panel();
	const frameBox = box.getBoundingClientRect();
	const top = frameBox.top + box.clientTop;
	const bottom = top + box.clientHeight;
	const block = box.querySelector("[data-slot=select-items]");
	const padding =
		block === null ? 0 : Number.parseFloat(getComputedStyle(block).paddingTop);
	let line = Math.max(
		top,
		(block?.getBoundingClientRect().top ?? top) + padding,
	);
	for (const row of box.querySelectorAll<HTMLElement>(
		"[data-slot=select-items] [data-index]",
	)) {
		const rect = row.getBoundingClientRect();
		if (rect.bottom <= line) continue;
		if (rect.top >= bottom) break;
		expect(rect.top, `gap before row ${row.dataset.index}`).toBeLessThanOrEqual(
			line + 0.5,
		);
		line = rect.bottom;
	}
	const end = (block?.getBoundingClientRect().bottom ?? bottom) - padding;
	expect(line, "the rows stop short of the bottom").toBeGreaterThanOrEqual(
		Math.min(bottom, end) - 0.5,
	);
}

async function key(name: string, times = 1): Promise<void> {
	for (let i = 0; i < times; i++) {
		trigger().dispatchEvent(
			new KeyboardEvent("keydown", { key: name, bubbles: true }),
		);
		await settle(1);
	}
	await settle(3);
}

async function open(): Promise<void> {
	trigger().focus();
	trigger().click();
	await settle(4);
}

describe("SelectItems in a browser", () => {
	it("scrolls 5,000 options, building those in view", async () => {
		cleanups.push(render(picker({ position: "popper" }), host));
		await settle();
		await open();
		const box = panel();
		expect(box.clientHeight).toBeGreaterThan(150);
		expect(box.getBoundingClientRect().bottom).toBeLessThanOrEqual(
			window.innerHeight,
		);
		expect(box.scrollHeight).toBeGreaterThan(5000 * 25);
		expect(options().length).toBeLessThan(60);
		for (const offset of [0, 999, 60_000, box.scrollHeight]) {
			box.scrollTop = offset;
			await settle(3);
			expectBoxCovered();
			expect(options().length).toBeLessThan(60);
		}
		expect(options().at(-1)?.textContent?.trim()).toBe("Country 4999");
		expect(errors).toEqual([]);
	});

	it("keeps the region label stuck at the top while its options scroll under it", async () => {
		cleanups.push(render(picker({ position: "popper" }), host));
		await settle();
		await open();
		const box = panel();
		// Deep into Asia: its label, hundreds of options up, is built.
		box.scrollTop = 60_000;
		await settle();
		const label = [
			...box.querySelectorAll<HTMLElement>("[data-slot=select-items-label]"),
		].find((element) => element.textContent === "Asia");
		expect(label, "the label is not built").toBeDefined();
		const top = box.getBoundingClientRect().top + box.clientTop;
		expect(label?.getBoundingClientRect().top).toBeCloseTo(top, 0);
		expectBoxCovered();
		expect(options().length).toBeLessThan(60);
		expect(errors).toEqual([]);
	});

	it("opens item-aligned on a chosen option far down, laid on the trigger", async () => {
		cleanups.push(render(picker({ defaultValue: "c4321" }), host));
		await settle();
		expect(trigger().textContent).toContain("Country 4321");
		await open();
		const option = expectHighlightShown("Country 4321");
		const triggerBox = trigger().getBoundingClientRect();
		const optionBox = option.getBoundingClientRect();
		expect(
			Math.abs(
				optionBox.top +
					optionBox.height / 2 -
					(triggerBox.top + triggerBox.height / 2),
			),
		).toBeLessThan(2);
		expect(options().length).toBeLessThan(60);
		expectBoxCovered();
		expect(errors).toEqual([]);
	});

	it("opens as a popper on the chosen option, scrolled to it", async () => {
		cleanups.push(
			render(picker({ defaultValue: "c3210", position: "popper" }), host),
		);
		await settle();
		await open();
		expectHighlightShown("Country 3210");
		expectBoxCovered();
		expect(errors).toEqual([]);
	});

	it("keeps the highlight built and in view with the keyboard, and picks it", async () => {
		const values: string[] = [];
		cleanups.push(
			render(
				picker({ position: "popper", onValueChange: (v) => values.push(v) }),
				host,
			),
		);
		await settle();
		trigger().focus();
		await key("ArrowDown");
		expectHighlightShown("Country 0");
		await key("ArrowDown", 30);
		expectHighlightShown("Country 30");
		await key("End");
		expectHighlightShown("Country 4999");
		await key("ArrowUp", 2);
		expectHighlightShown("Country 4997");
		await key("Home");
		expectHighlightShown("Country 0");
		// Type-ahead reaches an option not built, and the list scrolls to it.
		for (const character of "country 4321") {
			trigger().dispatchEvent(
				new KeyboardEvent("keydown", { key: character, bubbles: true }),
			);
		}
		await settle(4);
		expectHighlightShown("Country 4321");
		await key("Enter");
		expect(values).toEqual(["c4321"]);
		expect(trigger().textContent).toContain("Country 4321");
		expect(errors).toEqual([]);
	});

	it("keeps the keyboard's highlight while the list scrolls under a resting pointer", async () => {
		const { userEvent } = await import("vitest/browser");
		cleanups.push(render(picker({ defaultValue: "c2500" }), host));
		await settle();
		// A real click: the pointer stays where the trigger was, over the panel
		// laid on it. The list scrolling under it must not move the highlight.
		await userEvent.click(trigger());
		await settle(4);
		expectHighlightShown("Country 2500");
		await key("End");
		expectHighlightShown("Country 4999");
		await key("Home");
		expectHighlightShown("Country 0");
		await key("ArrowDown", 3);
		expectHighlightShown("Country 3");
		// Moving the pointer still highlights the option under it.
		const target = options().find(
			(option) => option.textContent?.trim() === "Country 5",
		);
		if (target === undefined) throw new Error("Country 5 is not built");
		await userEvent.hover(target);
		await settle();
		expectHighlightShown("Country 5");
		expect(errors).toEqual([]);
	});

	it("still follows the scroll after closing and opening again", async () => {
		cleanups.push(render(picker({ position: "popper" }), host));
		await settle();
		for (let round = 0; round < 2; round++) {
			await open();
			const box = panel();
			for (const offset of [30_000, 90_000]) {
				box.scrollTop = offset;
				await settle(4);
				expectBoxCovered();
			}
			trigger().focus();
			await key("Escape");
			await settle(30);
			expect(
				document.querySelector("[data-slot=select-content][data-state=open]"),
			).toBeNull();
		}
		expect(errors).toEqual([]);
	});

	it("measures options of their own heights", async () => {
		cleanups.push(render(picker({ long: true, position: "popper" }), host));
		await settle();
		await open();
		const heights = new Set(
			options().map((option) =>
				Math.round(option.getBoundingClientRect().height),
			),
		);
		expect(heights.size).toBeGreaterThan(1);
		await key("End");
		expectHighlightShown("Country 4999");
		for (const offset of [12_345, 80_000]) {
			panel().scrollTop = offset;
			await settle(4);
			expectBoxCovered();
		}
		expect(errors).toEqual([]);
	});
});

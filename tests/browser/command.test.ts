/**
 * `CommandItems` in Chromium: 5,000 options in `CommandList`, which scrolls.
 * Only the options in view are built; the arrows, Home and End scroll to the
 * option they highlight, which is built and named by the input; options of
 * their own heights are measured; it works the same in `CommandDialog`.
 */

import "../../nebula.css";
import { html, render } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	Command,
	CommandInput,
	CommandItems,
	CommandList,
} from "../../src/organisms/Command.js";
import { CommandDialog } from "../../src/organisms/CommandDialog.js";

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
	host.className = "w-[360px]";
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

function parts(long = false) {
	return () =>
		html`${CommandInput({})}${CommandList({
			children: () =>
				CommandItems<Country>({
					items: countries(5000, long),
					value: (country) => country.code,
					textValue: (country) => country.name,
					keywords: (country) => [country.region],
					group: (country) => country.region,
				}),
		})}`;
}

const input = (): HTMLInputElement => {
	const field = document.querySelector<HTMLInputElement>(
		"[data-slot='command-input']",
	);
	if (field === null) throw new Error("no input");
	return field;
};

const list = (): HTMLElement => {
	const box = document.querySelector<HTMLElement>("[data-slot='command-list']");
	if (box === null) throw new Error("no list");
	return box;
};

const options = (): HTMLElement[] => [
	...document.querySelectorAll<HTMLElement>(
		"[data-slot='command-items'] [role=option]",
	),
];

/** The highlighted option: built, named by the input, and inside the list's box. */
function expectHighlightShown(text: string): void {
	const id = input().getAttribute("aria-activedescendant") ?? "";
	const option = document.getElementById(id);
	expect(option, `${text} is not built`).not.toBeNull();
	expect(option?.textContent).toBe(text);
	const box = list().getBoundingClientRect();
	const rect = option?.getBoundingClientRect();
	expect(rect?.top).toBeGreaterThanOrEqual(box.top - 0.5);
	expect(rect?.bottom).toBeLessThanOrEqual(box.bottom + 0.5);
}

/** From the top of the list's box to its bottom, the rows built leave no gap. */
function expectBoxCovered(): void {
	const box = list();
	const frameBox = box.getBoundingClientRect();
	const top = frameBox.top + box.clientTop;
	const bottom = top + box.clientHeight;
	const rows = [
		...document.querySelectorAll<HTMLElement>(
			"[data-slot='command-items'] [data-index]",
		),
	];
	let line = top;
	for (const row of rows) {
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
		input().dispatchEvent(
			new KeyboardEvent("keydown", { key: name, bubbles: true }),
		);
		await settle(1);
	}
	await settle(3);
}

describe("CommandItems in a browser", () => {
	it("scrolls 5,000 options and builds only those in view", async () => {
		cleanups.push(render(Command({ children: parts() }), host));
		await settle();
		const box = list();
		expect(box.clientHeight).toBeGreaterThan(200);
		expect(box.scrollHeight).toBeGreaterThan(5000 * 30);
		expect(options().length).toBeLessThan(40);
		for (const offset of [0, 999, 60_000, box.scrollHeight]) {
			box.scrollTop = offset;
			await settle(3);
			expectBoxCovered();
			expect(options().length).toBeLessThan(40);
		}
		expect(options().at(-1)?.textContent).toBe("Country 4999");
		expect(errors).toEqual([]);
	});

	it("keeps the highlight built and in view, with the arrows, Home and End", async () => {
		cleanups.push(render(Command({ children: parts() }), host));
		await settle();
		input().focus();
		await key("ArrowDown", 30);
		expectHighlightShown("Country 30");
		await key("End");
		expectHighlightShown("Country 4999");
		await key("ArrowUp", 3);
		expectHighlightShown("Country 4996");
		await key("Home");
		expectHighlightShown("Country 0");
		expect(options().length).toBeLessThan(40);
		expect(errors).toEqual([]);
	});

	it("keeps the keyboard's highlight while the list scrolls under a resting pointer", async () => {
		const { userEvent } = await import("vitest/browser");
		cleanups.push(render(Command({ children: parts() }), host));
		await settle();
		const first = options()[3];
		if (first === undefined) throw new Error("no option");
		// The pointer rests on the list; the keyboard scrolls it underneath.
		await userEvent.hover(first);
		await settle();
		expectHighlightShown("Country 3");
		input().focus();
		await key("End");
		expectHighlightShown("Country 4999");
		await key("Home");
		expectHighlightShown("Country 0");
		await key("ArrowDown", 40);
		expectHighlightShown("Country 40");
		expect(errors).toEqual([]);
	});

	it("keeps the region heading stuck at the top while its options scroll under it", async () => {
		cleanups.push(render(Command({ children: parts() }), host));
		await settle();
		const box = list();
		const heading = (text: string): HTMLElement | undefined =>
			[
				...document.querySelectorAll<HTMLElement>(
					"[data-slot='command-items-heading']",
				),
			].find((element) => element.textContent === text);
		// Deep into the Americas: their heading, a thousand options up, is built.
		box.scrollTop = 60_000;
		await settle();
		const americas = heading("Americas");
		expect(americas, "the heading is not built").toBeDefined();
		const top = box.getBoundingClientRect().top + box.clientTop;
		expect(americas?.getBoundingClientRect().top).toBeCloseTo(top, 0);
		expect(options().length).toBeLessThan(40);

		// The highlight, walked up, stays below the heading rather than under it.
		input().focus();
		await key("End");
		await key("ArrowUp", 20);
		expectHighlightShown("Country 4979");
		const oceania = heading("Oceania");
		const id = input().getAttribute("aria-activedescendant") ?? "";
		const option = document.getElementById(id);
		expect(oceania?.getBoundingClientRect().top).toBeCloseTo(top, 0);
		expect(option?.getBoundingClientRect().top).toBeGreaterThanOrEqual(
			(oceania?.getBoundingClientRect().bottom ?? 0) - 0.5,
		);
		expect(errors).toEqual([]);
	});

	it("filters the whole list and starts again from the top", async () => {
		cleanups.push(render(Command({ children: parts() }), host));
		await settle();
		list().scrollTop = 40_000;
		await settle();
		input().value = "europe";
		input().dispatchEvent(new Event("input", { bubbles: true }));
		await settle();
		// The highlight is back on the first match, and the list scrolled to it.
		expectHighlightShown("Country 3000");
		expect(options()[0]?.getAttribute("aria-setsize")).toBe("1000");
		expectBoxCovered();
	});

	it("sorts 5,000 options by fuzzy score in under 16 ms a keystroke", async () => {
		cleanups.push(render(Command({ children: parts() }), host));
		await settle();
		list().scrollTop = 40_000;
		await settle();
		const typed = [
			"c",
			"co",
			"cou",
			"coun",
			"cn 4",
			"cn 49",
			"cn 499",
			"cn 4999",
		];
		const times: number[] = [];
		for (const text of typed) {
			const start = performance.now();
			input().value = text;
			input().dispatchEvent(new Event("input", { bubbles: true }));
			// What the keystroke costs before the browser can paint: the handler
			// and the microtasks it queues.
			await Promise.resolve();
			await Promise.resolve();
			times.push(performance.now() - start);
			await settle(2);
		}
		console.info(`keystroke ms: ${times.map((t) => t.toFixed(1)).join(" ")}`);
		// The median holds the 16 ms budget; the worst keystroke only has to stay
		// clear of a stall (a garbage collection on a loaded machine).
		const median = [...times].sort((a, b) => a - b)[times.length >> 1] ?? 0;
		expect(median).toBeLessThan(16);
		expect(Math.max(...times)).toBeLessThan(60);
		// The best match is first, built and in view, and the counts are right.
		expectHighlightShown("Country 4999");
		const first = options()[0];
		expect(first?.textContent).toBe("Country 4999");
		expect(first?.getAttribute("aria-posinset")).toBe("1");
		const size = Number(first?.getAttribute("aria-setsize"));
		expect(size).toBeGreaterThan(1);
		expect(size).toBeLessThan(5000);
		expectBoxCovered();
		expect(errors).toEqual([]);
	});

	it("keeps the arrows on the sorted order and marks the matched letters", async () => {
		cleanups.push(
			render(
				Command({
					highlight: true,
					children: parts(),
				}),
				host,
			),
		);
		await settle();
		input().value = "cn 12";
		input().dispatchEvent(new Event("input", { bubbles: true }));
		await settle();
		const first = options()[0];
		expect(first?.textContent).toBe("Country 12");
		expect(
			first?.querySelectorAll("[data-slot='command-match']").length,
		).toBeGreaterThan(0);
		await key("ArrowDown");
		const id = input().getAttribute("aria-activedescendant") ?? "";
		expect(document.getElementById(id)?.getAttribute("aria-posinset")).toBe(
			"2",
		);
		expect(errors).toEqual([]);
	});

	it("measures options of their own heights", async () => {
		cleanups.push(render(Command({ children: parts(true) }), host));
		await settle();
		const heights = new Set(
			options().map((option) =>
				Math.round(option.getBoundingClientRect().height),
			),
		);
		expect(heights.size).toBeGreaterThan(1);
		input().focus();
		await key("End");
		expectHighlightShown("Country 4999");
		for (const offset of [12_345, 80_000]) {
			list().scrollTop = offset;
			await settle(4);
			expectBoxCovered();
		}
		expect(errors).toEqual([]);
	});

	it("works the same in CommandDialog", async () => {
		const values: string[] = [];
		cleanups.push(
			render(
				CommandDialog({
					open: true,
					onSelect: (value) => values.push(value),
					children: parts(),
				}),
				host,
			),
		);
		await settle(6);
		expect(options().length).toBeGreaterThan(5);
		expect(options().length).toBeLessThan(40);
		input().focus();
		await key("ArrowDown", 20);
		expectHighlightShown("Country 20");
		await key("Enter");
		expect(values).toEqual(["c20"]);
		expect(errors).toEqual([]);
	});

	it("never names an option the wheel scrolled out, and the arrows go on from it", async () => {
		cleanups.push(render(Command({ children: parts() }), host));
		await settle();
		input().focus();
		input().value = "cou";
		input().dispatchEvent(new Event("input", { bubbles: true }));
		await settle();
		const named = (): HTMLElement | null =>
			document.getElementById(
				input().getAttribute("aria-activedescendant") ?? "",
			);
		await key("ArrowDown", 5);
		const active = named()?.textContent;
		await key("ArrowDown");
		const following = named()?.textContent ?? "";
		await key("ArrowUp");
		expect(named()?.textContent).toBe(active);

		list().scrollTop = 80_000;
		await settle(4);
		expect(input().hasAttribute("aria-activedescendant")).toBe(false);
		// Scrolled back by hand: the option is built, and named again.
		list().scrollTop = 0;
		await settle(4);
		expect(named()?.textContent).toBe(active);

		list().scrollTop = 80_000;
		await settle(4);
		await key("ArrowDown");
		expectHighlightShown(following);
		expect(errors).toEqual([]);
	});

	it("runs the active option with Enter while it is scrolled out", async () => {
		const values: string[] = [];
		cleanups.push(
			render(
				Command({
					onSelect: (value) => values.push(value),
					children: parts(),
				}),
				host,
			),
		);
		await settle();
		input().focus();
		await key("ArrowDown", 2);
		list().scrollTop = 80_000;
		await settle(4);
		await key("Enter");
		expect(values).toEqual(["c2"]);
	});
});

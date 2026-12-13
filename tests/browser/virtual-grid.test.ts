/**
 * VirtualGrid in Chromium: 100,000 items in as many columns as the width
 * holds, fewer than 60 cells built, no hole while scrolling, the item at the
 * top kept in view through a resize, and the keyboard reaching a cell not
 * built yet.
 */

import "../../nebula.css";
import { html, render, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { VirtualGrid } from "../../src/organisms/VirtualGrid.js";

let host: HTMLElement;
const cleanups: (() => void)[] = [];
const errors: string[] = [];
const onError = (event: ErrorEvent): void => {
	errors.push(event.message);
};

beforeEach(() => {
	host = document.createElement("div");
	host.style.width = "800px";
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

async function settle(frames = 4): Promise<void> {
	for (let i = 0; i < frames; i++) await frame();
}

const items = Array.from({ length: 100_000 }, (_, index) => index);

function mountGrid(): void {
	cleanups.push(
		render(
			VirtualGrid<number>({
				items,
				minItemWidth: 150,
				rowHeight: 120,
				render: (item) =>
					html`<div class="h-[120px] rounded-lg border">Item ${item}</div>`,
			}),
			host,
		),
	);
}

function scroller(): HTMLElement {
	const element = host.querySelector<HTMLElement>("[role=grid]");
	if (element === null) throw new Error("no grid");
	return element;
}

const cells = (): HTMLElement[] => [
	...host.querySelectorAll<HTMLElement>("[role=gridcell]"),
];

function cellOf(item: number): HTMLElement | undefined {
	return cells().find((cell) => cell.textContent === `Item ${item}`);
}

/** Inside the grid's box, top and bottom. */
function shown(element: HTMLElement | undefined): boolean {
	if (element === undefined) return false;
	const box = scroller().getBoundingClientRect();
	const rect = element.getBoundingClientRect();
	return rect.bottom > box.top && rect.top < box.bottom;
}

/**
 * Across the part of the rows' box that shows inside the grid (its padding
 * left out), the rows built leave no hole.
 */
function expectBoxCovered(): void {
	const box = scroller();
	const rowsBox = host.querySelector("[data-slot=virtual-grid-rows]");
	if (rowsBox === null) throw new Error("no rows");
	const inner = box.getBoundingClientRect().top + box.clientTop;
	const rowsRect = rowsBox.getBoundingClientRect();
	const top = Math.max(inner, rowsRect.top);
	const bottom = Math.min(inner + box.clientHeight, rowsRect.bottom);
	const rows = [...host.querySelectorAll<HTMLElement>("[role=row]")].sort(
		(a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top,
	);
	let line = top;
	for (const row of rows) {
		const rect = row.getBoundingClientRect();
		if (rect.bottom <= line) continue;
		if (rect.top >= bottom) break;
		expect(
			rect.top,
			`hole before row ${row.dataset.index}`,
		).toBeLessThanOrEqual(line + 0.5);
		line = rect.bottom;
	}
	expect(line, "the rows stop short of the bottom").toBeGreaterThanOrEqual(
		bottom - 0.5,
	);
}

describe("VirtualGrid in Chromium", () => {
	it("fits the columns to the width and builds fewer than 60 cells of 100,000", async () => {
		mountGrid();
		await settle();
		const grid = scroller();
		// 792 px inside: four cells of 150 px and three gaps of 16 px.
		expect(grid.getAttribute("aria-colcount")).toBe("4");
		expect(grid.getAttribute("aria-rowcount")).toBe("25000");
		expect(cells().length).toBeLessThan(60);
		const first = cells()[0]?.getBoundingClientRect();
		expect(first?.width).toBeGreaterThan(150);
		expect(grid.scrollHeight).toBeGreaterThan(25_000 * 120);
		for (const offset of [0, 777, 400_000, 1_000_000, grid.scrollHeight]) {
			grid.scrollTop = offset;
			await settle();
			expectBoxCovered();
			expect(cells().length).toBeLessThan(60);
		}
		expect(cellOf(99_999)).toBeDefined();
		expect(errors).toEqual([]);
	});

	it("keeps the item at the top in view through a resize", async () => {
		mountGrid();
		await settle();
		const grid = scroller();
		// Row 1250 (items 5000 to 5003) at the top.
		grid.scrollTop = 1250 * 136 + 20;
		await settle();
		const top = cells().find(
			(cell) =>
				cell.getBoundingClientRect().bottom >
				grid.getBoundingClientRect().top + 1,
		);
		const item = Number(top?.textContent?.replace("Item ", ""));
		expect(item).toBeGreaterThan(4000);

		// 442 px inside: two cells of 150 px and a gap of 16 px.
		host.style.width = "450px";
		await settle(20);
		expect(grid.getAttribute("aria-colcount")).toBe("2");
		expect(shown(cellOf(item))).toBe(true);
		expectBoxCovered();
		expect(errors).toEqual([]);
	});

	it("reaches a cell not built yet from the keyboard", async () => {
		mountGrid();
		await settle();
		const grid = scroller();
		grid.focus();
		await settle();
		const press = async (key: string, init: KeyboardEventInit = {}) => {
			grid.dispatchEvent(
				new KeyboardEvent("keydown", { key, bubbles: true, ...init }),
			);
			await settle();
		};
		const active = () =>
			document.getElementById(grid.getAttribute("aria-activedescendant") ?? "");

		await press("End", { ctrlKey: true });
		expect(active()?.textContent).toBe("Item 99999");
		expect(shown(active() ?? undefined)).toBe(true);
		await press("PageUp");
		const after = Number(active()?.textContent?.replace("Item ", ""));
		expect(after).toBeLessThan(99_999 - 4);
		expect(after % 4).toBe(3);
		expect(shown(active() ?? undefined)).toBe(true);
		await press("Home", { ctrlKey: true });
		expect(active()?.textContent).toBe("Item 0");
		// The row's top meets the view's: the grid's 4 px padding scrolls past.
		expect(grid.scrollTop).toBeLessThanOrEqual(4);
		expect(shown(active() ?? undefined)).toBe(true);
		expect(errors).toEqual([]);
	});

	it("names a cell that exists after the items shrink, and activates it", async () => {
		const few = signal<readonly number[]>([0, 1, 2, 3]);
		const activated: number[] = [];
		cleanups.push(
			render(
				VirtualGrid<number>({
					items: few,
					minItemWidth: 150,
					rowHeight: 120,
					onActivate: (item) => activated.push(item),
					render: (item) =>
						html`<div class="h-[120px] rounded-lg border">Item ${item}</div>`,
				}),
				host,
			),
		);
		await settle();
		const grid = scroller();
		grid.focus();
		grid.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "End",
				ctrlKey: true,
				bubbles: true,
			}),
		);
		await settle();
		const named = () =>
			document.getElementById(grid.getAttribute("aria-activedescendant") ?? "");
		expect(named()?.textContent).toBe("Item 3");

		few([0]);
		await settle();
		expect(named()?.textContent).toBe("Item 0");
		grid.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
		);
		expect(activated).toEqual([0]);
		expect(errors).toEqual([]);
	});

	describe("when the items change under an active cell that is not built", () => {
		const range = (from: number, to: number): number[] =>
			Array.from({ length: to - from }, (_, index) => from + index);
		let data: ReturnType<typeof signal<readonly number[]>>;
		let activated: number[];

		/** 1,000 items, keyed by value, focused at the top: Item 0 active. */
		async function mountFocused(): Promise<HTMLElement> {
			data = signal<readonly number[]>(range(0, 1000));
			activated = [];
			cleanups.push(
				render(
					VirtualGrid<number>({
						items: data,
						itemKey: (item) => item,
						minItemWidth: 150,
						rowHeight: 120,
						onActivate: (item) => activated.push(item),
						render: (item) =>
							html`<div class="h-[120px] rounded-lg border">Item ${item}</div>`,
					}),
					host,
				),
			);
			await settle();
			const grid = scroller();
			grid.focus();
			await settle();
			expect(named(grid)?.textContent).toBe("Item 0");
			return grid;
		}

		function named(grid: HTMLElement): HTMLElement | null {
			const id = grid.getAttribute("aria-activedescendant");
			return id === null ? null : document.getElementById(id);
		}

		/** The attribute is absent, or names a cell built inside the grid. */
		function expectNoDanglingId(grid: HTMLElement): void {
			if (!grid.hasAttribute("aria-activedescendant")) return;
			const cell = named(grid);
			expect(cell, "aria-activedescendant names no element").not.toBeNull();
			expect(grid.contains(cell)).toBe(true);
			expect(cell?.getAttribute("role")).toBe("gridcell");
		}

		const press = async (grid: HTMLElement, key: string): Promise<void> => {
			grid.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
			await settle();
		};

		it("names no cell scrolled out of the rows built when the active item goes", async () => {
			const grid = await mountFocused();
			grid.scrollTop = 3000;
			await settle();
			data(range(1, 900));
			await settle();
			expectNoDanglingId(grid);

			await press(grid, "Enter");
			expect(activated).toEqual([1]);
			// The next key goes on from the item that took its place, into view.
			await press(grid, "ArrowRight");
			expect(named(grid)?.textContent).toBe("Item 2");
			expect(shown(named(grid) ?? undefined)).toBe(true);
			expect(errors).toEqual([]);
		});

		it("names no cell when the active item moves past the rows built", async () => {
			const grid = await mountFocused();
			data([...range(1, 900), 0]);
			await settle();
			expectNoDanglingId(grid);

			await press(grid, "Enter");
			expect(activated).toEqual([0]);
			await press(grid, "ArrowLeft");
			expect(named(grid)?.textContent).toBe("Item 899");
			expect(shown(named(grid) ?? undefined)).toBe(true);
			expect(errors).toEqual([]);
		});
	});
});

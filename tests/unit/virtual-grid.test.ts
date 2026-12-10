/**
 * VirtualGrid, in jsdom and on the server: the ARIA counts of a grid whose
 * cells are not all built, the keyboard in both axes, activation, and what
 * the server sends. Columns that follow the width, 100,000 items and a resize
 * are in `tests/browser/virtual-grid.test.ts`.
 */

import { html, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	VirtualGrid,
	type VirtualGridProps,
} from "../../src/organisms/VirtualGrid.js";
import { mount, tick } from "./helpers.js";

const disposers: (() => void)[] = [];
afterEach(() => {
	for (const dispose of disposers.splice(0)) dispose();
});

const numbers = (count: number): number[] =>
	Array.from({ length: count }, (_, index) => index + 1);

function grid(props: Partial<VirtualGridProps<number>> = {}): HTMLElement {
	const mounted = mount(
		html`${VirtualGrid<number>({
			items: numbers(10),
			render: (item) => `Item ${item}`,
			...props,
		})}`,
	);
	disposers.push(() => mounted.dispose());
	return mounted.host;
}

function root(host: HTMLElement): HTMLElement {
	const element = host.querySelector<HTMLElement>("[role=grid]");
	if (element === null) throw new Error("no grid");
	return element;
}

async function press(
	host: HTMLElement,
	key: string,
	init: KeyboardEventInit = {},
): Promise<void> {
	root(host).dispatchEvent(
		new KeyboardEvent("keydown", { key, bubbles: true, ...init }),
	);
	await tick();
}

const activeText = (host: HTMLElement): string | null | undefined => {
	const id = root(host).getAttribute("aria-activedescendant") ?? "";
	return document.getElementById(id)?.textContent;
};

describe("VirtualGrid", () => {
	it("lays the items in rows of the columns, with their ARIA counts", async () => {
		const host = grid({ initialColumns: 4 });
		await tick();
		const grid_ = root(host);
		expect(grid_.getAttribute("aria-rowcount")).toBe("3");
		expect(grid_.getAttribute("aria-colcount")).toBe("4");
		const rows = [...host.querySelectorAll("[role=row]")];
		expect(rows.map((row) => row.getAttribute("aria-rowindex"))).toEqual([
			"1",
			"2",
			"3",
		]);
		const cells = [...host.querySelectorAll("[role=gridcell]")];
		expect(cells.map((cell) => cell.textContent)).toEqual(
			numbers(10).map((item) => `Item ${item}`),
		);
		expect(cells[5]?.getAttribute("aria-colindex")).toBe("2");
		// The short last row keeps its cells their width with empty shares.
		expect(rows[2]?.querySelectorAll("[aria-hidden=true]").length).toBe(2);
	});

	it("builds only the first rows of a long grid, and counts all of them", async () => {
		const host = grid({
			items: numbers(100_000),
			initialColumns: 5,
			rowHeight: 200,
			initialViewport: 400,
		});
		await tick();
		expect(root(host).getAttribute("aria-rowcount")).toBe("20000");
		expect(host.querySelectorAll("[role=row]").length).toBeLessThan(8);
	});

	it("moves the active cell in both axes, and to the ends", async () => {
		const host = grid({ initialColumns: 4 });
		await tick();
		root(host).focus();
		await tick();
		expect(activeText(host)).toBe("Item 1");
		await press(host, "ArrowRight");
		await press(host, "ArrowDown");
		expect(activeText(host)).toBe("Item 6");
		await press(host, "End");
		expect(activeText(host)).toBe("Item 8");
		// No cell beyond the row's end, and none below the last row's.
		await press(host, "ArrowRight");
		expect(activeText(host)).toBe("Item 8");
		await press(host, "ArrowDown");
		expect(activeText(host)).toBe("Item 10");
		await press(host, "ArrowDown");
		expect(activeText(host)).toBe("Item 10");
		await press(host, "Home");
		expect(activeText(host)).toBe("Item 9");
		await press(host, "ArrowUp");
		expect(activeText(host)).toBe("Item 5");
		await press(host, "ArrowLeft");
		expect(activeText(host)).toBe("Item 5");
		await press(host, "Home", { ctrlKey: true });
		expect(activeText(host)).toBe("Item 1");
		await press(host, "End", { ctrlKey: true });
		expect(activeText(host)).toBe("Item 10");
		expect(
			host.querySelector("[data-active=true]")?.getAttribute("aria-colindex"),
		).toBe("2");
	});

	it("activates a cell with Enter, Space or a click", async () => {
		const onActivate = vi.fn();
		const host = grid({ initialColumns: 4, onActivate });
		await tick();
		root(host).focus();
		await press(host, "ArrowRight");
		await press(host, "Enter");
		expect(onActivate).toHaveBeenLastCalledWith(2, 1);
		await press(host, " ");
		expect(onActivate).toHaveBeenCalledTimes(2);
		host.querySelectorAll<HTMLElement>("[role=gridcell]")[6]?.click();
		await tick();
		expect(onActivate).toHaveBeenLastCalledWith(7, 6);
		expect(activeText(host)).toBe("Item 7");
	});

	it("moves the active cell onto the last item left when the items shrink", async () => {
		const items = signal<readonly number[]>([1, 2, 3, 4]);
		const onActivate = vi.fn();
		const host = grid({ items, initialColumns: 4, onActivate });
		await tick();
		root(host).focus();
		await press(host, "End", { ctrlKey: true });
		expect(activeText(host)).toBe("Item 4");

		items([1]);
		await tick();
		expect(activeText(host)).toBe("Item 1");
		expect(host.querySelectorAll("[data-active=true]").length).toBe(1);
		await press(host, "Enter");
		expect(onActivate).toHaveBeenLastCalledWith(1, 0);

		// Emptied, the grid names no cell; filled again, it starts afresh.
		items([]);
		await tick();
		expect(root(host).hasAttribute("aria-activedescendant")).toBe(false);
		items([5, 6]);
		await tick();
		expect(root(host).hasAttribute("aria-activedescendant")).toBe(false);
		await press(host, "ArrowRight");
		expect(activeText(host)).toBe("Item 5");
	});

	it("follows the active item by its key when the items move", async () => {
		const items = signal<readonly number[]>([1, 2, 3, 4]);
		const onActivate = vi.fn();
		const host = grid({
			items,
			itemKey: (item) => item,
			initialColumns: 4,
			onActivate,
		});
		await tick();
		root(host).focus();
		await press(host, "ArrowRight");
		await press(host, "ArrowRight");
		expect(activeText(host)).toBe("Item 3");

		items([3, 4, 1, 2]);
		await tick();
		expect(activeText(host)).toBe("Item 3");
		await press(host, "ArrowRight");
		expect(activeText(host)).toBe("Item 4");

		// Its item gone, the cell stays where it was, within the items left.
		items([1, 2]);
		await tick();
		expect(activeText(host)).toBe("Item 2");
		await press(host, "Enter");
		expect(onActivate).toHaveBeenLastCalledWith(2, 1);
	});

	it("says when there is nothing to show", async () => {
		const host = grid({ items: [], emptyMessage: "Aucune photo." });
		await tick();
		expect(root(host).hidden).toBe(true);
		expect(
			host.querySelector("[data-slot=virtual-grid-empty]")?.textContent,
		).toBe("Aucune photo.");
	});
});

describe("VirtualGrid on the server", () => {
	it("renders the first rows without a style attribute", () => {
		resetIds();
		const out = renderToString(
			VirtualGrid<number>({
				items: numbers(10_000),
				render: (item) => `Item ${item}`,
				initialColumns: 4,
				rowHeight: 100,
				initialViewport: 300,
			}),
		);
		expect(out).not.toContain("style=");
		expect(out).toContain(">Item 1<");
		expect(out).not.toContain(">Item 200<");
		expect(out).toContain('aria-rowcount="2500"');
		expect((out.match(/role="gridcell"/g) ?? []).length).toBeLessThan(40);
	});
});

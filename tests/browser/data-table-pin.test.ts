/**
 * DataTable pinned columns in Chromium: the pinned cells stay at the edges of
 * the box while it scrolls sideways, in the header and the body, with a
 * grouped header and a checkbox column, in a virtual table; and a column
 * pinned from its menu moves to the edge.
 */

import "../../nebula.css";
import { render } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	DataTable,
	type DataTableColumn,
} from "../../src/organisms/DataTable.js";

interface Item {
	id: string;
	name: string;
	a: string;
	b: string;
	c: string;
	d: string;
}

let host: HTMLElement;
const cleanups: (() => void)[] = [];

beforeEach(() => {
	host = document.createElement("div");
	host.style.width = "420px";
	document.body.appendChild(host);
});

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
});

const frame = () =>
	new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function settle(frames = 5): Promise<void> {
	for (let i = 0; i < frames; i++) await frame();
}

const items: Item[] = Array.from({ length: 300 }, (_, index) => ({
	id: `i${index}`,
	name: `Item ${index}`,
	a: `a${index}`,
	b: `b${index}`,
	c: `c${index}`,
	d: `d${index}`,
}));

function columns(extra: Partial<DataTableColumn<Item>> = {}) {
	const wide = "min-w-40";
	return [
		{ key: "name", header: "Name", class: wide, pin: "left", ...extra },
		{ key: "a", header: "A", class: wide, group: "Letters" },
		{ key: "b", header: "B", class: wide, group: "Letters", pinnable: true },
		{ key: "c", header: "C", class: wide },
		{ key: "d", header: "D", class: wide, pin: "right" },
	] satisfies DataTableColumn<Item>[];
}

function mountTable(selectable = false): HTMLElement {
	cleanups.push(
		render(
			DataTable<Item>({
				columns: columns(),
				rows: items,
				rowKey: (item) => item.id,
				selectable,
				scrollClass: "max-h-72",
			}),
			host,
		),
	);
	const box = host.querySelector<HTMLElement>("[data-slot=table-container]");
	if (box === null) throw new Error("no scroll box");
	return box;
}

const cellOf = (selector: string): HTMLElement => {
	const cell = host.querySelector<HTMLElement>(selector);
	if (cell === null) throw new Error(`missing ${selector}`);
	return cell;
};

describe("nebula > DataTable, pinned columns in Chromium", () => {
	it("keeps the pinned columns at the edges while the box scrolls sideways", async () => {
		const box = mountTable();
		await settle();
		expect(box.scrollWidth).toBeGreaterThan(box.clientWidth);
		const edge = box.getBoundingClientRect();

		const freeBefore = cellOf("tbody td[data-column=c]").getBoundingClientRect()
			.left;
		box.scrollLeft = 200;
		await settle();
		const left = cellOf("tbody td[data-column=name]").getBoundingClientRect();
		const right = cellOf("tbody td[data-column=d]").getBoundingClientRect();
		expect(Math.round(left.left)).toBe(Math.round(edge.left));
		expect(Math.round(right.right)).toBe(
			Math.round(edge.right - (edge.width - box.clientWidth)),
		);
		const free = cellOf("tbody td[data-column=c]").getBoundingClientRect();
		expect(Math.round(freeBefore - free.left)).toBe(200);

		// The header cells stick with them.
		const headLeft = cellOf(
			"thead th[data-column=name]",
		).getBoundingClientRect();
		expect(Math.round(headLeft.left)).toBe(Math.round(edge.left));
		const headRight = cellOf("thead th[data-column=d]").getBoundingClientRect();
		expect(Math.round(headRight.right)).toBe(Math.round(right.right));
	});

	it("scrolls the rows under a header that stays, pinned cells included", async () => {
		const box = mountTable();
		await settle();
		box.scrollTop = 1500;
		box.scrollLeft = 120;
		await settle(8);
		const head = cellOf("thead th[data-column=name]").getBoundingClientRect();
		const edge = box.getBoundingClientRect();
		expect(Math.round(head.left)).toBe(Math.round(edge.left));
		expect(Math.round(head.top)).toBe(Math.round(edge.top));
		const row = cellOf("tbody td[data-column=name]").getBoundingClientRect();
		expect(Math.round(row.left)).toBe(Math.round(edge.left));
		expect(host.querySelectorAll("tbody tr").length).toBeLessThan(60);
	});

	it("puts the checkbox column before the pinned column", async () => {
		const box = mountTable(true);
		await settle();
		box.scrollLeft = 150;
		await settle();
		const edge = box.getBoundingClientRect();
		const select = cellOf(
			"tbody td[data-column=__select__]",
		).getBoundingClientRect();
		const name = cellOf("tbody td[data-column=name]").getBoundingClientRect();
		expect(Math.round(select.left)).toBe(Math.round(edge.left));
		expect(Math.round(name.left)).toBe(Math.round(select.right));
	});

	it("keeps the group header over its pinned column once scrolled", async () => {
		cleanups.push(
			render(
				DataTable<Item>({
					columns: [
						{
							key: "a",
							header: "A",
							class: "min-w-40",
							group: "G1",
							pin: "left",
						},
						{ key: "b", header: "B", class: "min-w-40", group: "G1" },
						{ key: "c", header: "C", class: "min-w-40", group: "G2" },
						{
							key: "d",
							header: "D",
							class: "min-w-40",
							group: "G2",
							pin: "right",
						},
					],
					rows: items,
					rowKey: (item) => item.id,
				}),
				host,
			),
		);
		const box = cellOf("[data-slot=table-container]");
		await settle();
		const groups = () =>
			[...host.querySelectorAll<HTMLElement>("thead tr:first-child th")].map(
				(cell) => cell.getBoundingClientRect(),
			);
		for (const scroll of [box.scrollWidth, 0, 150]) {
			box.scrollLeft = scroll;
			await settle();
			const cells = groups();
			const a = cellOf("thead th[data-column=a]").getBoundingClientRect();
			const d = cellOf("thead th[data-column=d]").getBoundingClientRect();
			expect(Math.round(cells[0]?.left ?? -1)).toBe(Math.round(a.left));
			expect(Math.round(cells[0]?.width ?? -1)).toBe(Math.round(a.width));
			expect(Math.round(cells.at(-1)?.right ?? -1)).toBe(Math.round(d.right));
			// What is painted over the pinned columns is their own group.
			const over = (x: number) =>
				document.elementFromPoint(x, (cells[0]?.top ?? 0) + 8)?.textContent;
			expect(over(a.left + 10)?.trim()).toBe("G1");
			expect(over(d.right - 10)?.trim()).toBe("G2");
		}
	});

	it("keeps groups, pins, facets and selection together over virtual rows", async () => {
		const selected: (readonly string[])[] = [];
		cleanups.push(
			render(
				DataTable<Item>({
					columns: [
						...columns().slice(0, 3),
						{
							key: "c",
							header: "C",
							class: "min-w-40",
							facet: {
								value: (item) =>
									Number(item.id.slice(1)) % 2 === 0 ? "even" : "odd",
							},
						},
						{ key: "d", header: "D", class: "min-w-40", pin: "right" },
					],
					rows: items,
					rowKey: (item) => item.id,
					selectable: true,
					scrollClass: "max-h-72",
					onSelectionChange: (keys) => selected.push(keys),
				}),
				host,
			),
		);
		const box = cellOf("[data-slot=table-container]");
		await settle();
		cellOf("[data-slot=popover-trigger]").click();
		await settle();
		const even = [
			...document.querySelectorAll<HTMLElement>(
				"[data-slot=popover-content] label",
			),
		].find((label) => label.textContent?.includes("even"));
		even?.querySelector<HTMLElement>("input")?.click();
		await settle();
		expect(cellOf("table").getAttribute("aria-rowcount")).toBe("152");
		cellOf("tbody input[type=checkbox]").click();
		const trigger = cellOf(
			"th[data-column=b] [data-slot=dropdown-menu-trigger]",
		);
		trigger.focus();
		const enter = (target: Element | null) =>
			target?.dispatchEvent(
				new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
			);
		enter(trigger);
		await settle();
		const pin = [
			...document.querySelectorAll<HTMLElement>("[role=menuitem]"),
		].find((entry) => entry.textContent?.includes("Pin left"));
		pin?.focus();
		enter(pin ?? null);
		await settle(20);
		expect(document.activeElement).toBe(
			cellOf("th[data-column=b] [data-slot=dropdown-menu-trigger]"),
		);
		expect(document.activeElement?.isConnected).toBe(true);

		box.scrollTop = 1500;
		box.scrollLeft = 200;
		await settle(8);
		expect(host.querySelectorAll("tbody tr").length).toBeLessThan(60);
		const edge = box.getBoundingClientRect();
		const select = cellOf("thead th[data-column=__select__]");
		const name = cellOf("thead th[data-column=name]").getBoundingClientRect();
		const b = cellOf("thead th[data-column=b]").getBoundingClientRect();
		expect(Math.round(select.getBoundingClientRect().left)).toBe(
			Math.round(edge.left),
		);
		expect(Math.round(b.left)).toBe(Math.round(name.right));
		const cell = cellOf("tbody tr[data-index] td[data-column=b]");
		expect(Math.round(cell.getBoundingClientRect().left)).toBe(
			Math.round(b.left),
		);
		// "Letters" stays over B, pinned now, and A (unpinned) has its own.
		expect(
			[...host.querySelectorAll("thead tr:first-child th[scope=colgroup]")].map(
				(group) => [group.textContent, group.getAttribute("colspan")],
			),
		).toEqual([
			["Letters", "1"],
			["Letters", "1"],
		]);
		const first = cellOf("tbody tr[data-index]");
		expect(first.getAttribute("aria-rowindex")).toBe(
			String(Number(first.getAttribute("data-index")) + 3),
		);
		box.scrollTop = 0;
		await settle(8);
		expect(cellOf("tbody tr").getAttribute("data-state")).toBe("selected");
		expect(selected.at(-1)).toEqual(["i0"]);
	});

	it("leaves the caret where the person types in the filter box", async () => {
		cleanups.push(
			render(
				DataTable<Item>({
					columns: columns(),
					rows: items,
					rowKey: (item) => item.id,
					filterPlaceholder: "Filter",
					filterMatch: (item, query) => item.name.toLowerCase().includes(query),
				}),
				host,
			),
		);
		await settle();
		const input = cellOf("input[type=search]");
		if (!(input instanceof HTMLInputElement)) throw new Error("no filter box");
		input.focus();
		input.value = "item";
		input.setSelectionRange(2, 2);
		input.dispatchEvent(new Event("input", { bubbles: true }));
		await settle();
		expect(input.selectionStart).toBe(2);
	});

	it("pins a column from its menu", async () => {
		const box = mountTable();
		await settle();
		const trigger = [
			...host.querySelectorAll<HTMLButtonElement>(
				"[data-slot=dropdown-menu-trigger]",
			),
		].find((button) => button.textContent?.includes("b"));
		trigger?.click();
		await settle();
		const item = [
			...document.querySelectorAll<HTMLElement>("[role=menuitem]"),
		].find((entry) => entry.textContent?.includes("Pin left"));
		item?.click();
		await settle(8);
		box.scrollLeft = 300;
		await settle();
		const edge = box.getBoundingClientRect();
		const name = cellOf("tbody td[data-column=name]").getBoundingClientRect();
		const b = cellOf("tbody td[data-column=b]").getBoundingClientRect();
		expect(Math.round(name.left)).toBe(Math.round(edge.left));
		expect(Math.round(b.left)).toBe(Math.round(name.right));
	});
});

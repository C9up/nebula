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

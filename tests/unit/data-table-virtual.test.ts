/**
 * DataTable without `pageSize` builds only the rows in view.
 *
 * jsdom has no layout: the box reads no height, so the window stays the one
 * `initialViewport` sets — a dozen rows and the overscan. What the window
 * shows, and what the table says about the rows it does not build, is what
 * these tests hold; the scrolling itself is checked in Chromium
 * (`tests/browser/data-table.test.ts`).
 */

import { renderToString, resetIds } from "@c9up/aurora";
import { describe, expect, it } from "vitest";
import { type Column, DataTable } from "../../src/organisms/DataTable.js";
import { mount } from "./helpers.js";

interface Order {
	id: string;
	total: number;
}

const columns: readonly Column<Order>[] = [
	{ key: "id", header: "Order" },
	{ key: "total", header: "Total" },
];

function orders(count: number): Order[] {
	return Array.from({ length: count }, (_, index) => ({
		id: `o${String(index).padStart(5, "0")}`,
		// Not in the order of the ids, so a sort moves rows from far away.
		total: (index * 7919) % count,
	}));
}

function dataRows(host: HTMLElement): HTMLTableRowElement[] {
	return [
		...host.querySelectorAll<HTMLTableRowElement>("tbody tr[data-index]"),
	];
}

function firstCells(host: HTMLElement): string[] {
	return dataRows(host).map(
		(row) => row.querySelector("td")?.textContent ?? "",
	);
}

function clickHeader(host: HTMLElement, label: string): void {
	const header = [...host.querySelectorAll("th")].find(
		(cell) => cell.textContent?.trim() === label,
	);
	header?.querySelector("button")?.click();
}

function typeFilter(host: HTMLElement, value: string): void {
	const input = host.querySelector<HTMLInputElement>("input[type=search]");
	if (input === null) throw new Error("expected the filter box");
	input.value = value;
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("nebula > DataTable, virtual", () => {
	it("builds a window of rows and counts the whole table", () => {
		const view = mount(
			DataTable({ columns, rows: orders(10_000), rowKey: (row) => row.id }),
		);
		const rows = dataRows(view.host);
		expect(rows.length).toBeGreaterThan(5);
		expect(rows.length).toBeLessThan(40);
		expect(
			view.host.querySelector("table")?.getAttribute("aria-rowcount"),
		).toBe("10001");
		expect(
			view.host.querySelector("thead tr")?.getAttribute("aria-rowindex"),
		).toBe("1");
		expect(rows.map((row) => row.getAttribute("aria-rowindex"))).toEqual(
			rows.map((_, index) => String(index + 2)),
		);
		// The rows below the window are a spacer's height, hidden from readers.
		const spacer = view.host.querySelector("[data-slot=data-table-spacer]");
		expect(spacer?.getAttribute("aria-hidden")).toBe("true");
		expect(view.host.querySelector("thead")?.className).toContain("sticky");
		view.dispose();
	});

	it("sorts and filters the whole table, not the window", () => {
		const view = mount(
			DataTable({
				columns,
				rows: orders(10_000),
				rowKey: (row) => row.id,
				filterMatch: (row, query) => row.id.includes(query),
			}),
		);
		clickHeader(view.host, "Total");
		// Total 0 is order 0, total 1 is the order 7919 maps there.
		expect(
			dataRows(view.host)
				.slice(0, 3)
				.map((row) => row.children[1]?.textContent),
		).toEqual(["0", "1", "2"]);

		clickHeader(view.host, "Total");
		expect(dataRows(view.host)[0]?.children[1]?.textContent).toBe("9999");

		typeFilter(view.host, "o0999");
		expect(firstCells(view.host).sort()).toEqual(
			Array.from({ length: 10 }, (_, digit) => `o0999${digit}`),
		);
		expect(
			view.host.querySelector("table")?.getAttribute("aria-rowcount"),
		).toBe("11");
		// Everything fits: no spacer is left.
		expect(view.host.querySelector("[data-slot=data-table-spacer]")).toBeNull();
		view.dispose();
	});

	it("selects every row the filter keeps, built or not", () => {
		let chosen: readonly string[] = [];
		const view = mount(
			DataTable({
				columns,
				rows: orders(10_000),
				rowKey: (row) => row.id,
				selectable: true,
				onSelectionChange: (keys) => {
					chosen = keys;
				},
				selectionSummary: (count, total) => `${count} of ${total}`,
			}),
		);
		view.host
			.querySelector<HTMLElement>("thead input[type='checkbox']")
			?.click();
		expect(chosen.length).toBe(10_000);
		expect(
			view.host.querySelector("[data-slot=data-table-footer]")?.textContent,
		).toContain("10000 of 10000");
		view.dispose();
	});

	it("shows the empty row without a row count", () => {
		const view = mount(
			DataTable({ columns, rows: [], rowKey: (row: Order) => row.id }),
		);
		expect(view.host.querySelector("tbody")?.textContent).toContain(
			"No results.",
		);
		expect(
			view.host.querySelector("table")?.hasAttribute("aria-rowcount"),
		).toBe(false);
		view.dispose();
	});

	it("builds every row with virtual: false", () => {
		const view = mount(
			DataTable({
				columns,
				rows: orders(500),
				rowKey: (row) => row.id,
				virtual: false,
			}),
		);
		expect(view.host.querySelectorAll("tbody tr").length).toBe(500);
		expect(
			view.host.querySelector("table")?.hasAttribute("aria-rowcount"),
		).toBe(false);
		view.dispose();
	});

	it("leaves the paged table as it was", () => {
		const view = mount(
			DataTable({
				columns,
				rows: orders(500),
				rowKey: (row) => row.id,
				pageSize: 10,
			}),
		);
		expect(view.host.querySelectorAll("tbody tr").length).toBe(10);
		expect(view.host.querySelector("[data-index]")).toBeNull();
		expect(view.host.querySelector("thead")?.className).not.toContain("sticky");
		view.dispose();
	});

	it("renders the first window on the server, with no inline style", () => {
		resetIds();
		const out = renderToString(
			DataTable({ columns, rows: orders(10_000), rowKey: (row) => row.id }),
		);
		const built = out.match(/data-index="\d+"/g) ?? [];
		expect(built.length).toBeGreaterThan(5);
		expect(built.length).toBeLessThan(40);
		expect(built[0]).toBe('data-index="0"');
		expect(out).toContain('aria-rowcount="10001"');
		// CSP: the spacer's height is set by the script, never as an attribute.
		expect(out).not.toContain("style=");
	});
});

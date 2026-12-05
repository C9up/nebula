/**
 * DataTable without `pageSize` in Chromium: 10,000 rows scroll under a
 * header that stays in place, with no gap between the rows built, and the
 * server's first window reads and hydrates in place.
 *
 * `nebula.css` is the stylesheet the `css` adapter ships: `max-h-96`,
 * `overflow-y-auto` and `sticky` are what make the table scroll.
 */

import "../../nebula.css";
import { hydrate, render, renderToString, resetIds } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Column, DataTable } from "../../src/organisms/DataTable.js";

interface Order {
	id: string;
	customer: string;
	total: number;
	note: string;
}

function orders(count: number, notes = false): Order[] {
	return Array.from({ length: count }, (_, index) => ({
		id: `o${String(index).padStart(5, "0")}`,
		customer: `Customer ${index % 97}`,
		total: (index * 7919) % count,
		// Every seventh row wraps onto several lines: rows of their own heights.
		note:
			notes && index % 7 === 0
				? "A long note that wraps onto several lines in its narrow column."
				: "—",
	}));
}

const columns: readonly Column<Order>[] = [
	{ key: "id", header: "Order", class: "w-24" },
	{ key: "customer", header: "Customer", class: "w-40" },
	{ key: "total", header: "Total", class: "w-20 text-right" },
	{ key: "note", header: "Note", class: "w-40 whitespace-normal" },
];

let host: HTMLElement;
const cleanups: (() => void)[] = [];

beforeEach(() => {
	host = document.createElement("div");
	host.className = "w-[640px]";
	document.body.appendChild(host);
});

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
});

const frame = () =>
	new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function settle(frames = 3): Promise<void> {
	for (let i = 0; i < frames; i++) await frame();
}

function table(rows: readonly Order[]) {
	return DataTable<Order>({
		columns,
		rows,
		rowKey: (row) => row.id,
		selectable: true,
	});
}

function scrollBox(): HTMLElement {
	const box = host.querySelector<HTMLElement>("[data-slot=table-container]");
	if (box === null) throw new Error("no scroll box");
	return box;
}

function built(): HTMLElement[] {
	return [...host.querySelectorAll<HTMLElement>("tbody tr[data-index]")];
}

/**
 * The header sits at the top of the box, and under it every pixel line down
 * to the bottom is a data row: rows built in order, with no spacer showing
 * and no overlap.
 */
function expectViewportCovered(): void {
	const box = scrollBox();
	const frameBox = box.getBoundingClientRect();
	const top = frameBox.top + box.clientTop;
	const bottom = top + box.clientHeight;
	const head = host.querySelector("thead")?.getBoundingClientRect();
	expect(head?.top, "header left the top").toBeCloseTo(top, 0);

	const rows = built();
	const indexes = rows.map((row) => Number(row.dataset.index));
	indexes.forEach((index, at) => {
		if (at > 0)
			expect(index, "rows out of order").toBe((indexes[at - 1] ?? 0) + 1);
	});

	let line = head?.bottom ?? top;
	for (const row of rows) {
		const rect = row.getBoundingClientRect();
		if (rect.bottom <= line) continue;
		if (rect.top >= bottom) break;
		expect(rect.top, `gap before row ${row.dataset.index}`).toBeLessThanOrEqual(
			line + 0.5,
		);
		line = rect.bottom;
	}
	const count = Number(
		host.querySelector("table")?.getAttribute("aria-rowcount") ?? 0,
	);
	const last = rows.at(-1);
	const reachesEnd = Number(last?.dataset.index) === count - 2;
	expect(line, "the rows stop short of the bottom").toBeGreaterThanOrEqual(
		reachesEnd ? Math.min(bottom, line) : bottom - 0.5,
	);
}

describe("DataTable in a browser", () => {
	it("scrolls 10,000 rows under a header that stays", async () => {
		cleanups.push(render(table(orders(10_000)), host));
		await settle();
		const box = scrollBox();
		expect(box.clientHeight).toBeGreaterThan(300);
		expect(box.clientHeight).toBeLessThanOrEqual(384);
		expect(box.scrollHeight).toBeGreaterThan(10_000 * 30);
		expect(built().length).toBeLessThan(40);

		const max = box.scrollHeight - box.clientHeight;
		for (const offset of [0, 777, 40_000, max / 2, max - 3, max]) {
			box.scrollTop = Math.round(offset);
			await settle(2);
			expectViewportCovered();
			expect(built().length).toBeLessThan(40);
		}
		// At the bottom, the last order is the last row.
		expect(built().at(-1)?.getAttribute("aria-rowindex")).toBe("10001");
		expect(built().at(-1)?.textContent).toContain("o09999");
	});

	it("measures rows of their own heights and still reaches the end", async () => {
		// A window moved by a measurement must not trip the observer's loop
		// guard, which pages report as an error.
		const errors: string[] = [];
		const onError = (event: ErrorEvent): void => {
			errors.push(event.message);
		};
		window.addEventListener("error", onError);
		cleanups.push(() => window.removeEventListener("error", onError));
		cleanups.push(render(table(orders(10_000, true)), host));
		await settle();
		const box = scrollBox();
		const heights = new Set(
			built().map((row) => Math.round(row.getBoundingClientRect().height)),
		);
		expect(heights.size).toBeGreaterThan(1);

		for (const offset of [5000, 120_000]) {
			box.scrollTop = offset;
			await settle(4);
			expectViewportCovered();
		}
		box.scrollTop = box.scrollHeight;
		await settle(4);
		box.scrollTop = box.scrollHeight;
		await settle(4);
		expectViewportCovered();
		expect(built().at(-1)?.textContent).toContain("o09999");
		const lastRect = built().at(-1)?.getBoundingClientRect();
		const frameBox = box.getBoundingClientRect();
		// Within a pixel: collapsed borders land on half pixels.
		expect(
			Math.abs(
				(lastRect?.bottom ?? 0) -
					(frameBox.top + box.clientTop + box.clientHeight),
			),
		).toBeLessThanOrEqual(1);
		expect(errors).toEqual([]);
	});

	it("walks the rows with Tab, past the window built", async () => {
		const { userEvent } = await import("vitest/browser");
		cleanups.push(render(table(orders(10_000)), host));
		await settle();
		const boxes = () => [
			...host.querySelectorAll<HTMLInputElement>("tbody input[type=checkbox]"),
		];
		boxes()[0]?.focus();
		const reached: number[] = [];
		for (let step = 0; step < 40; step++) {
			await userEvent.tab();
			await settle(1);
			const row = document.activeElement?.closest("tr");
			reached.push(Number(row?.getAttribute("aria-rowindex")));
		}
		// Every step lands on the next row's checkbox, though only a window of
		// rows exists at any time.
		expect(reached).toEqual(reached.map((_, step) => step + 3));
		expect(built().length).toBeLessThan(40);
	});

	it("sorts the whole table while scrolled", async () => {
		cleanups.push(render(table(orders(10_000)), host));
		await settle();
		const box = scrollBox();
		box.scrollTop = 50_000;
		await settle(2);
		const sort = [...host.querySelectorAll("th")]
			.find((cell) => cell.textContent?.trim() === "Total")
			?.querySelector("button");
		sort?.click();
		await settle(2);
		box.scrollTop = 0;
		await settle(2);
		expect(
			built()
				.slice(0, 3)
				.map((row) => row.children[3]?.textContent),
		).toEqual(["0", "1", "2"]);
		expectViewportCovered();
	});

	it("reads before its script runs: the server's rows in the table", () => {
		resetIds();
		host.innerHTML = renderToString(table(orders(10_000)));
		const box = scrollBox();
		const rows = built();
		expect(rows.length).toBeGreaterThan(8);
		const head = host.querySelector("thead")?.getBoundingClientRect();
		let line = head?.bottom ?? 0;
		for (const row of rows) {
			const rect = row.getBoundingClientRect();
			expect(rect.top).toBeCloseTo(line, 0);
			line = rect.bottom;
		}
		// The box scrolls through the window it has, capped at its height.
		expect(box.clientHeight).toBeLessThanOrEqual(384);
		expect(box.scrollHeight).toBeGreaterThan(box.clientHeight);
	});

	it("hydrates the server's first window in place", async () => {
		const rows = orders(10_000);
		resetIds();
		host.innerHTML = renderToString(table(rows));
		const first = host.querySelector("tbody tr[data-index]");
		const serverRows = built().map((row) => row.textContent);

		resetIds();
		cleanups.push(hydrate(host, () => table(rows)));
		expect(host.querySelector("tbody tr[data-index]")).toBe(first);
		await settle();
		expect(scrollBox().scrollTop).toBe(0);
		// The real box is shorter than the height assumed on the server, under
		// its header: the window may shrink, never change.
		const now = built().map((row) => row.textContent);
		expect(now.length).toBeGreaterThan(8);
		expect(now).toEqual(serverRows.slice(0, now.length));
		expectViewportCovered();
		expect(scrollBox().scrollHeight).toBeGreaterThan(10_000 * 30);
	});
});

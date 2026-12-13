/**
 * CommitGraph in Chromium: 50,000 commits scroll with no gap and no jump,
 * and the server's first window hydrates in place.
 *
 * `nebula.css` is the stylesheet the `css` adapter ships: the component's own
 * classes (`h-96`, `overflow-auto`, `absolute`) are what make the list scroll.
 */

import "../../nebula.css";
import { hydrate, render, renderToString, resetIds } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CommitGraph } from "../../src/organisms/CommitGraph.js";

interface Commit {
	id: string;
	parents: string[];
	summary: string;
}

const ROW = 28;

/**
 * A main line of `count` commits, with a side branch of one commit merged
 * every twenty: two lanes open and close all along the history.
 */
function history(count: number): Commit[] {
	const out: Commit[] = [];
	for (let index = 0; index < count; index++) {
		const next = index + 1 < count ? [`m${index + 1}`] : [];
		const merge = index % 20 === 0 && index + 5 < count;
		out.push({
			id: `m${index}`,
			parents: merge ? [...next, `s${index}`] : next,
			summary: `Commit ${index}`,
		});
		if (merge) {
			out.push({
				id: `s${index}`,
				parents: [`m${index + 5}`],
				summary: `Side ${index}`,
			});
		}
	}
	return out;
}

let host: HTMLElement;
const cleanups: (() => void)[] = [];

beforeEach(() => {
	host = document.createElement("div");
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

function graph(rows: readonly Commit[], onSelect?: (row: Commit) => void) {
	return CommitGraph<Commit>({
		rows,
		commit: (row) => row,
		columns: [{ key: "summary", header: "Message" }],
		onSelect,
	});
}

function listbox(): HTMLElement {
	const list = host.querySelector<HTMLElement>("[role=listbox]");
	if (list === null) throw new Error("no listbox");
	return list;
}

/**
 * Every pixel row of the viewport is covered by the option of its index, at
 * the place that index belongs: no gap, no overlap, no row out of place.
 */
function expectViewportCovered(list: HTMLElement): void {
	const box = list.getBoundingClientRect();
	const top = list.scrollTop;
	const first = Math.floor(top / ROW);
	const last = Math.min(
		Math.ceil((top + list.clientHeight) / ROW),
		Number(list.querySelector("[role=option]")?.getAttribute("aria-setsize")),
	);
	const mounted = new Map<number, HTMLElement>();
	for (const option of list.querySelectorAll<HTMLElement>("[role=option]")) {
		mounted.set(Number(option.dataset.index), option);
	}
	for (let index = first; index < last; index++) {
		const option = mounted.get(index);
		expect(option, `row ${index} is not mounted at ${top}`).toBeDefined();
		const at = (option?.getBoundingClientRect().top ?? 0) - box.top;
		expect(at, `row ${index} is out of place at ${top}`).toBeCloseTo(
			index * ROW - top + list.clientTop,
			0,
		);
		expect(option?.getBoundingClientRect().height).toBeCloseTo(ROW, 0);
	}
}

describe("CommitGraph in a browser", () => {
	it("scrolls 50,000 commits with no empty row and no jump", async () => {
		const rows = history(50_000);
		cleanups.push(render(graph(rows), host));
		await settle();
		const list = listbox();
		expect(list.clientHeight).toBeGreaterThan(300);
		expect(list.scrollHeight).toBe(rows.length * ROW);
		const mountedAtRest = list.querySelectorAll("[role=option]").length;
		expect(mountedAtRest).toBeLessThan(40);

		const max = list.scrollHeight - list.clientHeight;
		for (const offset of [0, 1234, 28_000, 700_000, max / 2, max - 3, max]) {
			const target = Math.round(offset);
			list.scrollTop = target;
			await settle(2);
			// Nothing moved the scroll on its own.
			expect(list.scrollTop).toBe(target);
			expectViewportCovered(list);
			expect(list.querySelectorAll("[role=option]").length).toBeLessThan(40);
		}
	});

	it("keeps the graph as wide as the rows in view need", async () => {
		const rows = history(2000);
		cleanups.push(render(graph(rows), host));
		await settle();
		const cells = [...host.querySelectorAll("[data-slot=commit-graph-cell]")];
		expect(cells.length).toBeGreaterThan(5);
		// Two lanes at most in this history: 2 * 12 + 4.
		expect(new Set(cells.map((cell) => cell.getAttribute("width")))).toEqual(
			new Set(["28"]),
		);
	});

	it("reaches the last commit with End, mounted and named", async () => {
		const rows = history(50_000);
		cleanups.push(render(graph(rows), host));
		await settle();
		const list = listbox();
		list.focus();
		list.dispatchEvent(
			new KeyboardEvent("keydown", { key: "End", bubbles: true }),
		);
		await settle();
		const active = list.getAttribute("aria-activedescendant");
		const option = active === null ? null : document.getElementById(active);
		expect(option?.getAttribute("aria-posinset")).toBe(String(rows.length));
		expect(option?.textContent).toContain("Commit 49999");
		expectViewportCovered(list);
	});

	it("names no row scrolled out of the built ones, and keeps the active row", async () => {
		const rows = history(50_000);
		const selected: string[] = [];
		cleanups.push(
			render(
				graph(rows, (row) => selected.push(row.summary)),
				host,
			),
		);
		await settle();
		const list = listbox();
		list.focus();
		const press = async (key: string): Promise<void> => {
			list.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
			await settle();
		};
		for (let step = 0; step < 3; step++) await press("ArrowDown");
		const id = list.getAttribute("aria-activedescendant");
		expect(document.getElementById(id ?? "")?.textContent).toContain(
			"Commit 1",
		);

		// The wheel takes the active row far out of the built ones.
		list.scrollTop = 700_000;
		await settle();
		expect(document.getElementById(id ?? "")).toBeNull();
		expect(list.hasAttribute("aria-activedescendant")).toBe(false);

		await press("Enter");
		expect(selected).toEqual(["Commit 1"]);
		// The next key goes on from it, back into view and named.
		await press("ArrowDown");
		const next = list.getAttribute("aria-activedescendant");
		const option = next === null ? null : document.getElementById(next);
		expect(option?.textContent).toContain("Commit 2");
		const box = list.getBoundingClientRect();
		const rect = option?.getBoundingClientRect();
		expect(rect !== undefined && rect.top >= box.top - 0.5).toBe(true);
		expect(rect !== undefined && rect.bottom <= box.bottom + 0.5).toBe(true);
	});

	it("reads before its script runs: the server's rows one under the other", () => {
		resetIds();
		host.innerHTML = renderToString(graph(history(5000)));
		const list = listbox();
		const box = list.getBoundingClientRect();
		const rows = [...list.querySelectorAll<HTMLElement>("[role=option]")];
		expect(rows.length).toBeGreaterThan(10);
		rows.forEach((row, index) => {
			const rect = row.getBoundingClientRect();
			expect(rect.top - box.top, `row ${index}`).toBeCloseTo(index * ROW, 0);
			expect(rect.height).toBeCloseTo(ROW, 0);
		});
		// The list scrolls through the window it has.
		expect(list.scrollHeight).toBe(rows.length * ROW);
	});

	it("hydrates the server's first window in place", async () => {
		const rows = history(5000);
		resetIds();
		host.innerHTML = renderToString(graph(rows));
		const first = host.querySelector("[role=option]");
		const serverRows = [...host.querySelectorAll("[role=option]")].map(
			(row) => row.textContent,
		);
		expect(serverRows.length).toBeGreaterThan(10);

		resetIds();
		cleanups.push(hydrate(host, () => graph(rows)));
		// The server's rows were adopted, not rebuilt.
		expect(host.querySelector("[role=option]")).toBe(first);
		await settle();
		const list = listbox();
		expect(list.scrollTop).toBe(0);
		expect(
			[...host.querySelectorAll("[role=option]")]
				.slice(0, serverRows.length)
				.map((row) => row.textContent),
		).toEqual(serverRows);
		expectViewportCovered(list);

		// And it answers the keyboard.
		list.focus();
		list.dispatchEvent(
			new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
		);
		const active = list.getAttribute("aria-activedescendant");
		expect(
			active === null ? null : document.getElementById(active)?.dataset.index,
		).toBe("0");
	});
});

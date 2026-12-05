/**
 * CommitGraph, RefBadge and CommitGraphCell, in jsdom and on the server.
 *
 * What needs a layout engine (scrolling 50,000 commits, hydration) is in
 * `tests/browser/commit-graph.test.ts`.
 */

import { html, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RefBadge } from "../../src/atoms/RefBadge.js";
import type { Column } from "../../src/lib/column.js";
import { layoutCommits } from "../../src/lib/commitLayout.js";
import { CommitGraphCell } from "../../src/molecules/CommitGraphCell.js";
import { CommitGraph } from "../../src/organisms/CommitGraph.js";
import { mount, press, tick } from "./helpers.js";

interface Commit {
	id: string;
	parents: string[];
	summary: string;
	author: string;
	refs?: { kind: "branch" | "remote" | "tag"; name: string; head?: boolean }[];
}

const SVG = "http://www.w3.org/2000/svg";

/** m merges f into a; f branched off a. */
const history: Commit[] = [
	{
		id: "m1",
		parents: ["a1", "f1"],
		summary: "Merge feature",
		author: "Ada",
		refs: [
			{ kind: "branch", name: "main", head: true },
			{ kind: "remote", name: "origin/main" },
		],
	},
	{ id: "f1", parents: ["a1"], summary: "Add feature", author: "Bo" },
	{
		id: "a1",
		parents: [],
		summary: "Initial commit",
		author: "Ada",
		refs: [{ kind: "tag", name: "v1.0" }],
	},
];

const columns: Column<Commit>[] = [
	{ key: "summary", header: "Message" },
	{ key: "author", header: "Author", class: "w-24" },
];

function graph(rows: readonly Commit[] = history, extra = {}) {
	return CommitGraph<Commit>({
		rows,
		commit: (row) => row,
		refs: (row) => row.refs ?? [],
		columns,
		...extra,
	});
}

const options = (host: HTMLElement): HTMLElement[] => [
	...host.querySelectorAll<HTMLElement>("[role=option]"),
];

afterEach(() => {
	document.body.innerHTML = "";
});

describe("RefBadge", () => {
	it("says the kind by its icon and its colour, and names the head", () => {
		const view = mount(
			html`${RefBadge({ name: "main", head: true })}${RefBadge({ name: "v1", kind: "tag" })}`,
		);
		const [branch, tag] = view.host.querySelectorAll<HTMLElement>(
			"[data-slot=ref-badge]",
		);
		expect(branch?.dataset.kind).toBe("branch");
		expect(branch?.dataset.head).toBe("true");
		expect(branch?.className).toContain("font-semibold");
		expect(branch?.textContent).toContain("(current)");
		expect(tag?.dataset.kind).toBe("tag");
		expect(tag?.dataset.head).toBeUndefined();
		expect(tag?.className).toContain("text-amber-600");
		expect(tag?.textContent).not.toContain("current");
		view.dispose();
	});
});

describe("CommitGraphCell", () => {
	it("draws the lanes in SVG, hidden from readers", () => {
		const rows = layoutCommits(history);
		const view = mount(
			CommitGraphCell({
				row: rows[1] ?? { lane: 0, before: [], after: [] },
				parents: ["a1"],
			}),
		);
		const svg = view.host.querySelector("[data-slot=commit-graph-cell]");
		expect(svg?.getAttribute("aria-hidden")).toBe("true");
		const paths = [...view.host.querySelectorAll("path")];
		// One lane passes, one joins, one leaves.
		expect(paths).toHaveLength(3);
		expect(paths[0]?.namespaceURI).toBe(SVG);
		expect(paths.map((path) => path.getAttribute("stroke"))).toEqual([
			"var(--commit-lane-0)",
			"var(--commit-lane-1)",
			"var(--commit-lane-0)",
		]);
		// Two lanes of 12 px, and room for the dot.
		expect(svg?.getAttribute("width")).toBe("28");
		const dot = view.host.querySelector("circle");
		expect(dot?.namespaceURI).toBe(SVG);
		expect(dot?.getAttribute("cx")).toBe("18");
		view.dispose();
	});

	it("draws a merge as a hollow dot", () => {
		const rows = layoutCommits(history);
		const view = mount(
			CommitGraphCell({
				row: rows[0] ?? { lane: 0, before: [], after: [] },
				parents: ["a1", "f1"],
			}),
		);
		const dot = view.host.querySelector("circle");
		expect(dot?.getAttribute("fill")).toBe("var(--background)");
		expect(
			view.host
				.querySelector("[data-slot=commit-graph-cell]")
				?.getAttribute("data-merge"),
		).toBe("true");
		view.dispose();
	});

	it("wraps the lane colours after the seventh", () => {
		const row = { lane: 8, before: [], after: [] };
		const view = mount(CommitGraphCell({ row, parents: [] }));
		expect(view.host.querySelector("circle")?.getAttribute("stroke")).toBe(
			"var(--commit-lane-1)",
		);
		view.dispose();
	});
});

describe("CommitGraph", () => {
	it("renders a listbox of the commits, with refs, columns and the graph", async () => {
		const view = mount(graph());
		await tick();
		const list = view.host.querySelector("[role=listbox]");
		expect(list?.getAttribute("aria-label")).toBe("Commits");
		const rows = options(view.host);
		expect(rows).toHaveLength(3);
		expect(rows[0]?.getAttribute("aria-setsize")).toBe("3");
		expect(rows[2]?.getAttribute("aria-posinset")).toBe("3");
		expect(rows[0]?.querySelectorAll("[data-slot=ref-badge]")).toHaveLength(2);
		expect(
			rows[0]?.querySelector("[data-slot=commit-graph-cell]"),
		).not.toBeNull();
		// The text reads as words: the gap between the parts is only visual.
		expect(rows[1]?.textContent?.replace(/\s+/g, " ").trim()).toBe(
			"Add feature Bo",
		);
		expect(rows[0]?.textContent?.replace(/\s+/g, " ").trim()).toBe(
			"merge, main (current) origin/main Merge feature Ada",
		);
		view.dispose();
	});

	it("draws every row as wide as the widest row in view", async () => {
		const view = mount(graph());
		await tick();
		const widths = [
			...view.host.querySelectorAll("[data-slot=commit-graph-cell]"),
		].map((svg) => svg.getAttribute("width"));
		expect(widths).toEqual(["28", "28", "28"]);
		view.dispose();
	});

	it("shows the column titles over the list, hidden from readers", () => {
		const view = mount(graph());
		const header = view.host.querySelector("[data-slot=commit-graph-header]");
		expect(header?.getAttribute("aria-hidden")).toBe("true");
		expect(header?.textContent).toContain("Message");
		expect(header?.textContent).toContain("Author");
		view.dispose();
	});

	it("hides the graph while a filter is active", async () => {
		const filter = signal("");
		const view = mount(
			graph(history, {
				filter,
				filterMatch: (row: Commit, query: string) =>
					row.summary.toLowerCase().includes(query),
			}),
		);
		await tick();
		filter("  FEATURE ");
		await tick();
		const rows = options(view.host);
		expect(rows.map((row) => row.textContent?.includes("feature"))).toEqual([
			true,
			true,
		]);
		expect(rows[0]?.getAttribute("aria-setsize")).toBe("2");
		expect(view.host.querySelector("[data-slot=commit-graph-cell]")).toBeNull();
		filter("");
		await tick();
		expect(options(view.host)).toHaveLength(3);
		expect(
			view.host.querySelector("[data-slot=commit-graph-cell]"),
		).not.toBeNull();
		view.dispose();
	});

	it("says when nothing matches", async () => {
		const view = mount(
			graph(history, {
				filter: "nothing",
				filterMatch: () => false,
				emptyMessage: "No commit matches.",
			}),
		);
		await tick();
		expect(
			view.host.querySelector("[role=listbox]")?.hasAttribute("hidden"),
		).toBe(true);
		expect(
			view.host.querySelector("[data-slot=commit-graph-empty]")?.textContent,
		).toBe("No commit matches.");
		view.dispose();
	});

	it("moves the active row with the keyboard and selects with Enter", async () => {
		const onSelect = vi.fn();
		const view = mount(graph(history, { onSelect }));
		await tick();
		const list = view.host.querySelector<HTMLElement>("[role=listbox]");
		if (list === null) throw new Error("no listbox");
		list.focus();
		list.dispatchEvent(press("ArrowDown"));
		list.dispatchEvent(press("ArrowDown"));
		const active = list.getAttribute("aria-activedescendant");
		expect(active).toBe(options(view.host)[1]?.id);
		expect(options(view.host)[1]?.dataset.active).toBe("true");
		list.dispatchEvent(press("End"));
		list.dispatchEvent(press("Enter"));
		expect(onSelect).toHaveBeenCalledWith(history[2]);
		view.dispose();
	});

	it("selects a clicked row, and marks the selected commit", async () => {
		const selected = signal<string | undefined>("f1");
		const view = mount(
			graph(history, {
				selected,
				onSelect: (row: Commit) => selected(row.id),
			}),
		);
		await tick();
		expect(
			options(view.host).map((row) => row.getAttribute("aria-selected")),
		).toEqual(["false", "true", "false"]);
		options(view.host)[2]?.click();
		expect(selected()).toBe("a1");
		expect(options(view.host)[2]?.getAttribute("aria-selected")).toBe("true");
		view.dispose();
	});

	it("follows rows that change, keeping a row's element by commit id", async () => {
		const rows = signal<readonly Commit[]>(history.slice(1));
		const view = mount(graph([], { rows }));
		await tick();
		const feature = options(view.host)[0];
		if (feature === undefined) throw new Error("no row");
		rows(history);
		await tick();
		expect(options(view.host)).toHaveLength(3);
		expect(options(view.host).includes(feature)).toBe(true);
		expect(feature.getAttribute("aria-posinset")).toBe("2");
		view.dispose();
	});

	it("renders the first window on the server", () => {
		resetIds();
		const many = Array.from({ length: 1000 }, (_, index) => ({
			id: `c${index}`,
			parents: index < 999 ? [`c${index + 1}`] : [],
			summary: `Commit ${index}`,
			author: "Ada",
		}));
		const out = renderToString(graph(many));
		const count = out.match(/role="option"/g)?.length ?? 0;
		// 360 px of 28 px rows, and the overscan below.
		expect(count).toBeGreaterThan(10);
		expect(count).toBeLessThan(40);
		expect(out).toContain('aria-setsize="1000"');
		expect(out).toContain("<path");
		expect(out).not.toContain("style=");
		// Placed by the script only: before it runs, the rows flow.
		expect(out).not.toContain("absolute inset-x-0");
	});
});

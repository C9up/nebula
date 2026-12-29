/**
 * DataTable: grouped headers, pinned columns, faceted filters and the server
 * mode (manual sorting, filtering and paging, a row count, controlled state,
 * aria-busy). Layout is Chromium's to check (tests/browser/data-table-pin.test.ts);
 * here the markup and the state are held.
 */

import { renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	DataTable,
	type DataTableColumn,
	type DataTableFilters,
	type DataTableSort,
	type DataTableState,
} from "../../src/organisms/DataTable.js";
import { type Mounted, mount, tick } from "./helpers.js";

interface Task {
	id: string;
	title: string;
	status: "todo" | "done" | "canceled";
	priority: "low" | "high";
	hours: number;
}

const tasks: Task[] = [
	{ id: "t1", title: "Alpha", status: "todo", priority: "high", hours: 3 },
	{ id: "t2", title: "Bravo", status: "done", priority: "low", hours: 1 },
	{ id: "t3", title: "Charlie", status: "todo", priority: "low", hours: 8 },
	{ id: "t4", title: "Delta", status: "canceled", priority: "high", hours: 5 },
	{ id: "t5", title: "Echo", status: "todo", priority: "high", hours: 2 },
];

let view: Mounted | undefined;
afterEach(() => {
	view?.dispose();
	view = undefined;
});

const host = (): HTMLElement => {
	if (view === undefined) throw new Error("not mounted");
	return view.host;
};

function show(
	extra: Partial<Parameters<typeof DataTable<Task>>[0]> = {},
	columns?: readonly DataTableColumn<Task>[],
): void {
	view = mount(
		DataTable<Task>({
			columns: columns ?? [
				{ key: "title", header: "Title" },
				{ key: "status", header: "Status", facet: true },
				{ key: "priority", header: "Priority", facet: true },
				{ key: "hours", header: "Hours" },
			],
			rows: tasks,
			rowKey: (task) => task.id,
			virtual: false,
			...extra,
		}),
	);
}

const titles = (): string[] =>
	[...host().querySelectorAll("tbody tr")].map(
		(row) => row.querySelector("td")?.textContent?.trim() ?? "",
	);

function facetButton(name: string): HTMLButtonElement {
	const button = [
		...host().querySelectorAll<HTMLButtonElement>(
			"[data-slot=popover-trigger]",
		),
	].find((entry) => entry.textContent?.includes(name));
	if (button === undefined) throw new Error(`no facet ${name}`);
	return button;
}

let opened = "";

async function openFacet(name: string): Promise<void> {
	opened = name;
	facetButton(name).click();
	await tick();
}

function facetRows(): { label: string; count: string; box: HTMLElement }[] {
	const panel = document.querySelector(
		`[data-slot=popover-content] [role=group][aria-label="${opened}"]`,
	);
	return [...(panel?.querySelectorAll("label") ?? [])].map((label) => {
		const box = label.querySelector<HTMLElement>("input[type=checkbox]");
		if (box === null) throw new Error("a facet row has a checkbox");
		return {
			label: label.querySelector("span.flex-1")?.textContent?.trim() ?? "",
			count:
				label.querySelector("span.tabular-nums")?.textContent?.trim() ?? "",
			box,
		};
	});
}

describe("nebula > DataTable, grouped headers", () => {
	const grouped: DataTableColumn<Task>[] = [
		{ key: "title", header: "Title" },
		{ key: "status", header: "Status", group: "Work" },
		{ key: "priority", header: "Priority", group: "Work" },
		{ key: "hours", header: "Hours", group: ["Effort", "Time"] },
	];

	it("spans the columns of a group, over several levels", () => {
		show({}, grouped);
		const rows = [...host().querySelectorAll("thead tr")];
		expect(rows).toHaveLength(3);
		const work = rows[0]?.querySelector("th[scope=colgroup]");
		expect(work?.textContent?.trim()).toBe("Work");
		expect(work?.getAttribute("colspan")).toBe("2");
		const groups = [...(rows[0]?.querySelectorAll("th") ?? [])].map((cell) => [
			cell.textContent?.trim(),
			cell.getAttribute("scope"),
			cell.getAttribute("rowspan"),
		]);
		expect(groups).toEqual([
			["Title", "col", "3"],
			["Work", "colgroup", null],
			["Effort", "colgroup", null],
		]);
		expect(
			[...(rows[1]?.querySelectorAll("th") ?? [])].map((cell) => [
				cell.textContent?.trim(),
				cell.getAttribute("rowspan"),
			]),
		).toEqual([
			["Status", "2"],
			["Priority", "2"],
			["Time", null],
		]);
		const leaves = [...(rows[2]?.querySelectorAll("th") ?? [])].map((cell) =>
			cell.textContent?.trim(),
		);
		expect(leaves).toEqual(["Hours"]);
	});

	it("renders as one row and no group cell without groups", () => {
		show();
		expect(host().querySelectorAll("thead tr")).toHaveLength(1);
		expect(host().querySelector("th[scope=colgroup]")).toBeNull();
	});

	it("gives a selection column the height of the header", () => {
		show({ selectable: true }, grouped);
		const first = host().querySelector("thead tr th");
		expect(first?.getAttribute("rowspan")).toBe("3");
		expect(
			host().querySelectorAll("thead tr")[1]?.querySelector("[role=checkbox]"),
		).toBeNull();
	});

	it("numbers the header rows and the data rows when virtual", () => {
		show({ virtual: true }, grouped);
		const table = host().querySelector("table");
		expect(table?.getAttribute("aria-rowcount")).toBe("8");
		expect(
			[...host().querySelectorAll("thead tr")].map((row) =>
				row.getAttribute("aria-rowindex"),
			),
		).toEqual(["1", "2", "3"]);
		expect(
			host().querySelector("tbody tr")?.getAttribute("aria-rowindex"),
		).toBe("4");
	});
});

describe("nebula > DataTable, pinned columns", () => {
	const pinned: DataTableColumn<Task>[] = [
		{ key: "title", header: "Title" },
		{ key: "status", header: "Status", pinnable: true },
		{ key: "priority", header: "Priority", pin: "right" },
		{ key: "hours", header: "Hours", pin: "left" },
	];

	const order = (): string[] =>
		[...host().querySelectorAll("thead th")].map(
			(cell) => cell.getAttribute("data-column") ?? "",
		);

	it("moves pinned columns to their edge and makes them sticky", () => {
		show({}, pinned);
		expect(order()).toEqual(["hours", "title", "status", "priority"]);
		const cells = [...host().querySelectorAll("tbody tr:first-child td")];
		expect(cells[0]?.className).toContain("sticky");
		expect(cells[0]?.className).toContain("left-(--pin-l-0)");
		expect(cells[3]?.className).toContain("right-(--pin-r-0)");
		expect(cells[1]?.className).not.toContain("sticky");
	});

	it("carries no style attribute in the server's HTML", () => {
		resetIds();
		const out = renderToString(
			DataTable<Task>({
				columns: pinned,
				rows: tasks,
				rowKey: (task) => task.id,
				virtual: false,
				selectable: true,
			}),
		);
		expect(out).not.toMatch(/\sstyle=/);
		expect(out).toContain("sticky");
	});

	it("pins and unpins from the column menu, and reports it", async () => {
		const reported: string[] = [];
		show(
			{
				onColumnPinningChange: (state) => reported.push(JSON.stringify(state)),
			},
			pinned,
		);
		const trigger = [
			...host().querySelectorAll<HTMLButtonElement>(
				"[data-slot=dropdown-menu-trigger]",
			),
		].find((entry) => entry.textContent?.includes("status"));
		trigger?.click();
		await tick();
		const items = (): HTMLElement[] => [
			...document.querySelectorAll<HTMLElement>("[role=menuitem]"),
		];
		expect(items().map((item) => item.textContent?.trim())).toEqual([
			"Pin left",
			"Pin right",
			"Unpin",
		]);
		expect(items()[2]?.getAttribute("aria-disabled")).toBe("true");
		items()[0]?.click();
		await tick();
		expect(order()).toEqual(["hours", "status", "title", "priority"]);
		expect(reported.at(-1)).toBe(
			JSON.stringify({ left: ["hours", "status"], right: ["priority"] }),
		);
		const sticky = host().querySelectorAll("tbody tr:first-child td.sticky");
		expect(sticky).toHaveLength(3);
	});

	it("follows a controlled pinning", async () => {
		const state = signal<{ left: string[]; right: string[] }>({
			left: [],
			right: [],
		});
		show({ columnPinning: state }, pinned);
		expect(order()).toEqual(["title", "status", "priority", "hours"]);
		state({ left: ["priority"], right: [] });
		await tick();
		expect(order()[0]).toBe("priority");
	});

	it("sticks the checkbox column when a column is pinned left", () => {
		show({ selectable: true }, pinned);
		const box = host().querySelector("tbody tr td");
		expect(box?.className).toContain("sticky");
	});
});

describe("nebula > DataTable, faceted filters", () => {
	it("lists the values with their counts and filters by several", async () => {
		show();
		expect(titles()).toHaveLength(5);
		await openFacet("Status");
		expect(facetRows().map((row) => [row.label, row.count])).toEqual([
			["canceled", "1"],
			["done", "1"],
			["todo", "3"],
		]);
		facetRows()[2]?.box.click();
		await tick();
		expect(titles()).toEqual(["Alpha", "Charlie", "Echo"]);
		facetRows()[1]?.box.click();
		await tick();
		expect(titles()).toEqual(["Alpha", "Bravo", "Charlie", "Echo"]);
		expect(facetButton("Status").textContent).toContain("done");
	});

	it("makes the counts follow the other filters", async () => {
		show();
		await openFacet("Priority");
		facetRows()[0]?.box.click();
		await tick();
		// Its own facet does not shape its own counts.
		expect(facetRows().map((row) => [row.label, row.count])).toEqual([
			["high", "3"],
			["low", "2"],
		]);
		await openFacet("Status");
		expect(facetRows().map((row) => [row.label, row.count])).toEqual([
			["canceled", "1"],
			["done", "0"],
			["todo", "2"],
		]);
	});

	it("counts with the filter box too, and resets", async () => {
		show({
			filterPlaceholder: "Filter",
			filterMatch: (task, query) => task.title.toLowerCase().includes(query),
		});
		const input = host().querySelector<HTMLInputElement>("input[type=search]");
		if (input === null) throw new Error("no filter box");
		input.value = "a";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		await tick();
		expect(titles()).toEqual(["Alpha", "Bravo", "Charlie", "Delta"]);
		await openFacet("Status");
		expect(facetRows().map((row) => row.count)).toEqual(["1", "1", "2"]);
		const reset = [...host().querySelectorAll("button")].find((button) =>
			button.textContent?.includes("Reset"),
		);
		reset?.click();
		await tick();
		expect(titles()).toHaveLength(5);
	});

	it("takes options, labels and several values per row from the column", async () => {
		interface Doc {
			id: string;
			tags: string[];
		}
		view = mount(
			DataTable<Doc>({
				columns: [
					{ key: "id", header: "Id" },
					{
						key: "tags",
						header: "Tags",
						facet: {
							title: "Tag",
							value: (doc) => doc.tags,
							options: [
								{ value: "b", label: "Bug" },
								{ value: "f", label: "Feature" },
							],
						},
					},
				],
				rows: [
					{ id: "1", tags: ["b", "f"] },
					{ id: "2", tags: ["f"] },
				],
				rowKey: (doc) => doc.id,
				virtual: false,
			}),
		);
		await openFacet("Tag");
		expect(facetRows().map((row) => [row.label, row.count])).toEqual([
			["Bug", "1"],
			["Feature", "2"],
		]);
	});
});

describe("nebula > DataTable, server mode", () => {
	it("reports the state and does not touch the rows", async () => {
		const states: DataTableState[] = [];
		show({
			manualSorting: true,
			manualFiltering: true,
			manualPagination: true,
			pageSize: 2,
			rowCount: 40,
			filterPlaceholder: "Filter",
			onStateChange: (state) => states.push(state),
		});
		expect(titles()).toEqual(["Alpha", "Bravo", "Charlie", "Delta", "Echo"]);
		const sort = host().querySelector<HTMLButtonElement>(
			"th button[data-slot=data-table-sort]",
		);
		sort?.click();
		await tick();
		expect(titles()).toEqual(["Alpha", "Bravo", "Charlie", "Delta", "Echo"]);
		expect(states.at(-1)).toMatchObject({
			sorting: { key: "title", direction: "asc" },
			page: 1,
			pageSize: 2,
		});
		sort?.click();
		expect(states.at(-1)?.sorting).toEqual({ key: "title", direction: "desc" });
		const input = host().querySelector<HTMLInputElement>("input[type=search]");
		if (input === null) throw new Error("the filter box shows in server mode");
		input.value = "zz";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		expect(states.at(-1)?.filters).toEqual({ query: "zz", facets: {} });
		expect(titles()).toHaveLength(5);
	});

	it("pages by the row count and goes back to page 1 on a new filter", async () => {
		const states: DataTableState[] = [];
		const page = signal(3);
		show({
			manualPagination: true,
			pageSize: 5,
			rowCount: 42,
			page,
			onPageChange: (next) => page(next),
			onStateChange: (state) => states.push(state),
		});
		const links = [...host().querySelectorAll("[data-slot=pagination-link]")];
		expect(links.map((link) => link.textContent?.trim())).toContain("9");
		expect(
			host()
				.querySelector("[data-slot=pagination-link][aria-current=page]")
				?.textContent?.trim(),
		).toBe("3");
		// The rows are the page: they are not sliced again.
		expect(titles()).toHaveLength(5);
		const next = host().querySelector<HTMLElement>(
			'[aria-label="Go to next page"]',
		);
		next?.click();
		await tick();
		expect(page()).toBe(4);
		expect(states.at(-1)?.page).toBe(4);
	});

	it("keeps the page when the rows change in server mode", async () => {
		const rows = signal<readonly Task[]>(tasks);
		const page = signal(1);
		show({
			rows,
			manualPagination: true,
			pageSize: 5,
			rowCount: 20,
			onStateChange: (state) => page(state.page),
			page,
		});
		host()
			.querySelector<HTMLElement>('[aria-label="Go to next page"]')
			?.click();
		await tick();
		rows(tasks.slice(0, 4));
		await tick();
		expect(
			host()
				.querySelector("[data-slot=pagination-link][aria-current=page]")
				?.textContent?.trim(),
		).toBe("2");
	});

	it("controls the sort and the filters", async () => {
		const sorting = signal<DataTableSort | null>({
			key: "hours",
			direction: "desc",
		});
		const filters = signal<DataTableFilters>({
			query: "",
			facets: { status: ["todo"] },
		});
		const seen: DataTableFilters[] = [];
		show({
			sorting,
			filters,
			onSortingChange: (next) => sorting(next),
			onFiltersChange: (next) => {
				seen.push(next);
				filters(next);
			},
		});
		expect(titles()).toEqual(["Charlie", "Alpha", "Echo"]);
		expect(
			[...host().querySelectorAll("th")]
				.find((cell) => cell.textContent?.includes("Hours"))
				?.getAttribute("aria-sort"),
		).toBe("descending");
		sorting({ key: "hours", direction: "asc" });
		await tick();
		expect(titles()).toEqual(["Echo", "Alpha", "Charlie"]);
		await openFacet("Status");
		facetRows()[1]?.box.click();
		await tick();
		expect(seen.at(-1)?.facets).toEqual({ status: ["todo", "done"] });
		expect(titles()).toEqual(["Bravo", "Echo", "Alpha", "Charlie"]);
	});

	it("reads aria-busy while loading", async () => {
		const loading = signal(false);
		show({ loading });
		const table = host().querySelector("table");
		expect(table?.hasAttribute("aria-busy")).toBe(false);
		loading(true);
		await tick();
		expect(table?.getAttribute("aria-busy")).toBe("true");
		loading(false);
		await tick();
		expect(table?.hasAttribute("aria-busy")).toBe(false);
	});

	it("counts the selection against the row count", () => {
		show({
			selectable: true,
			manualPagination: true,
			pageSize: 5,
			rowCount: 120,
			selectionSummary: (selected, total) => `${selected}/${total}`,
		});
		host().querySelector<HTMLElement>("tbody input[type=checkbox]")?.click();
		expect(
			host().querySelector("[data-slot=data-table-footer] > div")?.textContent,
		).toBe("1/120");
	});

	it("shows the count of a virtual server table", () => {
		show({ virtual: true, manualSorting: true, rowCount: 10_000 });
		expect(host().querySelector("table")?.getAttribute("aria-rowcount")).toBe(
			"10001",
		);
	});
});

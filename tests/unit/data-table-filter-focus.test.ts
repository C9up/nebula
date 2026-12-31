/**
 * DataTable: the filter box shows the filters' text, a group header is cut at
 * the edge of the pinned columns, the focus stays on a column's menu after a
 * pin, and what a server table counts.
 */

import { hydrate, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	DataTable,
	type DataTableColumn,
	type DataTableColumnPinning,
	type DataTableFilters,
	type DataTableProps,
} from "../../src/organisms/DataTable.js";
import { disposeAll, mount, tick } from "./helpers.js";

interface Task {
	id: string;
	title: string;
	status: string;
}

const tasks: Task[] = [
	{ id: "t1", title: "Alpha", status: "todo" },
	{ id: "t2", title: "Bravo", status: "done" },
	{ id: "t3", title: "Charlie", status: "todo" },
];

const columns: readonly DataTableColumn<Task>[] = [
	{ key: "title", header: "Title" },
	{ key: "status", header: "Status" },
];

const hydrated: ReturnType<typeof hydrate>[] = [];
afterEach(() => {
	for (const stop of hydrated.splice(0)) stop();
	disposeAll();
	document.body.innerHTML = "";
});

function table(extra: Partial<DataTableProps<Task>> = {}) {
	return DataTable<Task>({
		columns,
		rows: tasks,
		rowKey: (task) => task.id,
		virtual: false,
		filterPlaceholder: "Filter",
		filterMatch: (task, query) => task.title.toLowerCase().includes(query),
		...extra,
	});
}

const show = (extra: Partial<DataTableProps<Task>> = {}): HTMLElement =>
	mount(table(extra)).host;

function box(host: HTMLElement): HTMLInputElement {
	const input = host.querySelector<HTMLInputElement>("input[type=search]");
	if (input === null) throw new Error("no filter box");
	return input;
}

function type(input: HTMLInputElement, text: string): void {
	input.value = text;
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

async function reset(host: HTMLElement): Promise<void> {
	[...host.querySelectorAll("button")]
		.find((button) => button.textContent?.includes("Reset"))
		?.click();
	await tick();
}

const rowCount = (host: HTMLElement): number =>
	host.querySelectorAll("tbody tr").length;

describe("nebula > DataTable, the filter box", () => {
	it("shows the default query, and empties on Reset", async () => {
		const host = show({ defaultFilters: { query: "alp", facets: {} } });
		expect(rowCount(host)).toBe(1);
		expect(box(host).value).toBe("alp");
		await reset(host);
		expect(box(host).value).toBe("");
		expect(rowCount(host)).toBe(3);
	});

	it("empties on each Reset of typed text", async () => {
		const host = show();
		for (const text of ["alp", "bra"]) {
			type(box(host), text);
			await tick();
			expect(rowCount(host)).toBe(1);
			await reset(host);
			expect(box(host).value).toBe("");
			expect(rowCount(host)).toBe(3);
		}
	});

	it("follows controlled filters the caller changes", async () => {
		const filters = signal<DataTableFilters>({ query: "alp", facets: {} });
		const host = show({ filters, onFiltersChange: (next) => filters(next) });
		expect(box(host).value).toBe("alp");
		filters({ query: "bra", facets: {} });
		await tick();
		expect(box(host).value).toBe("bra");
		await reset(host);
		expect(box(host).value).toBe("");
	});

	it("keeps and applies what was typed before hydration", async () => {
		resetIds();
		const host = document.createElement("div");
		host.innerHTML = renderToString(table());
		document.body.appendChild(host);
		box(host).value = "bra";
		resetIds();
		hydrated.push(hydrate(host, () => table()));
		await tick();
		expect(box(host).value).toBe("bra");
		expect(rowCount(host)).toBe(1);
		await reset(host);
		expect(box(host).value).toBe("");
	});

	it("writes the default query in the server's HTML", () => {
		resetIds();
		const out = renderToString(
			table({ defaultFilters: { query: "alp", facets: {} } }),
		);
		expect(out).toContain('value="alp"');
	});
});

/** The header rows: each cell's text, scope and span. */
const header = (host: HTMLElement) =>
	[...host.querySelectorAll("thead tr")].map((row) =>
		[...row.querySelectorAll("th")].map((cell) => [
			cell.querySelector(".sr-only") === null
				? cell.textContent?.trim()
				: cell.getAttribute("data-column"),
			cell.getAttribute("scope"),
			cell.getAttribute("colspan") ?? "1",
			cell.classList.contains("sticky"),
		]),
	);

describe("nebula > DataTable, a group over pinned columns", () => {
	const grouped: readonly DataTableColumn<Task>[] = [
		{ key: "a", header: "A", group: ["G1", "H1"], pin: "left" },
		{ key: "b", header: "B", group: ["G1", "H1"] },
		{ key: "c", header: "C", group: ["G2", "H2"] },
		{ key: "d", header: "D", group: ["G2", "H2"], pin: "right" },
	];

	it("is cut at the edge of the pinned columns, on each side and level", () => {
		const host = show({ columns: grouped });
		const [first, second] = header(host);
		const cut = [
			["G1", "colgroup", "1", true],
			["G1", "colgroup", "1", false],
			["G2", "colgroup", "1", false],
			["G2", "colgroup", "1", true],
		];
		expect(first).toEqual(cut);
		expect(second?.map((cell) => cell[0])).toEqual(["H1", "H1", "H2", "H2"]);
		expect(second?.map((cell) => cell[3])).toEqual([true, false, false, true]);
	});

	it("keeps one cell over the columns pinned on the same side", () => {
		const host = show({
			columns: grouped,
			columnPinning: { left: ["a", "b"], right: ["c", "d"] },
		});
		const [first] = header(host);
		expect(first).toEqual([
			["G1", "colgroup", "2", true],
			["G2", "colgroup", "2", true],
		]);
		const [g1, g2] = host.querySelectorAll("thead tr:first-child th");
		expect(g1?.className).toContain("left-(--pin-l-0)");
		expect(g1?.className).toContain("border-r");
		expect(g2?.className).toContain("right-(--pin-r-0)");
		expect(g2?.className).toContain("border-l");
	});
});

const pinnable: readonly DataTableColumn<Task>[] = [
	{ key: "title", header: "Title", pinnable: true },
	{ key: "status", header: "Status", pinnable: true },
];

function trigger(host: HTMLElement, key: string): HTMLButtonElement {
	const button = host.querySelector<HTMLButtonElement>(
		`th[data-column="${key}"] [data-slot=dropdown-menu-trigger]`,
	);
	if (button === null) throw new Error(`no menu for ${key}`);
	return button;
}

const press = (target: Element | null): void => {
	target?.dispatchEvent(
		new KeyboardEvent("keydown", {
			key: "Enter",
			bubbles: true,
			cancelable: true,
		}),
	);
};

/** Enter on the column's menu, then Enter on the item. */
async function choose(
	host: HTMLElement,
	key: string,
	item: string,
): Promise<void> {
	trigger(host, key).focus();
	press(trigger(host, key));
	await tick();
	const entry = [
		...document.querySelectorAll<HTMLElement>("[role=menuitem]"),
	].find((candidate) => candidate.textContent?.trim() === item);
	if (entry === undefined) throw new Error(`no item ${item}`);
	entry.focus();
	press(entry);
	await tick();
}

describe("nebula > DataTable, focus after a pin", () => {
	it("goes back to the same column's menu, one pin after another", async () => {
		const host = show({ columns: pinnable });
		await choose(host, "status", "Pin left");
		expect(document.activeElement).toBe(trigger(host, "status"));
		await choose(host, "status", "Unpin");
		expect(document.activeElement).toBe(trigger(host, "status"));
	});

	it("does so when the caller applies the pinning later", async () => {
		const pinning = signal<DataTableColumnPinning>({ left: [], right: [] });
		let asked: DataTableColumnPinning | undefined;
		const host = show({
			columns: pinnable,
			columnPinning: pinning,
			onColumnPinningChange: (next) => {
				asked = next;
			},
		});
		await choose(host, "status", "Pin left");
		expect(document.activeElement).toBe(trigger(host, "status"));
		if (asked === undefined) throw new Error("nothing reported");
		pinning(asked);
		await tick();
		expect(document.activeElement).toBe(trigger(host, "status"));
	});

	it("leaves the focus where the user put it since", async () => {
		const pinning = signal<DataTableColumnPinning>({ left: [], right: [] });
		const host = show({ columns: pinnable, columnPinning: pinning });
		await choose(host, "status", "Pin left");
		box(host).focus();
		pinning({ left: ["status"], right: [] });
		await tick();
		expect(document.activeElement).toBe(box(host));
	});
});

describe("nebula > DataTable, a column changed long after a pin", () => {
	it("does not take the focus back to the pinned column", async () => {
		const pinning = signal<DataTableColumnPinning>({ left: [], right: [] });
		const host = show({
			columns: pinnable,
			columnPinning: pinning,
			onColumnPinningChange: (next) => pinning(next),
		});
		await choose(host, "status", "Pin left");
		trigger(host, "status").blur();
		pinning({ left: [], right: ["status"] });
		await tick();
		expect(document.activeElement).toBe(document.body);
	});
});

describe("nebula > DataTable, counts of a server table", () => {
	it("keeps counting the chosen rows of the pages left", async () => {
		const rows = signal<readonly Task[]>(tasks.slice(0, 2));
		const host = show({
			rows,
			selectable: true,
			manualPagination: true,
			pageSize: 2,
			rowCount: 3,
			selectionSummary: (selected, total) => `${selected}/${total}`,
		});
		const summary = () =>
			host.querySelector("[data-slot=data-table-footer] > div")?.textContent;
		host.querySelector<HTMLElement>("tbody input[type=checkbox]")?.click();
		expect(summary()).toBe("1/3");
		rows(tasks.slice(2));
		await tick();
		expect(summary()).toBe("1/3");
	});

	it.each([
		{ manualFiltering: true },
		{ manualPagination: true, pageSize: 2, rowCount: 3 },
	])("shows no facet count it cannot know (%o)", async (mode) => {
		const host = show({
			...mode,
			columns: [{ key: "status", header: "Status", facet: true }],
		});
		host
			.querySelector<HTMLButtonElement>("[data-slot=popover-trigger]")
			?.click();
		await tick();
		const options = document.querySelectorAll(
			"[data-slot=popover-content] label",
		);
		expect(options.length).toBe(2);
		expect([...options].map((option) => option.textContent?.trim())).toEqual([
			"done",
			"todo",
		]);
	});
});

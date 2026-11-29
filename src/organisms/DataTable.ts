/**
 * DataTable — a table with sorting, filtering, paging and row selection.
 *
 * shadcn wraps `@tanstack/react-table`, a headless engine with column
 * grouping, virtualisation, pinning and faceted filters. nebula implements the
 * four features its own examples actually use, over the `Table` molecule.
 *
 * The scope line is drawn where the data does. Everything here operates on an
 * in-memory array: sorting compares values, filtering scans rows, paging
 * slices. That is the right answer up to a few thousand rows and the wrong one
 * beyond, where the work belongs on the server — so rather than growing a
 * half-server-side mode, the component stays client-side and honest about it.
 *
 * A generic function rather than `component<P>`: `component` needs a concrete
 * prop type, and `Row` has to stay open so `cell` receives the caller's own
 * row type instead of a record of unknowns.
 *
 * `aria-sort` on the sorted column is the part hand-rolled tables always miss.
 * The little chevron says which column is sorted to anyone who can see it; the
 * attribute is what says it to everyone else.
 */

import {
	each,
	html,
	memo,
	type ReadSignal,
	signal,
	type TemplateResult,
} from "@c9up/aurora";
import { Button, buttonVariants } from "../atoms/Button.js";
import { Checkbox } from "../atoms/Checkbox.js";
import { Input } from "../atoms/Input.js";
import type { Child } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import {
	ChevronDownIcon,
	ChevronsUpDownIcon,
	ChevronUpIcon,
} from "../lib/icons.js";
import { type Reactive, read } from "../lib/props.js";
import {
	Pagination,
	PaginationContent,
	PaginationEllipsis,
	PaginationItem,
	type PaginationLabels,
	PaginationLink,
	PaginationNext,
	PaginationPrevious,
	pageWindow,
	paginationLabels,
} from "../molecules/Pagination.js";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "../molecules/Table.js";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuTrigger,
} from "./DropdownMenu.js";

export interface Column<Row> {
	key: string;
	header: Child;
	/** Renders the cell. Defaults to the row's property of the same key. */
	cell?: (row: Row) => Child;
	sortable?: boolean;
	/** What to compare when sorting. Defaults to the rendered property. */
	sortValue?: (row: Row) => string | number;
	/**
	 * Listed in the columns menu, where it can be hidden. Default `false`.
	 * The menu shows once a column is hideable.
	 */
	hideable?: boolean;
	/** Its name in the columns menu. Defaults to `key`. */
	menuLabel?: string;
	class?: string;
}

export interface DataTableProps<Row> {
	columns: readonly Column<Row>[];
	/**
	 * The rows, or an accessor for rows that change. An accessor must return the
	 * same array until the data changes — a new one per read counts as new data
	 * on every read, as it does for TanStack's `data`.
	 */
	rows: Reactive<readonly Row[]>;
	/** Stable identity per row — used for selection and as the render key. */
	rowKey: (row: Row) => string;
	/** Rows per page. Omit to show everything. */
	pageSize?: number;
	/**
	 * Go back to the first page when the rows change. Default `true`, as
	 * TanStack's `autoResetPageIndex`: the page was chosen in data that is
	 * gone. Turn it off for rows refreshed in place, such as a polled list.
	 * Sorting and the filter always survive a change.
	 */
	autoResetPage?: boolean;
	/** Show a filter box. Provide `filterMatch` to say what it searches. */
	filterPlaceholder?: string;
	/** The filter box's accessible name. Defaults to the placeholder. */
	filterLabel?: string;
	filterMatch?: (row: Row, query: string) => boolean;
	/** Add a checkbox column. */
	selectable?: boolean;
	/** The header checkbox's accessible name. Default `"Select all rows on this page"`. */
	selectAllLabel?: string;
	/** A row checkbox's accessible name. Default `"Select row <key>"`. */
	selectRowLabel?: (row: Row) => string;
	/** The pager's words — see `PaginationLabels`. */
	paginationLabels?: Partial<PaginationLabels>;
	onSelectionChange?: (keys: readonly string[]) => void;
	/**
	 * The line under the table counting the selected rows, from the count and
	 * the rows the filter keeps — `(selected, total) => \`${selected} of
	 * ${total} row(s) selected.\``. Shown when given, with `selectable`.
	 */
	selectionSummary?: (selected: number, total: number) => Child;
	/** The columns menu's button. Default `"Columns"`. */
	columnsLabel?: string;
	/**
	 * `"numbered"` (default): the page links. `"simple"`: a Previous and a
	 * Next button, as shadcn's data table demo.
	 */
	pagination?: "numbered" | "simple";
	emptyMessage?: Child;
	class?: string;
}

type SortDirection = "asc" | "desc";

export function DataTable<Row>(props: DataTableProps<Row>): TemplateResult {
	const sortKey = signal<string | undefined>(undefined);
	const sortDirection = signal<SortDirection>("asc");
	const query = signal("");
	/**
	 * The page, and the rows it was chosen in. Derived rather than reset by an
	 * effect: when the rows are no longer those, the page reads as the first.
	 */
	const page = signal<{ readonly number: number; readonly of: readonly Row[] }>(
		{ number: 1, of: read(props.rows) },
	);
	const selected = signal<readonly string[]>([]);
	/** The keys of the columns hidden from the columns menu. */
	const hidden = signal<readonly string[]>([]);
	const shownColumns = memo(() =>
		props.columns.filter((column) => !hidden().includes(column.key)),
	);
	const hideable = props.columns.filter((column) => column.hideable === true);

	function readCell(row: Row, column: Column<Row>): Child {
		if (column.cell !== undefined) return column.cell(row);
		return propertyOf(row, column.key);
	}

	function sortableValue(row: Row, column: Column<Row>): string | number {
		if (column.sortValue !== undefined) return column.sortValue(row);
		const value = propertyOf(row, column.key);
		return typeof value === "number" ? value : String(value ?? "");
	}

	function filtered(): readonly Row[] {
		const rows = read(props.rows);
		const needle = query().trim().toLowerCase();
		if (needle === "" || props.filterMatch === undefined) return rows;
		return rows.filter((row) => props.filterMatch?.(row, needle) === true);
	}

	function pageNumber(): number {
		const { number, of } = page();
		if (props.autoResetPage !== false && of !== read(props.rows)) return 1;
		return number;
	}

	function goToPage(number: number): void {
		page({ number, of: read(props.rows) });
	}

	function sorted(): readonly Row[] {
		const key = sortKey();
		const rows = filtered();
		if (key === undefined) return rows;

		const column = props.columns.find((entry) => entry.key === key);
		if (column === undefined) return rows;

		const direction = sortDirection() === "asc" ? 1 : -1;
		// A copy: sorting the caller's array in place would reorder their data as
		// a side effect of rendering it.
		return [...rows].sort((left, right) => {
			const a = sortableValue(left, column);
			const b = sortableValue(right, column);
			if (typeof a === "number" && typeof b === "number")
				return (a - b) * direction;
			return String(a).localeCompare(String(b)) * direction;
		});
	}

	function pageCount(): number {
		if (props.pageSize === undefined) return 1;
		return Math.max(1, Math.ceil(sorted().length / props.pageSize));
	}

	function visible(): readonly Row[] {
		const rows = sorted();
		if (props.pageSize === undefined) return rows;
		// Clamp: filtering down to fewer pages while on the last one would
		// otherwise show an empty table with no way back.
		const current = Math.min(pageNumber(), pageCount());
		const from = (current - 1) * props.pageSize;
		return rows.slice(from, from + props.pageSize);
	}

	/** Whether the body shows the empty row — read apart, so the list survives. */
	const isEmpty = memo(() => visible().length === 0);

	function toggleSort(column: Column<Row>): void {
		if (column.sortable === false) return;
		if (sortKey() === column.key) {
			sortDirection(sortDirection() === "asc" ? "desc" : "asc");
			return;
		}
		sortKey(column.key);
		sortDirection("asc");
	}

	function setSelection(keys: readonly string[]): void {
		selected(keys);
		props.onSelectionChange?.(keys);
	}

	function toggleRow(key: string): void {
		const current = selected();
		setSelection(
			current.includes(key)
				? current.filter((entry) => entry !== key)
				: [...current, key],
		);
	}

	/**
	 * The header checkbox acts on the *visible* page, not the whole dataset.
	 *
	 * Selecting rows the user cannot see — and may have filtered away on
	 * purpose — is the behaviour behind every "I deleted more than I meant to"
	 * story about a bulk action.
	 */
	function toggleAllVisible(): void {
		const keys = visible().map(props.rowKey);
		const allSelected = keys.every((key) => selected().includes(key));
		if (allSelected) {
			setSelection(selected().filter((key) => !keys.includes(key)));
		} else {
			const merged = new Set([...selected(), ...keys]);
			setSelection([...merged]);
		}
	}

	function ariaSortFor(
		column: Column<Row>,
	): "ascending" | "descending" | "none" | undefined {
		if (column.sortable === false) return undefined;
		if (sortKey() !== column.key) return "none";
		return sortDirection() === "asc" ? "ascending" : "descending";
	}

	function sortIcon(column: Column<Row>): Child {
		if (sortKey() !== column.key) {
			return ChevronsUpDownIcon({ class: "opacity-50" });
		}
		return sortDirection() === "asc" ? ChevronUpIcon() : ChevronDownIcon();
	}

	/**
	 * A sortable column's header: a ghost button, as shadcn's data table
	 * demo draws it, so the sort is reached with Tab and run with Enter or
	 * Space. A click on a bare `<th>` would leave keyboard users without it.
	 */
	function headerOf(column: Column<Row>): Child {
		if (column.sortable === false) return column.header;
		return html`<button
			type="button"
			data-slot="data-table-sort"
			class="${buttonVariants({ variant: "ghost" })}"
			@click="${() => toggleSort(column)}"
		>${column.header}${() => sortIcon(column)}</button>`;
	}

	const columnCount = (): number =>
		shownColumns().length + (props.selectable === true ? 1 : 0);

	/** The rows the filter keeps, selected or not, for the summary. */
	function selectedAmongFiltered(): number {
		const keys = new Set(selected());
		return filtered().filter((row) => keys.has(props.rowKey(row))).length;
	}

	const toolbar =
		props.filterMatch === undefined && hideable.length === 0
			? null
			: html`<div data-slot="data-table-toolbar" class="flex items-center">${
					props.filterMatch === undefined
						? null
						: Input({
								type: "search",
								placeholder: props.filterPlaceholder ?? "Filter…",
								label:
									props.filterLabel ?? props.filterPlaceholder ?? "Filter…",
								class: "max-w-sm",
								onInput: (value) => {
									query(value);
									goToPage(1);
								},
							})
				}${hideable.length === 0 ? null : renderColumnsMenu()}</div>`;

	return html`<div data-slot="data-table" class="${cn("flex flex-col gap-4", props.class)}">
		${toolbar}
		<div class="overflow-hidden rounded-lg border">${Table({
			children: [
				TableHeader({
					children: TableRow({
						children: () => [
							props.selectable === true
								? TableHead({
										class: "w-10",
										children: Checkbox({
											label:
												props.selectAllLabel ?? "Select all rows on this page",
											checked: () => {
												const keys = visible().map(props.rowKey);
												return (
													keys.length > 0 &&
													keys.every((key) => selected().includes(key))
												);
											},
											indeterminate: () => {
												const keys = visible().map(props.rowKey);
												const chosen = keys.filter((key) =>
													selected().includes(key),
												).length;
												return chosen > 0 && chosen < keys.length;
											},
											onCheckedChange: toggleAllVisible,
										}),
									})
								: null,
							...shownColumns().map((column) =>
								TableHead({
									class: column.class,
									sort: () => ariaSortFor(column),
									children: headerOf(column),
								}),
							),
						],
					}),
				}),
				TableBody({
					// Rows by key: a re-read, a sort or a page change keeps the rows
					// that stay, with their open menus and focus. The body itself only
					// switches between the list and the empty row.
					children: () =>
						isEmpty()
							? TableRow({
									children: TableCell({
										colspan: columnCount(),
										class: "h-24 text-center",
										children: props.emptyMessage ?? "No results.",
									}),
								})
							: each(visible, props.rowKey, renderRow),
				}),
			],
		})}</div>
		${renderFooter()}
	</div>`;

	/** The columns menu: a checkbox per hideable column. */
	function renderColumnsMenu(): Child {
		return DropdownMenu({
			children: () =>
				html`${DropdownMenuTrigger({
					class: cn(buttonVariants({ variant: "outline" }), "ml-auto"),
					children: html`${props.columnsLabel ?? "Columns"}${ChevronDownIcon()}`,
				})}${DropdownMenuContent({
					align: "end",
					children: () =>
						DropdownMenuGroup({
							children: hideable.map((column) =>
								DropdownMenuCheckboxItem({
									class: "capitalize",
									checked: () => !hidden().includes(column.key),
									onCheckedChange: (checked) =>
										hidden(
											checked
												? hidden().filter((key) => key !== column.key)
												: [...hidden(), column.key],
										),
									children: column.menuLabel ?? column.key,
								}),
							),
						}),
				})}`,
		});
	}

	/** The selection count and the pager, under the table. */
	function renderFooter(): Child {
		const summary =
			props.selectable === true && props.selectionSummary !== undefined
				? props.selectionSummary
				: undefined;
		const pager =
			props.pageSize === undefined
				? null
				: props.pagination === "simple"
					? renderSimplePager()
					: renderPagination();
		if (summary === undefined) return pager;
		return html`<div data-slot="data-table-footer" class="flex items-center justify-end space-x-2">
			<div class="flex-1 text-sm text-muted-foreground">${() =>
				summary(selectedAmongFiltered(), filtered().length)}</div>
			${pager}
		</div>`;
	}

	/** Previous and Next, as shadcn's data table demo pages. */
	function renderSimplePager(): Child {
		const current = (): number => Math.min(pageNumber(), pageCount());
		const word = (key: keyof PaginationLabels): string =>
			props.paginationLabels?.[key] ?? paginationLabels[key];
		return html`<div data-slot="data-table-pager" class="space-x-2">${Button({
			variant: "outline",
			size: "sm",
			disabled: () => current() <= 1,
			onClick: () => goToPage(Math.max(current() - 1, 1)),
			children: word("previous"),
		})}${Button({
			variant: "outline",
			size: "sm",
			disabled: () => current() >= pageCount(),
			onClick: () => goToPage(Math.min(current() + 1, pageCount())),
			children: word("next"),
		})}</div>`;
	}

	/**
	 * The page links.
	 *
	 * Composed from `Pagination`'s parts rather than described: `pageWindow`
	 * still decides WHICH pages are shown — first, last, a run around the
	 * current one and the gaps between — and the parts render that list.
	 */
	function renderPagination(): Child {
		const current = (): number => Math.min(pageNumber(), pageCount());
		const go = (target: number) => (): void => {
			goToPage(Math.min(Math.max(target, 1), pageCount()));
		};
		const word = (key: keyof PaginationLabels): string =>
			props.paginationLabels?.[key] ?? paginationLabels[key];
		return Pagination({
			"aria-label": word("navigation"),
			children: () =>
				PaginationContent({
					children: [
						PaginationItem({
							children: PaginationPrevious({
								"aria-label": word("previousPage"),
								children: word("previous"),
								disabled: () => current() <= 1,
								onSelect: go(current() - 1),
							}),
						}),
						...pageWindow(current(), pageCount()).map((entry) =>
							PaginationItem({
								children:
									entry === null
										? PaginationEllipsis({ label: word("morePages") })
										: PaginationLink({
												children: String(entry),
												isActive: () => current() === entry,
												onSelect: go(entry),
											}),
							}),
						),
						PaginationItem({
							children: PaginationNext({
								"aria-label": word("nextPage"),
								children: word("next"),
								disabled: () => current() >= pageCount(),
								onSelect: go(current() + 1),
							}),
						}),
					],
				}),
		});
	}

	/**
	 * One row, built once for its key. The cells read the row through its
	 * accessor, so a row whose data changed redraws its cells and nothing else.
	 */
	function renderRow(row: ReadSignal<Row>): Child {
		const key = props.rowKey(row());
		return TableRow({
			selected: () => selected().includes(key),
			// Rebuilt when a column is hidden or shown, and only then.
			children: () => [
				props.selectable === true
					? TableCell({
							children: Checkbox({
								label: () =>
									props.selectRowLabel?.(row()) ?? `Select row ${key}`,
								checked: () => selected().includes(key),
								onCheckedChange: () => toggleRow(key),
							}),
						})
					: null,
				...shownColumns().map((column) =>
					TableCell({
						class: column.class,
						children: () => readCell(row(), column),
					}),
				),
			],
		});
	}
}

/**
 * Read a property by name from a row of unknown shape.
 *
 * `Row` is the caller's own type and may be an interface, which cannot be
 * indexed by an arbitrary string. The guard turns the lookup into a checked
 * read that yields `undefined` for a missing key — a blank cell — instead of
 * an assertion that it exists.
 */
function propertyOf(row: unknown, key: string): Child {
	if (typeof row !== "object" || row === null) return null;
	if (!(key in row)) return null;
	const value = Reflect.get(row, key);
	if (value === null || value === undefined) return null;
	if (
		typeof value === "string" ||
		typeof value === "number" ||
		typeof value === "boolean"
	) {
		return value;
	}
	return String(value);
}

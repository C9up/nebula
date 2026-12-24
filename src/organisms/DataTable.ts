/**
 * DataTable — a table with sorting, filtering, paging and row selection.
 *
 * shadcn wraps `@tanstack/react-table`, a headless engine with column
 * grouping, virtualisation, pinning and faceted filters. nebula implements the
 * four features its own examples actually use, over the `Table` molecule.
 *
 * The scope line is drawn where the data does. Everything here operates on an
 * in-memory array: sorting compares values, filtering scans rows, paging
 * slices. Building only the rows in view, that holds tens of thousands of
 * rows; beyond, loading them all is the cost, and the work belongs on the
 * server — so rather than growing a half-server-side mode, the component stays client-side and honest about it.
 *
 * A generic function rather than `component<P>`: `component` needs a concrete
 * prop type, and `Row` has to stay open so `cell` receives the caller's own
 * row type instead of a record of unknowns.
 *
 * Without `pageSize` the table is virtual: it scrolls inside its own box and
 * builds only the rows in view, through `primitives/virtualList.ts`. Two
 * spacer rows hold the height of the rows above and below the window, so the
 * rows stay real table rows in the flow — the columns line up as in any
 * table, and the server's first window reads before the script runs. The
 * table says how many rows it has with `aria-rowcount`, and each row where
 * it stands with `aria-rowindex`.
 *
 * `aria-sort` on the sorted column is the part hand-rolled tables always miss.
 * The little chevron says which column is sorted to anyone who can see it; the
 * attribute is what says it to everyone else.
 */

import {
	component,
	each,
	html,
	memo,
	onMount,
	onUnmount,
	type ReadSignal,
	signal,
	type TemplateResult,
} from "@c9up/aurora";
import { Button, buttonVariants } from "../atoms/Button.js";
import { Checkbox } from "../atoms/Checkbox.js";
import { Input } from "../atoms/Input.js";
import type { Child } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { type Column, cellOf, propertyOf } from "../lib/column.js";
import {
	ChevronDownIcon,
	ChevronsUpDownIcon,
	ChevronUpIcon,
} from "../lib/icons.js";
import { uid } from "../lib/id.js";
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
import { platform } from "../primitives/platform.js";
import { type VirtualList, virtualList } from "../primitives/virtualList.js";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuTrigger,
} from "./DropdownMenu.js";

export type { Column };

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
	/**
	 * Rows per page. Omit to show every row in a box that scrolls, building
	 * only the rows in view — see `virtual`.
	 */
	pageSize?: number;
	/**
	 * Without `pageSize`, build only the rows in view (default `true`). The
	 * table scrolls inside its own box, under a header that stays in place.
	 * `false` builds every row, for a short table the browser's find-in-page
	 * must search whole. Ignored with `pageSize`.
	 */
	virtual?: boolean;
	/**
	 * The classes of the box that scrolls, when virtual: its height. Default
	 * `"max-h-96"`.
	 */
	scrollClass?: string;
	/**
	 * A row's height before it is measured, in pixels, when virtual. The rows
	 * are measured once built; a close guess saves a correction. Default `37`.
	 */
	rowHeight?: number;
	/**
	 * The height of the box assumed before it is measured, in pixels, when
	 * virtual: it sets the rows the server renders. Default `384`.
	 */
	initialViewport?: number;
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
	if (props.pageSize !== undefined || props.virtual === false)
		return body(props, false);
	// A component around the body: the list attaches on mount and detaches on
	// unmount, and those hooks only run inside one. `component` needs a
	// concrete prop type, which a generic `Row` is not, so the props are
	// closed over rather than passed.
	return component(() => body(props, true))();
}

function body<Row>(
	props: DataTableProps<Row>,
	virtual: boolean,
): TemplateResult {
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

	function sortableValue(row: Row, column: Column<Row>): string | number {
		if (column.sortValue !== undefined) return column.sortValue(row);
		const value = propertyOf(row, column.key);
		return typeof value === "number" ? value : String(value ?? "");
	}

	/** The rows the filter keeps. */
	const filtered = memo((): readonly Row[] => {
		const rows = read(props.rows);
		const needle = query().trim().toLowerCase();
		if (needle === "" || props.filterMatch === undefined) return rows;
		return rows.filter((row) => props.filterMatch?.(row, needle) === true);
	});

	function pageNumber(): number {
		const { number, of } = page();
		if (props.autoResetPage !== false && of !== read(props.rows)) return 1;
		return number;
	}

	function goToPage(number: number): void {
		page({ number, of: read(props.rows) });
	}

	/** The rows the filter keeps, in the order sorted. */
	const sorted = memo((): readonly Row[] => {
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
	});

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

	const tableId = uid("data-table");
	let tableBody: HTMLElement | null = null;
	let scrollBox: HTMLElement | null = null;
	/** The rows in view, when virtual: the window over the sorted rows. */
	const drawn = platform().layers !== null;
	/** Without a DOM the rows scroll under their header, built as they show. */
	const lazy = virtual && drawn;
	const list: VirtualList | undefined =
		virtual && !drawn
			? virtualList({
					container: () => tableBody,
					scrollElement: () => scrollBox,
					count: () => sorted().length,
					size: props.rowHeight ?? 37,
					measure: true,
					overscan: 5,
					initialViewport: props.initialViewport ?? 384,
					getKey: (index) => {
						const row = sorted()[index];
						return row === undefined ? index : props.rowKey(row);
					},
				})
			: undefined;
	if (list !== undefined) {
		onMount(() => {
			const table = document.getElementById(tableId);
			tableBody = table?.querySelector("tbody") ?? null;
			scrollBox =
				table?.closest<HTMLElement>("[data-slot=table-container]") ?? null;
			list.attach();
		});
		onUnmount(() => list.destroy());
	}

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
			id: tableId,
			containerClass:
				list !== undefined
					? cn("overflow-y-auto", props.scrollClass ?? "max-h-96")
					: undefined,
			"aria-rowcount": virtual
				? () => (isEmpty() ? undefined : sorted().length + 1)
				: undefined,
			children: [
				TableHeader({
					// Sticky inside the scroll box. Collapsed borders stay behind
					// when the cells move, so the line under it is a shadow.
					class:
						list !== undefined
							? "sticky top-0 z-10 bg-background shadow-[inset_0_-1px_0_var(--border)]"
							: undefined,
					children: TableRow({
						"aria-rowindex": virtual ? 1 : undefined,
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
					class: lazy
						? cn("overflow-y-auto", props.scrollClass ?? "max-h-96")
						: undefined,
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
							: lazy
								? each(
										visible,
										props.rowKey,
										(row, position) => renderRow(row, position),
										{ lazy: { estimate: props.rowHeight ?? 37 } },
									)
								: list === undefined
									? each(visible, props.rowKey, (row) => renderRow(row))
									: renderWindow(list),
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
	 * The rows in view between two spacers, which hold the height of the rows
	 * built neither above nor below. A spacer is there only while it has a
	 * height, so a table that fits shows its rows and nothing else.
	 */
	function renderWindow(virtualRows: VirtualList): Child {
		const rows = memo((): readonly Row[] => {
			const all = sorted();
			const shown: Row[] = [];
			for (const item of virtualRows.items()) {
				const row = all[item.index];
				if (row !== undefined) shown.push(row);
			}
			return shown;
		});
		const first = (): number => virtualRows.items()[0]?.index ?? 0;
		const above = (): number => virtualRows.items()[0]?.start ?? 0;
		const below = (): number => {
			const last = virtualRows.items().at(-1);
			return last === undefined
				? 0
				: virtualRows.totalSize() - (last.start + last.size);
		};
		const hasAbove = memo(() => above() > 0);
		const hasBelow = memo(() => below() > 0);
		const spacer = (height: () => number): Child =>
			html`<tr
				data-slot="data-table-spacer"
				aria-hidden="true"
				.style="${() => `height:${height()}px`}"
			><td class="p-0" colspan="${columnCount}"></td></tr>`;
		return html`${() => (hasAbove() ? spacer(above) : null)}${each(
			rows,
			props.rowKey,
			(row, position) => renderRow(row, () => first() + position()),
		)}${() => (hasBelow() ? spacer(below) : null)}`;
	}

	/**
	 * One row, built once for its key. The cells read the row through its
	 * accessor, so a row whose data changed redraws its cells and nothing else.
	 * `index` is its place among the sorted rows, when the table is virtual.
	 */
	function renderRow(row: ReadSignal<Row>, index?: () => number): Child {
		const key = props.rowKey(row());
		return TableRow({
			"aria-rowindex": index === undefined ? undefined : () => index() + 2,
			"data-index": index,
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
						children: () => cellOf(row(), column),
					}),
				),
			],
		});
	}
}

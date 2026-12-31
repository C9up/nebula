/**
 * DataTable — a table with sorting, filtering, paging and row selection, and
 * the parts of `@tanstack/react-table` that shadcn's examples draw from it:
 * grouped column headers, pinned columns, faceted filters and a server mode.
 *
 * By default everything operates on an in-memory array: sorting compares
 * values, filtering scans rows, paging slices. Building only the rows in
 * view, that holds tens of thousands of rows. Past that the work belongs on
 * the server: `manualSorting`, `manualFiltering` and `manualPagination` hand
 * each step to the caller, who loads the rows for the state the table reports
 * (`onStateChange`) and says how many there are (`rowCount`).
 *
 * Pinned columns are `position: sticky` cells. Their offsets are the widths of
 * the pinned columns before them, measured by script and handed to the cells
 * as custom properties on the table (`--pin-l-0`, `--pin-r-0`, ...) — never as
 * a `style` attribute in the server's HTML. Before the script runs the table
 * is a plain table that scrolls natively.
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
	effect,
	html,
	memo,
	onCleanup,
	onMount,
	onUnmount,
	type ReadSignal,
	ref,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import { Badge } from "../atoms/Badge.js";
import { Button, buttonVariants } from "../atoms/Button.js";
import { Checkbox } from "../atoms/Checkbox.js";
import { Input } from "../atoms/Input.js";
import type { Child } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { type Column, cellOf, propertyOf } from "../lib/column.js";
import {
	ArrowLeftIcon,
	ArrowRightIcon,
	ChevronDownIcon,
	ChevronsUpDownIcon,
	ChevronUpIcon,
	MoreHorizontalIcon,
	PlusIcon,
	XIcon,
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
import { type VirtualList, virtualList } from "../primitives/virtualList.js";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "./DropdownMenu.js";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover.js";

export type { Column };

/** The sort: a column and a direction. */
export interface DataTableSort {
	key: string;
	direction: "asc" | "desc";
}

/** What the filters hold: the text of the filter box and the facets chosen. */
export interface DataTableFilters {
	/** The filter box. */
	query: string;
	/** The values chosen per faceted column, by column key. */
	facets: Readonly<Record<string, readonly string[]>>;
}

/** The pinned columns, by key, in the order they are laid out. */
export interface DataTableColumnPinning {
	left: readonly string[];
	right: readonly string[];
}

/** The state a server needs to load the rows. */
export interface DataTableState {
	sorting: DataTableSort | null;
	filters: DataTableFilters;
	/** From 1. */
	page: number;
	pageSize: number | undefined;
}

export interface DataTableFacetOption {
	value: string;
	/** What the list shows. Defaults to the value. */
	label?: Child;
}

/** A faceted filter: a list of a column's values, each with its row count. */
export interface DataTableFacet<Row> {
	/** The filter button's name. Defaults to the column's `menuLabel` or key. */
	title?: string;
	/**
	 * The values a row has in this column. Defaults to the row's property of
	 * the column's key; return several for a row with several tags.
	 */
	value?: (row: Row) => string | readonly string[];
	/**
	 * The values listed. Default: every value found in the rows, sorted. Give
	 * them to choose their order and labels, or to list values no row has yet.
	 */
	options?: readonly DataTableFacetOption[];
	/**
	 * The row count per value, for a table whose rows are only a page of the
	 * whole (`manualFiltering`, `manualPagination`): the server knows, the
	 * table cannot, and shows no count without this. Default: counted in the
	 * rows, over the other filters.
	 */
	counts?: Reactive<Readonly<Record<string, number>>>;
}

export interface DataTableColumn<Row> extends Column<Row> {
	/**
	 * The header over this column, or the headers over it from the outermost to
	 * the innermost. Neighbouring columns with the same group share a header
	 * cell that spans them.
	 */
	group?: string | readonly string[];
	/** Pinned to the left or the right edge at first. */
	pin?: "left" | "right";
	/**
	 * Lists a menu in the column's header that pins it left or right, or
	 * unpins it. Default `false`.
	 */
	pinnable?: boolean;
	/** A faceted filter over this column's values. */
	facet?: true | DataTableFacet<Row>;
}

/** The words the table adds, for translation. */
export interface DataTableLabels {
	pinLeft: string;
	pinRight: string;
	unpin: string;
	/** The pin menu button's name, followed by the column's name. */
	columnMenu: string;
	clearFilters: string;
	reset: string;
	selected: (count: number) => string;
}

const defaultLabels: DataTableLabels = {
	pinLeft: "Pin left",
	pinRight: "Pin right",
	unpin: "Unpin",
	columnMenu: "Column options:",
	clearFilters: "Clear filters",
	reset: "Reset",
	selected: (count) => `${count} selected`,
};

export interface DataTableProps<Row> {
	columns: readonly DataTableColumn<Row>[];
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
	/** The words the table adds — see `DataTableLabels`. */
	labels?: Partial<DataTableLabels>;
	class?: string;

	/**
	 * Server mode: the rows come sorted. The table reports the sort and does
	 * not apply it. As TanStack's `manualSorting`.
	 */
	manualSorting?: boolean;
	/**
	 * Server mode: the rows come filtered. The table reports the filters (the
	 * filter box, the facets) and does not apply them. The filter box shows
	 * when `filterPlaceholder` is given. As TanStack's `manualFiltering`.
	 */
	manualFiltering?: boolean;
	/**
	 * Server mode: the rows are the current page. The table reports the page
	 * and does not slice. Needs `pageSize` and `rowCount`. As TanStack's
	 * `manualPagination`.
	 */
	manualPagination?: boolean;
	/**
	 * How many rows the server holds for the current filters: it sets the page
	 * count, `aria-rowcount` and the total of `selectionSummary`.
	 */
	rowCount?: Reactive<number>;
	/**
	 * Rows are being loaded: the table reads `aria-busy` and dims. Keep the
	 * rows in place until the new ones arrive.
	 */
	loading?: Reactive<boolean>;

	/** The sort, controlled: `null` for none. Omit to let the table own it. */
	sorting?: Reactive<DataTableSort | null>;
	defaultSorting?: DataTableSort | null;
	onSortingChange?: (sorting: DataTableSort | null) => void;
	/** The filters, controlled. Omit to let the table own them. */
	filters?: Reactive<DataTableFilters>;
	defaultFilters?: DataTableFilters;
	onFiltersChange?: (filters: DataTableFilters) => void;
	/** The page, from 1, controlled. Omit to let the table own it. */
	page?: Reactive<number>;
	onPageChange?: (page: number) => void;
	/** The pinned columns, controlled. Omit to let the table own them. */
	columnPinning?: Reactive<DataTableColumnPinning>;
	onColumnPinningChange?: (pinning: DataTableColumnPinning) => void;
	/**
	 * Called with the whole state after the user changes the sort, the filters
	 * or the page: the place to load rows in server mode.
	 */
	onStateChange?: (state: DataTableState) => void;
}

/** Columns pinned per edge that get a sticky offset. */
const PIN_LEFT = [
	"left-(--pin-l-0)",
	"left-(--pin-l-1)",
	"left-(--pin-l-2)",
	"left-(--pin-l-3)",
	"left-(--pin-l-4)",
	"left-(--pin-l-5)",
	"left-(--pin-l-6)",
	"left-(--pin-l-7)",
] as const;
const PIN_RIGHT = [
	"right-(--pin-r-0)",
	"right-(--pin-r-1)",
	"right-(--pin-r-2)",
	"right-(--pin-r-3)",
	"right-(--pin-r-4)",
	"right-(--pin-r-5)",
	"right-(--pin-r-6)",
	"right-(--pin-r-7)",
] as const;
const SELECT_COLUMN = "__select__";

interface PinInfo {
	side: "left" | "right";
	/** From the table's edge inward. */
	ordinal: number;
	/** The column next to the unpinned ones. */
	edge: boolean;
}

const emptyFilters: DataTableFilters = { query: "", facets: {} };

function pathOf<Row>(column: DataTableColumn<Row>): readonly string[] {
	const group = column.group;
	if (group === undefined) return [];
	return typeof group === "string" ? [group] : group;
}

export function DataTable<Row>(props: DataTableProps<Row>): TemplateResult {
	const virtual = props.pageSize === undefined && props.virtual !== false;
	// A component around the body: the list attaches on mount and detaches on
	// unmount, and the pinned columns are measured on mount; those hooks only
	// run inside one. `component` needs a concrete prop type, which a generic
	// `Row` is not, so the props are closed over rather than passed.
	return component(() => body(props, virtual))();
}

function body<Row>(
	props: DataTableProps<Row>,
	virtual: boolean,
): TemplateResult {
	const sortState = signal<DataTableSort | null>(props.defaultSorting ?? null);
	const filterState = signal<DataTableFilters>(
		props.defaultFilters ?? emptyFilters,
	);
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
	const pinState = signal<DataTableColumnPinning>({
		left: props.columns
			.filter((column) => column.pin === "left")
			.map((column) => column.key),
		right: props.columns
			.filter((column) => column.pin === "right")
			.map((column) => column.key),
	});
	const pinning = (): DataTableColumnPinning =>
		props.columnPinning !== undefined ? read(props.columnPinning) : pinState();
	const currentSort = (): DataTableSort | null =>
		props.sorting !== undefined ? read(props.sorting) : sortState();
	const filters = (): DataTableFilters =>
		props.filters !== undefined ? read(props.filters) : filterState();
	const word = <K extends keyof DataTableLabels>(key: K): DataTableLabels[K] =>
		props.labels?.[key] ?? defaultLabels[key];

	const manualSorting = props.manualSorting === true;
	const manualFiltering = props.manualFiltering === true;
	const manualPagination = props.manualPagination === true;
	const hideable = props.columns.filter((column) => column.hideable === true);
	const facetColumns = props.columns.filter(
		(column) => column.facet !== undefined,
	);
	const canPin =
		props.columnPinning !== undefined ||
		props.columns.some(
			(column) => column.pin !== undefined || column.pinnable === true,
		);
	const hasFilterBox =
		props.filterMatch !== undefined ||
		(manualFiltering && props.filterPlaceholder !== undefined);

	/** Visible columns, the pinned ones moved to their edge, as TanStack does. */
	const shownColumns = memo((): readonly DataTableColumn<Row>[] => {
		const shown = props.columns.filter(
			(column) => !hidden().includes(column.key),
		);
		const { left, right } = pinning();
		const byKey = (keys: readonly string[]): DataTableColumn<Row>[] =>
			keys.flatMap((key) => shown.filter((column) => column.key === key));
		const pinned = new Set([...left, ...right]);
		return [
			...byKey(left),
			...shown.filter((column) => !pinned.has(column.key)),
			...byKey(right),
		];
	});

	/** Where each pinned column sticks. */
	const pinInfo = memo((): ReadonlyMap<string, PinInfo> => {
		const { left, right } = pinning();
		const shown = shownColumns();
		const leftKeys = shown
			.filter((column) => left.includes(column.key))
			.map((column) => column.key);
		const rightKeys = shown
			.filter(
				(column) => right.includes(column.key) && !left.includes(column.key),
			)
			.map((column) => column.key);
		const info = new Map<string, PinInfo>();
		leftKeys.forEach((key, index) => {
			info.set(key, {
				side: "left",
				ordinal: index,
				edge: index === leftKeys.length - 1,
			});
		});
		rightKeys.forEach((key, index) => {
			const ordinal = rightKeys.length - 1 - index;
			info.set(key, { side: "right", ordinal, edge: index === 0 });
		});
		return info;
	});
	/** The checkbox column sticks when a column is pinned to its side. */
	const selectionSticky = memo(
		() =>
			props.selectable === true &&
			[...pinInfo().values()].some((entry) => entry.side === "left"),
	);

	const levels = memo(
		() =>
			Math.max(0, ...shownColumns().map((column) => pathOf(column).length)) + 1,
	);

	function pinClass(
		info: PinInfo | undefined,
		header: boolean,
	): string | undefined {
		if (info === undefined) return undefined;
		const offsets = info.side === "left" ? PIN_LEFT : PIN_RIGHT;
		return cn(
			"sticky bg-background in-data-[state=selected]:bg-muted",
			header ? "z-[2]" : "z-[1]",
			offsets[info.ordinal],
			info.edge && (info.side === "left" ? "border-r" : "border-l"),
		);
	}

	function sortableValue(row: Row, column: Column<Row>): string | number {
		if (column.sortValue !== undefined) return column.sortValue(row);
		const value = propertyOf(row, column.key);
		return typeof value === "number" ? value : String(value ?? "");
	}

	/** The values a row has in a faceted column. */
	function facetValues(row: Row, column: DataTableColumn<Row>): string[] {
		const facet = column.facet;
		if (facet !== undefined && facet !== true && facet.value !== undefined) {
			const value = facet.value(row);
			return typeof value === "string" ? [value] : [...value];
		}
		const value = propertyOf(row, column.key);
		return value === null ? [] : [String(value)];
	}

	/**
	 * Whether the filters keep a row, leaving out the facet of one column: the
	 * count beside each of its values is what the rest of the filters leave.
	 */
	function keeps(
		row: Row,
		state: DataTableFilters,
		except: string | undefined,
	): boolean {
		if (manualFiltering) return true;
		const needle = state.query.trim().toLowerCase();
		if (
			needle !== "" &&
			props.filterMatch !== undefined &&
			props.filterMatch(row, needle) !== true
		)
			return false;
		for (const column of facetColumns) {
			if (column.key === except) continue;
			const chosen = state.facets[column.key];
			if (chosen === undefined || chosen.length === 0) continue;
			if (!facetValues(row, column).some((value) => chosen.includes(value)))
				return false;
		}
		return true;
	}

	/** The rows the filters keep. */
	const filtered = memo((): readonly Row[] => {
		const rows = read(props.rows);
		const state = filters();
		if (manualFiltering) return rows;
		const active =
			state.query.trim() !== "" ||
			Object.values(state.facets).some((values) => values.length > 0);
		if (!active) return rows;
		return rows.filter((row) => keeps(row, state, undefined));
	});

	function currentPage(): number {
		const number = pageNumber();
		return manualPagination ? number : Math.min(number, pageCount());
	}

	function pageNumber(): number {
		if (props.page !== undefined) return read(props.page);
		const { number, of } = page();
		if (
			props.autoResetPage !== false &&
			!manualPagination &&
			of !== read(props.rows)
		)
			return 1;
		return number;
	}

	/**
	 * Every change the user makes goes through here: the state the table owns
	 * is set, the callbacks fire, and `onStateChange` gets the whole state, so
	 * a server mode has one place to load from. A controlled value is not
	 * set by this; the caller's own state is what shows.
	 */
	function change(patch: {
		sorting?: DataTableSort | null;
		filters?: DataTableFilters;
		page?: number;
	}): void {
		const before = currentPage();
		const next: DataTableState = {
			sorting: patch.sorting !== undefined ? patch.sorting : currentSort(),
			filters: patch.filters ?? filters(),
			page: patch.page ?? before,
			pageSize: props.pageSize,
		};
		if (patch.sorting !== undefined) {
			sortState(patch.sorting);
			props.onSortingChange?.(patch.sorting);
		}
		if (patch.filters !== undefined) {
			filterState(patch.filters);
			props.onFiltersChange?.(patch.filters);
		}
		if (patch.page !== undefined) {
			page({ number: patch.page, of: read(props.rows) });
			if (patch.page !== before) props.onPageChange?.(patch.page);
		}
		props.onStateChange?.(next);
	}

	function goToPage(number: number): void {
		change({ page: number });
	}

	/** The rows the filter keeps, in the order sorted. */
	const sorted = memo((): readonly Row[] => {
		const sort = currentSort();
		const rows = filtered();
		if (sort === null || manualSorting) return rows;

		const column = props.columns.find((entry) => entry.key === sort.key);
		if (column === undefined) return rows;

		const direction = sort.direction === "asc" ? 1 : -1;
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

	/** The rows the filters keep, in the whole: the server's count, if given. */
	function totalRows(): number {
		return props.rowCount !== undefined
			? read(props.rowCount)
			: sorted().length;
	}

	function pageCount(): number {
		if (props.pageSize === undefined) return 1;
		const total = manualPagination ? totalRows() : sorted().length;
		return Math.max(1, Math.ceil(total / props.pageSize));
	}

	function visible(): readonly Row[] {
		const rows = sorted();
		if (props.pageSize === undefined || manualPagination) return rows;
		// Clamp: filtering down to fewer pages while on the last one would
		// otherwise show an empty table with no way back.
		const from = (currentPage() - 1) * props.pageSize;
		return rows.slice(from, from + props.pageSize);
	}

	/** Whether the body shows the empty row — read apart, so the list survives. */
	const isEmpty = memo(() => visible().length === 0);
	/** How much of the page is selected: what the header's checkbox shows. */
	const pageSelection = memo((): "all" | "some" | "none" => {
		if (props.selectable !== true) return "none";
		const keys = visible().map(props.rowKey);
		const chosen = keys.filter((key) => selected().includes(key)).length;
		if (chosen === 0) return "none";
		return chosen === keys.length ? "all" : "some";
	});

	/**
	 * Without a text to show at first, the box has no value binding: hydration
	 * would empty what the person typed before the script ran. The text is then
	 * written on the changes that follow.
	 */
	const boundQuery =
		props.filters !== undefined || (props.defaultFilters?.query ?? "") !== "";
	const rootBox = ref<HTMLElement>();
	/** The column whose menu takes the focus back once the header is rebuilt. */
	let refocus: string | undefined;

	/** Keep the box on the filters' text, leaving the caret of who types it. */
	function followQuery(): void {
		const input = rootBox()?.querySelector<HTMLInputElement>(
			":scope > [data-slot=data-table-toolbar] > input",
		);
		if (input === null || input === undefined) return;
		let last = untrack(() => filters().query);
		const stop = effect(() => {
			const query = filters().query;
			if (query === last) return;
			last = query;
			if (input.value !== query) input.value = query;
		});
		onCleanup(stop);
	}

	/**
	 * A pin moves the column, which rebuilds its header: the button the menu
	 * gives the focus back to is gone. Only a focus left nowhere is moved, not
	 * one the person has put elsewhere since.
	 */
	function focusPinMenu(): void {
		const key = refocus;
		if (key === undefined) return;
		const active = document.activeElement;
		// Once only: a column changed later must not take the focus back here.
		refocus = undefined;
		if (
			active !== null &&
			active !== document.body &&
			active.isConnected &&
			active.closest("[data-slot=dropdown-menu-content]") === null
		)
			return;
		const head = [
			...(tableElement()?.querySelectorAll<HTMLElement>(
				":scope > thead th[data-column]",
			) ?? []),
		].find((cell) => cell.dataset.column === key);
		const triggers = head?.querySelectorAll<HTMLElement>(
			"[data-slot=dropdown-menu-trigger]",
		);
		// The last one: a header of the app's may hold a menu of its own.
		triggers?.[triggers.length - 1]?.focus();
	}

	/** The box around the table: `Table` takes no ref of its own. */
	const frameBox = ref<HTMLElement>();
	/** The table, under the box: not one a cell of the app holds. */
	const tableElement = (): HTMLTableElement | null =>
		frameBox()?.querySelector<HTMLTableElement>(
			":scope > [data-slot=table-container] > table",
		) ?? null;
	let tableBody: HTMLElement | null = null;
	let scrollBox: HTMLElement | null = null;
	/** The rows in view, when virtual: the window over the sorted rows. */
	const list: VirtualList | undefined = virtual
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

	/**
	 * Hand each pinned column the width of those before it. The offsets are
	 * custom properties on the table, set by script: the cells read them by
	 * class, so a row built later sticks in the right place with no work.
	 */
	function layoutPins(): void {
		const table = tableElement();
		if (table === null) return;
		const widths = new Map<string, number>();
		for (const head of table.querySelectorAll<HTMLElement>(
			"thead th[data-column]",
		)) {
			const key = head.dataset.column;
			if (key !== undefined)
				widths.set(key, head.getBoundingClientRect().width);
		}
		const lefts: number[] = [];
		const rights: number[] = [];
		let before = selectionSticky() ? (widths.get(SELECT_COLUMN) ?? 0) : 0;
		const leftOrder = [...pinInfo()].filter(([, info]) => info.side === "left");
		for (const [key] of leftOrder) {
			lefts.push(before);
			before += widths.get(key) ?? 0;
		}
		const rightOrder = [...pinInfo()]
			.filter(([, info]) => info.side === "right")
			.reverse();
		let after = 0;
		for (const [key] of rightOrder) {
			rights.push(after);
			after += widths.get(key) ?? 0;
		}
		for (let index = 0; index < PIN_LEFT.length; index++) {
			const left = lefts[index];
			const right = rights[index];
			if (left === undefined) table.style.removeProperty(`--pin-l-${index}`);
			else table.style.setProperty(`--pin-l-${index}`, `${left}px`);
			if (right === undefined) table.style.removeProperty(`--pin-r-${index}`);
			else table.style.setProperty(`--pin-r-${index}`, `${right}px`);
		}
	}

	onMount(() => {
		if (hasFilterBox && !boundQuery) followQuery();
		const table = tableElement();
		if (list !== undefined) {
			tableBody = table?.querySelector(":scope > tbody") ?? null;
			scrollBox =
				table?.closest<HTMLElement>("[data-slot=table-container]") ?? null;
			list.attach();
		}
		if (table === null || !canPin) return;
		let frame = 0;
		// After the frame: the cells have been rebuilt by then.
		const schedule = (): void => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(layoutPins);
		};
		const stop = effect(() => {
			pinInfo();
			selectionSticky();
			shownColumns();
			schedule();
			// After the header is rebuilt and the menu has closed.
			queueMicrotask(focusPinMenu);
		});
		const observer =
			typeof ResizeObserver === "undefined"
				? undefined
				: new ResizeObserver(schedule);
		observer?.observe(table);
		onCleanup(() => {
			stop();
			observer?.disconnect();
			cancelAnimationFrame(frame);
		});
	});
	onUnmount(() => list?.destroy());

	function toggleSort(column: Column<Row>): void {
		if (column.sortable === false) return;
		const sort = currentSort();
		change({
			sorting: {
				key: column.key,
				direction:
					sort?.key === column.key && sort.direction === "asc" ? "desc" : "asc",
			},
		});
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
		const sort = currentSort();
		if (sort?.key !== column.key) return "none";
		return sort.direction === "asc" ? "ascending" : "descending";
	}

	function sortIcon(column: Column<Row>): Child {
		const sort = currentSort();
		if (sort?.key !== column.key) {
			return ChevronsUpDownIcon({ class: "opacity-50" });
		}
		return sort.direction === "asc" ? ChevronUpIcon() : ChevronDownIcon();
	}

	function setPin(key: string, side: "left" | "right" | null): void {
		const current = pinning();
		const next: DataTableColumnPinning = {
			left: current.left.filter((entry) => entry !== key),
			right: current.right.filter((entry) => entry !== key),
		};
		if (side === "left") next.left = [...next.left, key];
		if (side === "right") next.right = [...next.right, key];
		refocus = key;
		pinState(next);
		props.onColumnPinningChange?.(next);
	}

	/** A pinnable column's menu: pin it to a side, or unpin it. */
	function renderPinMenu(column: DataTableColumn<Row>): Child {
		const name = column.menuLabel ?? column.key;
		return DropdownMenu({
			children: () =>
				html`${DropdownMenuTrigger({
					class: buttonVariants({ variant: "ghost", size: "icon-xs" }),
					children: html`<span class="sr-only">${word("columnMenu")} ${name}</span>${MoreHorizontalIcon()}`,
				})}${DropdownMenuContent({
					align: "start",
					children: () => {
						const side = pinInfo().get(column.key)?.side;
						return DropdownMenuGroup({
							children: [
								DropdownMenuItem({
									disabled: side === "left",
									onSelect: () => setPin(column.key, "left"),
									children: html`${ArrowLeftIcon()}${word("pinLeft")}`,
								}),
								DropdownMenuItem({
									disabled: side === "right",
									onSelect: () => setPin(column.key, "right"),
									children: html`${ArrowRightIcon()}${word("pinRight")}`,
								}),
								DropdownMenuItem({
									disabled: side === undefined,
									onSelect: () => setPin(column.key, null),
									children: html`${XIcon()}${word("unpin")}`,
								}),
							],
						});
					},
				})}`,
		});
	}

	/**
	 * A sortable column's header: a ghost button, as shadcn's data table
	 * demo draws it, so the sort is reached with Tab and run with Enter or
	 * Space. A click on a bare `<th>` would leave keyboard users without it.
	 */
	function headerOf(column: DataTableColumn<Row>): Child {
		const label: Child =
			column.sortable === false
				? column.header
				: html`<button
			type="button"
			data-slot="data-table-sort"
			class="${buttonVariants({ variant: "ghost" })}"
			@click="${() => toggleSort(column)}"
		>${column.header}${() => sortIcon(column)}</button>`;
		if (column.pinnable !== true) return label;
		return html`<div class="flex items-center gap-1">${label}${renderPinMenu(column)}</div>`;
	}

	const columnCount = (): number =>
		shownColumns().length + (props.selectable === true ? 1 : 0);

	/**
	 * The selected rows the filter keeps, for the summary. A server's pages
	 * hold only some of them, so every chosen key counts.
	 */
	function selectedAmongFiltered(): number {
		if (manualPagination) return selected().length;
		const keys = new Set(selected());
		return filtered().filter((row) => keys.has(props.rowKey(row))).length;
	}

	/**
	 * One row of the header. With grouped columns the header has one row per
	 * level: a group cell spans the neighbouring columns that share it
	 * (`scope="colgroup"`), and a column's own cell sits on the row of its
	 * depth and spans down to the last one.
	 */
	function headerCells(level: number): Child[] {
		const columns = shownColumns();
		const cells: Child[] = [];
		if (level === 0 && props.selectable === true) {
			cells.push(
				TableHead({
					"data-column": SELECT_COLUMN,
					rowspan: levels() > 1 ? levels() : undefined,
					class: cn(
						"w-10",
						selectionSticky() ? "sticky left-0 z-[2] bg-background" : undefined,
					),
					children: Checkbox({
						label: props.selectAllLabel ?? "Select all rows on this page",
						checked: () => pageSelection() === "all",
						indeterminate: () => pageSelection() === "some",
						onCheckedChange: toggleAllVisible,
					}),
				}),
			);
		}
		let index = 0;
		while (index < columns.length) {
			const column = columns[index];
			if (column === undefined) break;
			const path = pathOf(column);
			if (path.length === level) {
				cells.push(
					TableHead({
						"data-column": column.key,
						rowspan: levels() - level > 1 ? levels() - level : undefined,
						class: cn(column.class, pinClass(pinInfo().get(column.key), true)),
						sort: () => ariaSortFor(column),
						children: headerOf(column),
					}),
				);
				index++;
			} else if (path.length > level) {
				const prefix = path.slice(0, level + 1);
				const side = pinInfo().get(column.key)?.side;
				let end = index + 1;
				while (end < columns.length) {
					const next = columns[end];
					const nextPath = next === undefined ? [] : pathOf(next);
					if (
						nextPath.length <= level ||
						// A cell is sticky whole or not at all: cut at the pinned edge.
						pinInfo().get(next?.key ?? "")?.side !== side ||
						prefix.some((name, depth) => nextPath[depth] !== name)
					)
						break;
					end++;
				}
				const spanned = columns
					.slice(index, end)
					.flatMap((entry) => pinInfo().get(entry.key) ?? []);
				// A left cell sticks where its first column does, a right one where
				// its last does; either has the border if it reaches the edge.
				const anchor = side === "right" ? spanned.at(-1) : spanned[0];
				cells.push(
					TableHead({
						scope: "colgroup",
						colspan: end - index,
						class: cn(
							"border-b text-center",
							anchor === undefined
								? undefined
								: pinClass(
										{ ...anchor, edge: spanned.some((info) => info.edge) },
										true,
									),
						),
						children: path[level],
					}),
				);
				index = end;
			} else {
				index++;
			}
		}
		return cells;
	}

	/** The faceted values and the rows each has, for one column. */
	const facetLists = new Map(
		facetColumns.map((column) => {
			const facet = column.facet === true ? undefined : column.facet;
			const derived = memo((): readonly string[] => {
				if (facet?.options !== undefined) return [];
				const values = new Set<string>();
				for (const row of read(props.rows))
					for (const value of facetValues(row, column)) values.add(value);
				return [...values].sort((a, b) => a.localeCompare(b));
			});
			const counted = memo((): ReadonlyMap<string, number> => {
				const counts = new Map<string, number>();
				const state = filters();
				for (const row of read(props.rows)) {
					if (!keeps(row, state, column.key)) continue;
					for (const value of new Set(facetValues(row, column)))
						counts.set(value, (counts.get(value) ?? 0) + 1);
				}
				return counts;
			});
			const options = memo(() => {
				const given =
					facet?.counts === undefined ? undefined : read(facet.counts);
				const chosen = filters().facets[column.key] ?? [];
				const base: DataTableFacetOption[] =
					facet?.options !== undefined
						? [...facet.options]
						: derived().map((value) => ({ value }));
				for (const value of chosen)
					if (!base.some((option) => option.value === value))
						base.push({ value });
				// Rows that are only a page of the whole say nothing of the counts.
				const known =
					given === undefined && (manualFiltering || manualPagination)
						? undefined
						: (value: string): number =>
								given === undefined
									? (counted().get(value) ?? 0)
									: (given[value] ?? 0);
				return base.map((option) => ({
					value: option.value,
					label: option.label ?? option.value,
					count: known?.(option.value),
				}));
			});
			return [column.key, options] as const;
		}),
	);

	function setFacet(key: string, values: readonly string[]): void {
		const state = filters();
		const facets = Object.fromEntries(
			Object.entries(state.facets).filter(([entry]) => entry !== key),
		);
		change({
			filters: {
				...state,
				facets: values.length === 0 ? facets : { ...facets, [key]: values },
			},
			page: 1,
		});
	}

	function filtersActive(): boolean {
		const state = filters();
		return (
			state.query !== "" ||
			Object.values(state.facets).some((values) => values.length > 0)
		);
	}

	/**
	 * A faceted filter, as shadcn's "tasks" example: a dashed button over a
	 * list of the column's values, each with its count, several chosen at once.
	 * A popover rather than a menu: a menu closes at each choice.
	 */
	function renderFacet(column: DataTableColumn<Row>): Child {
		const facet = column.facet === true ? undefined : column.facet;
		const title =
			facet?.title ??
			column.menuLabel ??
			(typeof column.header === "string" ? column.header : column.key);
		const options = facetLists.get(column.key);
		const chosen = (): readonly string[] => filters().facets[column.key] ?? [];
		const labelOf = (value: string): Child =>
			options?.().find((option) => option.value === value)?.label ?? value;
		const toggle = (value: string): void =>
			setFacet(
				column.key,
				chosen().includes(value)
					? chosen().filter((entry) => entry !== value)
					: [...chosen(), value],
			);
		return Popover({
			children: () =>
				html`${PopoverTrigger({
					class: cn(
						buttonVariants({ variant: "outline", size: "sm" }),
						"border-dashed",
					),
					children: html`${PlusIcon()}${title}${() =>
						chosen().length === 0
							? null
							: html`<span class="sr-only">: </span><span class="mx-1 h-4 w-px bg-border" aria-hidden="true"></span>${
									chosen().length > 2
										? Badge({
												variant: "secondary",
												children: word("selected")(chosen().length),
											})
										: chosen().map(
												(value, index) =>
													html`${index > 0 ? html`<span class="sr-only">, </span>` : null}${Badge(
														{
															variant: "secondary",
															children: labelOf(value),
														},
													)}`,
											)
								}`}`,
				})}${PopoverContent({
					align: "start",
					class: "w-56 p-1",
					children:
						() => html`<div role="group" aria-label="${title}" class="flex flex-col">
						${each(
							() => options?.() ?? [],
							(option) => option.value,
							(
								option,
							) => html`<label class="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent">
								${Checkbox({
									checked: () => chosen().includes(option().value),
									onCheckedChange: () => toggle(option().value),
								})}
								<span class="flex-1 truncate">${() => option().label}</span>
								${() =>
									option().count === undefined
										? null
										: html`<span class="sr-only">, </span>
											<span class="ml-auto text-xs text-muted-foreground tabular-nums">${() => option().count}</span>`}
							</label>`,
						)}
					</div>
					${() =>
						chosen().length === 0
							? null
							: html`<div class="border-t p-1">${Button({
									variant: "ghost",
									size: "sm",
									class: "w-full justify-center",
									onClick: () => setFacet(column.key, []),
									children: word("clearFilters"),
								})}</div>`}`,
				})}`,
		});
	}

	const toolbar =
		!hasFilterBox && hideable.length === 0 && facetColumns.length === 0
			? null
			: html`<div data-slot="data-table-toolbar" class="flex flex-wrap items-center gap-2">${
					hasFilterBox
						? Input({
								type: "search",
								placeholder: props.filterPlaceholder ?? "Filter…",
								label:
									props.filterLabel ?? props.filterPlaceholder ?? "Filter…",
								class: "max-w-sm",
								value: boundQuery ? () => filters().query : undefined,
								onInput: (value) =>
									change({
										filters: { ...filters(), query: value },
										page: 1,
									}),
							})
						: null
				}${facetColumns.map(renderFacet)}${
					facetColumns.length === 0 && !hasFilterBox
						? null
						: () =>
								filtersActive()
									? Button({
											variant: "ghost",
											size: "sm",
											onClick: () => change({ filters: emptyFilters, page: 1 }),
											children: html`${word("reset")}${XIcon()}`,
										})
									: null
				}${hideable.length === 0 ? null : renderColumnsMenu()}</div>`;

	return html`<div ref=${rootBox} data-slot="data-table" class="${cn("flex flex-col gap-4", props.class)}">
		${toolbar}
		<div ref=${frameBox} class="overflow-hidden rounded-lg border">${Table({
			class: "transition-opacity aria-busy:opacity-60",
			containerClass: virtual
				? cn("overflow-y-auto", props.scrollClass ?? "max-h-96")
				: undefined,
			"aria-busy": props.loading,
			"aria-rowcount": virtual
				? () => (isEmpty() ? undefined : totalRows() + levels())
				: undefined,
			children: [
				TableHeader({
					// Sticky inside the scroll box. Collapsed borders stay behind
					// when the cells move, so the line under it is a shadow.
					class: virtual
						? "sticky top-0 z-10 bg-background shadow-[inset_0_-1px_0_var(--border)]"
						: undefined,
					children: () =>
						Array.from({ length: levels() }, (_, level) =>
							TableRow({
								"aria-rowindex": virtual ? level + 1 : undefined,
								children: () => headerCells(level),
							}),
						),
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
				summary(
					selectedAmongFiltered(),
					props.rowCount !== undefined ? totalRows() : filtered().length,
				)}</div>
			${pager}
		</div>`;
	}

	/** Previous and Next, as shadcn's data table demo pages. */
	function renderSimplePager(): Child {
		const current = (): number => Math.min(pageNumber(), pageCount());
		const pagerWord = (key: keyof PaginationLabels): string =>
			props.paginationLabels?.[key] ?? paginationLabels[key];
		return html`<div data-slot="data-table-pager" class="space-x-2">${Button({
			variant: "outline",
			size: "sm",
			disabled: () => current() <= 1,
			onClick: () => goToPage(Math.max(current() - 1, 1)),
			children: pagerWord("previous"),
		})}${Button({
			variant: "outline",
			size: "sm",
			disabled: () => current() >= pageCount(),
			onClick: () => goToPage(Math.min(current() + 1, pageCount())),
			children: pagerWord("next"),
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
		const pagerWord = (key: keyof PaginationLabels): string =>
			props.paginationLabels?.[key] ?? paginationLabels[key];
		return Pagination({
			"aria-label": pagerWord("navigation"),
			children: () =>
				PaginationContent({
					children: [
						PaginationItem({
							children: PaginationPrevious({
								"aria-label": pagerWord("previousPage"),
								children: pagerWord("previous"),
								disabled: () => current() <= 1,
								onSelect: go(current() - 1),
							}),
						}),
						...pageWindow(current(), pageCount()).map((entry) =>
							PaginationItem({
								children:
									entry === null
										? PaginationEllipsis({ label: pagerWord("morePages") })
										: PaginationLink({
												children: String(entry),
												isActive: () => current() === entry,
												onSelect: go(entry),
											}),
							}),
						),
						PaginationItem({
							children: PaginationNext({
								"aria-label": pagerWord("nextPage"),
								children: pagerWord("next"),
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
		// A memo, so that checking one row re-runs no binding of the others.
		const checked = memo(() => selected().includes(key));
		return TableRow({
			"aria-rowindex":
				index === undefined ? undefined : () => index() + levels() + 1,
			"data-index": index,
			selected: checked,
			// Rebuilt when a column is hidden or shown, and only then.
			children: () => [
				props.selectable === true
					? TableCell({
							"data-column": SELECT_COLUMN,
							class: selectionSticky()
								? "sticky left-0 z-[1] bg-background in-data-[state=selected]:bg-muted"
								: undefined,
							children: Checkbox({
								label: () =>
									props.selectRowLabel?.(row()) ?? `Select row ${key}`,
								checked,
								onCheckedChange: () => toggleRow(key),
							}),
						})
					: null,
				...shownColumns().map((column) =>
					TableCell({
						"data-column": column.key,
						class: cn(column.class, pinClass(pinInfo().get(column.key), false)),
						children: () => cellOf(row(), column),
					}),
				),
			],
		});
	}
}

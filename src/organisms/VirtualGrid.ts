/**
 * VirtualGrid — a grid of cards or pictures of any length: a gallery, a
 * catalogue.
 *
 *   VirtualGrid<Photo>({
 *     items: photos,
 *     minItemWidth: 180,
 *     render: (photo) => html`<img src="${photo.url}" alt="${photo.alt}" />`,
 *   })
 *
 * No shadcn equivalent; it is nebula's own. The number of columns follows the
 * width: as many cells of at least `minItemWidth` as fit, worked out again
 * when the grid is resized. The rows are a virtual list
 * (`primitives/virtualList.ts`), measured once built, so a grid of 100,000
 * items builds the few rows in view. A resize keeps the item that was at the
 * top in view.
 *
 * The WAI-ARIA grid pattern: DOM focus stays on the grid, and
 * `aria-activedescendant` names the active cell. The arrows move it in both
 * axes (left and right swap in a right-to-left page), Home and End go to the
 * ends of the row, Ctrl+Home and Ctrl+End to the first and last items, Page
 * Up and Page Down a screen of rows. Enter or Space activates the cell.
 * `aria-rowcount`, `aria-colcount`, `aria-rowindex` and `aria-colindex` count
 * the cells that are not built. The active cell follows its item by `itemKey`
 * when the items change, or keeps its place within those left. While its row
 * is not built (scrolled away, or moved there by new items) the attribute is
 * left out rather than naming a missing element, and the view is not moved
 * for it: the next key scrolls it back in, Enter activates it as it is.
 *
 * Until its script runs, the server's first rows sit in the flow, each cell a
 * share of its row: no `style` attribute.
 *
 * Where orbit draws the app, its own lazy list builds the rows in view.
 */

import {
	component,
	each,
	effect,
	html,
	memo,
	onMount,
	onUnmount,
	type ReadSignal,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import { type Child, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { isRightToLeft } from "../primitives/direction.js";
import { platform } from "../primitives/platform.js";
import { type VirtualItem, virtualList } from "../primitives/virtualList.js";

export interface VirtualGridProps<T> {
	/** The items, in reading order. An accessor or a signal to follow a list that changes. */
	items: Reactive<readonly T[]>;
	/** A cell's content. */
	render: (item: T, index: number) => Slot;
	/**
	 * A stable key per item: a cell keeps its DOM while its item moves. Default:
	 * the index.
	 */
	itemKey?: (item: T, index: number) => string | number;
	/** The narrowest a cell may be, in pixels: it sets the number of columns. Default 200. */
	minItemWidth?: number;
	/** A row's height before it is measured, gap included, in pixels. Default 240. */
	rowHeight?: number;
	/**
	 * The columns assumed until the width is read: on the server, and on the
	 * client until the grid is mounted. Default 3.
	 */
	initialColumns?: number;
	/**
	 * The grid's height assumed before it is measured, in pixels: it sets the
	 * rows the server renders. Default 512.
	 */
	initialViewport?: number;
	/** Rows built beyond each edge of the view. Default 2. */
	overscan?: number;
	/** The accessible name of the grid. Default `"Grid"`. */
	label?: string;
	/** Enter, Space or a click on a cell. */
	onActivate?: (item: T, index: number) => void;
	/** Shown when there is no item. Default `"Nothing to show."`. */
	emptyMessage?: Child;
	/**
	 * On the root. Its height is the grid's: `h-[32rem]` by default. The gap
	 * between cells is `--grid-gap`, `--spacing(4)` by default:
	 * `[--grid-gap:--spacing(2)]` narrows it.
	 */
	class?: string;
}

/**
 * Generic, as `DataTable`: a function around a component, so `T` stays the
 * caller's own type.
 */
export function VirtualGrid<T>(props: VirtualGridProps<T>): TemplateResult {
	return component(() => body(props))();
}

function body<T>(props: VirtualGridProps<T>): TemplateResult {
	const gridId = uid("virtual-grid");
	const rowsId = `${gridId}-rows`;
	let scroller: HTMLElement | null = null;
	let rowsBox: HTMLElement | null = null;
	const mounted = signal(false);
	const minWidth = Math.max(1, props.minItemWidth ?? 200);

	const data = memo((): readonly T[] => read(props.items));
	const count = (): number => data().length;
	const columns = signal(Math.max(1, Math.trunc(props.initialColumns ?? 3)));
	const rowCount = (): number => Math.ceil(count() / columns());

	const rowKey = (row: number): string => `${columns()}:${row}`;
	const { layers } = platform();
	const list = virtualList({
		container: () => rowsBox,
		scrollElement: () => scroller,
		count: layers === null ? rowCount : () => 0,
		size: props.rowHeight ?? 240,
		measure: true,
		overscan: props.overscan ?? 2,
		initialViewport: props.initialViewport ?? 512,
		// A row is its cells for one number of columns: a new number, new rows.
		getKey: (row) => rowKey(row),
	});

	const cellId = (index: number): string => `${gridId}-cell-${index}`;
	const keyOf = (index: number): string | number => {
		const item = data()[index];
		return item === undefined || props.itemKey === undefined
			? index
			: props.itemKey(item, index);
	};

	// ── Columns ────────────────────────────────────────────────────────────

	const rows = memo((): readonly number[] =>
		layers === null
			? []
			: Array.from({ length: rowCount() }, (_, index) => index),
	);

	/** As many cells as `width` holds, as `readColumns` does. */
	function drawnColumns(width: number): void {
		// The gap is a style's to say: what is between two cells.
		const [one, two] = layers?.boxOfEach?.([cellId(0), cellId(1)]) ?? [];
		const between =
			one && two && one.y === two.y
				? Math.abs(two.x - one.x) - one.width
				: undefined;
		if (between !== undefined) drawnGap = between;
		const next = Math.max(
			1,
			Math.floor((width + drawnGap) / (minWidth + drawnGap)),
		);
		if (next === untrack(() => columns())) return;
		const top = drawnTopItem();
		columns(next);
		if (top === 0) return;
		// From below, the row asked for stops at the top.
		layers?.revealEnd?.(gridId);
		layers?.reveal(
			rowsId,
			untrack(() => rowKey(Math.floor(top / next))),
		);
	}
	let drawnGap = 16;

	/** The first item of the first row in view. */
	function drawnTopItem(): number {
		const at = layers?.scrollOf?.(gridId);
		if (!at || at.top <= 0) return 0;
		const all = untrack(() => rowCount());
		return Math.floor((at.top / at.content) * all) * untrack(() => columns());
	}

	/** The first item of the first row in view, or 0 at the very top. */
	function topItem(): number {
		if (scroller === null || rowsBox === null) return 0;
		const local =
			scroller.getBoundingClientRect().top +
			scroller.clientTop -
			rowsBox.getBoundingClientRect().top;
		if (local <= 0) return 0;
		const row = untrack(() => list.items()).find(
			(item) => item.start + item.size > local,
		);
		return row === undefined ? 0 : row.index * untrack(() => columns());
	}

	/** As many cells of `minItemWidth` as the width holds, gaps between. */
	function readColumns(): void {
		if (rowsBox === null) return;
		const width = rowsBox.clientWidth;
		// Not laid out (a hidden tab): keep what it had.
		if (width === 0) return;
		const row = rowsBox.querySelector("[data-slot=virtual-grid-row]");
		const gap =
			row === null ? 0 : Number.parseFloat(getComputedStyle(row).columnGap);
		const space = Number.isFinite(gap) ? gap : 0;
		const next = Math.max(1, Math.floor((width + space) / (minWidth + space)));
		if (next === untrack(() => columns())) return;
		const top = topItem();
		columns(next);
		if (top === 0) return;
		// Once the rows of the new count are built: the top item stays on top.
		requestAnimationFrame(() =>
			list.scrollToIndex(Math.floor(top / next), { align: "start" }),
		);
	}

	// ── The active cell ────────────────────────────────────────────────────

	/** The index the keyboard or a click chose; -1 before the first. */
	const active = signal(-1);
	/** With `itemKey`, the key of the item chosen: the cell follows its item. */
	let activeKey: string | number | undefined;

	function choose(index: number): void {
		const item = untrack(() => data())[index];
		activeKey =
			item === undefined || props.itemKey === undefined
				? undefined
				: props.itemKey(item, index);
		active(index);
	}

	/**
	 * The cell named, always one that exists: the chosen item where it is
	 * now, or, gone, the chosen place within the items left.
	 */
	const current = memo((): number => {
		const at = active();
		const items = data();
		if (at === -1 || items.length === 0) return -1;
		const keyFor = props.itemKey;
		if (keyFor !== undefined && activeKey !== undefined) {
			const there = items[at];
			if (there !== undefined && keyFor(there, at) === activeKey) return at;
			const moved = items.findIndex(
				(item, index) => keyFor(item, index) === activeKey,
			);
			if (moved !== -1) return moved;
		}
		return Math.min(at, items.length - 1);
	});

	/**
	 * The id for `aria-activedescendant`: the active cell's while its row is
	 * built, none otherwise. A scroll or a change of items can leave the cell
	 * out of the rows built, and the attribute must not name a missing
	 * element; the keyboard still starts from it, and its next move scrolls it
	 * back into view.
	 */
	const activeDescendant = memo((): string | undefined => {
		const at = current();
		if (at === -1) return undefined;
		const row = Math.floor(at / columns());
		// orbit leaves out by itself a cell that is not built.
		if (layers !== null) return cellId(at);
		return list.items().some((item) => item.index === row)
			? cellId(at)
			: undefined;
	});

	// An emptied grid forgets its cell: filled again, it starts as a new one.
	effect(() => {
		if (count() === 0) untrack(() => active(-1));
	});

	function setActive(index: number): void {
		const total = untrack(() => count());
		if (total === 0) return;
		const next = Math.min(Math.max(index, 0), total - 1);
		choose(next);
		if (layers !== null) {
			layers.reveal(
				rowsId,
				untrack(() => rowKey(Math.floor(next / columns()))),
			);
			return;
		}
		list.scrollToIndex(Math.floor(next / untrack(() => columns())), {
			align: "auto",
		});
	}

	/** The rows a screen holds, less one, so a row stays in sight. */
	function pageRows(): number {
		const rows = untrack(() => rowCount());
		const drawn = layers?.scrollOf?.(gridId);
		if (drawn)
			return Math.max(
				1,
				Math.floor(drawn.height / (drawn.content / Math.max(1, rows))) - 1,
			);
		const average = rows === 0 ? 1 : untrack(() => list.totalSize()) / rows;
		return Math.max(1, Math.floor(list.viewportSize() / average) - 1);
	}

	function activate(index: number): void {
		const item = untrack(() => data())[index];
		if (item !== undefined) props.onActivate?.(item, index);
	}

	function onKeyDown(event: KeyboardEvent): void {
		if (event.altKey) return;
		const total = untrack(() => count());
		if (total === 0) return;
		const cols = untrack(() => columns());
		const at = untrack(() => current());
		const index = at === -1 ? 0 : at;
		const row = Math.floor(index / cols);
		const column = index % cols;
		const lastRow = Math.ceil(total / cols) - 1;
		const ctrl = event.ctrlKey || event.metaKey;
		const rtl =
			layers === null
				? isRightToLeft(scroller)
				: platform().isRightToLeft(gridId);
		const forward = rtl ? "ArrowLeft" : "ArrowRight";
		const back = rtl ? "ArrowRight" : "ArrowLeft";
		// The first key on a grid with no active cell takes the first one.
		const first = at === -1;
		switch (event.key) {
			case forward:
				setActive(
					first || column === cols - 1 || index === total - 1
						? index
						: index + 1,
				);
				break;
			case back:
				setActive(first || column === 0 ? index : index - 1);
				break;
			case "ArrowDown":
				// The last row may be short: its last cell stands in.
				setActive(first || row === lastRow ? index : index + cols);
				break;
			case "ArrowUp":
				setActive(first || row === 0 ? index : index - cols);
				break;
			case "Home":
				setActive(ctrl ? 0 : row * cols);
				break;
			case "End":
				setActive(ctrl ? total - 1 : row * cols + cols - 1);
				break;
			case "PageDown":
				setActive(Math.min(row + pageRows(), lastRow) * cols + column);
				break;
			case "PageUp":
				setActive(Math.max(row - pageRows(), 0) * cols + column);
				break;
			case "Enter":
			case " ":
				if (first) setActive(0);
				else activate(index);
				break;
			default:
				return;
		}
		event.preventDefault();
	}

	function onFocus(): void {
		if (untrack(() => current()) === -1)
			setActive(layers === null ? topItem() : drawnTopItem());
	}

	let widthObserver: ResizeObserver | undefined;
	let unwatch: (() => void) | undefined;
	onMount(() => {
		if (layers !== null) {
			unwatch = layers.watchBox(rowsId, (box) => {
				if (box !== null && box.width > 0) drawnColumns(box.width);
			});
			return;
		}
		scroller = document.getElementById(gridId);
		rowsBox = document.getElementById(rowsId);
		mounted(true);
		readColumns();
		list.attach();
		if (rowsBox !== null && typeof ResizeObserver !== "undefined") {
			widthObserver = new ResizeObserver(() => readColumns());
			widthObserver.observe(rowsBox);
		}
	});
	onUnmount(() => {
		unwatch?.();
		widthObserver?.disconnect();
		list.destroy();
	});

	const empty = memo(() => count() === 0);

	return html`<div
		data-slot="virtual-grid"
		class="${cn("relative flex h-[32rem] min-h-0 flex-col overflow-hidden [--grid-gap:--spacing(4)]", props.class)}"
	>
		<div
			id="${gridId}"
			data-slot="virtual-grid-viewport"
			role="grid"
			tabindex="0"
			aria-label="${props.label ?? "Grid"}"
			aria-rowcount="${rowCount}"
			aria-colcount="${columns}"
			aria-activedescendant="${activeDescendant}"
			?hidden="${empty}"
			class="group/grid min-h-0 flex-1 overflow-auto p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
			@keydown="${onKeyDown}"
			@focus="${onFocus}"
		>
			<div
				id="${rowsId}"
				data-slot="virtual-grid-rows"
				role="presentation"
				class="relative"
				.style="${() => (mounted() ? `height:${list.totalSize()}px` : "")}"
			>${
				layers === null
					? each(list.items, (item) => item.key, renderRow)
					: each(rows, rowKey, renderDrawnRow, {
							lazy: { estimate: props.rowHeight ?? 240 },
						})
			}</div>
		</div>
		${() =>
			empty()
				? html`<div
						data-slot="virtual-grid-empty"
						class="flex flex-1 items-center justify-center p-6 text-center text-sm text-muted-foreground"
					>${props.emptyMessage ?? "Nothing to show."}</div>`
				: null}
	</div>`;

	function renderDrawnRow(row: ReadSignal<number>): TemplateResult {
		return renderRow(() => ({ index: row(), key: row(), start: 0, size: 0 }));
	}

	/** One row: its cells, and empty shares that keep a short last row's cells their width. */
	function renderRow(item: () => VirtualItem): TemplateResult {
		const cells = memo((): readonly number[] => {
			const cols = columns();
			const from = item().index * cols;
			const to = Math.min(from + cols, count());
			const out: number[] = [];
			for (let index = from; index < to; index++) out.push(index);
			return out;
		});
		const fillers = memo(() => Math.max(0, columns() - cells().length));
		return html`<div
			data-slot="virtual-grid-row"
			role="row"
			data-index="${() => item().index}"
			aria-rowindex="${() => item().index + 1}"
			class="${() =>
				cn(
					"flex gap-(--grid-gap) pb-(--grid-gap)",
					mounted() && "absolute inset-x-0 top-0",
				)}"
			.style="${() => (mounted() ? `transform:translateY(${item().start}px)` : "")}"
		>${each(cells, keyOf, renderCell)}${() =>
			Array.from(
				{ length: fillers() },
				() => html`<div aria-hidden="true" class="min-w-0 flex-1"></div>`,
			)}</div>`;
	}

	function renderCell(index: ReadSignal<number>): TemplateResult {
		const value = (): T | undefined => data()[index()];
		return html`<div
			data-slot="virtual-grid-cell"
			role="gridcell"
			tabindex="${layers === null ? undefined : "-1"}"
			id="${() => cellId(index())}"
			data-item="${index}"
			aria-colindex="${() => (index() % columns()) + 1}"
			data-active="${() => (current() === index() ? "true" : undefined)}"
			class="min-w-0 flex-1 rounded-lg group-focus-visible/grid:data-[active=true]:ring-2 group-focus-visible/grid:data-[active=true]:ring-ring"
			@click="${() => {
				const at = index();
				if (layers !== null) platform().focus(gridId);
				choose(at);
				activate(at);
			}}"
		>${() => {
			const found = value();
			return found === undefined ? null : slot(props.render(found, index()))();
		}}</div>`;
	}
}

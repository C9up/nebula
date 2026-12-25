/**
 * CommitGraph — a commit history drawn as a graph: one row per commit, the
 * lanes of its branches and merges on the left, its refs, then your columns.
 *
 * No shadcn equivalent; it is nebula's own, ported from Workstream's history
 * view. It knows nothing about git. The application gives it rows of its own
 * shape, says where each row's id and parents are (`commit`), and which refs
 * point at it (`refs`). Choosing a branch, searching, loading the next page and
 * showing a commit's detail stay with the application, which passes the result
 * in: `rows`, `filter`, a `footer`, `onSelect`.
 *
 * Shaped like `DataTable`: generic over `Row`, with the same `Column` type, so
 * one column definition serves both. The order is the history's own, so
 * `sortable` and `hideable` are not read.
 *
 * It is a virtual list (`primitives/virtualList.ts`): 50,000 commits build
 * about thirty rows. The graph is as wide as the rows *in view* need, not as
 * the widest point of the history, where a large repository can have dozens of
 * branches open at once. While a filter is active the graph is hidden: lines
 * between rows that are no longer neighbours would join commits that are not
 * parent and child.
 *
 * A `listbox`: DOM focus stays on the list, and `aria-activedescendant` names
 * the active row, which the arrows, Home, End, Page Up and Page Down move and
 * Enter selects. The rows carry `aria-setsize` and `aria-posinset`, so a reader
 * announces "12 of 50,000" although thirty exist, and a merge says so in
 * words: the hollow dot that marks it is not read.
 */

import {
	component,
	each,
	html,
	memo,
	onMount,
	onUnmount,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import { type CommitRef, RefBadge } from "../atoms/RefBadge.js";
import type { Child } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { type Column, cellOf } from "../lib/column.js";
import {
	type CommitNode,
	type CommitRow,
	laneCount,
	layoutCommits,
} from "../lib/commitLayout.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { CommitGraphCell } from "../molecules/CommitGraphCell.js";
import { platform } from "../primitives/platform.js";
import {
	type VirtualItem,
	virtualActive,
	virtualList,
} from "../primitives/virtualList.js";

export interface CommitGraphProps<Row> {
	/**
	 * The commits, newest first, each before its parents, as `git log` lists
	 * them. An accessor must return the same array until the data changes: a
	 * new array lays the whole history out again.
	 */
	rows: Reactive<readonly Row[]>;
	/** A row's commit id and parents, first parent first. */
	commit: (row: Row) => CommitNode;
	/** The refs that point at a row: branches, remote branches, tags. */
	refs?: (row: Row) => readonly CommitRef[];
	/**
	 * The cells after the graph and the refs. The first column takes the width
	 * left; give the others a width in `class` (`"w-32"`).
	 */
	columns: readonly Column<Row>[];
	/** The id of the selected commit. */
	selected?: Reactive<string | undefined>;
	/** A row was clicked, or Enter was pressed on the active row. */
	onSelect?: (row: Row) => void;
	/**
	 * Keep only the rows `filterMatch` accepts for this text, trimmed and in
	 * lower case. The graph is hidden while it is not empty.
	 */
	filter?: Reactive<string>;
	filterMatch?: (row: Row, query: string) => boolean;
	/** Under the list: a count, a "load more" button. */
	footer?: Child;
	/** Height of a row, in pixels. Default `28`. */
	rowHeight?: number;
	/** Width of a lane, in pixels. Default `12`. */
	laneWidth?: number;
	/**
	 * The height of the list assumed before it is measured, in pixels: it sets
	 * the rows the server renders. Default `360`.
	 */
	initialViewport?: number;
	/** The list's accessible name. Default `"Commits"`. */
	label?: string;
	/** What a reader hears on a commit with several parents. Default `"merge"`. */
	mergeLabel?: string;
	/** What a reader hears after the name of the head ref. Default `"current"`. */
	headLabel?: string;
	/** Shown when there is no row, or none matches the filter. */
	emptyMessage?: Child;
	/** On the root. Its height is the list's: `h-96` by default. */
	class?: string;
}

/** A row with what the graph needs of it, computed once per layout. */
interface Entry<Row> {
	readonly row: Row;
	readonly node: CommitNode;
	readonly layout: CommitRow;
}

export function CommitGraph<Row>(props: CommitGraphProps<Row>): TemplateResult {
	// A component around the body: the list attaches on mount and detaches on
	// unmount, and those hooks only run inside one. `component` needs a
	// concrete prop type, which a generic `Row` is not, so the props are
	// closed over rather than passed.
	return component(() => body(props))();
}

function body<Row>(props: CommitGraphProps<Row>): TemplateResult {
	const rowHeight = props.rowHeight ?? 28;
	const laneWidth = props.laneWidth ?? 12;
	const listId = uid("commit-graph");
	const optionId = (index: number): string => `${listId}-${index}`;
	let listbox: HTMLElement | null = null;
	/**
	 * False on the server and through hydration. Until then the rows sit in
	 * the flow, one under the other: the server's window starts at the first
	 * row, so that is where each belongs, and the page reads before its script
	 * runs. Once mounted they are placed absolutely, at their offset.
	 */
	const mounted = signal(false);

	/** The whole history, laid out: the lanes do not depend on the filter. */
	const entries = memo((): readonly Entry<Row>[] => {
		const rows = read(props.rows);
		const nodes = rows.map(props.commit);
		const layout = layoutCommits(nodes);
		return rows.map((row, index) => ({
			row,
			// Both arrays have one element per row.
			node: nodes[index] ?? { id: "", parents: [] },
			layout: layout[index] ?? { lane: 0, before: [], after: [] },
		}));
	});

	const query = memo(() => (read(props.filter) ?? "").trim().toLowerCase());
	const filtering = memo(
		() => query() !== "" && props.filterMatch !== undefined,
	);
	const shown = memo((): readonly Entry<Row>[] => {
		const all = entries();
		if (!filtering()) return all;
		const needle = query();
		return all.filter(
			(entry) => props.filterMatch?.(entry.row, needle) === true,
		);
	});
	const count = (): number => shown().length;

	const list = virtualList({
		container: () => listbox,
		count,
		size: rowHeight,
		overscan: 10,
		initialViewport: props.initialViewport ?? 360,
		getKey: (index) => shown()[index]?.node.id ?? index,
	});

	function select(index: number): void {
		const entry = shown()[index];
		if (entry !== undefined) props.onSelect?.(entry.row);
	}

	const selectedId = (): string | undefined => read(props.selected);
	// Without a DOM, orbit's lazy `each` builds the rows as they show.
	const { layers } = platform();
	const rowsId = `${listId}-rows`;
	/** How far the list is scrolled, and what shows of it. */
	const view = signal(
		{ top: 0, height: props.initialViewport ?? 360 },
		{ equals: (a, b) => a.top === b.top && a.height === b.height },
	);
	/** The rows in view, from the first to before the last. */
	const inView = (): readonly Entry<Row>[] => {
		if (layers === null)
			return list.items().flatMap((item) => shown()[item.index] ?? []);
		const { top, height } = view();
		return shown().slice(
			Math.floor(top / rowHeight),
			Math.ceil((top + height) / rowHeight),
		);
	};

	const keys = virtualActive({
		list:
			layers === null
				? list
				: {
						...list,
						viewportSize: () => untrack(() => view()).height,
						scrollToIndex: (index) => {
							const entry = untrack(shown)[index];
							if (entry !== undefined) layers.reveal(rowsId, entry.node.id);
						},
					},
		container: () => listbox,
		count,
		id: optionId,
		initial: shown().findIndex((entry) => entry.node.id === selectedId()),
		onSelect: select,
	});

	/** Lanes wide enough for the rows in view; 0 hides the graph. */
	const lanes = memo((): number => {
		if (filtering()) return 0;
		return inView().reduce(
			(widest, entry) => Math.max(widest, laneCount(entry.layout)),
			1,
		);
	});
	/** The graph column's width, in pixels: `CommitGraphCell`'s own. */
	const graphWidth = (): number =>
		lanes() === 0 ? 0 : lanes() * laneWidth + 4;

	onMount(() => {
		if (layers !== null) {
			const stops = [
				layers.watchBox(listId, (box) => {
					if (box === null || box.height === 0) return;
					view({ ...untrack(() => view()), height: box.height });
				}),
				layers.watchScroll?.(listId, ({ top, height }) => {
					view({ top, height });
				}),
			];
			return () => {
				for (const stop of stops) stop?.();
			};
		}
		listbox = document.getElementById(listId);
		mounted(true);
		list.attach();
	});
	onUnmount(() => {
		keys.destroy();
		list.destroy();
	});

	const withHeader = props.columns.some(
		(column) =>
			column.header !== null &&
			column.header !== undefined &&
			column.header !== "",
	);
	const empty = memo(() => count() === 0);

	return html`<div
		data-slot="commit-graph"
		class="${cn("flex h-96 min-h-0 flex-col overflow-hidden rounded-lg border", props.class)}"
	>
		${withHeader ? renderHeader() : null}
		<div
			id="${listId}"
			data-slot="commit-graph-list"
			role="listbox"
			tabindex="0"
			aria-label="${props.label ?? "Commits"}"
			aria-activedescendant="${() =>
				layers === null
					? keys.activeDescendant()
					: keys.active() === -1
						? undefined
						: optionId(keys.active())}"
			@keydown="${layers === null ? undefined : keys.handleKey}"
			?hidden="${empty}"
			class="group/commit-graph relative min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
		>
			<div
				id="${rowsId}"
				class="relative"
				.style="${() => (layers === null ? `height:${list.totalSize()}px` : "")}"
			>${
				layers === null
					? each(list.items, (item) => item.key, renderRow)
					: each(
							shown,
							(entry) => entry.node.id,
							(_, index) => renderRow(() => ({ index: index(), start: 0 })),
							{ lazy: { estimate: rowHeight } },
						)
			}</div>
		</div>
		${() =>
			empty()
				? html`<div
						data-slot="commit-graph-empty"
						class="flex flex-1 items-center justify-center p-6 text-center text-sm text-muted-foreground"
					>${props.emptyMessage ?? "No commits."}</div>`
				: null}
		${
			props.footer === undefined
				? null
				: html`<div
						data-slot="commit-graph-footer"
						class="flex items-center gap-2 border-t px-3 py-1.5 text-xs text-muted-foreground"
					>${props.footer}</div>`
		}
	</div>`;

	/** A column's classes: the first takes the width left. */
	function columnClass(column: Column<Row>, index: number): string {
		return cn(
			"min-w-0 truncate",
			index === 0 ? "flex-1" : "shrink-0",
			column.class,
		);
	}

	/**
	 * The column titles, over the list. Hidden from readers: a listbox has no
	 * column headers, and each row is read as one line.
	 */
	function renderHeader(): TemplateResult {
		return html`<div
			data-slot="commit-graph-header"
			aria-hidden="true"
			class="flex h-8 shrink-0 items-center gap-2 border-b px-3 text-xs font-medium text-muted-foreground"
		>
			${() =>
				graphWidth() === 0
					? null
					: html`<span class="shrink-0" .style="${() => `width:${graphWidth()}px`}"></span>`}
			${props.columns.map(
				(column, index) =>
					html`<span class="${columnClass(column, index)}">${column.header}</span> `,
			)}
		</div>`;
	}

	/**
	 * One row, built once per commit id. Its index moves when rows are loaded
	 * above it or filtered out, and the bindings follow it.
	 */
	function renderRow(
		item: () => Pick<VirtualItem, "index" | "start">,
	): TemplateResult {
		const entry = (): Entry<Row> | undefined => shown()[item().index];
		const id = (): string | undefined => entry()?.node.id;
		const isSelected = (): boolean => {
			const current = id();
			return current !== undefined && current === selectedId();
		};
		const parents = (): readonly string[] => entry()?.node.parents ?? [];
		return html`<div
			role="option"
			id="${() => optionId(item().index)}"
			data-index="${() => item().index}"
			data-active="${() => (keys.active() === item().index ? "true" : undefined)}"
			aria-setsize="${count}"
			aria-posinset="${() => item().index + 1}"
			aria-selected="${() => String(isSelected())}"
			class="${() =>
				cn(
					"flex cursor-default items-center gap-2 px-3 text-sm whitespace-nowrap select-none hover:bg-accent/50 aria-selected:bg-accent aria-selected:text-accent-foreground data-[active=true]:bg-muted group-focus-visible/commit-graph:data-[active=true]:ring-2 group-focus-visible/commit-graph:data-[active=true]:ring-ring group-focus-visible/commit-graph:data-[active=true]:ring-inset",
					mounted() && "absolute inset-x-0 top-0",
				)}"
			.style="${() =>
				mounted()
					? `height:${rowHeight}px;transform:translateY(${item().start}px)`
					: `height:${rowHeight}px`}"
			@click="${() => {
				// A row that is pressed would take the focus, and leave with it.
				if (layers !== null) platform().focus(listId);
				keys.setActive(item().index);
				select(item().index);
			}}"
		>
			${() =>
				graphWidth() === 0
					? null
					: CommitGraphCell({
							row: () => entry()?.layout ?? { lane: 0, before: [], after: [] },
							parents,
							lanes,
							rowHeight,
							laneWidth,
						})}
			${() =>
				parents().length > 1
					? html`<span class="sr-only">${props.mergeLabel ?? "merge"}, </span>`
					: null}
			${() => {
				const current = entry();
				if (current === undefined || props.refs === undefined) return null;
				return props.refs(current.row).map(
					(ref) =>
						html`${RefBadge({
							name: ref.name,
							kind: ref.kind,
							head: ref.head === true,
							headLabel: props.headLabel,
						})} `,
				);
			}}
			${props.columns.map(
				(column, index) =>
					html`<span class="${columnClass(column, index)}">${() => {
						const current = entry();
						return current === undefined ? null : cellOf(current.row, column);
					}}</span> `,
			)}
		</div>`;
	}
}

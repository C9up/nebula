/**
 * Tree — a tree of data, of any size: folders, categories, an org chart.
 *
 *   Tree<Folder>({
 *     items: roots,
 *     itemId: (folder) => folder.id,
 *     childrenOf: (folder) => folder.children,
 *     textValue: (folder) => folder.name,
 *   })
 *
 * No shadcn equivalent; it is nebula's own. `FileTree` (AI Elements) is a tree
 * of parts the page writes out; this one takes data, and builds only the rows
 * in view: the open branches are flattened into one list, and that list is a
 * virtual list (`primitives/virtualList.ts`). A tree of 100,000 open nodes
 * builds about forty rows.
 *
 * Children come from `childrenOf`, an array or a promise of one: a branch that
 * loads its children when it opens says so with `aria-busy` while they come,
 * and a load that fails says so in words, and is tried again when the branch
 * opens again. `isBranch` tells a branch from a leaf without calling
 * `childrenOf`, so nothing loads before it is opened.
 *
 * The WAI-ARIA tree pattern, flat: the rows are siblings in the DOM, so each
 * carries its `aria-level`, `aria-setsize` and `aria-posinset`, which the
 * pattern asks for exactly when the DOM does not nest. DOM focus stays on the
 * tree, and `aria-activedescendant` names the active row while it is built
 * (scrolled away, the attribute is left out rather than naming a missing
 * element; the next key scrolls the row back in). The arrows move it;
 * Right opens a branch or enters it, Left closes it or goes up to its parent
 * (the other way round in a right-to-left page); Home and End jump; `*` opens
 * every sibling of the active row; a letter moves to the next row whose text
 * starts with it. Enter acts on the row, Space selects it.
 *
 * Until its script runs, the server's rows sit in the flow, one under the
 * other, indented by their level: the page reads as an outline.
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
	untrack,
} from "@c9up/aurora";
import { type Child, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import {
	ChevronRightIcon,
	CircleAlertIcon,
	LoaderCircleIcon,
} from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import { isRightToLeft } from "../primitives/direction.js";
import { platform } from "../primitives/platform.js";
import { type VirtualItem, virtualList } from "../primitives/virtualList.js";

/** What `childrenOf` returns: the children, a promise of them, or none. */
export type TreeChildren<T> =
	readonly T[] | PromiseLike<readonly T[]> | null | undefined;

/** Where a branch's children stand. */
export type TreeLoadStatus = "idle" | "loading" | "error" | "loaded";

/** One row of the flattened tree. */
export interface TreeNode<T> {
	readonly item: T;
	readonly id: string;
	/** From 1, for `aria-level`. */
	readonly level: number;
	/** From 1, among its siblings. */
	readonly posinset: number;
	readonly setsize: number;
	/** The flat index of its parent; `-1` for a root. */
	readonly parent: number;
	readonly branch: boolean;
	readonly expanded: boolean;
	readonly status: TreeLoadStatus;
}

export interface FlattenTreeOptions<T> {
	itemId: (item: T) => string;
	/** The children shown under an open branch: `undefined` while none are. */
	childrenOf: (item: T) => readonly T[] | undefined;
	/** Whether a node is a branch, open or not. */
	isBranch: (item: T) => boolean;
	expanded: ReadonlySet<string>;
	statusOf?: (id: string) => TreeLoadStatus;
}

/**
 * The rows a reader can reach, in order: the roots, and under every open
 * branch its children, depth first. Linear in the rows it returns.
 */
export function flattenTree<T>(
	roots: readonly T[],
	options: FlattenTreeOptions<T>,
): TreeNode<T>[] {
	const out: TreeNode<T>[] = [];
	// Depth first without recursion: a deep tree does not exhaust the stack.
	interface Frame {
		readonly siblings: readonly T[];
		at: number;
		readonly level: number;
		readonly parent: number;
	}
	const stack: Frame[] = [{ siblings: roots, at: 0, level: 1, parent: -1 }];
	while (stack.length > 0) {
		const frame = stack[stack.length - 1];
		if (frame === undefined) break;
		const item = frame.siblings[frame.at];
		if (item === undefined || frame.at >= frame.siblings.length) {
			stack.pop();
			continue;
		}
		frame.at++;
		const id = options.itemId(item);
		const branch = options.isBranch(item);
		const expanded = branch && options.expanded.has(id);
		// Asked before the status: asking may start the load that sets it.
		const children = expanded ? options.childrenOf(item) : undefined;
		const status = options.statusOf?.(id) ?? "idle";
		const index = out.length;
		out.push({
			item,
			id,
			level: frame.level,
			posinset: frame.at,
			setsize: frame.siblings.length,
			parent: frame.parent,
			branch,
			expanded,
			status,
		});
		if (children !== undefined && children.length > 0) {
			stack.push({
				siblings: children,
				at: 0,
				level: frame.level + 1,
				parent: index,
			});
		}
	}
	return out;
}

/** The labels a screen reader hears, to translate. */
export interface TreeLabels {
	/** After a branch's name while its children load. Default `"loading"`. */
	loading?: string;
	/** After a branch's name when its children failed to load. */
	error?: string;
	/** Announced when a load fails: receives the branch's text. */
	loadFailed?: (text: string) => string;
}

export interface TreeProps<T> {
	/** The roots. An accessor must return the same array until they change. */
	items: Reactive<readonly T[]>;
	/** A stable, unique id per node: the expanded and selected sets hold it. */
	itemId: (item: T) => string;
	/**
	 * A node's children: an array, a promise of one, or `null` for a leaf.
	 * Called when a branch opens, and for every node built unless `isBranch`
	 * is given. A promise is called for once per node; its result is kept.
	 */
	childrenOf?: (item: T) => TreeChildren<T>;
	/**
	 * Whether a node is a branch, without loading its children: give it when
	 * `childrenOf` returns promises, or they load as soon as the node is built.
	 */
	isBranch?: (item: T) => boolean;
	/** A node's text: for type-ahead, and the row when there is no `render`. */
	textValue?: (item: T) => string;
	/** A row's content after the chevron. Default: the node's `textValue`. */
	render?: (item: () => T, node: () => TreeNode<T>) => Child;
	/** The open branches' ids. Controlled. */
	expanded?: Reactive<ReadonlySet<string> | undefined>;
	defaultExpanded?: ReadonlySet<string>;
	onExpandedChange?: (expanded: ReadonlySet<string>) => void;
	/** `"single"` by default; `"none"` turns selection off. */
	selectionMode?: "none" | "single" | "multiple";
	/** The selected nodes' ids. Controlled. */
	selected?: Reactive<ReadonlySet<string> | undefined>;
	defaultSelected?: ReadonlySet<string>;
	onSelectedChange?: (selected: ReadonlySet<string>) => void;
	/** A row was clicked, or Enter was pressed on the active row. */
	onAction?: (item: T) => void;
	/** Height of a row, in pixels. Default `32`. */
	rowHeight?: number;
	/**
	 * The height of the tree assumed before it is measured, in pixels: it sets
	 * the rows the server renders. Default `320`.
	 */
	initialViewport?: number;
	/** The tree's accessible name. Default `"Tree"`. */
	label?: string;
	labels?: TreeLabels;
	/** Shown when there is no root. */
	emptyMessage?: Child;
	/** On the root. Its height is the tree's: `h-80` by default. */
	class?: string;
}

interface Load<T> {
	status: "loading" | "error" | "loaded";
	children: readonly T[];
}

function isThenable<T>(
	value: readonly T[] | PromiseLike<readonly T[]>,
): value is PromiseLike<readonly T[]> {
	return "then" in value && typeof value.then === "function";
}

/** Above the first row and below the last, in pixels (`py-1`). */
const PADDING = 4;

/** How long typed letters keep adding up, in milliseconds. */
const TYPEAHEAD_RESET = 1000;

export function Tree<T>(props: TreeProps<T>): TemplateResult {
	// A component around the body, for `onMount` and `onUnmount`; generic
	// props are closed over rather than passed, as in `CommitGraph`.
	return component(() => body(props))();
}

function body<T>(props: TreeProps<T>): TemplateResult {
	const rowHeight = props.rowHeight ?? 32;
	const mode = props.selectionMode ?? "single";
	const labels = props.labels ?? {};
	const treeId = uid("tree");
	const rowId = (index: number): string => `${treeId}-${index}`;
	let tree: HTMLElement | null = null;
	const { layers } = platform();
	/** False on the server and through hydration: the rows sit in the flow. */
	const mounted = signal(false);
	const announcement = signal("");

	const expanded = controllable<ReadonlySet<string>>({
		value: props.expanded,
		initial: props.defaultExpanded ?? new Set(),
		onChange: props.onExpandedChange,
	});
	const selected = controllable<ReadonlySet<string>>({
		value: props.selected,
		initial: props.defaultSelected ?? new Set(),
		onChange: props.onSelectedChange,
	});

	const textOf = (item: T): string =>
		props.textValue?.(item) ??
		(typeof item === "string" ? item : props.itemId(item));

	// ── Children ───────────────────────────────────────────────────────────

	/** Loads by node id: promises are asked for once, their result kept. */
	const loads = new Map<string, Load<T>>();
	/** Bumped when a load settles, so the flat list is built again. */
	const loadVersion = signal(0);
	let loadsSettled = 0;
	const bump = (): void => {
		loadsSettled++;
		loadVersion(loadsSettled);
	};

	function startLoad(item: T, id: string, pending: PromiseLike<readonly T[]>) {
		loads.set(id, { status: "loading", children: [] });
		pending.then(
			(children) => {
				loads.set(id, { status: "loaded", children });
				bump();
			},
			() => {
				loads.set(id, { status: "error", children: [] });
				bump();
				const text = textOf(item);
				announcement(
					labels.loadFailed?.(text) ?? `Could not load the content of ${text}.`,
				);
			},
		);
	}

	/** The children to show now; starts a load the first time it meets one. */
	function childrenNow(item: T): readonly T[] | undefined {
		const id = props.itemId(item);
		const load = loads.get(id);
		if (load !== undefined) return load.children;
		const result = props.childrenOf?.(item);
		if (result === null || result === undefined) return undefined;
		if (!isThenable(result)) return result;
		startLoad(item, id, result);
		return undefined;
	}

	function branchNow(item: T): boolean {
		if (props.isBranch !== undefined) return props.isBranch(item);
		const load = loads.get(props.itemId(item));
		if (load !== undefined)
			return load.status !== "loaded" || load.children.length > 0;
		const children = childrenNow(item);
		if (children !== undefined) return children.length > 0;
		// A promise: a branch until it says otherwise.
		return loads.has(props.itemId(item));
	}

	const nodes = memo((): readonly TreeNode<T>[] => {
		loadVersion();
		return flattenTree(read(props.items), {
			itemId: props.itemId,
			childrenOf: childrenNow,
			isBranch: branchNow,
			expanded: expanded.current(),
			statusOf: (id) => loads.get(id)?.status ?? "idle",
		});
	});
	const indexById = memo(() => {
		const map = new Map<string, number>();
		nodes().forEach((node, index) => {
			map.set(node.id, index);
		});
		return map;
	});
	const count = (): number => nodes().length;

	// ── The list and the active row ────────────────────────────────────────

	const list = virtualList({
		container: () => tree,
		count,
		size: rowHeight,
		overscan: 8,
		// The list's own padding, in its offsets: a row scrolled to is whole.
		paddingStart: PADDING,
		paddingEnd: PADDING,
		initialViewport: props.initialViewport ?? 320,
		getKey: (index) => nodes()[index]?.id ?? index,
	});

	const activeId = signal<string | undefined>(undefined);
	const activeIndex = memo(() => {
		const id = activeId();
		return id === undefined ? -1 : (indexById().get(id) ?? -1);
	});

	/**
	 * The id for `aria-activedescendant`: the active row's while it is built,
	 * none otherwise. A scroll can leave the row out of the rows built, and the
	 * attribute must not name a missing element; the keyboard still starts
	 * from it, and its next move scrolls it back into view.
	 */
	const activeDescendant = memo((): string | undefined => {
		const at = activeIndex();
		if (at === -1) return undefined;
		return layers !== null || list.items().some((item) => item.index === at)
			? rowId(at)
			: undefined;
	});

	function setActive(index: number): void {
		const node = untrack(nodes)[index];
		if (node === undefined) return;
		activeId(node.id);
		if (layers === null) list.scrollToIndex(index, { align: "auto" });
		else layers.reveal(`${treeId}-rows`, node.id);
	}

	function toggle(node: TreeNode<T>, open = !node.expanded): void {
		if (!node.branch) return;
		const current = untrack(expanded.current);
		if (open === current.has(node.id)) {
			// Opening a branch whose load failed tries again.
			if (open && loads.get(node.id)?.status === "error") retry(node.id);
			return;
		}
		if (open && loads.get(node.id)?.status === "error") loads.delete(node.id);
		const next = new Set(current);
		if (open) next.add(node.id);
		else {
			next.delete(node.id);
			// The active row, hidden under the branch closing, moves up to it.
			const at = untrack(activeIndex);
			const flat = untrack(nodes);
			let walk = at;
			while (walk !== -1 && flat[walk]?.id !== node.id)
				walk = flat[walk]?.parent ?? -1;
			if (walk !== -1 && at !== walk) activeId(node.id);
		}
		expanded.set(next);
	}

	function retry(id: string): void {
		loads.delete(id);
		bump();
	}

	function select(node: TreeNode<T>, additive: boolean): void {
		if (mode === "none") return;
		const current = untrack(selected.current);
		if (mode === "single") {
			if (current.size === 1 && current.has(node.id)) return;
			selected.set(new Set([node.id]));
			return;
		}
		const next = new Set(additive ? current : []);
		if (additive && next.has(node.id)) next.delete(node.id);
		else next.add(node.id);
		selected.set(next);
	}

	function act(index: number): void {
		const node = untrack(nodes)[index];
		if (node === undefined) return;
		if (mode === "single") select(node, false);
		if (mode === "none" && node.branch) toggle(node);
		props.onAction?.(node.item);
	}

	let buffer = "";
	let bufferTimer: ReturnType<typeof setTimeout> | undefined;

	function typeAhead(character: string): void {
		buffer += character.toLowerCase();
		if (bufferTimer !== undefined) clearTimeout(bufferTimer);
		bufferTimer = setTimeout(() => {
			buffer = "";
		}, TYPEAHEAD_RESET);
		const flat = untrack(nodes);
		const from = untrack(activeIndex);
		// One letter repeated steps through the rows starting with it.
		const repeated = [...buffer].every((letter) => letter === buffer[0]);
		const needle = repeated ? (buffer[0] ?? "") : buffer;
		const start = repeated || from === -1 ? from + 1 : from;
		for (let step = 0; step < flat.length; step++) {
			const index = (start + step) % flat.length;
			const node = flat[index];
			if (
				node !== undefined &&
				textOf(node.item).toLowerCase().startsWith(needle)
			) {
				setActive(index);
				return;
			}
		}
	}

	/** The index one viewport away. */
	function pageFrom(current: number, direction: 1 | -1): number {
		let tall = list.viewportSize();
		layers?.watchBox(treeId, (box) => {
			if (box !== null) tall = box.height;
		})();
		const rows = Math.max(1, Math.floor(tall / rowHeight) - 1);
		return Math.min(Math.max(current + direction * rows, 0), count() - 1);
	}

	function onKeyDown(event: KeyboardEvent): void {
		if (event.altKey || event.ctrlKey || event.metaKey) return;
		const flat = untrack(nodes);
		if (flat.length === 0) return;
		const at = untrack(activeIndex);
		const index = at === -1 ? 0 : at;
		const node = flat[index];
		if (node === undefined) return;
		const rtl = isRightToLeft(tree);
		const into = rtl ? "ArrowLeft" : "ArrowRight";
		const out = rtl ? "ArrowRight" : "ArrowLeft";
		switch (event.key) {
			case "ArrowDown":
				setActive(at === -1 ? 0 : Math.min(at + 1, flat.length - 1));
				break;
			case "ArrowUp":
				setActive(at === -1 ? flat.length - 1 : Math.max(at - 1, 0));
				break;
			case "Home":
				setActive(0);
				break;
			case "End":
				setActive(flat.length - 1);
				break;
			case "PageDown":
				setActive(pageFrom(index, 1));
				break;
			case "PageUp":
				setActive(pageFrom(index, -1));
				break;
			case into:
				if (at === -1) setActive(0);
				else if (!node.branch) return;
				else if (!node.expanded || node.status === "error") toggle(node, true);
				else if (flat[index + 1]?.parent === index) setActive(index + 1);
				break;
			case out:
				if (at === -1) setActive(0);
				else if (node.branch && node.expanded) toggle(node, false);
				else if (node.parent !== -1) setActive(node.parent);
				break;
			case "*": {
				// Every sibling of the active row, in one write.
				const next = new Set(untrack(expanded.current));
				for (const sibling of flat) {
					if (sibling.parent !== node.parent || !sibling.branch) continue;
					if (loads.get(sibling.id)?.status === "error")
						loads.delete(sibling.id);
					next.add(sibling.id);
				}
				expanded.set(next);
				break;
			}
			case "Enter":
				if (at === -1) setActive(0);
				else act(index);
				break;
			case " ":
				if (at === -1) setActive(0);
				else if (mode !== "none") select(node, mode === "multiple");
				else if (node.branch) toggle(node);
				break;
			default:
				if (event.key.length === 1 && event.key.trim() !== "") {
					typeAhead(event.key);
					break;
				}
				return;
		}
		event.preventDefault();
	}

	function onFocus(): void {
		if (untrack(activeIndex) !== -1) return;
		const flat = untrack(nodes);
		const chosen = untrack(selected.current);
		const first = flat.findIndex((node) => chosen.has(node.id));
		setActive(first === -1 ? 0 : first);
	}

	onMount(() => {
		if (layers !== null) return;
		tree = document.getElementById(treeId);
		mounted(true);
		list.attach();
	});
	onUnmount(() => {
		list.destroy();
		if (bufferTimer !== undefined) clearTimeout(bufferTimer);
	});

	const empty = memo(() => count() === 0);

	return html`<div
		data-slot="tree-root"
		class="${cn("relative flex h-80 min-h-0 flex-col overflow-hidden rounded-lg border", props.class)}"
	>
		<div
			id="${treeId}"
			data-slot="tree"
			role="tree"
			tabindex="0"
			aria-label="${props.label ?? "Tree"}"
			aria-multiselectable="${mode === "multiple" ? "true" : undefined}"
			aria-activedescendant="${activeDescendant}"
			?hidden="${empty}"
			class="group/tree relative min-h-0 flex-1 overflow-auto px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
			@keydown="${onKeyDown}"
			@focus="${onFocus}"
		>
			<div
				id="${layers === null ? undefined : `${treeId}-rows`}"
				class="${() => cn("relative", !mounted() && "py-1")}"
				.style="${() => (layers === null ? `height:${list.totalSize()}px` : "")}"
			>
				${
					layers === null
						? each(list.items, (item) => item.key, renderRow)
						: each(
								nodes,
								(node) => node.id,
								// The platform builds the rows in view.
								(node) => {
									const at = (): number =>
										indexById().get(node().id) ?? untrack(count);
									const item = memo(
										(): VirtualItem => ({
											index: at(),
											key: node().id,
											start: 0,
											size: rowHeight,
										}),
									);
									return renderRow(item);
								},
								{ lazy: { estimate: rowHeight } },
							)
				}
			</div>
		</div>
		${() =>
			empty()
				? html`<div
						data-slot="tree-empty"
						class="flex flex-1 items-center justify-center p-6 text-center text-sm text-muted-foreground"
					>${props.emptyMessage ?? "Nothing to show."}</div>`
				: null}
		<div data-slot="tree-announcer" role="status" class="sr-only">${announcement}</div>
	</div>`;

	/** One row, built once per node id; its index follows the node. */
	function renderRow(item: ReadSignal<VirtualItem>): TemplateResult {
		const node = (): TreeNode<T> | undefined => nodes()[item().index];
		// The last node the row showed: a row on its way out still reads one.
		const first = untrack(node);
		if (first === undefined) return html``;
		let last: TreeNode<T> = first;
		const current = (): TreeNode<T> => {
			const found = node();
			if (found !== undefined) last = found;
			return last;
		};
		const isSelected = (): boolean => {
			const found = node();
			return found !== undefined && selected.current().has(found.id);
		};
		const level = (): number => node()?.level ?? 1;
		const status = (): TreeLoadStatus => node()?.status ?? "idle";
		const textId = (): string => `${rowId(item().index)}-text`;
		return html`<div
			role="treeitem"
			id="${() => rowId(item().index)}"
			data-slot="tree-item"
			data-index="${() => item().index}"
			data-active="${() => (activeIndex() === item().index ? "true" : undefined)}"
			data-state="${() => {
				const found = node();
				if (found === undefined || !found.branch) return undefined;
				return found.expanded ? "open" : "closed";
			}}"
			aria-level="${level}"
			aria-setsize="${() => node()?.setsize}"
			aria-posinset="${() => node()?.posinset}"
			aria-expanded="${() => {
				const found = node();
				if (found === undefined || !found.branch) return undefined;
				return found.expanded ? "true" : "false";
			}}"
			aria-selected="${() => (mode === "none" ? undefined : String(isSelected()))}"
			aria-busy="${() => (status() === "loading" ? "true" : undefined)}"
			aria-labelledby="${textId}"
			class="${() =>
				cn(
					"group/tree-item flex cursor-default items-center gap-1 rounded-md px-2 text-sm whitespace-nowrap select-none hover:bg-accent/50 aria-selected:bg-accent aria-selected:text-accent-foreground data-[active=true]:bg-muted group-focus-visible/tree:data-[active=true]:ring-2 group-focus-visible/tree:data-[active=true]:ring-ring group-focus-visible/tree:data-[active=true]:ring-inset",
					mounted() && "absolute inset-x-0 top-0",
				)}"
			.style="${() =>
				mounted()
					? `height:${rowHeight}px;transform:translateY(${item().start}px)`
					: `height:${rowHeight}px`}"
			@click="${() => {
				const found = node();
				if (found === undefined) return;
				activeId(found.id);
				// The press gives the tree the focus in a browser.
				if (layers !== null) platform().focus(treeId);
				// A click in a multiple selection adds the row or takes it out.
				if (mode === "multiple") select(found, true);
				act(item().index);
			}}"
		>
			${() =>
				Array.from(
					{ length: level() - 1 },
					() => html`<span aria-hidden="true" class="w-4 shrink-0"></span>`,
				)}
			<span
				data-slot="tree-toggle"
				aria-hidden="true"
				class="flex size-4 shrink-0 items-center justify-center text-muted-foreground"
				@click="${(event: MouseEvent) => {
					const found = node();
					if (found === undefined || !found.branch) return;
					event.stopPropagation();
					activeId(found.id);
					toggle(found);
				}}"
			>${() => {
				const found = node();
				if (found === undefined || !found.branch) return null;
				if (found.status === "loading")
					return LoaderCircleIcon({
						class: "size-4 animate-spin motion-reduce:animate-none",
					});
				if (found.status === "error")
					return CircleAlertIcon({ class: "size-4 text-destructive" });
				return ChevronRightIcon({
					class:
						"size-4 transition-transform group-data-[state=open]/tree-item:rotate-90 rtl:group-data-[state=closed]/tree-item:rotate-180",
				});
			}}</span>
			<span id="${textId}" data-slot="tree-item-content" class="flex min-w-0 flex-1 items-center gap-2">${() => {
				if (node() === undefined) return null;
				if (props.render !== undefined)
					return slot(props.render(() => current().item, current))();
				return html`<span class="truncate">${textOf(current().item)}</span>`;
			}}${() => {
				const now = status();
				if (now === "loading")
					return html`<span class="sr-only">, ${labels.loading ?? "loading"}</span>`;
				if (now === "error")
					return html`<span class="sr-only">, ${labels.error ?? "could not load"}</span>`;
				return null;
			}}</span>
		</div>`;
	}
}

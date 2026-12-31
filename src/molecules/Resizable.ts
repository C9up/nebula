/**
 * Resizable: any number of panes, divided by draggable handles.
 *
 * It follows `react-resizable-panels` as shadcn wraps it (v4: `Group`, `Panel`,
 * `Separator`), under shadcn's names: `ResizablePanelGroup`, `ResizablePanel`,
 * `ResizableHandle`. N panels take N-1 handles; each panel has a
 * `defaultSize`, a `minSize` and a `maxSize`; dragging a handle grows the
 * panel before it at the expense of the ones after it, which give up room one
 * after the other as each reaches its minimum. A collapsible panel snaps to
 * its `collapsedSize` once pushed far enough past its minimum. Groups nest:
 * every group owns its own layout, so a handle never moves the parent's.
 *
 * The layout is one array of percentages summing to 100, one source of truth.
 * Each panel is `flex: <size> 1 0px`, so the sizes share what the handles
 * leave. A number is a percentage here (v4 reads it as pixels): `defaultSize`,
 * `minSize`, `maxSize` and `collapsedSize` take `30` or `"30%"`.
 *
 * Server rendering never carries a `style` attribute (a Content-Security-
 * Policy without `'unsafe-inline'` blocks it). The server writes the size as a
 * `grow-N` class, rounded to a whole percent, from `defaultLayout`; the client
 * then writes the exact value through the CSSOM, which wins over the class.
 *
 * Every handle is a window splitter: `role="separator"` with `aria-valuenow`,
 * `aria-valuemin`, `aria-valuemax` and `aria-controls` (the panel before it),
 * the arrows move it, Home and End take it to the bounds, Enter (or a
 * double-click) collapses or restores a collapsible neighbour.
 *
 * The handle captures the pointer while it drags, so a fast drag, a finger
 * included, outruns the few-pixel divider without dropping it; `touch-action`
 * is off on the handle so the browser does not scroll instead.
 *
 * The drag keeps its own pointer handlers and does not use aurora's `@pan`,
 * which waits for 10 px of travel before it starts: a divider follows from the
 * first pixel, so a small correction is possible, and shows as dragged from the
 * press. The drag does not use a `MotionValue` either: it changes the panes'
 * layout (`flex`), and a motion value only animates translate, scale, opacity
 * and visibility.
 *
 * The two-pane API of earlier releases still works: the group's `defaultSize`,
 * `minSize` and `maxSize` are the first pane's share (the second takes the
 * rest, within 10 to 90 percent unless told otherwise), and `onResize` reports
 * that share.
 */

import {
	component,
	createContext,
	html,
	inject,
	provide,
	type Ref,
	ref,
	signal,
	untrack,
} from "@c9up/aurora";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";

const KEYBOARD_STEP = 5;
const EPS = 1e-6;

/**
 * The size classes the server can write, one per whole percent. They are
 * literal so Tailwind finds them when it scans this file.
 */
const GROW = [
	"grow-0",
	"grow-1",
	"grow-2",
	"grow-3",
	"grow-4",
	"grow-5",
	"grow-6",
	"grow-7",
	"grow-8",
	"grow-9",
	"grow-10",
	"grow-11",
	"grow-12",
	"grow-13",
	"grow-14",
	"grow-15",
	"grow-16",
	"grow-17",
	"grow-18",
	"grow-19",
	"grow-20",
	"grow-21",
	"grow-22",
	"grow-23",
	"grow-24",
	"grow-25",
	"grow-26",
	"grow-27",
	"grow-28",
	"grow-29",
	"grow-30",
	"grow-31",
	"grow-32",
	"grow-33",
	"grow-34",
	"grow-35",
	"grow-36",
	"grow-37",
	"grow-38",
	"grow-39",
	"grow-40",
	"grow-41",
	"grow-42",
	"grow-43",
	"grow-44",
	"grow-45",
	"grow-46",
	"grow-47",
	"grow-48",
	"grow-49",
	"grow-50",
	"grow-51",
	"grow-52",
	"grow-53",
	"grow-54",
	"grow-55",
	"grow-56",
	"grow-57",
	"grow-58",
	"grow-59",
	"grow-60",
	"grow-61",
	"grow-62",
	"grow-63",
	"grow-64",
	"grow-65",
	"grow-66",
	"grow-67",
	"grow-68",
	"grow-69",
	"grow-70",
	"grow-71",
	"grow-72",
	"grow-73",
	"grow-74",
	"grow-75",
	"grow-76",
	"grow-77",
	"grow-78",
	"grow-79",
	"grow-80",
	"grow-81",
	"grow-82",
	"grow-83",
	"grow-84",
	"grow-85",
	"grow-86",
	"grow-87",
	"grow-88",
	"grow-89",
	"grow-90",
	"grow-91",
	"grow-92",
	"grow-93",
	"grow-94",
	"grow-95",
	"grow-96",
	"grow-97",
	"grow-98",
	"grow-99",
	"grow-100",
] as const;

type Size = number | `${number}%`;
/** How a transfer treats a collapsible panel: dragged, keyed, or never. */
type Mode = "drag" | "key" | "none";

export interface ResizablePanelSize {
	asPercentage: number;
	inPixels: number;
}

/** What `panelRef` hands back: react-resizable-panels' imperative panel API. */
export interface ResizablePanelHandle {
	collapse(): void;
	expand(): void;
	getSize(): ResizablePanelSize;
	isCollapsed(): boolean;
	/** Percent, as `30` or `"30%"`. Clamped to the panel's bounds. */
	resize(size: Size): void;
}

/** What `groupRef` hands back. */
export interface ResizableGroupHandle {
	/** Panel id (or its index when it has none) to percentage. */
	getLayout(): Record<string, number>;
	/** An array in panel order, or a record by panel id. */
	setLayout(layout: number[] | Record<string, number>): void;
}

export interface ResizableStorage {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

interface Entry {
	elementId: string;
	element: Ref<HTMLDivElement>;
	props: ResizablePanelProps;
	lastExpanded: number | undefined;
}

interface DragSession {
	move(deltaPx: number): void;
	end(): void;
}

interface ResizableApi {
	readonly rootId: string;
	readonly horizontal: boolean;
	disabled(): boolean;
	rtl(): boolean;
	layout(): number[];
	count(): number;
	panelId(index: number): string | undefined;
	range(index: number): { min: number; max: number };
	registerPanel(
		props: ResizablePanelProps,
		elementId: string,
		element: Ref<HTMLDivElement>,
	): {
		index: number;
		api: ResizablePanelHandle;
	};
	registerHandle(): number;
	startDrag(handle: number): DragSession | null;
	keyDown(handle: number, event: KeyboardEvent): void;
	activate(handle: number, force: boolean): void;
}

const ResizableContext = createContext<ResizableApi>("ResizablePanelGroup");

export interface ResizablePanelGroupProps {
	direction?: "horizontal" | "vertical";
	/** shadcn's name for `direction`, which it takes over when both are given. */
	orientation?: "horizontal" | "vertical";
	/**
	 * The first pane's share at first render, in percent, for a group of two.
	 * With more panes, give each its own `defaultSize`.
	 */
	defaultSize?: number;
	/** The first pane's smallest share. Default `10` in a group of two. */
	minSize?: number;
	/** The first pane's largest share. Default `90` in a group of two. */
	maxSize?: number;
	/** The first pane's share, on every change. */
	onResize?: (percent: number) => void;
	/**
	 * The layout to start from: an array in panel order, or a record by panel
	 * `id`. Read it from a cookie so the server renders the same split.
	 */
	defaultLayout?: number[] | Record<string, number>;
	/** Keeps the layout in `storage` under this key between visits. */
	autoSaveId?: string;
	/** Where `autoSaveId` saves. Default `localStorage`. */
	storage?: ResizableStorage;
	/** Each change, as an array in panel order. */
	onLayout?: (sizes: number[]) => void;
	/** Each change, as a record by panel id (react-resizable-panels v4). */
	onLayoutChange?: (layout: Record<string, number>) => void;
	/** Once a change is done: after a drag is released, a key, a call. */
	onLayoutChanged?: (
		layout: Record<string, number>,
		meta: { isUserInteraction: boolean },
	) => void;
	/** Receives the group's imperative handle once. */
	groupRef?: (handle: ResizableGroupHandle) => void;
	/** Freezes every handle. */
	disabled?: boolean;
	id?: string;
	class?: Reactive<string>;
	children?: Parts;
}

export const ResizablePanelGroup = component<ResizablePanelGroupProps>(
	(props) => {
		const horizontal = (props.orientation ?? props.direction) !== "vertical";
		const rootId = props.id ?? uid("resizable");
		const rootEl = ref<HTMLDivElement>();
		const entries: Entry[] = [];
		const layout = signal<number[]>([]);
		const count = signal(0);
		let handles = 0;
		let saved: number[] | undefined;
		let savedRead = false;

		const pct = (size: Size | number | undefined): number | undefined =>
			percentOf(size);

		function bounds(index: number): { min: number; max: number } {
			const panel = entries[index]?.props;
			const two = entries.length === 2;
			// The 10 to 90 default belongs to the two-pane API: a pane that sets
			// its own bounds or collapses is the N-pane API, which starts at 0.
			const legacy =
				two &&
				entries.every(
					({ props: p }) =>
						p.minSize === undefined &&
						p.maxSize === undefined &&
						p.collapsible !== true,
				);
			const groupMin = props.minSize ?? (legacy ? 10 : 0);
			const groupMax = props.maxSize ?? (legacy ? 90 : 100);
			let min = 0;
			let max = 100;
			if (index === 0) {
				min = groupMin;
				max = groupMax;
			} else if (index === 1 && two) {
				min = 100 - groupMax;
				max = 100 - groupMin;
			}
			return {
				min: pct(panel?.minSize) ?? min,
				max: pct(panel?.maxSize) ?? max,
			};
		}

		const collapsible = (index: number): boolean =>
			entries[index]?.props.collapsible === true;
		const collapsedSize = (index: number): number =>
			pct(entries[index]?.props.collapsedSize) ?? 0;
		const isCollapsed = (index: number, size: number): boolean =>
			collapsible(index) && size <= collapsedSize(index) + EPS;
		const floorOf = (index: number, size: number): number =>
			isCollapsed(index, size) ? collapsedSize(index) : bounds(index).min;
		const lowest = (index: number): number =>
			collapsible(index) ? collapsedSize(index) : bounds(index).min;
		const threshold = (index: number): number =>
			pct(entries[index]?.props.collapsedThreshold) ??
			(bounds(index).min - collapsedSize(index)) / 2;

		function snapValue(index: number, size: number): number {
			const { min, max } = bounds(index);
			if (collapsible(index) && size < min) {
				const collapsed = collapsedSize(index);
				return size <= collapsed + EPS || min - size >= (min - collapsed) / 2
					? collapsed
					: min;
			}
			return Math.min(Math.max(size, min), max);
		}

		/** Sizes clamped into their bounds and brought back to a sum of 100. */
		function balance(sizes: number[]): number[] {
			let out = sizes.map((size, index) => snapValue(index, size));
			for (let pass = 0; pass < 8; pass++) {
				const diff = 100 - out.reduce((sum, size) => sum + size, 0);
				if (Math.abs(diff) < EPS) break;
				const room = out.map((size, index) =>
					Math.max(
						0,
						diff > 0 ? bounds(index).max - size : size - floorOf(index, size),
					),
				);
				const total = room.reduce((sum, value) => sum + value, 0);
				if (total <= EPS) break;
				out = out.map(
					(size, index) =>
						size +
						Math.sign(diff) *
							Math.min(
								room[index] ?? 0,
								(Math.abs(diff) * (room[index] ?? 0)) / total,
							),
				);
			}
			return out;
		}

		function loadSaved(): number[] | undefined {
			if (savedRead) return saved;
			savedRead = true;
			if (props.autoSaveId === undefined) return undefined;
			try {
				const raw = (props.storage ?? browserStorage())?.getItem(
					storageKey(props.autoSaveId),
				);
				const parsed: unknown = raw ? JSON.parse(raw) : undefined;
				if (Array.isArray(parsed)) {
					const sizes = parsed.filter(
						(value): value is number => typeof value === "number",
					);
					if (sizes.length === parsed.length) saved = sizes;
				}
			} catch {
				saved = undefined;
			}
			return saved;
		}

		function fromLayout(
			source: number[] | Record<string, number> | undefined,
			index: number,
		): number | undefined {
			if (source === undefined) return undefined;
			if (Array.isArray(source)) return source[index];
			const id = entries[index]?.props.id;
			return (
				(id === undefined ? undefined : source[id]) ?? source[String(index)]
			);
		}

		function initial(useSaved: boolean): number[] {
			const stored = useSaved ? loadSaved() : undefined;
			const usable = stored !== undefined && stored.length === entries.length;
			const wanted = entries.map((entry, index) => {
				const value =
					(usable ? stored[index] : undefined) ??
					(useSaved ? fromLayout(props.defaultLayout, index) : undefined) ??
					(index === 0 ? props.defaultSize : undefined) ??
					pct(entry.props.defaultSize);
				return typeof value === "number" && Number.isFinite(value)
					? value
					: undefined;
			});
			const known = wanted.reduce<number>((sum, size) => sum + (size ?? 0), 0);
			const unknown = wanted.filter((size) => size === undefined).length;
			const share = unknown > 0 ? Math.max(0, (100 - known) / unknown) : 0;
			const sizes = wanted.map((size) => size ?? share);
			if (unknown === 0) {
				const sum = sizes.reduce((total, size) => total + size, 0);
				if (sum > EPS) return balance(sizes.map((size) => (size / sum) * 100));
			}
			return balance(sizes);
		}

		function elementSize(entry: Entry | undefined): number {
			// Untracked: an app's effect that asks for a size follows the layout,
			// not the element.
			const element = untrack(() => entry?.element() ?? null);
			if (element === null) return 0;
			const rect = element.getBoundingClientRect();
			return horizontal ? rect.width : rect.height;
		}

		function record(sizes: number[]): Record<string, number> {
			const out: Record<string, number> = {};
			sizes.forEach((size, index) => {
				out[entries[index]?.props.id ?? String(index)] = size;
			});
			return out;
		}

		function panelSize(size: number): ResizablePanelSize {
			const total = entries.reduce((sum, entry) => sum + elementSize(entry), 0);
			return { asPercentage: size, inPixels: (size / 100) * total };
		}

		/** Writes a layout and tells whoever listens; `final` also persists. */
		function commit(next: number[], final: boolean, user: boolean): void {
			const before = untrack(() => layout());
			const changed = next.some(
				(size, index) => Math.abs(size - (before[index] ?? -1)) > EPS,
			);
			if (!changed && !final) return;
			if (changed) {
				layout(next);
				next.forEach((size, index) => {
					const old = before[index];
					if (old === undefined || Math.abs(size - old) <= EPS) return;
					const props = entries[index]?.props;
					props?.onResize?.(panelSize(size), props.id, panelSize(old));
					const wasCollapsed = isCollapsed(index, old);
					const nowCollapsed = isCollapsed(index, size);
					if (nowCollapsed && !wasCollapsed) {
						const entry = entries[index];
						if (entry !== undefined) entry.lastExpanded = old;
						props?.onCollapse?.();
					} else if (!nowCollapsed && wasCollapsed) {
						props?.onExpand?.();
					}
				});
				if (Math.abs((next[0] ?? 0) - (before[0] ?? -1)) > EPS) {
					props.onResize?.(next[0] ?? 0);
				}
				props.onLayout?.(next);
				props.onLayoutChange?.(record(next));
			}
			if (final) {
				props.onLayoutChanged?.(record(next), { isUserInteraction: user });
				if (props.autoSaveId !== undefined) persist(next);
			}
		}

		function persist(sizes: number[]): void {
			try {
				(props.storage ?? browserStorage())?.setItem(
					storageKey(props.autoSaveId ?? ""),
					JSON.stringify(sizes),
				);
			} catch {
				// A full or blocked storage must not break resizing.
			}
		}

		/** Takes `amount` from the panels in `order`, nearest first. */
		function shrinkPlan(
			base: number[],
			order: number[],
			amount: number,
			mode: Mode,
		): { sizes: number[]; delta: number } {
			const sizes = base.slice();
			let remaining = amount;
			let delta = 0;
			for (const index of order) {
				if (remaining <= EPS) break;
				if (entries[index]?.props.disabled === true) continue;
				const size = base[index] ?? 0;
				const { min } = bounds(index);
				if (size <= lowest(index) + EPS) continue;
				const next = size - remaining;
				let take: number;
				if (next >= min - EPS) {
					take = remaining;
				} else if (collapsible(index) && mode !== "none") {
					const past = min - next;
					const limit = mode === "key" ? EPS : threshold(index);
					take = past >= limit - EPS ? size - collapsedSize(index) : size - min;
				} else {
					take = size - min;
				}
				sizes[index] = size - take;
				delta += take;
				remaining -= take;
			}
			return { sizes, delta };
		}

		/** Gives `amount` to the panels in `order`, nearest first. */
		function growPlan(
			base: number[],
			order: number[],
			amount: number,
			mode: Mode,
		): { sizes: number[]; delta: number } {
			const sizes = base.slice();
			let remaining = amount;
			let delta = 0;
			for (const index of order) {
				if (remaining <= EPS) break;
				if (entries[index]?.props.disabled === true) continue;
				const size = base[index] ?? 0;
				const { min, max } = bounds(index);
				let give: number;
				if (isCollapsed(index, size)) {
					const limit = mode === "key" ? EPS : threshold(index);
					if (mode === "none" || remaining < limit - EPS) continue;
					give = Math.min(max, Math.max(min, size + remaining)) - size;
				} else {
					give = Math.min(remaining, Math.max(0, max - size));
				}
				sizes[index] = size + give;
				delta += give;
				remaining -= give;
			}
			return { sizes, delta };
		}

		/**
		 * Moves handle `h` by `d` percent (positive grows the panel before it).
		 * A collapse or an expansion moves more than was asked, so the amount
		 * is the one both sides agree on.
		 */
		function transfer(
			base: number[],
			h: number,
			d: number,
			mode: Mode,
		): number[] | null {
			const before: number[] = [];
			for (let index = h; index >= 0; index--) before.push(index);
			const after: number[] = [];
			for (let index = h + 1; index < base.length; index++) after.push(index);
			const grow = d > 0 ? before : after;
			const shrink = d > 0 ? after : before;
			const amount = Math.abs(d);
			const plans = (moved: number, how: Mode) => ({
				give: growPlan(base, grow, moved, how),
				take: shrinkPlan(base, shrink, moved, how),
			});
			const first = plans(amount, mode);
			const quiet = plans(amount, "none");
			const candidates: [number, Mode][] = [
				[amount, mode],
				[first.take.delta, mode],
				[first.give.delta, mode],
				[Math.min(quiet.give.delta, quiet.take.delta), "none"],
			];
			for (const [moved, how] of candidates) {
				if (moved <= EPS) continue;
				const { give, take } = plans(moved, how);
				if (
					Math.abs(give.delta - moved) > EPS ||
					Math.abs(take.delta - moved) > EPS
				)
					continue;
				return base.map((size, index) =>
					grow.includes(index)
						? (give.sizes[index] ?? size)
						: (take.sizes[index] ?? size),
				);
			}
			return null;
		}

		/**
		 * `base` with one panel brought as near `target` as the others allow, or
		 * null when it cannot move. They keep their minimum, unless `collapse`
		 * lets those that can give all their room. No panel is left between its
		 * collapsed size and its minimum.
		 */
		function resized(
			base: number[],
			index: number,
			target: number,
			collapse: boolean,
		): number[] | null {
			const size = base[index];
			if (size === undefined) return null;
			const { min, max } = bounds(index);
			let goal = Math.min(Math.max(target, lowest(index)), max);
			if (collapsible(index) && goal < min) goal = collapsedSize(index);
			const grows = goal > size;
			let left = Math.abs(goal - size);
			if (left <= EPS) return null;
			const order: number[] = [];
			for (let at = index + 1; at < base.length; at++) order.push(at);
			for (let at = index - 1; at >= 0; at--) order.push(at);
			const others = order.filter((at) => entries[at]?.props.disabled !== true);
			const next = base.slice();
			for (const at of others) {
				const other = base[at] ?? 0;
				const used = Math.min(
					left,
					Math.max(
						0,
						grows ? other - floorOf(at, other) : bounds(at).max - other,
					),
				);
				// Too little to open a collapsed panel to its minimum.
				if (
					!grows &&
					isCollapsed(at, other) &&
					other + used < bounds(at).min - EPS
				)
					continue;
				next[at] = other + (grows ? -used : used);
				left -= used;
			}
			if (grows && collapse) {
				for (const at of others) {
					const given = (next[at] ?? 0) - collapsedSize(at);
					if (!collapsible(at) || given <= EPS || given > left + EPS) continue;
					next[at] = collapsedSize(at);
					left -= given;
				}
			}
			const reached = grows ? goal - left : goal + left;
			if (Math.abs(reached - size) <= EPS) return null;
			if (!isCollapsed(index, reached) && reached < min - EPS) {
				return grows || size <= min + EPS
					? null
					: resized(base, index, min, collapse);
			}
			next[index] = reached;
			return next;
		}

		function setPanelSize(index: number, target: number, user: boolean): void {
			const next = resized(
				untrack(() => layout()),
				index,
				target,
				false,
			);
			if (next !== null) commit(next, true, user);
		}

		/**
		 * The layout Home (`"min"`) or End (`"max"`) leads to. The bounds a handle
		 * announces are read from it, so they are the ones the keys reach.
		 */
		function edge(handle: number, side: "min" | "max"): number[] {
			const base = layout();
			// The caller tells "nowhere to go" by getting this very array back.
			if (entries[handle]?.props.disabled === true) return base;
			const target = side === "min" ? lowest(handle) : bounds(handle).max;
			return resized(base, handle, target, true) ?? base;
		}

		/**
		 * The size a collapsed panel opens to: the one it had, else its default. A
		 * layout restored with it collapsed knows no other, and the default may
		 * itself be collapsed.
		 */
		function openSize(index: number): number {
			const known = entries[index]?.lastExpanded ?? initial(false)[index] ?? 0;
			if (!isCollapsed(index, known)) return known;
			const { min } = bounds(index);
			return min > collapsedSize(index) + EPS ? min : 100 / entries.length;
		}

		function setCollapsed(index: number, to: boolean, user: boolean): void {
			const size = untrack(() => layout())[index] ?? 0;
			if (!collapsible(index) || isCollapsed(index, size) === to) return;
			setPanelSize(index, to ? collapsedSize(index) : openSize(index), user);
		}

		function panelApi(index: () => number): ResizablePanelHandle {
			const size = (): number => untrack(() => layout())[index()] ?? 0;
			return {
				collapse: () => setCollapsed(index(), true, false),
				expand: () => setCollapsed(index(), false, false),
				getSize: () => panelSize(size()),
				isCollapsed: () => isCollapsed(index(), size()),
				resize(next) {
					const value = pct(next);
					if (value !== undefined) setPanelSize(index(), value, false);
				},
			};
		}

		function toggle(handle: number, force: boolean): boolean {
			const current = untrack(() => layout());
			for (const index of [handle, handle + 1]) {
				if (!collapsible(index)) continue;
				setCollapsed(index, !isCollapsed(index, current[index] ?? 0), true);
				return true;
			}
			if (!force) return false;
			// Nothing collapses here: a double-click puts the two panes back.
			const defaults = initial(false);
			const target = defaults[handle];
			if (target !== undefined) setPanelSize(handle, target, true);
			return true;
		}

		provide<ResizableApi>(ResizableContext, {
			rootId,
			horizontal,
			disabled: () => props.disabled === true,
			rtl() {
				const root = untrack(() => rootEl());
				return (
					horizontal &&
					root !== null &&
					getComputedStyle(root).direction === "rtl"
				);
			},
			layout: () => layout(),
			count: () => count(),
			panelId: (index) => entries[index]?.elementId,
			range: (index) => {
				count();
				return {
					min: edge(index, "min")[index] ?? 0,
					max: edge(index, "max")[index] ?? 100,
				};
			},
			registerPanel(panelProps, elementId, element) {
				const entry: Entry = {
					elementId,
					element,
					props: panelProps,
					lastExpanded: undefined,
				};
				entries.push(entry);
				const index = entries.length - 1;
				layout(initial(true));
				count(entries.length);
				return { index, api: panelApi(() => entries.indexOf(entry)) };
			},
			registerHandle: () => handles++,
			startDrag(handle) {
				if (props.disabled === true) return null;
				const base = untrack(() => layout()).slice();
				const span = entries.reduce(
					(sum, entry) => sum + elementSize(entry),
					0,
				);
				if (span <= 0) return null;
				const sign = this.rtl() ? -1 : 1;
				return {
					move(deltaPx) {
						const next = transfer(
							base,
							handle,
							((sign * deltaPx) / span) * 100,
							"drag",
						);
						commit(next ?? base, false, true);
					},
					end() {
						commit(untrack(() => layout()).slice(), true, true);
					},
				};
			},
			// Compared by hand rather than with key modifiers: the arrows depend on
			// the orientation, and are mirrored in a right-to-left page.
			keyDown(handle, event) {
				if (props.disabled === true) return;
				const rtl = this.rtl();
				const back = horizontal
					? rtl
						? "ArrowRight"
						: "ArrowLeft"
					: "ArrowUp";
				const forward = horizontal
					? rtl
						? "ArrowLeft"
						: "ArrowRight"
					: "ArrowDown";
				const base = untrack(() => layout());
				if (event.key === back || event.key === forward) {
					event.preventDefault();
					const next = transfer(
						base,
						handle,
						event.key === back ? -KEYBOARD_STEP : KEYBOARD_STEP,
						"key",
					);
					if (next !== null) commit(next, true, true);
				} else if (event.key === "Home" || event.key === "End") {
					event.preventDefault();
					const next = edge(handle, event.key === "Home" ? "min" : "max");
					if (next !== base) commit(next, true, true);
				} else if (event.key === "Enter") {
					if (toggle(handle, false)) event.preventDefault();
				}
			},
			activate: (handle, force) => {
				if (props.disabled !== true) toggle(handle, force);
			},
		});

		props.groupRef?.({
			getLayout: () => record(untrack(() => layout())),
			setLayout(next) {
				const sizes = entries.map(
					(_entry, index) =>
						fromLayout(next, index) ?? untrack(() => layout())[index] ?? 0,
				);
				commit(balance(sizes), true, false);
			},
		});

		return html`<div
			ref=${rootEl}
			data-slot="resizable-panel-group"
			id="${rootId}"
			data-direction="${horizontal ? "horizontal" : "vertical"}"
			aria-orientation="${horizontal ? "horizontal" : "vertical"}"
			class="${() =>
				cn(
					"flex h-full w-full aria-[orientation=vertical]:flex-col",
					read(props.class),
				)}"
		>${props.children?.()}</div>`;
	},
);

export interface ResizablePanelProps {
	children?: Slot;
	/**
	 * This pane's share at first render, in percent: `50` or `"50%"`. Panes
	 * without one share what the others leave.
	 */
	defaultSize?: Size;
	/** Smallest share, in percent. Default `0` (`10` for a group of two). */
	minSize?: Size;
	/** Largest share, in percent. Default `100` (`90` for a group of two). */
	maxSize?: Size;
	/** Collapses to `collapsedSize` once pushed far enough below `minSize`. */
	collapsible?: boolean;
	/** The share it keeps when collapsed. Default `0`. */
	collapsedSize?: Size;
	/**
	 * How far past `minSize` (or past `collapsedSize`, to expand) a drag must go
	 * before the panel collapses. Default: half of `minSize - collapsedSize`.
	 */
	collapsedThreshold?: Size;
	/** Called when the panel collapses. */
	onCollapse?: () => void;
	/** Called when a collapsed panel opens again. */
	onExpand?: () => void;
	/** Called when the size changes (react-resizable-panels v4's signature). */
	onResize?: (
		size: ResizablePanelSize,
		id: string | undefined,
		previous: ResizablePanelSize | undefined,
	) => void;
	/** Receives the imperative handle: `collapse`, `expand`, `resize`. */
	panelRef?: (handle: ResizablePanelHandle) => void;
	/** Names the panel in `defaultLayout` and in the layout records. */
	id?: string;
	/** Keeps this panel out of any resize. */
	disabled?: boolean;
	class?: Reactive<string>;
}

/**
 * One pane.
 *
 * The size is written through the CSSOM (`.style`), never as a `style`
 * attribute, which a Content-Security-Policy without `'unsafe-inline'` blocks.
 * The server writes the size as a `grow-N` class instead, so the layout it
 * renders is already the right one, within a whole percent.
 */
export const ResizablePanel = component<ResizablePanelProps>((props) => {
	const group = inject(ResizableContext);
	const elementId = props.id === undefined ? uid("resizable-panel") : props.id;
	const element = ref<HTMLDivElement>();
	const { index, api } = group.registerPanel(props, elementId, element);
	props.panelRef?.(api);
	const size = (): number | undefined => group.layout()[index];
	return html`<div
		ref=${element}
		data-slot="resizable-panel"
		id="${elementId}"
		data-state="${() =>
			// Reading the size is what makes the state follow it.
			size() !== undefined && props.collapsible === true && api.isCollapsed()
				? "collapsed"
				: "expanded"}"
		class="${() =>
			cn(
				"shrink basis-0 overflow-hidden",
				GROW[Math.round(untrack(() => size()) ?? 0)],
				read(props.class),
			)}"
		.style="${() => `flex: ${size() ?? 0} 1 0px`}"
	>${slot(props.children)}</div>`;
});

export interface ResizableHandleProps {
	/** Show the grip dots. */
	withHandle?: boolean;
	/** The separator's accessible name. Default `"Resize panes"`. */
	label?: string;
	/** Keeps this handle from moving anything. */
	disabled?: boolean;
	/** A double-click will not collapse a pane or reset the two. */
	disableDoubleClick?: boolean;
	id?: string;
	class?: Reactive<string>;
}

/**
 * The divider, between the panel before it and the one after.
 *
 * A window splitter: `role="separator"` with its value, bounds and the panel
 * it controls. It takes focus: the arrows, Home and End move it, Enter and a
 * double-click collapse a collapsible neighbour. A drag handle that only
 * answers to a pointer is not reachable at all for a keyboard user.
 */
export const ResizableHandle = component<ResizableHandleProps>((props) => {
	const group = inject(ResizableContext);
	const index = group.registerHandle();
	const dragging = signal(false);
	const off = (): boolean => group.disabled() || props.disabled === true;
	const value = (): number => group.layout()[index] ?? 0;

	/** The drag under way: whose pointer, where it started, what it moves. */
	let press:
		| { pointerId: number; origin: number; session: DragSession }
		| undefined;
	const along = (event: PointerEvent): number =>
		group.horizontal ? event.clientX : event.clientY;

	function onPointerDown(event: PointerEvent): void {
		const target = event.currentTarget;
		if (!(target instanceof HTMLElement) || off()) return;
		if (event.pointerType === "mouse" && event.button !== 0) return;
		const session = group.startDrag(index);
		if (session === null) return;
		event.preventDefault();
		target.focus({ preventScroll: true });
		try {
			target.setPointerCapture(event.pointerId);
		} catch {
			// A synthetic pointer has nothing to capture; the handlers still run.
		}
		// A release that never arrived: that drag ends before this one.
		press?.session.end();
		press = { pointerId: event.pointerId, origin: along(event), session };
		dragging(true);
	}

	function onPointerMove(event: PointerEvent): void {
		if (press?.pointerId !== event.pointerId) return;
		press.session.move(along(event) - press.origin);
	}

	function onPointerUp(event: PointerEvent): void {
		if (press?.pointerId !== event.pointerId) return;
		const { session } = press;
		press = undefined;
		const target = event.currentTarget;
		if (
			target instanceof HTMLElement &&
			target.hasPointerCapture?.(event.pointerId)
		) {
			target.releasePointerCapture(event.pointerId);
		}
		dragging(false);
		session.end();
	}

	function onKeyDown(event: KeyboardEvent): void {
		if (!off()) group.keyDown(index, event);
	}

	function onDoubleClick(): void {
		if (!off() && props.disableDoubleClick !== true) {
			group.activate(index, true);
		}
	}

	return html`<div
		data-slot="resizable-handle"
		role="separator"
		tabindex="${() => (off() ? "-1" : "0")}"
		aria-orientation="${group.horizontal ? "vertical" : "horizontal"}"
		aria-valuemin="${() => Math.round(group.range(index).min)}"
		aria-valuemax="${() => Math.round(group.range(index).max)}"
		aria-valuenow="${() => Math.round(value())}"
		aria-controls="${() => group.panelId(index) ?? ""}"
		aria-disabled="${() => (off() ? "true" : null)}"
		aria-label="${props.label ?? "Resize panes"}"
		data-state="${() => (dragging() ? "drag" : "inactive")}"
		class="${() =>
			cn(
				"relative flex w-px touch-none items-center justify-center bg-border ring-offset-background after:absolute after:inset-y-0 after:left-1/2 after:w-1 after:-translate-x-1/2 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden pointer-coarse:after:w-6 aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full aria-[orientation=horizontal]:after:left-0 aria-[orientation=horizontal]:after:h-1 aria-[orientation=horizontal]:after:w-full aria-[orientation=horizontal]:after:translate-x-0 aria-[orientation=horizontal]:after:-translate-y-1/2 pointer-coarse:aria-[orientation=horizontal]:after:h-6 [&[aria-orientation=horizontal]>div]:rotate-90",
				// The panes are sized by flex here, so the handle must not shrink;
				// the cursor says which way it drags.
				group.horizontal
					? "shrink-0 cursor-col-resize"
					: "shrink-0 cursor-row-resize",
				off() && "pointer-events-none opacity-50",
				read(props.class),
			)}"
		@pointerdown="${onPointerDown}"
		@pointermove="${onPointerMove}"
		@pointerup="${onPointerUp}"
		@pointercancel="${onPointerUp}"
		@keydown="${onKeyDown}"
		@dblclick="${onDoubleClick}"
	>${
		props.withHandle === true
			? html`<div class="z-10 flex h-6 w-1 shrink-0 rounded-lg bg-border"></div>`
			: null
	}</div>`;
});

// The saved layout is read during setup, which also runs on the server: that is
// what the `typeof` guard is for.
function browserStorage(): ResizableStorage | undefined {
	try {
		return typeof localStorage === "undefined" ? undefined : localStorage;
	} catch {
		return undefined;
	}
}

function storageKey(id: string): string {
	return `nebula:resizable:${id}`;
}

function percentOf(size: Size | number | undefined): number | undefined {
	if (size === undefined || typeof size === "number") return size;
	const value = Number.parseFloat(size);
	return Number.isFinite(value) ? value : undefined;
}

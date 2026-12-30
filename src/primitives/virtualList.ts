/// <reference lib="dom" />
/**
 * Virtual list — mount only the items in view.
 *
 * A list of 50 000 commits, rows of a log, options of a country picker: the
 * DOM cost of a list grows with its length, and past a few thousand nodes the
 * page stalls on layout and style recalculation long before JavaScript is the
 * bottleneck. A virtual list keeps the scroll range of the whole list but
 * builds only the items intersecting the viewport, plus `overscan` on each
 * side; the rest is empty space the list reserves through `totalSize`.
 *
 * This is the half of `@tanstack/react-virtual` nebula needs, written against
 * Aurora's signals: the primitive computes WHICH items exist and WHERE they
 * sit, and the component renders them — usually with `each` over `items`,
 * each row placed with a `transform` inside a container sized to `totalSize`.
 *
 * Three layers, usable apart:
 *
 * - The pure layer — {@link fixedLayout}, {@link variableLayout},
 *   {@link visibleRange} — knows nothing of the DOM. Fixed sizes take the
 *   direct path (`offset / size`); variable sizes keep prefix sums and find
 *   an offset by binary search, so a scroll in a list of 100 000 items costs
 *   seventeen comparisons.
 * - {@link virtualList} binds a layout to a scroll element: it reads the
 *   scroll offset and the viewport, measures items with a ResizeObserver when
 *   asked to, keeps measurements by KEY so a filtered or prepended item keeps
 *   its size, and anchors the reading position when something above it
 *   changes size or is inserted.
 * - {@link virtualActive} is the keyboard half. {@link rovingFocus} moves DOM
 *   focus between items it finds by querying the container — and in a virtual
 *   list the next item is usually not mounted, so there is nothing to find.
 *   The active item is tracked by INDEX instead, exposed through
 *   `aria-activedescendant`, and scrolled into view (hence mounted) on every
 *   move.
 *
 * NAMED DEVIATION - why this is not aurora's `each(..., { lazy })`, and does
 * not reuse its `LazyLayout` or `firstWindow`. A lazy `each` hands out no
 * window: nothing can ask it where an unbuilt row is, scroll to it, or name it
 * for `aria-activedescendant`. It has no sticky rows, no horizontal or
 * right-to-left axis, no table rows, and its server spacers carry a `style`
 * attribute, which a strict Content-Security-Policy drops. `LazyLayout` counts
 * its overscan in pixels and knows no gap or padding, and `firstWindow`
 * assumes a 1000px screen: neither is the computation made here, where the
 * overscan counts items and the caller says how tall the first viewport is.
 *
 * The server has no viewport. `initialViewport` stands in for it, so the
 * server renders the first window and the client, built from the same
 * options, starts from the same window: hydration adopts it without a jump,
 * and the real viewport is read once {@link VirtualList.attach} runs.
 */

import { effect, on, type ReadSignal, signal, untrack } from "@c9up/aurora";

export type VirtualOrientation = "vertical" | "horizontal";

/** Where {@link VirtualList.scrollToIndex} puts the item in the viewport. */
export type ScrollAlign = "start" | "center" | "end" | "auto";

/** The writing direction of a horizontal list. */
export type VirtualDirection = "ltr" | "rtl";

/** Space around and between items, in CSS pixels. */
export interface VirtualSpacing {
	/** Between two items. Default 0. */
	gap?: number;
	/** Before the first item. Default 0. */
	paddingStart?: number;
	/** After the last item. Default 0. */
	paddingEnd?: number;
}

/**
 * Where every item of a list sits along its axis.
 *
 * Offsets are relative to the start of the list, `paddingStart` included.
 */
export interface VirtualLayout {
	readonly count: number;
	/** The length of the whole list, both paddings included. */
	readonly totalSize: number;
	startOf(index: number): number;
	sizeOf(index: number): number;
	/**
	 * The last item starting at or before `offset`, clamped to the list: `0`
	 * before the first item, `count - 1` past the last. `-1` for an empty list.
	 */
	indexAt(offset: number): number;
}

/** The items to build: `start` included, `end` excluded. */
export interface VirtualRange {
	readonly start: number;
	readonly end: number;
}

function spacingOf(spacing: VirtualSpacing): Required<VirtualSpacing> {
	return {
		gap: spacing.gap ?? 0,
		paddingStart: spacing.paddingStart ?? 0,
		paddingEnd: spacing.paddingEnd ?? 0,
	};
}

function clamp(value: number, low: number, high: number): number {
	return Math.min(Math.max(value, low), high);
}

/** Every item the same size: positions are a multiplication away. */
export function fixedLayout(
	count: number,
	size: number,
	spacing: VirtualSpacing = {},
): VirtualLayout {
	const { gap, paddingStart, paddingEnd } = spacingOf(spacing);
	const stride = size + gap;
	return {
		count,
		totalSize:
			count === 0
				? paddingStart + paddingEnd
				: paddingStart + count * size + (count - 1) * gap + paddingEnd,
		startOf: (index) => paddingStart + index * stride,
		sizeOf: () => size,
		indexAt(offset) {
			if (count === 0) return -1;
			if (stride <= 0) return 0;
			return clamp(Math.floor((offset - paddingStart) / stride), 0, count - 1);
		},
	};
}

/**
 * Items of their own sizes: prefix sums, then a binary search per lookup.
 *
 * Building is linear in the count — once per change of size or count, not per
 * scroll — and a lookup is logarithmic.
 */
export function variableLayout(
	sizes: ArrayLike<number>,
	spacing: VirtualSpacing = {},
): VirtualLayout {
	const { gap, paddingStart, paddingEnd } = spacingOf(spacing);
	const count = sizes.length;
	const starts = new Float64Array(count);
	const own = new Float64Array(count);
	let at = paddingStart;
	for (let index = 0; index < count; index++) {
		const size = sizes[index] ?? 0;
		starts[index] = at;
		own[index] = size;
		at += size + gap;
	}
	const totalSize =
		count === 0 ? paddingStart + paddingEnd : at - gap + paddingEnd;

	return {
		count,
		totalSize,
		startOf(index) {
			if (index < count) return starts[index] ?? 0;
			// One past the end: where an appended item would start.
			return count === 0 ? paddingStart : totalSize - paddingEnd + gap;
		},
		sizeOf: (index) => own[index] ?? 0,
		indexAt(offset) {
			if (count === 0) return -1;
			let low = 0;
			let high = count - 1;
			while (low < high) {
				const middle = (low + high + 1) >>> 1;
				if ((starts[middle] ?? 0) <= offset) low = middle;
				else high = middle - 1;
			}
			return low;
		},
	};
}

/**
 * The items intersecting `[offset, offset + viewport)`, widened by `overscan`
 * items on each side and clamped to the list.
 *
 * `offset` is relative to the start of the list. An empty viewport still
 * yields the item at `offset`: the server renders something to hydrate.
 */
export function visibleRange(
	layout: VirtualLayout,
	offset: number,
	viewport: number,
	overscan = 0,
): VirtualRange {
	if (layout.count === 0) return { start: 0, end: 0 };
	const first = layout.indexAt(offset);
	const limit = offset + Math.max(0, viewport);
	let last = layout.indexAt(limit);
	// `indexAt` is inclusive; an item starting exactly at the far edge is not
	// in view.
	if (last > first && layout.startOf(last) >= limit) last--;
	return {
		start: Math.max(0, first - overscan),
		end: Math.min(layout.count, last + 1 + overscan),
	};
}

/** One built item: what a row needs to place itself. */
export interface VirtualItem {
	readonly index: number;
	readonly key: VirtualKey;
	/** Offset from the start of the list, in CSS pixels. */
	readonly start: number;
	readonly size: number;
	/**
	 * Set on a sticky item only: the length of its group, from its start to
	 * the next sticky item's start, or to the end of the list. A wrapper that
	 * long, holding the item in `position: sticky`, lets the next one push it
	 * out, as native sticky headers do.
	 */
	readonly groupSize?: number;
}

export type VirtualKey = string | number;

export interface VirtualListOptions {
	/**
	 * The element the items are positioned in. Read lazily — it mounts after
	 * the list is created.
	 */
	container: () => HTMLElement | null;
	/** How many items; an accessor to follow a signal. */
	count: number | (() => number);
	/**
	 * The size of an item along the axis: exact when `measure` is off, the
	 * estimate for an item not measured yet when it is on.
	 */
	size: number | ((index: number) => number);
	/**
	 * Measure the mounted items with a ResizeObserver and use their real size.
	 * The list observes every `[data-index]` element of the container; give
	 * other elements to {@link VirtualList.measureElement}. Default `false`.
	 */
	measure?: boolean;
	/**
	 * A stable key per index. Measurements and the anchor follow the key, so a
	 * list that filters or grows at its head needs one. Default: the index.
	 */
	getKey?: (index: number) => VirtualKey;
	/**
	 * What scrolls: the container itself (the default), one of its ancestors,
	 * or `window`. Read lazily.
	 */
	scrollElement?: () => HTMLElement | Window | null;
	/** Default `"vertical"`. */
	orientation?: VirtualOrientation;
	/**
	 * The writing direction, for a horizontal list: in `"rtl"` the first item
	 * is at the right and the offsets run leftwards, as `scrollLeft` does
	 * there (0 at the right edge, negative beyond). Default: the scroll
	 * element's computed `direction`, read by `attach()`; `"ltr"` until then,
	 * and on the server, so a right-to-left page should say it.
	 */
	direction?: VirtualDirection;
	/** Items built beyond each edge of the viewport. Default 3. */
	overscan?: number;
	/**
	 * Between two items. An accessor is read again by `attach()`: a gap set by
	 * CSS, measured once the container is laid out.
	 */
	gap?: number | (() => number);
	paddingStart?: number;
	paddingEnd?: number;
	/**
	 * The viewport assumed until the real one is read: on the server, and on
	 * the client until `attach()`. It decides the first window the server
	 * renders. Default 0, which renders the first item and the overscan.
	 */
	initialViewport?: number;
	/** The scroll offset assumed until the real one is read. Default 0. */
	initialOffset?: number;
	/**
	 * Hold the item in view even at the very start, so items inserted at the
	 * head go above it: a conversation that loads its history as the reader
	 * reaches the top. Default `false`: there, an inserted item is shown.
	 */
	anchorAtStart?: boolean;
	/**
	 * Which items stick to the start of the viewport while their group is in
	 * view: group headings. The one that governs the first item in view is
	 * always in `items`, built even when the window has moved past it, and
	 * carries its `groupSize`; `scrollToIndex` leaves room for it. Read with
	 * the count, untracked.
	 */
	sticky?: (index: number) => boolean;
}

export interface ScrollToIndexOptions {
	/** Default `"auto"`: the least scroll that shows the whole item. */
	align?: ScrollAlign;
}

export interface VirtualList {
	/** The items to build, in index order. */
	readonly items: ReadSignal<readonly VirtualItem[]>;
	/** The length to give the container so the scroll range is the full list's. */
	readonly totalSize: ReadSignal<number>;
	/** The layout as it stands, measurements included. */
	layout(): VirtualLayout;
	/** The length of the viewport along the axis, as last read. */
	viewportSize(): number;
	/**
	 * The direction offsets run in: `"rtl"` only for a horizontal list in a
	 * right-to-left scroll element. An item's `start` is then from the right
	 * edge: place it with `right: 0` and `translateX(-start)`. A signal: it
	 * changes when `attach()` reads the scroll element's direction.
	 */
	readonly direction: ReadSignal<VirtualDirection>;
	/**
	 * Start reading the DOM: the scroll offset, the viewport, the measurements.
	 * Call once the container is mounted. Safe to call twice.
	 */
	attach(): void;
	/** Scroll so `index` is in view, where `align` says. */
	scrollToIndex(index: number, options?: ScrollToIndexOptions): void;
	/**
	 * Read the scroll offset and the viewport again, and publish the window
	 * they make: after a scroll written by someone else, before the scroll
	 * event reaches the list a frame later.
	 */
	refresh(): void;
	/**
	 * Measure an element of the list. It carries `data-index`; the list keeps
	 * watching it until it leaves the document.
	 */
	measureElement(element: Element | null): void;
	/** Drop listeners, observers and pending frames. Safe to call twice. */
	destroy(): void;
}

interface Anchor {
	key: VirtualKey;
	index: number;
	/** How far into the anchor item the viewport starts. */
	delta: number;
}

interface PendingScroll {
	index: number;
	align: Exclude<ScrollAlign, "auto">;
	frames: number;
}

/** How many frames a scroll to an index keeps correcting for new measurements. */
const SCROLL_RETRIES = 12;

export function virtualList(options: VirtualListOptions): VirtualList {
	const horizontal = options.orientation === "horizontal";
	/** Offsets run leftwards: a horizontal list in a right-to-left page. */
	let rtl = horizontal && options.direction === "rtl";
	const direction = signal<VirtualDirection>(rtl ? "rtl" : "ltr");
	const overscan = options.overscan ?? 3;
	const spacing = (): VirtualSpacing => ({
		gap: typeof options.gap === "function" ? options.gap() : (options.gap ?? 0),
		paddingStart: options.paddingStart ?? 0,
		paddingEnd: options.paddingEnd ?? 0,
	});
	const holdStart = options.anchorAtStart === true;
	const measuring = options.measure === true;
	const getKey = options.getKey;
	const keyOf = (index: number): VirtualKey =>
		getKey === undefined ? index : getKey(index);
	const estimate = (index: number): number =>
		typeof options.size === "number" ? options.size : options.size(index);

	const items = signal<readonly VirtualItem[]>([]);
	const totalSize = signal(0);
	const isSticky = options.sticky;
	/** The sticky indices, ascending: read again by every rebuild. */
	let stickies: number[] = [];

	let count = 0;
	let layout: VirtualLayout = fixedLayout(0, 0, untrack(spacing));
	/** Measured sizes by key: they outlive the index an item had. */
	const measured = new Map<VirtualKey, number>();

	/** Scroll offset of the scroll element. */
	let offset = options.initialOffset ?? 0;
	let viewport = options.initialViewport ?? 0;
	/** Where the list starts inside the scroll element's content. */
	let margin = 0;

	let attached = false;
	let destroyed = false;
	let pending: PendingScroll | null = null;
	let frame: number | undefined;
	let observeQueued = false;
	/** Sizes read by the item observer, applied on the next frame. */
	const unapplied = new Map<VirtualKey, number>();
	let measureFrame: number | undefined;
	const cleanups: (() => void)[] = [];
	let itemObserver: ResizeObserver | undefined;
	const observed = new Set<Element>();

	function rebuild(): void {
		const space = untrack(spacing);
		if (isSticky !== undefined) {
			stickies = [];
			for (let index = 0; index < count; index++) {
				if (isSticky(index)) stickies.push(index);
			}
		}
		if (typeof options.size === "number" && measured.size === 0) {
			layout = fixedLayout(count, options.size, space);
			return;
		}
		const sizes = new Float64Array(count);
		for (let index = 0; index < count; index++) {
			sizes[index] = measured.get(keyOf(index)) ?? estimate(index);
		}
		layout = variableLayout(sizes, space);
	}

	/** Where in `stickies` the last one at or before `index` is, or -1. */
	function stickyAt(index: number): number {
		let low = 0;
		let high = stickies.length - 1;
		let found = -1;
		while (low <= high) {
			const middle = (low + high) >> 1;
			if ((stickies[middle] ?? index + 1) <= index) {
				found = middle;
				low = middle + 1;
			} else high = middle - 1;
		}
		return found;
	}

	/** From the sticky item at `stickies[at]` to the next one, or the end. */
	function groupSizeOf(at: number): number {
		const index = stickies[at] ?? 0;
		const following = stickies[at + 1];
		const end =
			following === undefined
				? layout.startOf(count - 1) + layout.sizeOf(count - 1)
				: layout.startOf(following);
		return end - layout.startOf(index);
	}

	function itemAt(index: number): VirtualItem {
		const item: VirtualItem = {
			index,
			key: keyOf(index),
			start: layout.startOf(index),
			size: layout.sizeOf(index),
		};
		if (stickies.length === 0) return item;
		const at = stickyAt(index);
		return at !== -1 && stickies[at] === index
			? { ...item, groupSize: groupSizeOf(at) }
			: item;
	}

	/** Recompute the window and publish it — only when it changed. */
	function publish(): void {
		const local = offset - margin;
		const range = visibleRange(layout, local, viewport, overscan);
		const next: VirtualItem[] = [];
		if (stickies.length > 0 && range.end > range.start) {
			// The heading of the first item in view, built though out of the window.
			const at = stickyAt(range.start);
			const heading = stickies[at];
			if (
				heading !== undefined &&
				heading < range.start &&
				layout.startOf(heading) <= local
			) {
				next.push(itemAt(heading));
			}
		}
		for (let index = range.start; index < range.end; index++) {
			next.push(itemAt(index));
		}
		const previous = untrack(() => items());
		const same =
			previous.length === next.length &&
			next.every((item, position) => {
				const before = previous[position];
				return (
					before !== undefined &&
					before.index === item.index &&
					before.key === item.key &&
					before.start === item.start &&
					before.size === item.size &&
					before.groupSize === item.groupSize
				);
			});
		if (!same) items(next);
		if (untrack(() => totalSize()) !== layout.totalSize)
			totalSize(layout.totalSize);
		if (measuring && attached) queueObserve();
	}

	// ── The DOM ────────────────────────────────────────────────────────────

	function scroller(): HTMLElement | Window | null {
		if (options.scrollElement !== undefined) return options.scrollElement();
		return options.container();
	}

	function readOffset(target: HTMLElement | Window): number {
		// Right to left, `scrollLeft` is 0 at the start and negative beyond.
		const sign = rtl ? -1 : 1;
		if (isWindow(target))
			return horizontal ? sign * target.scrollX : target.scrollY;
		return horizontal ? sign * target.scrollLeft : target.scrollTop;
	}

	function readViewport(target: HTMLElement | Window): number {
		if (isWindow(target))
			return horizontal ? target.innerWidth : target.innerHeight;
		return horizontal ? target.clientWidth : target.clientHeight;
	}

	/** Where the container starts in the scroll element's content. */
	function readMargin(target: HTMLElement | Window): number {
		const container = options.container();
		if (container === null || container === target) return 0;
		const box = container.getBoundingClientRect();
		if (rtl) {
			// From the right edge: the start of a right-to-left list.
			if (isWindow(target))
				return (
					target.document.documentElement.clientWidth -
					box.right +
					readOffset(target)
				);
			const frameBox = target.getBoundingClientRect();
			const scale =
				target.offsetWidth > 0 && frameBox.width > 0
					? frameBox.width / target.offsetWidth
					: 1;
			const edge =
				frameBox.left + (target.clientLeft + target.clientWidth) * scale;
			return (edge - box.right) / scale + readOffset(target);
		}
		const near = horizontal ? box.left : box.top;
		if (isWindow(target)) return near + readOffset(target);
		const frameBox = target.getBoundingClientRect();
		// A scale on the way — a popup's zoom as it opens — scales the boxes
		// read here, and the distance between them with the scroll offset in
		// it: 0.95 of a list scrolled 90,000px down put it 4,500px off.
		const laidOut = horizontal ? target.offsetWidth : target.offsetHeight;
		const drawn = horizontal ? frameBox.width : frameBox.height;
		const scale = laidOut > 0 && drawn > 0 ? drawn / laidOut : 1;
		const edge = horizontal
			? frameBox.left + target.clientLeft * scale
			: frameBox.top + target.clientTop * scale;
		return (near - edge) / scale + readOffset(target);
	}

	function readGeometry(): void {
		const target = scroller();
		if (target === null) return;
		offset = readOffset(target);
		// An element with no layout — `display: none` in a closed tab, or no
		// layout engine at all — reads 0. Keep the viewport known so far rather
		// than shrink the window to one item: a resize observer reads the real
		// one once the element is laid out.
		const size = readViewport(target);
		if (size > 0) viewport = size;
		margin = readMargin(target);
	}

	function writeOffset(value: number): void {
		const target = scroller();
		if (target === null) return;
		const limit = maxOffset(target);
		const next = clamp(value, 0, limit);
		const along = rtl ? -next : next;
		if (isWindow(target)) {
			if (horizontal) target.scrollTo(along, target.scrollY);
			else target.scrollTo(target.scrollX, next);
		} else if (horizontal) target.scrollLeft = along;
		else target.scrollTop = next;
		offset = readOffset(target);
	}

	function maxOffset(target: HTMLElement | Window): number {
		if (isWindow(target)) {
			const root = target.document.documentElement;
			return horizontal
				? root.scrollWidth - target.innerWidth
				: root.scrollHeight - target.innerHeight;
		}
		return horizontal
			? target.scrollWidth - target.clientWidth
			: target.scrollHeight - target.clientHeight;
	}

	// ── Anchoring ──────────────────────────────────────────────────────────

	/**
	 * The first item in view and how far into it the viewport starts — what
	 * the reader is looking at, which a change above it must not move.
	 *
	 * Nothing to hold at the very start: there, an item inserted at the head is
	 * in view rather than above it, and should be seen — unless `anchorAtStart`
	 * says to hold it all the same.
	 */
	function captureAnchor(): Anchor | null {
		if (!attached || pending !== null || layout.count === 0) return null;
		const local = offset - margin;
		if (local <= 0 && !holdStart) return null;
		// From the window last published, not from `getKey`: by the time a new
		// count arrives, `getKey` already reads the new data, and the key at the
		// old index is somebody else's.
		const published = untrack(() => items());
		const item =
			published.find((candidate) => candidate.start + candidate.size > local) ??
			published.at(-1);
		if (item === undefined) return null;
		return { key: item.key, index: item.index, delta: local - item.start };
	}

	function indexOfKey(anchor: Anchor): number {
		if (getKey === undefined) return anchor.index < count ? anchor.index : -1;
		if (anchor.index < count && keyOf(anchor.index) === anchor.key)
			return anchor.index;
		for (let index = 0; index < count; index++) {
			if (keyOf(index) === anchor.key) return index;
		}
		return -1;
	}

	/**
	 * Apply a change to the sizes or the count, keeping the anchor in place.
	 *
	 * The correction is an absolute scroll to where the anchor now is, so it
	 * comes out right whether or not the browser's own scroll anchoring moved
	 * the page in between.
	 *
	 * `deferred` is for a change made inside an effect — the count's — whose
	 * writes reach the DOM only once it returns. A scroll written before then
	 * is cut short by the old scroll range, and the browser's own anchoring
	 * then moves the page again when the new sizes land above the reader:
	 * twice the shift. The window is published for the offset the scroll will
	 * reach, and the scroll is written once the DOM holds the new sizes.
	 */
	function relayout(change: () => void, deferred = false): void {
		const anchor = captureAnchor();
		change();
		rebuild();
		let target: number | null = null;
		if (anchor !== null) {
			const index = indexOfKey(anchor);
			if (index !== -1) {
				const wanted = margin + layout.startOf(index) + anchor.delta;
				if (Math.abs(wanted - offset) > 0.5) target = wanted;
			}
		}
		if (target !== null && deferred) {
			const wanted = target;
			offset = wanted;
			publish();
			queueMicrotask(() => {
				if (destroyed) return;
				writeOffset(wanted);
				publish();
			});
		} else {
			// The new size first, so the scroll range is there to scroll into.
			publish();
			if (target !== null) {
				writeOffset(target);
				publish();
			}
		}
		if (pending !== null) schedule();
	}

	// ── Measuring ──────────────────────────────────────────────────────────

	function sizeOfEntry(entry: ResizeObserverEntry): number {
		const box = entry.borderBoxSize?.[0];
		if (box !== undefined) return horizontal ? box.inlineSize : box.blockSize;
		const rect = entry.target.getBoundingClientRect();
		return horizontal ? rect.width : rect.height;
	}

	/**
	 * Note the sizes the observer reports; apply them on the next frame.
	 *
	 * Applied inside the callback, a new size moves the window, the renderer
	 * builds the items it now reaches, and in a table the new rows can widen
	 * a column and so resize rows already measured. The observer has passed
	 * that depth: it skips those sizes and the browser reports a
	 * "ResizeObserver loop" error to the page. A frame later, the change is
	 * laid out and observed like any other.
	 */
	function onItemsResized(entries: readonly ResizeObserverEntry[]): void {
		for (const entry of entries) {
			const element = entry.target;
			if (!element.isConnected) {
				itemObserver?.unobserve(element);
				observed.delete(element);
				continue;
			}
			const index = Number(element.getAttribute("data-index"));
			if (!Number.isInteger(index) || index < 0 || index >= count) continue;
			unapplied.set(keyOf(index), sizeOfEntry(entry));
		}
		if (unapplied.size === 0 || measureFrame !== undefined) return;
		if (typeof requestAnimationFrame === "undefined") {
			applySizes();
			return;
		}
		measureFrame = requestAnimationFrame(applySizes);
	}

	function applySizes(): void {
		measureFrame = undefined;
		if (destroyed) return;
		const changes = [...unapplied].filter(
			([key, size]) => measured.get(key) !== size,
		);
		unapplied.clear();
		if (changes.length === 0) return;
		relayout(() => {
			for (const [key, size] of changes) measured.set(key, size);
		});
	}

	function measureElement(element: Element | null): void {
		if (element === null || destroyed) return;
		if (typeof ResizeObserver === "undefined") return;
		itemObserver ??= new ResizeObserver(onItemsResized);
		if (observed.has(element)) return;
		observed.add(element);
		itemObserver.observe(element);
	}

	function queueObserve(): void {
		if (observeQueued) return;
		observeQueued = true;
		// After the renderer has applied the new window to the DOM.
		queueMicrotask(() => {
			observeQueued = false;
			if (destroyed) return;
			for (const element of observed) {
				if (element.isConnected) continue;
				itemObserver?.unobserve(element);
				observed.delete(element);
			}
			const container = options.container();
			if (container === null) return;
			for (const element of container.querySelectorAll("[data-index]")) {
				measureElement(element);
			}
		});
	}

	// ── Scrolling to an index ──────────────────────────────────────────────

	/**
	 * The room the sticky heading of `index` takes at the start of the
	 * viewport while `index` is in view: none for a heading itself.
	 */
	function stickyInset(index: number): number {
		if (stickies.length === 0) return 0;
		const heading = stickies[stickyAt(index)];
		return heading === undefined || heading === index
			? 0
			: layout.sizeOf(heading);
	}

	function targetFor(index: number, align: ScrollAlign): number | null {
		const start = margin + layout.startOf(index);
		const end = start + layout.sizeOf(index);
		const inset = stickyInset(index);
		switch (align) {
			case "start":
				return start - inset;
			case "end":
				return end - viewport;
			case "center":
				return start + (end - start) / 2 - viewport / 2;
			case "auto":
				if (start >= offset + inset && end <= offset + viewport) return null;
				return start < offset + inset ? start - inset : end - viewport;
		}
	}

	function resolvedAlign(
		index: number,
		align: ScrollAlign,
	): Exclude<ScrollAlign, "auto"> | null {
		if (align !== "auto") return align;
		const start = margin + layout.startOf(index);
		const end = start + layout.sizeOf(index);
		const inset = stickyInset(index);
		if (start >= offset + inset && end <= offset + viewport) return null;
		return start < offset + inset ? "start" : "end";
	}

	function scrollToIndex(
		index: number,
		scrollOptions: ScrollToIndexOptions = {},
	): void {
		if (!attached || count === 0) return;
		const target = clamp(Math.trunc(index), 0, count - 1);
		readGeometry();
		const align = resolvedAlign(target, scrollOptions.align ?? "auto");
		if (align === null) return;
		const wanted = targetFor(target, align);
		if (wanted === null) return;
		writeOffset(wanted);
		publish();
		// Items mounted by the jump get measured and may differ from their
		// estimate, moving the target: keep correcting for a few frames.
		if (measuring) {
			pending = { index: target, align, frames: 0 };
			schedule();
		}
	}

	function schedule(): void {
		if (frame !== undefined || destroyed) return;
		if (typeof requestAnimationFrame === "undefined") return;
		frame = requestAnimationFrame(() => {
			frame = undefined;
			settlePending();
		});
	}

	function settlePending(): void {
		const current = pending;
		if (current === null) return;
		if (current.index >= count) {
			pending = null;
			return;
		}
		const wanted = targetFor(current.index, current.align);
		const target = scroller();
		const reachable =
			wanted === null || target === null
				? offset
				: clamp(wanted, 0, maxOffset(target));
		if (Math.abs(reachable - offset) > 1) {
			writeOffset(reachable);
			publish();
		}
		current.frames++;
		if (current.frames >= SCROLL_RETRIES) pending = null;
		else schedule();
	}

	// ── Lifecycle ──────────────────────────────────────────────────────────

	function onScroll(): void {
		const target = scroller();
		if (target === null) return;
		offset = readOffset(target);
		// The container can move inside a window or an ancestor that scrolls.
		if (options.scrollElement !== undefined) margin = readMargin(target);
		publish();
	}

	/**
	 * What the listeners below hear: the scroll element once `attach()` found
	 * it, nothing before. They are made here, with the list, so they belong to
	 * the component that made it: `attach()` often runs inside an effect (a
	 * surface opening), and a listener made there would end with that effect's
	 * next run while `attached` stays true. aurora ends them with the
	 * component, and `destroy()` sooner.
	 */
	const listenTo = signal<HTMLElement | Window | null>(null);
	function onResize(): void {
		readGeometry();
		publish();
	}
	cleanups.push(on(() => listenTo(), "scroll", onScroll, { passive: true }));
	cleanups.push(
		on(
			() => {
				const target = listenTo();
				return target !== null && isWindow(target) ? target : null;
			},
			"resize",
			onResize,
		),
	);

	function attach(): void {
		if (attached || destroyed) return;
		const target = scroller();
		if (target === null) return;
		attached = true;
		if (
			horizontal &&
			options.direction === undefined &&
			typeof getComputedStyle !== "undefined"
		) {
			const element = isWindow(target)
				? target.document.documentElement
				: target;
			rtl = getComputedStyle(element).direction === "rtl";
			direction(rtl ? "rtl" : "ltr");
		}
		readGeometry();
		// A gap given as an accessor is read from the laid-out container now.
		if (typeof options.gap === "function") rebuild();

		listenTo(target);
		if (!isWindow(target) && typeof ResizeObserver !== "undefined") {
			const viewportObserver = new ResizeObserver(onResize);
			viewportObserver.observe(target);
			cleanups.push(() => viewportObserver.disconnect());
		}
		publish();
	}

	// The count follows its accessor; everything else follows the count.
	const stopCount = effect(() => {
		const next =
			typeof options.count === "number" ? options.count : options.count();
		untrack(() =>
			relayout(() => {
				count = Math.max(0, Math.trunc(next));
			}, true),
		);
	});

	return {
		items,
		totalSize,
		layout: () => layout,
		viewportSize: () => viewport,
		direction,
		attach,
		scrollToIndex,
		refresh(): void {
			if (!attached || destroyed) return;
			readGeometry();
			publish();
		},
		measureElement,
		destroy(): void {
			if (destroyed) return;
			destroyed = true;
			stopCount();
			for (const cleanup of cleanups.splice(0)) cleanup();
			itemObserver?.disconnect();
			observed.clear();
			// aurora has no frame helper, and a frame is asked for from
			// handlers, where nothing would cancel it: cancelled here.
			if (frame !== undefined) cancelAnimationFrame(frame);
			if (measureFrame !== undefined) cancelAnimationFrame(measureFrame);
			unapplied.clear();
			pending = null;
		},
	};
}

/** A row of a list given as data, as built for the window. */
interface PlacedEntry {
	readonly row: { readonly key: string };
	readonly index: number;
	readonly group: { readonly size: number; readonly margin: number };
}

/**
 * The body of the memo that lists the rows in view: a row drawn as before
 * keeps its entry, and a window that shows the same entries keeps its array.
 * A new object for the same row would re-run every binding of that row.
 */
export function stableEntries<E extends PlacedEntry>(
	build: () => readonly E[],
): () => readonly E[] {
	let shown: readonly E[] = [];
	return () => {
		const before = new Map(shown.map((entry) => [entry.row.key, entry]));
		const next = build().map((entry) => {
			const known = before.get(entry.row.key);
			return known !== undefined &&
				known.row === entry.row &&
				known.index === entry.index &&
				known.group.size === entry.group.size &&
				known.group.margin === entry.group.margin
				? known
				: entry;
		});
		const same =
			next.length === shown.length &&
			next.every((entry, at) => entry === shown[at]);
		if (!same) shown = next;
		return shown;
	};
}

/**
 * The bottom margin of a sticky item's wrapper, for items laid in the flow
 * between two spacers rather than placed. The wrapper is `groupSize` long so
 * the next heading can push this one out; the negative margin brings the
 * next built item back to its own start. `position` is the item's place in
 * `items`.
 */
export function stickyFlowMargin(
	items: readonly VirtualItem[],
	position: number,
): number {
	const item = items[position];
	if (item === undefined) return 0;
	const next = items[position + 1]?.start ?? item.start + item.size;
	return next - item.start - (item.groupSize ?? item.size);
}

function isWindow(target: HTMLElement | Window): target is Window {
	return typeof Window !== "undefined" && target instanceof Window;
}

// ── The active item ──────────────────────────────────────────────────────

export interface VirtualActiveOptions {
	/** The list the active item lives in: it scrolls the item into view. */
	list: VirtualList;
	/**
	 * The element whose key presses move the active item: the listbox itself,
	 * or a wrapper around the input that keeps DOM focus. Read lazily. Leave it
	 * out to call {@link VirtualActive.handleKey} from your own key handler.
	 */
	container?: () => HTMLElement | null;
	/** How many items; an accessor to follow a signal. */
	count: number | (() => number);
	/** The `id` of the element of an index, for `aria-activedescendant`. */
	id: (index: number) => string;
	/** Items the keyboard steps over. */
	isDisabled?: (index: number) => boolean;
	/** Which arrows move. Default `"vertical"`. */
	orientation?: VirtualOrientation;
	/** Arrows wrap from last to first and back. Default `false`. */
	loop?: boolean;
	/** The index active at first; `-1` for none. Default `-1`. */
	initial?: number;
	/** Enter on the active item. */
	onSelect?: (index: number, event: KeyboardEvent) => void;
	/** The active index changed. */
	onActiveChange?: (index: number) => void;
}

export interface VirtualActive {
	/** The active index, `-1` for none. */
	readonly active: ReadSignal<number>;
	/**
	 * The value for `aria-activedescendant` on the element holding focus:
	 * `undefined` (the attribute removed) when nothing is active, or while the
	 * active item is not among the items built (scrolled away with the wheel),
	 * so the attribute never names a missing element. The active index is
	 * kept: Enter acts on it, and the next key scrolls it back into view.
	 */
	activeDescendant(): string | undefined;
	/** Make `index` active and scroll it into view. */
	setActive(index: number): void;
	/** Handle a key press; `true` when it was ours. */
	handleKey(event: KeyboardEvent): boolean;
	/** Detach the key handler. Safe to call twice. */
	destroy(): void;
}

/**
 * The active item of a virtual list, tracked by index.
 *
 * DOM focus stays on one element — the listbox, or the input of a combobox —
 * and `aria-activedescendant` names the active item, which the list scrolls
 * into view (and so mounts) on every move. Items carry `aria-setsize` and
 * `aria-posinset` so a screen reader announces "12 of 50 000" although only
 * forty exist.
 */
export function virtualActive(options: VirtualActiveOptions): VirtualActive {
	const horizontal = options.orientation === "horizontal";
	const loop = options.loop === true;
	const active = signal(options.initial ?? -1);
	const countOf = (): number =>
		typeof options.count === "number" ? options.count : options.count();
	const disabled = (index: number): boolean =>
		options.isDisabled?.(index) ?? false;

	function setActive(index: number): void {
		const count = untrack(countOf);
		if (count === 0) return;
		const next = clamp(index, 0, count - 1);
		if (untrack(() => active()) !== next) {
			active(next);
			options.onActiveChange?.(next);
		}
		options.list.scrollToIndex(next, { align: "auto" });
	}

	/** The first enabled index from `from` stepping by `step`, or -1. */
	function enabledFrom(from: number, step: 1 | -1, wrap: boolean): number {
		const count = untrack(countOf);
		let index = from;
		for (let tried = 0; tried < count; tried++) {
			if (index < 0 || index >= count) {
				if (!wrap) return -1;
				index = index < 0 ? count - 1 : 0;
			}
			if (!disabled(index)) return index;
			index += step;
		}
		return -1;
	}

	function move(target: number, step: 1 | -1, wrap: boolean): void {
		const index = enabledFrom(target, step, wrap);
		if (index !== -1) setActive(index);
	}

	/** The index one viewport away from the active one. */
	function pageFrom(current: number, direction: 1 | -1): number {
		const layout = options.list.layout();
		const count = layout.count;
		if (count === 0) return -1;
		const from = current === -1 ? 0 : current;
		const span = Math.max(options.list.viewportSize(), layout.sizeOf(from));
		const index = layout.indexAt(layout.startOf(from) + direction * span);
		// At least one step, so a page key never stalls on a tall item.
		if (index === from) return clamp(from + direction, 0, count - 1);
		return index;
	}

	// Compared by hand rather than with key modifiers: the caller hands the event
	// over and needs to know if it was used, and the arrows depend on the axis.
	function handleKey(event: KeyboardEvent): boolean {
		if (event.altKey || event.ctrlKey || event.metaKey) return false;
		const count = untrack(countOf);
		if (count === 0) return false;
		const current = untrack(() => active());
		const next = horizontal ? "ArrowRight" : "ArrowDown";
		const previous = horizontal ? "ArrowLeft" : "ArrowUp";

		switch (event.key) {
			case next:
				move(current === -1 ? 0 : current + 1, 1, loop);
				break;
			case previous:
				move(current === -1 ? count - 1 : current - 1, -1, loop);
				break;
			case "Home":
				move(0, 1, false);
				break;
			case "End":
				move(count - 1, -1, false);
				break;
			case "PageDown":
				move(pageFrom(current, 1), 1, false);
				break;
			case "PageUp":
				move(pageFrom(current, -1), -1, false);
				break;
			case "Enter":
				if (current === -1) return false;
				options.onSelect?.(current, event);
				break;
			default:
				return false;
		}
		event.preventDefault();
		return true;
	}

	function onKeyDown(event: KeyboardEvent): void {
		const container = options.container?.() ?? null;
		if (container === null) return;
		if (!(event.target instanceof Node) || !container.contains(event.target))
			return;
		handleKey(event);
	}

	// A count that shrinks under the active index pulls it back inside.
	const stopCount = effect(() => {
		const count = countOf();
		untrack(() => {
			const current = active();
			if (current >= count) active(count === 0 ? -1 : count - 1);
		});
	});

	// Nothing on the server, and ended with the component that made it.
	const stopKeys =
		options.container === undefined
			? undefined
			: on("document", "keydown", onKeyDown, { capture: true });

	let destroyed = false;
	return {
		active,
		activeDescendant() {
			const index = active();
			if (index === -1) return undefined;
			return options.list.items().some((item) => item.index === index)
				? options.id(index)
				: undefined;
		},
		setActive,
		handleKey,
		destroy(): void {
			if (destroyed) return;
			destroyed = true;
			stopCount();
			stopKeys?.();
		},
	};
}

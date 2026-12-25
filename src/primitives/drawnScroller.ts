/**
 * What `MessageScroller` does, where there is no DOM: orbit draws the log and
 * says where things are, once per commit and per scroll.
 *
 * It keeps an aim rather than a list of moves: the end, or a message at some
 * place of the view. Each time something was laid out or scrolled, `look()`
 * reads where things are and scrolls to the aim if it is not there. The
 * reader's own scroll drops the aim; back at the end, it follows it again.
 */

import { type ReadSignal, signal } from "@c9up/aurora";
import type { Layers } from "./platform.js";

export type DrawnAlign = "start" | "center" | "end" | "nearest";

export interface DrawnScrollOptions {
	align?: DrawnAlign;
	behavior?: ScrollBehavior;
	scrollMargin?: number;
}

export interface DrawnOptions {
	viewportId: string;
	contentId: string;
	spacerId: string;
	autoScroll: boolean;
	defaultPosition: "start" | "end" | "last-anchor";
	threshold: number;
	peek: number;
	margin: number;
}

/** A message that is built. */
export interface DrawnItem {
	/** Its element's. */
	readonly id: string;
	readonly messageId: string | undefined;
	anchor(): boolean;
	/** The block of messages given as data it is a row of. */
	readonly source?: DrawnSource;
}

/** A block of messages given as data, of which orbit builds those in view. */
export interface DrawnSource {
	/** The element that holds the rows. */
	readonly id: string;
	/** Every message's id, in order. */
	ids(): readonly string[];
	indexOf(messageId: string): number;
	anchorAt(index: number): boolean;
}

export interface DrawnVisibility {
	readonly currentAnchorId: string | null;
	readonly visibleMessageIds: readonly string[];
}

export interface DrawnScroller {
	/** Not at its first place yet: to be laid out, and not shown. */
	readonly pending: ReadSignal<boolean>;
	readonly scrollable: ReadSignal<{ start: boolean; end: boolean }>;
	readonly visibility: ReadSignal<DrawnVisibility>;
	/** The style of the spacer after the messages. */
	spacerStyle(): string;
	keepOnPrepend(keep: boolean): void;
	/** The parts are mounted: watch them. Returns what stops. */
	attach(): () => void;
	add(item: DrawnItem): () => void;
	addSource(source: DrawnSource): () => void;
	/** A source's messages changed: those added at its end, if it is known. */
	sourceChanged(
		source: DrawnSource,
		change: { appended: readonly string[]; reset: boolean },
	): void;
	toEnd(options?: DrawnScrollOptions): boolean;
	toStart(options?: DrawnScrollOptions): boolean;
	toMessage(messageId: string, options?: DrawnScrollOptions): boolean;
	/** Count the readers of `visibility`: it is read while there are any. */
	observe(): void;
	unobserve(): void;
}

interface Aim {
	/** A message, or an edge of the log. */
	readonly at: { readonly messageId: string } | "start" | "end";
	readonly align: DrawnAlign;
	/** Room kept above the message. */
	readonly extra: number;
	readonly smooth: boolean;
	/** The reader's own turn, its reply growing below: held until it is long. */
	readonly turn: boolean;
	/** A jump: over a moment after it arrives, when all is measured. */
	readonly once: boolean;
}

interface Place {
	readonly item: DrawnItem;
	/** In the viewport's scroll coordinates. */
	readonly top: number;
	readonly height: number;
}

const EPSILON = 0.5;
/** How long a jump is aimed again once there, while rows get measured. */
const SETTLE_MS = 300;
/** The log shows by then, wherever it is. */
const PATIENCE_MS = 600;
const NOTHING: DrawnVisibility = {
	currentAnchorId: null,
	visibleMessageIds: [],
};

export function drawnScroller(
	layers: Layers,
	options: DrawnOptions,
): DrawnScroller {
	const { viewportId, contentId, spacerId, autoScroll, peek } = options;
	const pending = signal(options.defaultPosition !== "start");
	const scrollable = signal({ start: false, end: false });
	const visibility = signal<DrawnVisibility>(NOTHING);
	/** The room after the messages, and the gap it takes back. */
	const spacer = signal({ height: 0, gap: 0 });

	const items = new Set<DrawnItem>();
	const sources = new Set<DrawnSource>();
	/** Items added since the last look, those of the sources left out. */
	let fresh = new Set<DrawnItem>();
	let aim: Aim | null = null;
	let opened = false;
	/** A message asked for before it is in the log. */
	let asked: { messageId: string; options?: DrawnScrollOptions } | null = null;
	/** Where a glide under way goes. */
	let gliding: number | null = null;
	let settleTimer: ReturnType<typeof setTimeout> | undefined;
	let patience: ReturnType<typeof setTimeout> | undefined;
	/** The message at the top of the view, to hold there; the first of all. */
	let held: { item: DrawnItem; top: number } | null = null;
	let firstItem: DrawnItem | null = null;
	let keepsPrepend = true;
	let readers = 0;
	let queued = false;
	let stopped = false;

	const count = (): number => {
		let total = 0;
		for (const item of items) if (item.source === undefined) total += 1;
		for (const source of sources) total += source.ids().length;
		return total;
	};
	const sourceOf = (messageId: string): DrawnSource | undefined =>
		[...sources].find((source) => source.indexOf(messageId) !== -1);
	const itemOf = (messageId: string): DrawnItem | undefined =>
		[...items].find((item) => item.messageId === messageId);

	/** The messages built, from the top of the log to its end. */
	function places(top: number): Place[] {
		const all = [...items];
		const boxes =
			layers.boxOfEach?.([viewportId, ...all.map((item) => item.id)]) ?? [];
		const view = boxes[0];
		if (!view) return [];
		return all
			.flatMap((item, at): Place[] => {
				const box = boxes[at + 1];
				if (!box) return [];
				return [{ item, top: box.y - view.y + top, height: box.height }];
			})
			.sort((a, b) => a.top - b.top);
	}

	/** Look once this turn's changes are laid out. */
	function lookSoon(): void {
		if (queued) return;
		queued = true;
		// After the commit, itself in a microtask of the turn that changed.
		setTimeout(() => {
			queued = false;
			look(false);
		}, 0);
	}

	function setAim(next: Aim | null): void {
		aim = next;
		gliding = null;
		clearTimeout(settleTimer);
		settleTimer = undefined;
	}

	const END: Aim = {
		at: "end",
		align: "end",
		extra: 0,
		smooth: false,
		turn: false,
		once: !autoScroll,
	};

	const following = (): boolean => aim?.at === "end" && !aim.once;

	function toTurn(messageId: string): void {
		setAim({
			at: { messageId },
			align: "start",
			extra: options.margin + peek,
			smooth: false,
			turn: true,
			once: false,
		});
	}

	/** The last message that is an anchor, built or not. */
	function lastAnchor(all: readonly Place[]): string | undefined {
		let found: { top: number; messageId: string } | undefined;
		for (const { item, top } of all)
			if (item.source === undefined && item.messageId && item.anchor())
				found = { top, messageId: item.messageId };
		for (const source of sources) {
			const ids = source.ids();
			for (let at = ids.length - 1; at >= 0; at--) {
				const messageId = ids[at];
				if (messageId === undefined || !source.anchorAt(at)) continue;
				const block = layers.boxOfEach?.([viewportId, source.id]);
				const y = (block?.[1]?.y ?? 0) - (block?.[0]?.y ?? 0);
				const top = y + (layers.scrollOf?.(viewportId)?.top ?? 0);
				if (found === undefined || found.top < top + 1)
					found = { top, messageId };
				break;
			}
		}
		return found?.messageId;
	}

	/** The first place, once there are messages. */
	function open(all: readonly Place[]): void {
		opened = true;
		fresh = new Set();
		if (asked !== null && toMessage(asked.messageId, asked.options)) return;
		const anchor =
			options.defaultPosition === "last-anchor" ? lastAnchor(all) : undefined;
		if (options.defaultPosition === "start") setAim(null);
		else if (anchor !== undefined) toTurn(anchor);
		else setAim(END);
	}

	/** What was added calls for: the reader's new turn at the top. */
	function react(all: readonly Place[]): void {
		const added = fresh;
		fresh = new Set();
		if (added.size === 0) return;
		const known = all.findLastIndex(({ item }) => !added.has(item));
		const turns = all
			.slice(known + 1)
			.flatMap(({ item }) =>
				item.source === undefined && item.anchor() && item.messageId
					? [item.messageId]
					: [],
			);
		answerTurns(turns);
	}

	function answerTurns(turns: readonly string[]): void {
		const [first] = turns;
		if (first === undefined) return;
		if (following() && turns.length > 1) return;
		toTurn(first);
	}

	/** Scroll there; false when it is there already. */
	function go(top: number, to: number, smooth: boolean): boolean {
		if (Math.abs(top - to) <= EPSILON) {
			gliding = null;
			return false;
		}
		if (smooth && gliding !== null && Math.abs(gliding - to) <= 1) return true;
		gliding = smooth ? to : null;
		layers.scrollTo?.(viewportId, to, { smooth });
		return !smooth;
	}

	function look(byReader: boolean): void {
		if (stopped) return;
		const now = layers.scrollOf?.(viewportId);
		if (!now) return;
		if (count() === 0) {
			fresh = new Set();
			if (opened) return;
			pending(false);
			return;
		}
		const all = places(now.top);
		if (!opened) open(all);
		else if (asked !== null) toMessage(asked.messageId, asked.options);
		else react(all);

		const [content, room, view, ...blocks] =
			layers.boxOfEach?.([
				contentId,
				spacerId,
				viewportId,
				...[...sources].map((source) => source.id),
			]) ?? [];
		if (!content || !room || !view) return;
		const { height: extraRoom, gap } = spacer();
		const last = all.reduce((end, p) => Math.max(end, p.top + p.height), 0);
		// Down to the first message, which may not be built, but for its block.
		const start = content.y - view.y + now.top;
		const padding = Math.max(
			0,
			Math.min(
				...all.map((place) => place.top),
				...blocks.flatMap((block) =>
					block ? [block.y - view.y + now.top] : [],
				),
			) - start,
		);
		// The end of the messages, the gap before the spacer taken back.
		const between = Math.max(0, room.y - view.y + now.top + gap - last);
		const plain = unbuiltEnds(all).length === 0 ? Math.round(between) : gap;
		const bottom = room.y - view.y + now.top + padding;

		if (byReader) {
			setAim(null);
			const atEnd = bottom - now.top - now.height <= options.threshold;
			if (atEnd && autoScroll && extraRoom === 0) setAim(END);
		}

		let wanted = 0;
		let to: number | null = null;
		const target = aim;
		if (target === null) {
			// The room left under what the reader looks at, never more.
			wanted = Math.min(extraRoom, now.top + now.height - bottom);
		} else if (target.at === "start") to = 0;
		else if (target.at === "end") {
			// The last of the messages given as data may not be built yet.
			const unbuilt = unbuiltEnds(all);
			for (const [source, messageId] of unbuilt)
				layers.reveal(source.id, messageId);
			if (unbuilt.length > 0) return;
			to = Math.max(0, bottom - now.height);
		} else {
			const { messageId } = target.at;
			const place = all.find(({ item }) => item.messageId === messageId);
			if (place === undefined) {
				const source = sourceOf(messageId);
				if (source !== undefined) layers.reveal(source.id, messageId);
				else setAim(null);
				return;
			}
			to = Math.max(0, topFor(target, place, now, padding));
			wanted = to + now.height - bottom;
		}
		wanted = Math.max(0, Math.ceil(wanted));
		if (wanted !== extraRoom || plain !== gap) {
			spacer({ height: wanted, gap: plain });
			// The room is laid out first: the scroll could not go there yet.
			if (wanted > extraRoom) {
				lookSoon();
				return;
			}
		}
		// The reply filled the room its turn was given: it is followed now.
		if (target?.turn && autoScroll && extraRoom > 0 && wanted === 0) {
			setAim(END);
			lookSoon();
			return;
		}
		let top = now.top;
		if (to !== null) {
			if (go(top, to, target?.smooth === true)) top = to;
			if (gliding === null) {
				settle();
				if (pending()) show();
			}
		} else {
			top = hold(all, top);
			if (pending()) show();
		}
		firstItem = all[0]?.item ?? null;
		held = firstShown(all, top);
		tell(top, now.height, bottom);
		if (readers > 0) seen(all, top, now.height);
	}

	/** The last messages of the blocks which are still to be built. */
	const unbuiltEnds = (all: readonly Place[]): [DrawnSource, string][] =>
		[...sources].flatMap((source): [DrawnSource, string][] => {
			const messageId = source.ids().at(-1);
			return messageId === undefined ||
				all.some(({ item }) => item.messageId === messageId)
				? []
				: [[source, messageId]];
		});

	function topFor(
		{ align, extra }: Aim,
		{ top, height }: Place,
		view: { top: number; height: number },
		padding: number,
	): number {
		if (align === "center")
			return top - padding - (view.height - 2 * padding - height) / 2 - extra;
		if (align === "end") return top + height - view.height + padding + extra;
		if (align === "nearest") {
			const from = view.top + padding;
			const end = view.top + view.height - padding;
			if (top >= from && top + height <= end) return view.top;
			return top < from
				? top - padding - extra
				: top + height - view.height + padding + extra;
		}
		return top - padding - extra;
	}

	function settle(): void {
		const at = aim;
		if (at === null || !at.once || settleTimer !== undefined) return;
		settleTimer = setTimeout(() => {
			if (aim === at) setAim(null);
		}, SETTLE_MS);
	}

	/** Hold the message read in place when what is above it changes. */
	function hold(all: readonly Place[], top: number): number {
		if (held === null) return top;
		const { item, top: before } = held;
		const place = all.find((one) => one.item === item);
		if (place === undefined) return top;
		const by = place.top - before;
		if (Math.abs(by) <= EPSILON) return top;
		const prepended = all[0]?.item !== firstItem;
		if (prepended && !keepsPrepend) return top;
		layers.scrollTo?.(viewportId, top + by);
		return top + by;
	}

	/** A list of messages given as data holds its own rows. */
	function firstShown(
		all: readonly Place[],
		top: number,
	): { item: DrawnItem; top: number } | null {
		const shown = all.filter((place) => place.top + place.height > top);
		if (shown.some(({ item }) => item.source !== undefined)) return null;
		const [first] = shown;
		return first === undefined ? null : { item: first.item, top: first.top };
	}

	function tell(top: number, height: number, bottom: number): void {
		const start = top > options.threshold;
		const end = !following() && bottom - top - height > options.threshold;
		const before = scrollable();
		if (before.start !== start || before.end !== end)
			scrollable({ start, end });
	}

	function seen(all: readonly Place[], top: number, height: number): void {
		const line = top + options.margin + peek;
		const ids: string[] = [];
		let anchor: string | null = null;
		let row: DrawnItem | undefined;
		for (const place of all) {
			const { item } = place;
			if (item.source !== undefined) row ??= item;
			if (!item.messageId) continue;
			if (place.top + place.height > line && place.top < top + height)
				ids.push(item.messageId);
			if (place.top <= line + EPSILON && item.anchor()) anchor = item.messageId;
		}
		if (anchor === null && row?.source !== undefined && row.messageId) {
			// Above the rows that are built.
			const { source } = row;
			for (let at = source.indexOf(row.messageId) - 1; at >= 0; at--) {
				if (!source.anchorAt(at)) continue;
				anchor = source.ids()[at] ?? null;
				break;
			}
		}
		const before = visibility();
		if (
			before.currentAnchorId === anchor &&
			before.visibleMessageIds.join("\n") === ids.join("\n")
		)
			return;
		visibility({ currentAnchorId: anchor, visibleMessageIds: ids });
	}

	function show(): void {
		clearTimeout(patience);
		pending(false);
	}

	function toMessage(messageId: string, how: DrawnScrollOptions = {}): boolean {
		if (itemOf(messageId) === undefined && sourceOf(messageId) === undefined) {
			if (count() > 0) return false;
			asked = { messageId, options: how };
			return true;
		}
		asked = null;
		opened = true;
		setAim({
			at: { messageId },
			align: how.align ?? "start",
			extra: how.scrollMargin ?? options.margin,
			smooth: how.behavior === "smooth",
			turn: false,
			once: true,
		});
		lookSoon();
		return true;
	}

	return {
		pending,
		scrollable,
		visibility,
		spacerStyle() {
			const { height, gap } = spacer();
			return `height:${height}px;margin-top:${-gap}px`;
		},
		keepOnPrepend(keep) {
			keepsPrepend = keep;
		},
		attach() {
			const stops = [
				layers.watchBox(viewportId, lookSoon),
				layers.watchBox(spacerId, lookSoon),
				layers.watchScroll?.(viewportId, (_, byUser) => look(byUser)),
			];
			patience = setTimeout(show, PATIENCE_MS);
			lookSoon();
			return () => {
				stopped = true;
				for (const stop of stops) stop?.();
				clearTimeout(patience);
				clearTimeout(settleTimer);
			};
		},
		add(item) {
			items.add(item);
			if (item.source === undefined) fresh.add(item);
			lookSoon();
			return () => {
				items.delete(item);
				fresh.delete(item);
				lookSoon();
			};
		},
		addSource(source) {
			sources.add(source);
			lookSoon();
			return () => void sources.delete(source);
		},
		sourceChanged(source, { appended, reset }) {
			if (reset) opened = false;
			else if (opened)
				answerTurns(
					appended.filter((id) => source.anchorAt(source.indexOf(id))),
				);
			lookSoon();
		},
		toEnd(how = {}) {
			setAim({ ...END, smooth: how.behavior === "smooth" });
			lookSoon();
			return true;
		},
		toStart(how = {}) {
			setAim({
				...END,
				at: "start",
				once: true,
				smooth: how.behavior === "smooth",
			});
			lookSoon();
			return true;
		},
		toMessage,
		observe() {
			readers += 1;
			lookSoon();
		},
		unobserve() {
			readers = Math.max(0, readers - 1);
			if (readers === 0) visibility(NOTHING);
		},
	};
}

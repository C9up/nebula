/**
 * MessageScroller — a conversation that follows its newest message without
 * yanking the reader, as shadcn's parts over `@shadcn/react/message-scroller`:
 *
 *   MessageScrollerProvider({ autoScroll: true, children: () => html`
 *     ${MessageScroller({ children: html`
 *       ${MessageScrollerViewport({ children: MessageScrollerContent({
 *         children: () => turns().map((turn) =>
 *           MessageScrollerItem({ messageId: turn.id, scrollAnchor: turn.mine, children: … })),
 *       }) })}
 *       ${MessageScrollerButton({})}
 *     ` })}
 *   ` })
 *
 * The behaviour is the primitive's, read from its source:
 *
 * - **Modes.** The viewport is following the bottom, scrolling freely, settling
 *   on a jump, or anchored to a message. A wheel, a touch move or a scrolling
 *   key drops whatever it was doing for free scrolling; reaching the end again
 *   with `autoScroll` follows the bottom again.
 * - **Anchors.** A new item with `scrollAnchor` (the user's own turn) is
 *   scrolled to the top of the viewport, with a peek of the turn before it,
 *   instead of the view jumping to the bottom. A spacer after the items makes
 *   the room for that when the reply below is still short, and shrinks as the
 *   reply grows.
 * - **First measure.** Until the default position is applied (the end, by
 *   default), the root and the viewport carry `data-pending-scroll`, which
 *   the viewport's classes hide, so the log never flashes at the top. The
 *   script sets it when the viewport mounts, never the server: a page whose
 *   script is slow, blocked or broken still shows the conversation.
 * - **Prepend.** Items added above the first one keep the view where it was.
 * - **Edges.** `data-scrollable="start end"` says which way there is more to
 *   read; the button for a direction is active only then.
 *
 * The primitive's hooks become plain functions that read the provider during a
 * component's setup: `useMessageScroller()` returns the scroll commands,
 * `useMessageScrollerScrollable()` and `useMessageScrollerVisibility()` return
 * signals.
 *
 * `MessageScroller` outside a provider keeps nebula's earlier one-call form:
 * it builds its own provider, viewport, content and end button around its
 * children, following the bottom.
 */

import {
	component,
	createContext,
	each,
	effect,
	html,
	inject,
	memo,
	onMount,
	onUnmount,
	provide,
	type ReadSignal,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import { type ButtonVariants, buttonVariants } from "../atoms/Button.js";
import { type Parts, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { ArrowDownIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import {
	type DrawnScroller,
	type DrawnSource,
	drawnScroller,
} from "../primitives/drawnScroller.js";
import { platform } from "../primitives/platform.js";
import {
	type VirtualLayout,
	type VirtualList,
	virtualList,
} from "../primitives/virtualList.js";

export type MessageScrollerDefaultScrollPosition =
	"start" | "end" | "last-anchor";
export type MessageScrollerButtonDirection = "start" | "end";
export type MessageScrollerScrollAlign = "start" | "center" | "end" | "nearest";

export interface MessageScrollerScrollOptions {
	align?: MessageScrollerScrollAlign;
	behavior?: ScrollBehavior;
	scrollMargin?: number;
}

/** Whether there is more to read above (`start`) and below (`end`). */
export interface MessageScrollerScrollable {
	readonly start: boolean;
	readonly end: boolean;
}

export interface MessageScrollerVisibilityState {
	/** The last anchor whose top has passed the top of the viewport. */
	readonly currentAnchorId: string | null;
	readonly visibleMessageIds: readonly string[];
}

export interface MessageScrollerCommands {
	scrollToEnd(options?: MessageScrollerScrollOptions): boolean;
	scrollToStart(options?: MessageScrollerScrollOptions): boolean;
	scrollToMessage(
		messageId: string,
		options?: MessageScrollerScrollOptions,
	): boolean;
}

/** The primitive's constants. */
const EDGE_THRESHOLD = 8;
const PREVIOUS_ITEM_PEEK = 64;
const SCROLL_MARGIN = 0;
const EPSILON = 0.5;
const AUTOSCROLL_MS = 180;
const SCROLL_KEYS = new Set([
	"ArrowDown",
	"ArrowUp",
	"End",
	"Home",
	"PageDown",
	"PageUp",
	" ",
]);
const NOWHERE: MessageScrollerScrollable = { start: false, end: false };
const NOTHING_VISIBLE: MessageScrollerVisibilityState = {
	currentAnchorId: null,
	visibleMessageIds: [],
};

type Mode =
	| "following-bottom"
	| "free-scrolling"
	| "settling-jump"
	| "anchored-to-message";

/** How many frames a jump into virtual messages keeps correcting its aim. */
const SETTLE_FRAMES = 12;

/**
 * A `MessageScrollerItems` block: messages given as data, of which only those
 * in view are built. The scroller reaches every one of them through it.
 */
interface MessageSource {
	/** The block, once it is in the document. */
	element(): HTMLElement | null;
	count(): number;
	indexOf(messageId: string): number;
	idAt(index: number): string | undefined;
	anchorAt(index: number): boolean;
	/** Where every message sits inside the block, measured or estimated. */
	layout(): VirtualLayout;
	/** Rebuild the window after a scroll the list has not seen yet. */
	refresh(): void;
}

/** What changed in a source, from one list of messages to the next. */
interface SourceChange {
	/** The messages added after the last one known before, in order. */
	readonly appended: readonly string[];
	/** Messages were added before the first one known before. */
	readonly prepended: boolean;
	/** None of the messages known before is left: a new conversation. */
	readonly reset: boolean;
}

/** A message given as data, built or not. */
interface VirtualTarget {
	readonly kind: "virtual";
	readonly source: MessageSource;
	readonly messageId: string;
}

/** A message to scroll to: an item in the DOM, or one of a source's. */
type Target = HTMLElement | VirtualTarget;

const isVirtual = (target: Target): target is VirtualTarget => "kind" in target;

interface MessageScrollerApi extends MessageScrollerCommands {
	/** What runs the log where there is no DOM; `null` in a browser. */
	readonly drawn: DrawnScroller | null;
	readonly rootId: string;
	readonly viewportId: string;
	readonly contentId: string;
	readonly spacerId: string;
	readonly pending: ReadSignal<boolean>;
	readonly scrollable: ReadSignal<MessageScrollerScrollable>;
	readonly autoscrolling: ReadSignal<boolean>;
	readonly visibility: ReadSignal<MessageScrollerVisibilityState>;
	setPreserveScrollOnPrepend(preserve: boolean): void;
	/** The viewport is mounted: hide it until the default position applies. */
	attach(): void;
	handleContentChange(): void;
	handleResize(): void;
	syncAfterScroll(): void;
	userScrollIntent(): void;
	registerMessage(
		messageId: string,
		element: HTMLElement | null,
		previous: HTMLElement | null,
	): void;
	observeVisibility(): void;
	unobserveVisibility(): void;
	measureSpacerGap(): void;
	/** Where the first items open, for the window the server renders. */
	readonly opensAtEnd: boolean;
	/** Whether items added above keep the view where it was. */
	preservesPrepend(): boolean;
	/** A block of messages given as data; returns its removal. */
	registerSource(source: MessageSource): () => void;
	/** Whether a block of messages given as data is in the log. */
	readonly virtualized: ReadSignal<boolean>;
	/** A source's messages changed; call once the DOM holds them. */
	handleSourceChange(source: MessageSource, change: SourceChange): void;
	dispose(): void;
}

const MessageScrollerContext = createContext<MessageScrollerApi | undefined>(
	"MessageScroller",
	undefined,
);

function useContext(part: string): MessageScrollerApi {
	const api = inject(MessageScrollerContext);
	if (api === undefined) {
		throw new Error(`${part} must be used within a MessageScrollerProvider.`);
	}
	return api;
}

export interface MessageScrollerProviderProps {
	/** Follow the end while the reader is there. Default `false`. */
	autoScroll?: boolean;
	/** Where the first items open. Default `"end"`. */
	defaultScrollPosition?: MessageScrollerDefaultScrollPosition;
	/** How far from an edge still counts as at it, in px. Default `8`. */
	scrollEdgeThreshold?: number;
	/** How much of the turn before an anchor stays in view, in px. Default `64`. */
	scrollPreviousItemPeek?: number;
	/** Room kept above a message scrolled to, in px. Default `0`. */
	scrollMargin?: number;
	children?: Parts;
}

// ─── geometry (pure, as the primitive's helpers) ─────────────────────

function itemsOf(
	content: HTMLElement,
	spacer: HTMLElement | null,
): HTMLElement[] {
	return [...content.children].filter(
		(child): child is HTMLElement =>
			child instanceof HTMLElement &&
			child !== spacer &&
			!child.hasAttribute("data-message-scroller-announcer"),
	);
}

/** A block of messages given as data, rather than one item. */
const isBlock = (element: HTMLElement): boolean =>
	element.hasAttribute("data-message-scroller-items");

function pixels(value: string): number {
	const parsed = Number.parseFloat(value);
	return Number.isFinite(parsed) ? parsed : 0;
}

function paddingOf(element: HTMLElement): { start: number; end: number } {
	const style = window.getComputedStyle(element);
	return {
		start: pixels(style.paddingBlockStart || style.paddingTop),
		end: pixels(style.paddingBlockEnd || style.paddingBottom),
	};
}

function gapOf(element: HTMLElement | null): number {
	if (element === null) return 0;
	const style = window.getComputedStyle(element);
	return pixels(style.rowGap === "normal" ? style.gap : style.rowGap);
}

/** An element's top in the viewport's scroll coordinates. */
function offsetIn(element: HTMLElement, viewport: HTMLElement): number {
	return (
		element.getBoundingClientRect().top -
		viewport.getBoundingClientRect().top +
		viewport.scrollTop
	);
}

/** An element's top relative to the viewport's top, on screen. */
function topIn(element: HTMLElement, viewport: HTMLElement): number {
	return (
		element.getBoundingClientRect().top - viewport.getBoundingClientRect().top
	);
}

/** Where the items end, in scroll coordinates, the spacer left out. */
function contentBottom(
	content: HTMLElement,
	spacer: HTMLElement | null,
	viewport: HTMLElement,
): number {
	const padding = paddingOf(content);
	const box = viewport.getBoundingClientRect();
	let bottom = padding.start + padding.end;
	for (const item of itemsOf(content, spacer)) {
		const rect = item.getBoundingClientRect();
		bottom = Math.max(
			bottom,
			rect.bottom - box.top + viewport.scrollTop + padding.end,
		);
	}
	return bottom;
}

const isAnchor = (element: HTMLElement | undefined): boolean =>
	element?.dataset.scrollAnchor === "true";

export const MessageScrollerProvider = component<MessageScrollerProviderProps>(
	(props) => {
		const api = createMessageScroller(props);
		provide<MessageScrollerApi | undefined>(MessageScrollerContext, api);
		onUnmount(() => api.dispose());
		return html`${props.children?.()}`;
	},
);

function createMessageScroller(
	options: Omit<MessageScrollerProviderProps, "children">,
): MessageScrollerApi {
	const autoScroll = options.autoScroll === true;
	const defaultPosition = options.defaultScrollPosition ?? "end";
	const threshold = options.scrollEdgeThreshold ?? EDGE_THRESHOLD;
	const peek = options.scrollPreviousItemPeek ?? PREVIOUS_ITEM_PEEK;
	const margin = options.scrollMargin ?? SCROLL_MARGIN;

	const rootId = uid("message-scroller");
	const viewportId = uid("message-scroller-viewport");
	const contentId = uid("message-scroller-content");
	const spacerId = uid("message-scroller-spacer");

	const { layers } = platform();
	if (layers !== null) {
		const drawn = drawnScroller(layers, {
			viewportId,
			contentId,
			spacerId,
			autoScroll,
			defaultPosition,
			threshold,
			peek,
			margin,
		});
		const nothing = (): void => {};
		return {
			drawn,
			rootId,
			viewportId,
			contentId,
			spacerId,
			pending: drawn.pending,
			scrollable: drawn.scrollable,
			autoscrolling: signal(false),
			visibility: drawn.visibility,
			scrollToEnd: drawn.toEnd,
			scrollToStart: drawn.toStart,
			scrollToMessage: drawn.toMessage,
			setPreserveScrollOnPrepend: drawn.keepOnPrepend,
			attach: nothing,
			handleContentChange: nothing,
			handleResize: nothing,
			syncAfterScroll: nothing,
			userScrollIntent: nothing,
			registerMessage: nothing,
			observeVisibility: drawn.observe,
			unobserveVisibility: drawn.unobserve,
			measureSpacerGap: nothing,
			opensAtEnd: defaultPosition !== "start",
			preservesPrepend: () => true,
			registerSource: () => nothing,
			virtualized: signal(false),
			handleSourceChange: nothing,
			dispose: nothing,
		};
	}

	// Hidden only once the script is there to show it again: false on the
	// server and in the HTML it renders, set by `attach()` on mount.
	const pending = signal(false);
	let waiting = defaultPosition === "end" || defaultPosition === "last-anchor";
	const scrollable = signal<MessageScrollerScrollable>(NOWHERE);
	const autoscrolling = signal(false);
	const visibility = signal<MessageScrollerVisibilityState>(NOTHING_VISIBLE);

	let mode: Mode = autoScroll ? "following-bottom" : "free-scrolling";
	let defaultApplied = false;
	/** Every message: the items in the DOM and those of the sources. */
	let itemCount = 0;
	/** The items in the DOM, blocks of messages left out. */
	let domCount = 0;
	let firstItem: HTMLElement | null = null;
	let lastScrollTop = 0;
	let streamingTurn: Target | null = null;
	let spacerHeight = 0;
	let spacerGap = 0;
	let preserveOnPrepend = true;
	let prependRestore: { target: Target; viewportTop: number } | null = null;
	let pendingMessage: {
		messageId: string;
		options: MessageScrollerScrollOptions | undefined;
	} | null = null;
	let autoscrollTimer: ReturnType<typeof setTimeout> | null = null;
	let stateFrame: number | null = null;
	let visibilityFrame: number | null = null;
	let pendingFrame: number | null = null;
	let visibilityObserver: IntersectionObserver | null = null;
	/** How many components read the visibility; it is watched while any do. */
	let visibilityReaders = 0;
	let watchingVisibility = false;
	const messages = new Map<string, HTMLElement>();
	const visibleIds = new Set<string>();
	const handledAnchors = new WeakSet<HTMLElement>();
	const sources = new Set<MessageSource>();
	/*
	 * A block of messages given as data keeps the reader in place itself: its
	 * window anchors on the row read when a row above it is measured again.
	 * The browser's own scroll anchoring moves the view for that growth first,
	 * a frame earlier, and the window then anchors from the moved offset with
	 * the old sizes: twice the growth. While such a block is in the log, the
	 * viewport turns the browser's anchoring off (`overflow-anchor: none`); a
	 * log of items alone keeps it.
	 *
	 * The items in the DOM are then kept in place here: one that changes
	 * height wholly above the viewport moves the view by as much, as the
	 * browser's anchoring would have. Done by hand rather than by keeping the
	 * browser's anchoring on all but the block, which anchors on an item after
	 * the block once the block's rows are left out and so moves again for a
	 * row, and which Safari does not have.
	 */
	const virtualized = signal(false);
	/**
	 * The items in the DOM watched while a block is in the log, by border-box
	 * height as their observer reports it; `null` until its first report.
	 */
	const heights = new Map<Element, number | null>();
	let resizes: ResizeObserver | null = null;
	/** A jump into virtual messages, aimed again while they get measured. */
	let settling: (() => void) | null = null;
	let settleFrames = 0;
	let settleFrame: number | null = null;

	const byId = (id: string): HTMLElement | null => document.getElementById(id);
	const viewport = (): HTMLElement | null => byId(viewportId);
	const content = (): HTMLElement | null => byId(contentId);
	const spacer = (): HTMLElement | null => byId(spacerId);

	function virtualTotal(): number {
		let total = 0;
		for (const source of sources) total += source.count();
		return total;
	}

	const sourceOf = (element: HTMLElement): MessageSource | undefined =>
		[...sources].find((source) => source.element() === element);

	/**
	 * A message's top, in the viewport's scroll coordinates, and its height:
	 * read from the DOM for an item, from the layout for a message given as
	 * data — built or not. `null` once it has left the log.
	 */
	function boxOf(
		target: Target,
		box: HTMLElement,
	): { top: number; height: number } | null {
		if (!isVirtual(target)) {
			if (!target.isConnected || !content()?.contains(target)) return null;
			return {
				top: offsetIn(target, box),
				height: target.getBoundingClientRect().height,
			};
		}
		const block = target.source.element();
		const index = target.source.indexOf(target.messageId);
		if (block === null || !block.isConnected || index === -1) return null;
		const layout = target.source.layout();
		return {
			top: offsetIn(block, box) + layout.startOf(index),
			height: layout.sizeOf(index),
		};
	}

	/** A message's top relative to the viewport's top, on screen. */
	function screenTop(target: Target, box: HTMLElement): number | null {
		const where = boxOf(target, box);
		return where === null ? null : where.top - box.scrollTop;
	}

	const virtualTarget = (
		source: MessageSource,
		messageId: string,
	): VirtualTarget => ({ kind: "virtual", source, messageId });

	/** A message by its id: an item in the DOM first, then the sources'. */
	function findMessage(messageId: string): Target | undefined {
		const element = messages.get(messageId);
		if (element !== undefined) return element;
		for (const source of sources) {
			if (source.indexOf(messageId) !== -1) {
				return virtualTarget(source, messageId);
			}
		}
		return undefined;
	}

	/** The sources rebuild their windows on a scroll written here. */
	function refreshSources(): void {
		for (const source of sources) source.refresh();
	}

	/**
	 * Aim a jump again for a few frames. A message given as data is placed at
	 * its estimated height until it is built and measured, and so are those
	 * around it: the aim moves as they are. A reader's own scroll ends it.
	 */
	function keepSettling(aim: (() => void) | null): void {
		settling = aim;
		settleFrames = 0;
		if (
			aim === null ||
			sources.size === 0 ||
			settleFrame !== null ||
			typeof requestAnimationFrame === "undefined"
		) {
			return;
		}
		settleFrame = requestAnimationFrame(settleStep);
	}

	function settleStep(): void {
		settleFrame = null;
		const aim = settling;
		if (aim === null) return;
		aim();
		settleFrames += 1;
		if (settleFrames >= SETTLE_FRAMES) settling = null;
		else settleFrame = requestAnimationFrame(settleStep);
	}

	/** Scroll to `top` at once, if it is not there already. */
	function nudge(top: number): void {
		const box = viewport();
		if (box === null) return;
		const target = Math.max(0, top);
		if (Math.abs(box.scrollTop - target) <= 1) return;
		box.scrollTop = target;
		refreshSources();
	}

	function settle(): void {
		waiting = false;
		pending(false);
	}

	function markDefaultApplied(): void {
		defaultApplied = true;
		settle();
	}

	function measure(): MessageScrollerScrollable {
		const box = viewport();
		const list = content();
		if (box === null || list === null) return NOWHERE;
		const bottom = contentBottom(list, spacer(), box);
		return {
			start: box.scrollTop > threshold,
			end: bottom - box.scrollTop - box.clientHeight > threshold,
		};
	}

	function updateMode(edges: MessageScrollerScrollable): void {
		const top = viewport()?.scrollTop ?? 0;
		const scrolledUp = top < lastScrollTop - EPSILON;
		lastScrollTop = top;
		if (
			autoScroll &&
			!edges.end &&
			mode !== "settling-jump" &&
			mode !== "anchored-to-message"
		) {
			mode = "following-bottom";
		} else if (
			mode === "following-bottom" &&
			edges.end &&
			scrolledUp &&
			!autoscrolling()
		) {
			mode = "free-scrolling";
		}
	}

	function commitScrollState(): void {
		const edges = measure();
		updateMode(edges);
		const shown =
			mode === "following-bottom" ? { start: edges.start, end: false } : edges;
		const current = scrollable();
		if (current.start !== shown.start || current.end !== shown.end) {
			scrollable(shown);
		}
	}

	function scheduleStateCommit(): void {
		if (stateFrame !== null) return;
		stateFrame = requestAnimationFrame(() => {
			stateFrame = null;
			commitScrollState();
		});
	}

	function visibleNow(): MessageScrollerVisibilityState {
		const box = viewport();
		const list = content();
		if (box === null || list === null) return NOTHING_VISIBLE;
		const rect = box.getBoundingClientRect();
		const line = rect.top + margin + peek;
		const measured = typeof IntersectionObserver === "undefined";
		const ids: string[] = [];
		let anchor: string | null = null;
		for (const item of itemsOf(list, spacer())) {
			const source = isBlock(item) ? sourceOf(item) : undefined;
			if (source !== undefined) {
				// Read from the layout: most of these messages are not built.
				const seen = visibleInSource(source, item, box, line - rect.top);
				ids.push(...seen.ids);
				if (seen.anchor !== null) anchor = seen.anchor;
				continue;
			}
			const id = item.dataset.messageId;
			if (id === undefined || id === "") continue;
			const anchored = isAnchor(item);
			const box2 = anchored || measured ? item.getBoundingClientRect() : null;
			const seen =
				measured && box2 !== null
					? box2.bottom > line && box2.top < rect.bottom
					: visibleIds.has(id);
			if (seen) ids.push(id);
			if (anchored && box2 !== null && box2.top <= line + EPSILON) anchor = id;
		}
		return ids.length === 0 && anchor === null
			? NOTHING_VISIBLE
			: { currentAnchorId: anchor, visibleMessageIds: ids };
	}

	/**
	 * The messages of a source between the line (`line` px under the
	 * viewport's top) and the viewport's bottom, and its last anchor whose
	 * top has passed the line.
	 */
	function visibleInSource(
		source: MessageSource,
		block: HTMLElement,
		box: HTMLElement,
		line: number,
	): { ids: string[]; anchor: string | null } {
		const layout = source.layout();
		const ids: string[] = [];
		if (layout.count === 0) return { ids, anchor: null };
		// In the block's own coordinates.
		const origin = offsetIn(block, box);
		const from = box.scrollTop + line - origin;
		const to = box.scrollTop + box.clientHeight - origin;
		for (let index = layout.indexAt(from); index < layout.count; index++) {
			const start = layout.startOf(index);
			if (start >= to) break;
			const id = source.idAt(index);
			if (id !== undefined && start + layout.sizeOf(index) > from) ids.push(id);
		}
		let anchor: string | null = null;
		for (let index = layout.indexAt(from + EPSILON); index >= 0; index--) {
			if (layout.startOf(index) > from + EPSILON) continue;
			if (!source.anchorAt(index)) continue;
			anchor = source.idAt(index) ?? null;
			break;
		}
		return { ids, anchor };
	}

	function scheduleVisibilitySync(): void {
		if (!watchingVisibility || visibilityFrame !== null) return;
		visibilityFrame = requestAnimationFrame(() => {
			visibilityFrame = null;
			if (!watchingVisibility) return;
			const next = visibleNow();
			const current = visibility();
			const same =
				next.currentAnchorId === current.currentAnchorId &&
				next.visibleMessageIds.length === current.visibleMessageIds.length &&
				next.visibleMessageIds.every(
					(id, index) => id === current.visibleMessageIds[index],
				);
			if (!same) visibility(next);
		});
	}

	function setAutoscrolling(on: boolean): void {
		if (autoscrollTimer !== null) {
			clearTimeout(autoscrollTimer);
			autoscrollTimer = null;
		}
		if (autoscrolling() !== on) {
			autoscrolling(on);
			commitScrollState();
		}
		if (on) {
			autoscrollTimer = setTimeout(() => {
				autoscrollTimer = null;
				autoscrolling(false);
				commitScrollState();
			}, AUTOSCROLL_MS);
		}
	}

	/**
	 * The room after the items that lets an anchored turn reach the top while
	 * the reply under it is short. Its size goes through the CSSOM, which a
	 * strict Content-Security-Policy allows, unlike a `style` attribute.
	 */
	function setSpacer(height: number): void {
		const element = spacer();
		if (element === null) return;
		const next = Math.max(0, Math.ceil(height));
		if (spacerHeight === next) return;
		spacerHeight = next;
		element.hidden = next === 0;
		element.style.height = `${next}px`;
		element.style.marginTop = next > 0 ? `${-spacerGap}px` : "";
	}

	function scrollViewport(
		top: number,
		how: { behavior?: ScrollBehavior; autoscroll?: boolean } = {},
	): void {
		const box = viewport();
		if (box === null) return;
		const target = Math.max(0, top);
		if (Math.abs(box.scrollTop - target) <= EPSILON) {
			box.scrollTop = target;
			commitScrollState();
			return;
		}
		if (how.autoscroll === true) setAutoscrolling(true);
		box.scrollTo({ top: target, behavior: how.behavior ?? "auto" });
		// An instant scroll is there already: the messages given as data build
		// the window it reaches now, not a frame later on the scroll event.
		if (how.behavior !== "smooth") refreshSources();
		scheduleStateCommit();
	}

	function scrollToStart(
		scrollOptions: MessageScrollerScrollOptions = {},
	): boolean {
		if (viewport() === null) return false;
		keepSettling(null);
		setSpacer(0);
		streamingTurn = null;
		mode = "free-scrolling";
		scrollViewport(0, { behavior: scrollOptions.behavior });
		scheduleVisibilitySync();
		return true;
	}

	function scrollToEnd(
		scrollOptions: MessageScrollerScrollOptions = {},
	): boolean {
		const box = viewport();
		if (box === null) return false;
		setSpacer(0);
		streamingTurn = null;
		mode = autoScroll ? "following-bottom" : "free-scrolling";
		scrollViewport(Math.max(0, box.scrollHeight - box.clientHeight), {
			behavior: scrollOptions.behavior,
			autoscroll: true,
		});
		keepSettling(
			scrollOptions.behavior === "smooth"
				? null
				: () => {
						const now = viewport();
						if (now !== null) nudge(now.scrollHeight - now.clientHeight);
					},
		);
		scheduleVisibilitySync();
		return true;
	}

	function targetTop(
		where: { top: number; height: number },
		box: HTMLElement,
		align: MessageScrollerScrollAlign,
		extra: number,
	): number {
		const offset = where.top;
		const height = where.height;
		const list = spacer()?.parentElement;
		const padding = list ? paddingOf(list) : { start: 0, end: 0 };
		if (align === "center") {
			const room = Math.max(0, box.clientHeight - padding.start - padding.end);
			return offset - padding.start - (room - height) / 2 - extra;
		}
		if (align === "end") {
			return offset - box.clientHeight + height + padding.end + extra;
		}
		if (align === "nearest") {
			const bottom = offset + height;
			const from = box.scrollTop + padding.start;
			const to = box.scrollTop + box.clientHeight - padding.end;
			if (offset >= from && bottom <= to) return box.scrollTop;
			return offset < from
				? offset - padding.start - extra
				: bottom - box.clientHeight + padding.end + extra;
		}
		return offset - padding.start - extra;
	}

	function scrollToElement(
		target: Target,
		scrollOptions: MessageScrollerScrollOptions = {},
		keepPreviousPeek = false,
	): boolean {
		const list = content();
		const box = viewport();
		const where = box === null ? null : boxOf(target, box);
		if (list === null || box === null || where === null) return false;
		const extra =
			(scrollOptions.scrollMargin ?? margin) + (keepPreviousPeek ? peek : 0);
		const align = scrollOptions.align ?? "start";
		const top = targetTop(where, box, align, extra);
		setSpacer(top + box.clientHeight - contentBottom(list, spacer(), box));
		prependRestore = { target, viewportTop: where.top - box.scrollTop };
		mode = keepPreviousPeek ? "anchored-to-message" : "settling-jump";
		streamingTurn = keepPreviousPeek ? target : null;
		scrollViewport(top, { behavior: scrollOptions.behavior });
		// An anchored turn is aimed again on every resize (`reanchor`); a jump
		// to a message given as data, while the messages around it get measured.
		keepSettling(
			keepPreviousPeek ||
				!isVirtual(target) ||
				scrollOptions.behavior === "smooth"
				? null
				: () => {
						const now = viewport();
						const place = now === null ? null : boxOf(target, now);
						if (now === null || place === null || mode !== "settling-jump") {
							settling = null;
							return;
						}
						const aim = targetTop(place, now, align, extra);
						setSpacer(
							aim + now.clientHeight - contentBottom(list, spacer(), now),
						);
						nudge(aim);
					},
		);
		scheduleVisibilitySync();
		return true;
	}

	/** Keep the anchored turn in place while the reply under it grows. */
	function reanchor(): boolean {
		const turn = streamingTurn;
		const box = viewport();
		if (
			turn === null ||
			box === null ||
			boxOf(turn, box) === null ||
			mode !== "anchored-to-message"
		) {
			return false;
		}
		// NAMED DEVIATION — a viewport without a height of its own grows with
		// its content, spacer included, and the primitive re-anchoring there
		// grows the spacer on every resize, without end. Once nothing scrolls,
		// the spacer only makes the viewport taller: drop it and stop anchoring.
		if (spacerHeight > 0 && box.scrollHeight <= box.clientHeight + EPSILON) {
			setSpacer(0);
			streamingTurn = null;
			mode = "free-scrolling";
			return false;
		}
		return scrollToElement(turn, { align: "start" }, true);
	}

	function scrollToMessage(
		messageId: string,
		scrollOptions?: MessageScrollerScrollOptions,
	): boolean {
		const target = findMessage(messageId);
		if (target !== undefined) {
			markDefaultApplied();
			pendingMessage = scrollToElement(target, scrollOptions)
				? null
				: { messageId, options: scrollOptions };
			return true;
		}
		if (itemCount === 0) {
			pendingMessage = { messageId, options: scrollOptions };
			markDefaultApplied();
			return true;
		}
		return false;
	}

	function flushPendingMessage(): boolean {
		const waiting = pendingMessage;
		if (waiting === null) return false;
		const target = findMessage(waiting.messageId);
		if (target === undefined || !scrollToElement(target, waiting.options)) {
			return false;
		}
		pendingMessage = null;
		markDefaultApplied();
		return true;
	}

	function restorePrepend(): boolean {
		const restore = prependRestore;
		const box = viewport();
		const now =
			box === null || restore === null ? null : screenTop(restore.target, box);
		if (restore === null || box === null || now === null) return false;
		const delta = now - restore.viewportTop;
		if (Math.abs(delta) <= EPSILON) return false;
		box.scrollTop += delta;
		refreshSources();
		restore.viewportTop = screenTop(restore.target, box) ?? restore.viewportTop;
		scheduleStateCommit();
		scheduleVisibilitySync();
		return true;
	}

	/** The first item on screen, to hold in place when items are prepended. */
	function recordFirstVisible(): void {
		const list = content();
		const box = viewport();
		if (list === null || box === null) {
			prependRestore = null;
			return;
		}
		const rect = box.getBoundingClientRect();
		// The messages given as data hold their own place: their list anchors
		// what the reader looks at by key.
		const first = itemsOf(list, spacer()).find((item) => {
			if (!item.dataset.messageId || isBlock(item)) return false;
			const itemRect = item.getBoundingClientRect();
			return itemRect.bottom > rect.top && itemRect.top < rect.bottom;
		});
		prependRestore =
			first === undefined
				? null
				: { target: first, viewportTop: topIn(first, box) };
	}

	function applyDefaultPosition(): boolean {
		if (defaultApplied || itemCount === 0) return false;
		let done = false;
		if (defaultPosition === "last-anchor") {
			const list = content();
			const box = viewport();
			const last = list === null ? undefined : lastAnchor(list);
			const where =
				box === null || last === undefined ? null : boxOf(last, box);
			if (
				list === null ||
				box === null ||
				last === undefined ||
				where === null
			) {
				done = scrollToEnd({ behavior: "auto" });
			} else {
				done =
					contentBottom(list, spacer(), box) - where.top <= box.clientHeight
						? scrollToEnd({ behavior: "auto" })
						: scrollToElement(last, { align: "start" }, true);
			}
		} else {
			done =
				defaultPosition === "end"
					? scrollToEnd({ behavior: "auto" })
					: scrollToStart({ behavior: "auto" });
		}
		if (done) markDefaultApplied();
		return done;
	}

	/** The last anchored message, the sources' included, in document order. */
	function lastAnchor(list: HTMLElement): Target | undefined {
		const items = itemsOf(list, spacer());
		for (let at = items.length - 1; at >= 0; at--) {
			const item = items[at];
			if (item === undefined) continue;
			const source = isBlock(item) ? sourceOf(item) : undefined;
			if (source === undefined) {
				if (isAnchor(item)) return item;
				continue;
			}
			for (let index = source.count() - 1; index >= 0; index--) {
				const id = source.idAt(index);
				if (id !== undefined && source.anchorAt(index)) {
					return virtualTarget(source, id);
				}
			}
		}
		return undefined;
	}

	/** Watch `items` for height changes while a block is in the log. */
	function watchHeights(items: readonly HTMLElement[]): void {
		if (sources.size === 0 || typeof ResizeObserver === "undefined") {
			resizes?.disconnect();
			resizes = null;
			heights.clear();
			return;
		}
		const watched = resizes ?? new ResizeObserver(keepAboveInPlace);
		resizes = watched;
		const current = new Set<Element>(items);
		for (const item of heights.keys()) {
			if (current.has(item)) continue;
			watched.unobserve(item);
			heights.delete(item);
		}
		for (const item of items) {
			if (heights.has(item)) continue;
			// The first report, due once observed, is the baseline: every
			// height compared is the same box, read the same way.
			heights.set(item, null);
			watched.observe(item, { box: "border-box" });
		}
	}

	/**
	 * Items that changed height wholly above the viewport move the view by as
	 * much, in the frame they were laid out in. In document order: an item's
	 * top before the change is its top now less what changed above it. The
	 * border box is observed, so padding and borders count as content does.
	 */
	function keepAboveInPlace(entries: readonly ResizeObserverEntry[]): void {
		const box = viewport();
		const list = content();
		if (box === null || list === null) return;
		const sizes = new Map<Element, number>();
		for (const entry of entries) {
			const size = entry.borderBoxSize?.[0];
			sizes.set(
				entry.target,
				size?.blockSize ?? entry.target.getBoundingClientRect().height,
			);
		}
		let shift = 0;
		for (const item of itemsOf(list, spacer())) {
			const height = sizes.get(item);
			const before = heights.get(item);
			if (height === undefined || before === undefined) continue;
			heights.set(item, height);
			if (before === null) continue;
			if (topIn(item, box) - shift + before <= EPSILON) {
				shift += height - before;
			}
		}
		if (Math.abs(shift) > EPSILON) box.scrollTop += shift;
	}

	function handleContentChange(): void {
		const list = content();
		if (list === null) return;
		// The blocks of messages given as data report their own changes.
		const items = itemsOf(list, spacer()).filter((item) => !isBlock(item));
		watchHeights(items);
		const before = itemCount;
		const domBefore = domCount;
		const previousFirst = firstItem;
		domCount = items.length;
		itemCount = domCount + virtualTotal();
		firstItem = items[0] ?? null;
		react();
		recordFirstVisible();
		// No items yet: nothing to wait for before showing the viewport.
		if (!defaultApplied && itemCount === 0) settle();

		function react(): void {
			if (flushPendingMessage()) return;
			if (before === 0) {
				if (
					applyDefaultPosition() ||
					(itemCount > 0 && autoScroll && scrollToEnd({ behavior: "auto" }))
				) {
					return;
				}
				commitScrollState();
				scheduleVisibilitySync();
				return;
			}
			const firstIndex =
				previousFirst === null ? -1 : items.indexOf(previousFirst);
			if (preserveOnPrepend && firstIndex > 0) {
				restorePrepend();
				return;
			}
			if (items.length > domBefore) {
				const fresh = items.slice(domBefore);
				const anchor = fresh.find((item) => isAnchor(item));
				if (anchor !== undefined) {
					const anchors = fresh.filter((item) => isAnchor(item)).length;
					if (autoScroll && mode === "following-bottom" && anchors > 1) {
						scrollToEnd({ behavior: "auto" });
						return;
					}
					scrollToElement(anchor, { align: "start" }, true);
					handledAnchors.add(anchor);
					return;
				}
			}
			if (items.length === domBefore) {
				const anchor = items.find(
					(item) => isAnchor(item) && !handledAnchors.has(item),
				);
				if (anchor !== undefined) {
					scrollToElement(anchor, { align: "start" }, true);
					handledAnchors.add(anchor);
					return;
				}
			}
			if (mode === "following-bottom" && autoScroll) {
				scrollToEnd({ behavior: "auto" });
			} else {
				commitScrollState();
				scheduleVisibilitySync();
			}
		}
	}

	/**
	 * A source's messages changed, as `handleContentChange` for the items in
	 * the DOM. Messages added at its head need nothing here: its list holds
	 * the message the reader looks at by key.
	 */
	function handleSourceChange(
		source: MessageSource,
		change: SourceChange,
	): void {
		if (!sources.has(source)) return;
		const before = itemCount;
		itemCount = domCount + virtualTotal();
		if (flushPendingMessage()) return;
		if (before === 0 || change.reset) {
			if (change.reset) defaultApplied = false;
			if (
				!applyDefaultPosition() &&
				!(itemCount > 0 && autoScroll && scrollToEnd({ behavior: "auto" }))
			) {
				commitScrollState();
				scheduleVisibilitySync();
			}
			if (!defaultApplied && itemCount === 0) settle();
			return;
		}
		const anchors = change.appended.filter((id) =>
			source.anchorAt(source.indexOf(id)),
		);
		const first = anchors[0];
		if (first !== undefined) {
			if (autoScroll && mode === "following-bottom" && anchors.length > 1) {
				scrollToEnd({ behavior: "auto" });
				return;
			}
			scrollToElement(virtualTarget(source, first), { align: "start" }, true);
			return;
		}
		if (
			change.appended.length > 0 &&
			mode === "following-bottom" &&
			autoScroll
		) {
			scrollToEnd({ behavior: "auto" });
			return;
		}
		commitScrollState();
		scheduleVisibilitySync();
	}

	function handleResize(): void {
		if (mode === "following-bottom" && autoScroll) {
			scrollToEnd({ behavior: "auto" });
			return;
		}
		const spacerBefore = spacerHeight;
		if (reanchor()) {
			// The reply has filled the room the spacer kept: follow it from here.
			if (autoScroll && spacerBefore > 0 && spacerHeight === 0) {
				scrollToEnd({ behavior: "auto" });
			}
			return;
		}
		scheduleStateCommit();
		scheduleVisibilitySync();
	}

	function observeVisibility(): void {
		visibilityReaders += 1;
		watchingVisibility = true;
		const box = viewport();
		if (box === null) return;
		if (typeof IntersectionObserver === "undefined") {
			scheduleVisibilitySync();
			return;
		}
		if (visibilityObserver === null) {
			visibilityObserver = new IntersectionObserver(
				(entries) => {
					for (const entry of entries) {
						const target = entry.target;
						if (!(target instanceof HTMLElement)) continue;
						const id = target.dataset.messageId;
						if (id === undefined) continue;
						if (entry.isIntersecting) visibleIds.add(id);
						else visibleIds.delete(id);
					}
					scheduleVisibilitySync();
				},
				{
					root: box,
					rootMargin: `${-(margin + peek)}px 0px 0px 0px`,
					threshold: [0, 0.01, 0.5, 1],
				},
			);
		}
		for (const element of messages.values())
			visibilityObserver.observe(element);
		scheduleVisibilitySync();
	}

	function unobserveVisibility(): void {
		visibilityReaders = Math.max(0, visibilityReaders - 1);
		if (visibilityReaders > 0) return;
		watchingVisibility = false;
		if (visibilityFrame !== null) {
			cancelAnimationFrame(visibilityFrame);
			visibilityFrame = null;
		}
		visibilityObserver?.disconnect();
		visibilityObserver = null;
		visibleIds.clear();
		visibility(NOTHING_VISIBLE);
	}

	return {
		drawn: null,
		rootId,
		viewportId,
		contentId,
		spacerId,
		pending,
		scrollable,
		autoscrolling,
		visibility,
		scrollToEnd,
		scrollToStart,
		scrollToMessage,
		setPreserveScrollOnPrepend(preserve) {
			preserveOnPrepend = preserve;
		},
		attach() {
			if (waiting) pending(true);
		},
		handleContentChange,
		handleResize,
		syncAfterScroll() {
			commitScrollState();
			scheduleVisibilitySync();
			recordFirstVisible();
		},
		userScrollIntent() {
			settling = null;
			if (
				mode === "following-bottom" ||
				mode === "anchored-to-message" ||
				mode === "settling-jump"
			) {
				streamingTurn = null;
				mode = "free-scrolling";
			}
		},
		registerMessage(messageId, element, previous) {
			if (element !== null) {
				messages.set(messageId, element);
				visibilityObserver?.observe(element);
				scheduleVisibilitySync();
				if (pendingMessage?.messageId === messageId && pendingFrame === null) {
					pendingFrame = requestAnimationFrame(() => {
						pendingFrame = null;
						if (flushPendingMessage()) recordFirstVisible();
					});
				}
				return;
			}
			if (previous !== null && messages.get(messageId) === previous) {
				messages.delete(messageId);
				visibleIds.delete(messageId);
				visibilityObserver?.unobserve(previous);
				scheduleVisibilitySync();
			}
		},
		observeVisibility,
		unobserveVisibility,
		dispose() {
			settling = null;
			for (const frame of [
				stateFrame,
				visibilityFrame,
				pendingFrame,
				settleFrame,
			]) {
				if (frame !== null) cancelAnimationFrame(frame);
			}
			if (autoscrollTimer !== null) clearTimeout(autoscrollTimer);
			visibilityObserver?.disconnect();
			resizes?.disconnect();
		},
		measureSpacerGap() {
			// The spacer's negative margin cancels the content's gap above it.
			spacerGap = gapOf(spacer()?.parentElement ?? null);
		},
		opensAtEnd: defaultPosition !== "start",
		preservesPrepend: () => preserveOnPrepend,
		registerSource(source) {
			// Counted by the next change: the content's, when the block mounts.
			sources.add(source);
			virtualized(true);
			return () => {
				sources.delete(source);
				virtualized(sources.size > 0);
				if (sources.size === 0) watchHeights([]);
				if (streamingTurn !== null && isVirtual(streamingTurn)) {
					if (streamingTurn.source === source) streamingTurn = null;
				}
				if (
					prependRestore !== null &&
					isVirtual(prependRestore.target) &&
					prependRestore.target.source === source
				) {
					prependRestore = null;
				}
			};
		},
		virtualized,
		handleSourceChange,
	};
}

// ─── parts ───────────────────────────────────────────────────────────

export interface MessageScrollerProps {
	/**
	 * Inside a provider: the viewport and the buttons. Outside one: the
	 * messages, wrapped in a viewport, a content and an end button.
	 */
	children?: Slot;
	/** Outside a provider: the log's name. Default `"Messages"`. */
	label?: string;
	/** Outside a provider: the end button's name. Default `"Scroll to end"`. */
	jumpLabel?: string;
	class?: Reactive<string>;
}

/**
 * The root. Outside a provider it is nebula's earlier one-call scroller: it
 * makes its own provider (following the end) and lays out the parts itself.
 */
export const MessageScroller = component<MessageScrollerProps>((props) => {
	const outer = inject(MessageScrollerContext);
	const api = outer ?? createMessageScroller({ autoScroll: true });
	if (outer === undefined) {
		provide<MessageScrollerApi | undefined>(MessageScrollerContext, api);
		onUnmount(() => api.dispose());
	}
	const children =
		outer === undefined
			? html`${MessageScrollerViewport({
					label: props.label,
					children: MessageScrollerContent({ children: props.children }),
				})}${MessageScrollerButton({ label: props.jumpLabel })}`
			: slot(props.children);
	return html`<div
		data-slot="message-scroller"
		id="${api.rootId}"
		data-pending-scroll="${() => (api.pending() ? "" : undefined)}"
		data-scrollable="${() => edgesAttribute(api.scrollable())}"
		data-autoscrolling="${() => (api.autoscrolling() ? "" : undefined)}"
		class="${() =>
			cn(
				"group/message-scroller relative flex size-full min-h-0 flex-col overflow-hidden",
				read(props.class),
			)}"
	>${children}</div>`;
});

function edgesAttribute(edges: MessageScrollerScrollable): string | undefined {
	const value = [edges.start ? "start" : "", edges.end ? "end" : ""]
		.filter((part) => part !== "")
		.join(" ");
	return value === "" ? undefined : value;
}

export interface MessageScrollerViewportProps {
	children?: Slot;
	/** The region's name. Default `"Messages"`. */
	label?: string;
	/** Default `"region"`. */
	role?: string;
	/** Keep the view in place when items are added above. Default `true`. */
	preserveScrollOnPrepend?: boolean;
	class?: Reactive<string>;
}

export const MessageScrollerViewport = component<MessageScrollerViewportProps>(
	(props) => {
		const api = useContext("MessageScrollerViewport");
		api.setPreserveScrollOnPrepend(props.preserveScrollOnPrepend !== false);
		let observer: ResizeObserver | undefined;
		let frame = 0;
		let detach: (() => void) | undefined;
		onMount(() => {
			if (api.drawn !== null) {
				detach = api.drawn.attach();
				return;
			}
			api.attach();
			const element = document.getElementById(api.viewportId);
			if (element === null || typeof ResizeObserver !== "function") return;
			observer = new ResizeObserver(() => {
				cancelAnimationFrame(frame);
				frame = requestAnimationFrame(() => api.handleResize());
			});
			observer.observe(element);
		});
		onUnmount(() => {
			detach?.();
			if (api.drawn !== null) return;
			cancelAnimationFrame(frame);
			observer?.disconnect();
		});
		return html`<div
			data-slot="message-scroller-viewport"
			id="${api.viewportId}"
			role="${props.role ?? "region"}"
			aria-label="${props.label ?? "Messages"}"
			tabindex="0"
			data-pending-scroll="${() => (api.pending() ? "" : undefined)}"
			data-scrollable="${() => edgesAttribute(api.scrollable())}"
			data-autoscrolling="${() => (api.autoscrolling() ? "" : undefined)}"
			.style="${() => (api.virtualized() ? "overflow-anchor:none" : "")}"
			class="${() =>
				cn(
					"size-full min-h-0 min-w-0 scroll-fade-b scrollbar-thin scrollbar-gutter-stable overflow-y-auto overscroll-contain contain-content data-autoscrolling:scrollbar-thumb-transparent data-autoscrolling:scrollbar-track-transparent data-pending-scroll:invisible",
					// orbit has no `visibility`.
					api.drawn?.pending() && "opacity-0",
					read(props.class),
				)}"
			@scroll="${() => api.syncAfterScroll()}"
			@wheel="${() => api.userScrollIntent()}"
			@touchmove="${() => api.userScrollIntent()}"
			@keydown="${(event: KeyboardEvent) => {
				if (SCROLL_KEYS.has(event.key)) api.userScrollIntent();
			}}"
		>${slot(props.children)}</div>`;
	},
);

export interface MessageScrollerContentProps {
	children?: Slot;
	/** Default `"log"`, announced politely as messages are added. */
	role?: string;
	/** `aria-busy`, while a reply streams in. */
	busy?: Reactive<boolean>;
	/** Classes for the spacer after the items. */
	spacerClass?: string;
	class?: Reactive<string>;
}

export const MessageScrollerContent = component<MessageScrollerContentProps>(
	(props) => {
		const api = useContext("MessageScrollerContent");
		let mutations: MutationObserver | undefined;
		let resizes: ResizeObserver | undefined;
		let frame = 0;
		onMount(() => {
			if (api.drawn !== null) return;
			const element = document.getElementById(api.contentId);
			if (element === null) return;
			api.measureSpacerGap();
			api.handleContentChange();
			if (typeof MutationObserver === "function") {
				mutations = new MutationObserver(() => api.handleContentChange());
				mutations.observe(element, { childList: true });
			}
			if (typeof ResizeObserver === "function") {
				resizes = new ResizeObserver(() => {
					cancelAnimationFrame(frame);
					frame = requestAnimationFrame(() => api.handleResize());
				});
				resizes.observe(element);
			}
		});
		onUnmount(() => {
			if (api.drawn !== null) return;
			cancelAnimationFrame(frame);
			mutations?.disconnect();
			resizes?.disconnect();
		});
		return html`<div
			data-slot="message-scroller-content"
			id="${api.contentId}"
			role="${props.role ?? "log"}"
			aria-relevant="additions"
			aria-busy="${() => (read(props.busy) === true ? "true" : undefined)}"
			class="${() => cn("flex h-max min-h-full flex-col gap-6", read(props.class))}"
		>${slot(props.children)}<div
				id="${api.spacerId}"
				aria-hidden="true"
				data-message-scroller-spacer=""
				?hidden="${api.drawn === null}"
				.style="${() => api.drawn?.spacerStyle() ?? ""}"
				class="${props.spacerClass ?? ""}"
			></div></div>`;
	},
);

export interface MessageScrollerItemProps {
	children?: Slot;
	/** Names the item for `scrollToMessage` and the visibility state. */
	messageId?: string;
	/**
	 * Scroll this item to the top when it is added — the user's own turn —
	 * rather than following the end. Default `false`.
	 */
	scrollAnchor?: boolean;
	class?: Reactive<string>;
}

/**
 * One turn in the log. `content-visibility: auto` lets the browser skip
 * laying out turns far off screen, which keeps a long conversation cheap.
 */
export const MessageScrollerItem = component<MessageScrollerItemProps>(
	(props) => {
		// Optional: an item built outside a provider's setup still renders.
		const api = inject(MessageScrollerContext);
		const id = uid("message-scroller-item");
		const messageId = props.messageId;
		let element: HTMLElement | null = null;
		const drawn = api?.drawn ?? null;
		if (drawn !== null) {
			onUnmount(
				drawn.add({
					id,
					messageId,
					anchor: () => props.scrollAnchor === true,
				}),
			);
		} else if (api !== undefined && messageId !== undefined) {
			onMount(() => {
				element = document.getElementById(id);
				api.registerMessage(messageId, element, null);
			});
			onUnmount(() => api.registerMessage(messageId, null, element));
		}
		return html`<div
			data-slot="message-scroller-item"
			id="${id}"
			data-message-id="${messageId}"
			data-scroll-anchor="${props.scrollAnchor === true ? "true" : "false"}"
			class="${() =>
				cn(
					"min-w-0 shrink-0 [contain-intrinsic-size:auto_10rem] [content-visibility:auto]",
					read(props.class),
				)}"
		>${slot(props.children)}</div>`;
	},
);

export interface MessageScrollerItemsProps<T> {
	/** The messages, oldest first. */
	items: Reactive<readonly T[]>;
	/**
	 * Each message's id: the key of its row, and the name `scrollToMessage`
	 * and the visibility state know it by.
	 */
	messageId: (item: T) => string;
	/**
	 * Scroll this message to the top when it is added — the user's own turn —
	 * rather than following the end. Default: none.
	 */
	scrollAnchor?: (item: T) => boolean;
	/**
	 * Builds a message's turn. It gets accessors, as `each` gives them: the
	 * row is built once and follows its message as it changes — a reply that
	 * streams in.
	 */
	render: (item: () => T, index: () => number) => Slot;
	/**
	 * The text read out when the message is added. Default: the text of its
	 * row, when it is built — a message added far below the reader is not.
	 */
	textValue?: (item: T) => string;
	/** A message's height until it is measured, in px. Default `160`. */
	estimateSize?: number;
	/** Messages built beyond each edge of the viewport. Default `3`. */
	overscan?: number;
	/** Merged into each message's row classes. */
	itemClass?: Reactive<string>;
	/** Merged into the block's classes. */
	class?: Reactive<string>;
}

/** The viewport the first window assumes, on the server and on the client. */
const ITEMS_VIEWPORT = 960;
/** `MessageScrollerContent`'s own gap (`gap-6`), until the CSS is read. */
const ITEMS_GAP = 24;

interface ItemsData<T> {
	readonly list: readonly T[];
	readonly ids: readonly string[];
	readonly index: ReadonlyMap<string, number>;
}

/**
 * A long conversation, given as data, inside `MessageScrollerContent`: only
 * the messages in view are built, each measured once built.
 *
 * The scroller reaches every message, built or not: it opens at the end,
 * follows a reply that grows while the reader is at the end, scrolls a new
 * anchored turn to the top, finds a message by its id, and counts the
 * messages on screen. A reader who scrolled up keeps the message they read
 * when messages arrive below or the history loads above.
 *
 * Generic, as `SelectItems`, and so a plain function around a component.
 */
export function MessageScrollerItems<T>(
	props: MessageScrollerItemsProps<T>,
): TemplateResult {
	const api = useContext("MessageScrollerItems");

	// Derived on demand and kept while the list is the same.
	let cache: ItemsData<T> | undefined;
	function data(): ItemsData<T> {
		const list = read(props.items);
		if (cache !== undefined && cache.list === list) return cache;
		const ids = list.map((item) => props.messageId(item));
		const index = new Map<string, number>();
		ids.forEach((id, at) => {
			index.set(id, at);
		});
		cache = { list, ids, index };
		return cache;
	}
	const anchored = (item: T | undefined): boolean =>
		item !== undefined && props.scrollAnchor?.(item) === true;

	if (api.drawn !== null) return drawnItems(props, api.drawn, data, anchored);

	const block = component(() => {
		const blockId = uid("message-scroller-items");
		const announcerId = uid("message-scroller-announcer");
		let element: HTMLElement | null = null;
		const container = (): HTMLElement | null => {
			if (element === null || !element.isConnected) {
				element = document.getElementById(blockId);
			}
			return element;
		};
		let gap = ITEMS_GAP;
		const estimate = props.estimateSize ?? 160;

		// The first window, the same on the server and on the client so that
		// hydration adopts it: the last messages when the log opens at the end.
		const opening = untrack(() => data().ids.length);
		const initialOffset = api.opensAtEnd
			? Math.max(0, opening * (estimate + gap) - gap - ITEMS_VIEWPORT)
			: 0;

		const windowed: VirtualList = virtualList({
			container,
			scrollElement: () => document.getElementById(api.viewportId),
			count: () => data().ids.length,
			size: estimate,
			measure: true,
			gap: () => gap,
			overscan: props.overscan ?? 3,
			getKey: (index) => data().ids[index] ?? index,
			initialViewport: ITEMS_VIEWPORT,
			initialOffset,
			anchorAtStart: api.preservesPrepend(),
		});

		const source: MessageSource = {
			element: container,
			count: () => untrack(() => data().ids.length),
			indexOf: (id) => untrack(() => data().index.get(id) ?? -1),
			idAt: (index) => untrack(() => data().ids[index]),
			anchorAt: (index) => untrack(() => anchored(data().list[index])),
			layout: () => windowed.layout(),
			refresh: () => windowed.refresh(),
		};
		const unregister = api.registerSource(source);

		// What changed from one list to the next, told to the scroller once the
		// DOM holds it — as a MutationObserver reports the items in the DOM.
		let known = new Set(untrack(() => data().ids));
		let disposed = false;
		effect(() => {
			const { ids, list } = data();
			untrack(() => {
				const before = known;
				known = new Set(ids);
				let tail = ids.length;
				while (tail > 0 && !before.has(ids[tail - 1] ?? "")) tail -= 1;
				const appended = ids.slice(tail);
				const firstBefore = ids.findIndex((id) => before.has(id));
				const change: SourceChange = {
					appended,
					prepended: firstBefore > 0,
					reset: before.size > 0 && firstBefore === -1 && ids.length > 0,
				};
				const grew =
					appended.length > 0 || change.prepended || before.size !== ids.length;
				if (!grew) return;
				const spoken =
					before.size > 0 && !change.reset
						? appended.map((id) => list[data().index.get(id) ?? -1])
						: [];
				queueMicrotask(() => {
					if (disposed) return;
					api.handleSourceChange(source, change);
					announce(spoken, appended);
				});
			});
		});

		/**
		 * The rows sit inside `aria-live="off"`: the window builds and drops
		 * them as the reader scrolls, which must not be read out as messages
		 * arriving. The messages that do arrive are read out here instead.
		 */
		function announce(
			items: readonly (T | undefined)[],
			ids: readonly string[],
		): void {
			const announcer = document.getElementById(announcerId);
			if (announcer === null || items.length === 0) return;
			const texts: string[] = [];
			items.forEach((item, at) => {
				const text =
					item !== undefined && props.textValue !== undefined
						? props.textValue(item)
						: builtText(ids[at]);
				if (text !== undefined && text.trim() !== "") texts.push(text);
			});
			if (texts.length === 0) return;
			announcer.replaceChildren(
				...texts.map((text) => {
					const line = document.createElement("p");
					line.textContent = text;
					return line;
				}),
			);
		}

		function builtText(id: string | undefined): string | undefined {
			if (id === undefined) return undefined;
			for (const row of container()?.querySelectorAll<HTMLElement>(
				"[data-message-id]",
			) ?? []) {
				if (row.dataset.messageId === id) return row.textContent ?? undefined;
			}
			return undefined;
		}

		onMount(() => {
			// The block inherits the content's gap: read it, then the window.
			const own = container();
			if (own !== null) gap = gapOf(own);
			windowed.attach();
		});
		onUnmount(() => {
			disposed = true;
			unregister();
			windowed.destroy();
		});

		const built = memo((): readonly { id: string; item: T }[] => {
			const { list, ids } = data();
			const out: { id: string; item: T }[] = [];
			for (const entry of windowed.items()) {
				const item = list[entry.index];
				const id = ids[entry.index];
				if (item !== undefined && id !== undefined) out.push({ id, item });
			}
			return out;
		});
		const first = memo(() => windowed.items()[0]?.index ?? 0);
		// The flex gap stands between a spacer and the first or last row.
		const above = memo(() => {
			const head = windowed.items()[0];
			return head === undefined || head.index === 0
				? 0
				: Math.max(0, head.start - gap);
		});
		const below = memo(() => {
			const last = windowed.items().at(-1);
			if (last === undefined || last.index >= data().ids.length - 1) return 0;
			return Math.max(0, windowed.totalSize() - last.start - last.size - gap);
		});
		const spacer = (size: () => number) =>
			html`<div aria-hidden="true" data-message-scroller-gap="" .style="${() => `height:${size()}px`}"></div>`;

		return html`<div
			data-slot="message-scroller-items"
			data-message-scroller-items=""
			id="${blockId}"
			aria-live="off"
			class="${() => cn("flex min-w-0 shrink-0 flex-col [gap:inherit]", read(props.class))}"
		>${() => (above() > 0 ? spacer(above) : null)}${each(
			built,
			(row) => row.id,
			(row, position) => {
				const index = () => first() + position();
				return html`<div
					data-slot="message-scroller-item"
					data-index="${index}"
					data-message-id="${() => row().id}"
					data-scroll-anchor="${() => (anchored(row().item) ? "true" : "false")}"
					class="${() => cn("min-w-0 shrink-0", read(props.itemClass))}"
				>${slot(props.render(() => row().item, index))}</div>`;
			},
		)}${() => (below() > 0 ? spacer(below) : null)}</div><div
			id="${announcerId}"
			data-message-scroller-announcer=""
			class="sr-only"
		></div>`;
	});

	return block();
}

/**
 * `MessageScrollerItems` where there is no DOM: orbit's lazy `each` builds the
 * messages in view, and holds the one read in place by itself.
 */
function drawnItems<T>(
	props: MessageScrollerItemsProps<T>,
	drawn: DrawnScroller,
	data: () => ItemsData<T>,
	anchored: (item: T | undefined) => boolean,
): TemplateResult {
	const { layers } = platform();
	const spoken = signal<readonly string[]>([]);
	return component(() => {
		const blockId = uid("message-scroller-items");
		const rowId = (id: string): string => `${blockId}-${id}`;
		const source: DrawnSource = {
			id: blockId,
			ids: () => untrack(() => data().ids),
			indexOf: (id) => untrack(() => data().index.get(id) ?? -1),
			anchorAt: (index) => untrack(() => anchored(data().list[index])),
		};
		onUnmount(drawn.addSource(source));

		let known = new Set(untrack(() => data().ids));
		effect(() => {
			const { ids, list } = data();
			untrack(() => {
				const before = known;
				known = new Set(ids);
				let tail = ids.length;
				while (tail > 0 && !before.has(ids[tail - 1] ?? "")) tail -= 1;
				const appended = ids.slice(tail);
				const reset = before.size > 0 && tail === 0 && ids.length > 0;
				drawn.sourceChanged(source, { appended, reset });
				if (before.size === 0 || reset || appended.length === 0) return;
				// Once they are laid out: the text of a row is read from it.
				setTimeout(() => {
					const texts = appended.map((id, at) => {
						const item = list[tail + at];
						return item !== undefined && props.textValue !== undefined
							? props.textValue(item)
							: (layers?.textOf(rowId(id)) ?? "");
					});
					spoken(texts.filter((text) => text.trim() !== ""));
				}, 0);
			});
		});

		const Row = component<{ item: () => T; index: () => number }>((row) => {
			const messageId = untrack(() => props.messageId(row.item()));
			const id = rowId(messageId);
			onUnmount(
				drawn.add({
					id,
					messageId,
					anchor: () => untrack(() => anchored(row.item())),
					source,
				}),
			);
			return html`<div
				data-slot="message-scroller-item"
				id="${id}"
				data-message-id="${messageId}"
				data-scroll-anchor="${() => (anchored(row.item()) ? "true" : "false")}"
				class="${() => cn("min-w-0 shrink-0", read(props.itemClass))}"
			>${slot(props.render(row.item, row.index))}</div>`;
		});

		return html`<div
			data-slot="message-scroller-items"
			id="${blockId}"
			aria-live="off"
			class="${() => cn("flex min-w-0 shrink-0 flex-col gap-6", read(props.class))}"
		>${each(
			() => data().list,
			(item) => props.messageId(item),
			(item, index) => Row({ item, index }),
			{ lazy: { estimate: props.estimateSize ?? 160 } },
		)}</div><div data-message-scroller-announcer="" class="sr-only">${() =>
			spoken().map((text) => html`<p>${text}</p>`)}</div>`;
	})();
}

export interface MessageScrollerButtonProps {
	/** Which edge it scrolls to. Default `"end"`. */
	direction?: MessageScrollerButtonDirection;
	/** Default `"smooth"`. */
	behavior?: ScrollBehavior;
	/** Default `"secondary"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"icon-sm"`. */
	size?: ButtonVariants["size"];
	/** The hidden name. Default `"Scroll to end"` / `"Scroll to start"`. */
	label?: string;
	/** Replaces the arrow and the hidden name. */
	children?: Slot;
	onClick?: (event: MouseEvent) => void;
	class?: Reactive<string>;
}

/**
 * Scrolls to an edge while there is more to read that way. Inactive, it is
 * `inert` and out of the tab order, and its classes fade it out.
 */
export const MessageScrollerButton = component<MessageScrollerButtonProps>(
	(props) => {
		const api = useContext("MessageScrollerButton");
		const direction = props.direction ?? "end";
		const variant = props.variant ?? "secondary";
		const size = props.size ?? "icon-sm";
		const active = (): boolean => {
			const edges = api.scrollable();
			return direction === "start" ? edges.start : edges.end;
		};
		function onClick(event: MouseEvent): void {
			if (!active()) return;
			props.onClick?.(event);
			if (event.defaultPrevented) return;
			if (api.drawn === null) {
				const target = event.currentTarget;
				if (target instanceof HTMLElement) target.blur();
			}
			const behavior = props.behavior ?? "smooth";
			if (direction === "start") api.scrollToStart({ behavior });
			else api.scrollToEnd({ behavior });
		}
		const label =
			props.label ??
			(direction === "end" ? "Scroll to end" : "Scroll to start");
		return html`<button
			type="button"
			data-slot="message-scroller-button"
			data-direction="${direction}"
			data-variant="${variant}"
			data-size="${size}"
			data-active="${() => (active() ? "true" : "false")}"
			?inert="${() => !active()}"
			tabindex="${() => (active() ? undefined : "-1")}"
			class="${() =>
				cn(
					buttonVariants({ variant, size }),
					"absolute inset-s-1/2 -translate-x-1/2 border-border bg-background text-foreground transition-[translate,scale,opacity] duration-200 hover:bg-muted hover:text-foreground data-[active=false]:pointer-events-none data-[active=false]:scale-95 data-[active=false]:opacity-0 data-[active=false]:duration-400 data-[active=false]:ease-[cubic-bezier(0.7,0,0.84,0)] data-[active=true]:translate-y-0 data-[active=true]:scale-100 data-[active=true]:opacity-100 data-[active=true]:ease-[cubic-bezier(0.23,1,0.32,1)] data-[direction=end]:bottom-4 data-[direction=end]:data-[active=false]:translate-y-full data-[direction=start]:top-4 data-[direction=start]:data-[active=false]:-translate-y-full rtl:translate-x-1/2 data-[direction=start]:[&_svg]:rotate-180",
					read(props.class),
				)}"
			@click="${onClick}"
		>${
			props.children === undefined
				? html`${ArrowDownIcon()}<span class="sr-only">${label}</span>`
				: slot(props.children)
		}</button>`;
	},
);

// ─── hooks ───────────────────────────────────────────────────────────

/*
 * NAMED DEVIATION — the primitive's hooks subscribe through React's
 * `useSyncExternalStore`. Here they are plain functions called during a
 * component's setup, inside the provider: the commands are returned as they
 * are, the states as signals that bindings read. Visibility is watched from
 * the first call until the calling component unmounts, as React's
 * subscription lasts while a component listens (no React).
 */

/** The scroll commands of the enclosing provider. */
export function useMessageScroller(): MessageScrollerCommands {
	const api = useContext("useMessageScroller");
	return {
		scrollToEnd: api.scrollToEnd,
		scrollToStart: api.scrollToStart,
		scrollToMessage: api.scrollToMessage,
	};
}

/** Whether there is more to read above and below, as a signal. */
export function useMessageScrollerScrollable(): ReadSignal<MessageScrollerScrollable> {
	return useContext("useMessageScrollerScrollable").scrollable;
}

/** The messages on screen and the current anchor, as a signal. */
export function useMessageScrollerVisibility(): ReadSignal<MessageScrollerVisibilityState> {
	const api = useContext("useMessageScrollerVisibility");
	onMount(() => api.observeVisibility());
	onUnmount(() => api.unobserveVisibility());
	return api.visibility;
}

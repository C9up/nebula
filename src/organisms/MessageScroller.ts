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
 *   the viewport's classes hide, so the log never flashes at the top.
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
	html,
	inject,
	onMount,
	onUnmount,
	provide,
	type ReadSignal,
	signal,
} from "@c9up/aurora";
import { type ButtonVariants, buttonVariants } from "../atoms/Button.js";
import { type Parts, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { ArrowDownIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";

export type MessageScrollerDefaultScrollPosition =
	| "start"
	| "end"
	| "last-anchor";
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

interface MessageScrollerApi extends MessageScrollerCommands {
	readonly rootId: string;
	readonly viewportId: string;
	readonly contentId: string;
	readonly spacerId: string;
	readonly pending: ReadSignal<boolean>;
	readonly scrollable: ReadSignal<MessageScrollerScrollable>;
	readonly autoscrolling: ReadSignal<boolean>;
	readonly visibility: ReadSignal<MessageScrollerVisibilityState>;
	setPreserveScrollOnPrepend(preserve: boolean): void;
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
			child instanceof HTMLElement && child !== spacer,
	);
}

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

	const pending = signal(
		defaultPosition === "end" || defaultPosition === "last-anchor",
	);
	const scrollable = signal<MessageScrollerScrollable>(NOWHERE);
	const autoscrolling = signal(false);
	const visibility = signal<MessageScrollerVisibilityState>(NOTHING_VISIBLE);

	let mode: Mode = autoScroll ? "following-bottom" : "free-scrolling";
	let defaultApplied = false;
	let itemCount = 0;
	let firstItem: HTMLElement | null = null;
	let lastScrollTop = 0;
	let streamingTurn: HTMLElement | null = null;
	let spacerHeight = 0;
	let spacerGap = 0;
	let preserveOnPrepend = true;
	let prependRestore: { element: HTMLElement; viewportTop: number } | null =
		null;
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

	const byId = (id: string): HTMLElement | null => document.getElementById(id);
	const viewport = (): HTMLElement | null => byId(viewportId);
	const content = (): HTMLElement | null => byId(contentId);
	const spacer = (): HTMLElement | null => byId(spacerId);

	function markDefaultApplied(): void {
		defaultApplied = true;
		pending(false);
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
		scheduleStateCommit();
	}

	function scrollToStart(
		scrollOptions: MessageScrollerScrollOptions = {},
	): boolean {
		if (viewport() === null) return false;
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
		scheduleVisibilitySync();
		return true;
	}

	function targetTop(
		element: HTMLElement,
		box: HTMLElement,
		align: MessageScrollerScrollAlign,
		extra: number,
	): number {
		const offset = offsetIn(element, box);
		const height = element.getBoundingClientRect().height;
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
		element: HTMLElement,
		scrollOptions: MessageScrollerScrollOptions = {},
		keepPreviousPeek = false,
	): boolean {
		const list = content();
		const box = viewport();
		if (list === null || box === null || !list.contains(element)) return false;
		const extra =
			(scrollOptions.scrollMargin ?? margin) + (keepPreviousPeek ? peek : 0);
		const top = targetTop(element, box, scrollOptions.align ?? "start", extra);
		setSpacer(top + box.clientHeight - contentBottom(list, spacer(), box));
		prependRestore = { element, viewportTop: topIn(element, box) };
		mode = keepPreviousPeek ? "anchored-to-message" : "settling-jump";
		streamingTurn = keepPreviousPeek ? element : null;
		scrollViewport(top, { behavior: scrollOptions.behavior });
		scheduleVisibilitySync();
		return true;
	}

	/** Keep the anchored turn in place while the reply under it grows. */
	function reanchor(): boolean {
		const turn = streamingTurn;
		if (turn === null || !turn.isConnected || mode !== "anchored-to-message") {
			return false;
		}
		// NAMED DEVIATION — a viewport without a height of its own grows with
		// its content, spacer included, and the primitive re-anchoring there
		// grows the spacer on every resize, without end. Once nothing scrolls,
		// the spacer only makes the viewport taller: drop it and stop anchoring.
		const box = viewport();
		if (
			box !== null &&
			spacerHeight > 0 &&
			box.scrollHeight <= box.clientHeight + EPSILON
		) {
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
		const element = messages.get(messageId);
		if (element !== undefined) {
			markDefaultApplied();
			pendingMessage = scrollToElement(element, scrollOptions)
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
		const element = messages.get(waiting.messageId);
		if (element === undefined || !scrollToElement(element, waiting.options)) {
			return false;
		}
		pendingMessage = null;
		markDefaultApplied();
		return true;
	}

	function restorePrepend(): boolean {
		const restore = prependRestore;
		const box = viewport();
		if (restore === null || box === null || !restore.element.isConnected) {
			return false;
		}
		const delta = topIn(restore.element, box) - restore.viewportTop;
		if (Math.abs(delta) <= EPSILON) return false;
		box.scrollTop += delta;
		restore.viewportTop = topIn(restore.element, box);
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
		const first = itemsOf(list, spacer()).find((item) => {
			if (!item.dataset.messageId) return false;
			const itemRect = item.getBoundingClientRect();
			return itemRect.bottom > rect.top && itemRect.top < rect.bottom;
		});
		prependRestore =
			first === undefined
				? null
				: { element: first, viewportTop: topIn(first, box) };
	}

	function applyDefaultPosition(): boolean {
		if (defaultApplied || itemCount === 0) return false;
		let done = false;
		if (defaultPosition === "last-anchor") {
			const list = content();
			const box = viewport();
			const items = list === null ? [] : itemsOf(list, spacer());
			const last = [...items].reverse().find((item) => isAnchor(item));
			if (list === null || box === null || last === undefined) {
				done = scrollToEnd({ behavior: "auto" });
			} else {
				done =
					contentBottom(list, spacer(), box) - offsetIn(last, box) <=
					box.clientHeight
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

	function handleContentChange(): void {
		const list = content();
		if (list === null) return;
		const items = itemsOf(list, spacer());
		const before = itemCount;
		const previousFirst = firstItem;
		itemCount = items.length;
		firstItem = items[0] ?? null;
		react();
		recordFirstVisible();
		// No items yet: nothing to wait for before showing the viewport.
		if (!defaultApplied && itemCount === 0) pending(false);

		function react(): void {
			if (flushPendingMessage()) return;
			if (before === 0) {
				if (
					applyDefaultPosition() ||
					(items.length > 0 && autoScroll && scrollToEnd({ behavior: "auto" }))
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
			if (items.length > before) {
				const fresh = items.slice(before);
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
			if (items.length === before) {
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
		handleContentChange,
		handleResize,
		syncAfterScroll() {
			commitScrollState();
			scheduleVisibilitySync();
			recordFirstVisible();
		},
		userScrollIntent() {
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
			for (const frame of [stateFrame, visibilityFrame, pendingFrame]) {
				if (frame !== null) cancelAnimationFrame(frame);
			}
			if (autoscrollTimer !== null) clearTimeout(autoscrollTimer);
			visibilityObserver?.disconnect();
		},
		measureSpacerGap() {
			// The spacer's negative margin cancels the content's gap above it.
			spacerGap = gapOf(spacer()?.parentElement ?? null);
		},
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
		onMount(() => {
			const element = document.getElementById(api.viewportId);
			if (element === null || typeof ResizeObserver !== "function") return;
			observer = new ResizeObserver(() => {
				cancelAnimationFrame(frame);
				frame = requestAnimationFrame(() => api.handleResize());
			});
			observer.observe(element);
		});
		onUnmount(() => {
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
			class="${() =>
				cn(
					"size-full min-h-0 min-w-0 scroll-fade-b scrollbar-thin scrollbar-gutter-stable overflow-y-auto overscroll-contain contain-content data-autoscrolling:scrollbar-thumb-transparent data-autoscrolling:scrollbar-track-transparent data-pending-scroll:invisible",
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
				hidden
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
		if (api !== undefined && messageId !== undefined) {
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
			const target = event.currentTarget;
			if (target instanceof HTMLElement) target.blur();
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

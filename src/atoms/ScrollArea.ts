/**
 * ScrollArea - a scroll container with redrawn scrollbars, as Radix draws them.
 *
 * The viewport scrolls natively: the wheel, touch with its momentum, the
 * keyboard and screen readers act on a real overflow box, and nothing here
 * handles a wheel or a touch. What is redrawn is only the bar: a track and a
 * thumb whose size and position the script sets from the viewport's scroll
 * metrics (as element styles, never in the server's HTML), with a draggable
 * thumb and a click on the track.
 *
 * Before the script runs, the server's markup is a plain scrolling box with
 * the native thin scrollbar of `scrollAreaClasses`. Once mounted, the native
 * bars are hidden and the drawn ones take over; on a coarse pointer the drawn
 * bars never take a touch, so scrolling the content by touch is untouched.
 *
 * `ScrollBar` is shadcn's part: put one inside a `ScrollArea` to draw a bar
 * of that orientation, e.g. `orientation: "horizontal"` for a row that
 * scrolls sideways. Without any, the area draws the bar of its own
 * `orientation`.
 */

import {
	component,
	createContext,
	effect,
	html,
	inject,
	onMount,
	provide,
	signal,
	untrack,
} from "@c9up/aurora";
import { type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { type Reactive, read, readOr } from "../lib/props.js";

// The container is also shadcn's viewport, so it carries the viewport's
// focus ring: a scrollable box is a tab stop in current browsers.
export const scrollAreaClasses = cn(
	"relative overflow-auto transition-[color,box-shadow] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1",
	"[scrollbar-width:thin] [scrollbar-color:var(--border)_transparent]",
	"[&::-webkit-scrollbar]:w-2.5 [&::-webkit-scrollbar]:h-2.5",
	"[&::-webkit-scrollbar-track]:bg-transparent",
	"[&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:border-2 [&::-webkit-scrollbar-thumb]:border-solid [&::-webkit-scrollbar-thumb]:border-transparent [&::-webkit-scrollbar-thumb]:bg-border [&::-webkit-scrollbar-thumb]:bg-clip-content",
);

export type ScrollAreaType = "hover" | "scroll" | "auto" | "always";
export type ScrollBarOrientation = "vertical" | "horizontal";

/** The smallest a thumb gets, in pixels, so it stays easy to grab. */
const MIN_THUMB = 18;
/** Below this, a difference of sizes is rounding, not something to scroll. */
const OVERFLOW_EPSILON = 1;

interface Metrics {
	scrollWidth: number;
	scrollHeight: number;
	clientWidth: number;
	clientHeight: number;
	scrollLeft: number;
	scrollTop: number;
}

const NO_METRICS: Metrics = {
	scrollWidth: 0,
	scrollHeight: 0,
	clientWidth: 0,
	clientHeight: 0,
	scrollLeft: 0,
	scrollTop: 0,
};

interface ScrollAreaApi {
	viewport: () => HTMLElement | null;
	metrics: () => Metrics;
	enhanced: () => boolean;
	hasBar: (orientation: ScrollBarOrientation) => boolean;
	overflows: (orientation: ScrollBarOrientation) => boolean;
	shown: (orientation: ScrollBarOrientation) => boolean;
	setDragging: (dragging: boolean) => void;
	setBarHover: (hovering: boolean) => void;
	rtl: () => boolean;
}

const ScrollAreaContext = createContext<ScrollAreaApi>("ScrollArea");

export interface ScrollAreaProps {
	children?: Slot;
	/**
	 * Which axis may scroll. Default `"vertical"`. A `ScrollBar` of the other
	 * orientation placed inside also lets that axis scroll, as in shadcn.
	 */
	orientation?: Reactive<"vertical" | "horizontal" | "both">;
	/**
	 * When the drawn bars show, as Radix: `"hover"` (default) while the
	 * pointer is over the area, `"scroll"` while it scrolls, `"auto"` while
	 * there is something to scroll, `"always"`. `"hover"` also shows the bar
	 * while the area scrolls, as there is no hover on touch.
	 */
	type?: Reactive<ScrollAreaType>;
	/** Milliseconds before a bar hides again, for `hover` and `scroll`. Default 600. */
	scrollHideDelay?: Reactive<number>;
	class?: Reactive<string>;
}

const HIDE_NATIVE =
	"[scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&::-webkit-scrollbar]:size-0";

export const ScrollArea = component<ScrollAreaProps>((props) => {
	const viewportId = uid("scroll-area-viewport");
	const viewportEl = signal<HTMLElement | null>(null);
	const enhanced = signal(false);
	const metrics = signal<Metrics>(NO_METRICS);
	const rtl = signal(false);
	const hovering = signal(false);
	const scrolling = signal(false);
	const barHover = signal(false);
	const dragging = signal(false);
	const registered = signal({ vertical: 0, horizontal: 0 });

	const orientation = (): "vertical" | "horizontal" | "both" =>
		readOr(props.orientation, "vertical");
	const type = (): ScrollAreaType => readOr(props.type, "hover");
	const hideDelay = (): number => readOr(props.scrollHideDelay, 600);

	const hasBar = (which: ScrollBarOrientation): boolean => {
		const axis = orientation();
		if (which === "vertical") {
			return axis !== "horizontal" || registered().vertical > 0;
		}
		return axis !== "vertical" || registered().horizontal > 0;
	};

	const overflows = (which: ScrollBarOrientation): boolean => {
		const m = metrics();
		return which === "vertical"
			? m.scrollHeight - m.clientHeight > OVERFLOW_EPSILON
			: m.scrollWidth - m.clientWidth > OVERFLOW_EPSILON;
	};

	const shown = (which: ScrollBarOrientation): boolean => {
		if (!enhanced()) return false;
		const kind = type();
		if (kind === "always") return true;
		if (!overflows(which)) return false;
		if (kind === "auto") return true;
		if (dragging()) return true;
		if (kind === "scroll") return scrolling() || barHover();
		return hovering() || scrolling() || barHover();
	};

	const timers: { [key: string]: ReturnType<typeof setTimeout> | undefined } =
		{};
	const hold = (key: string, flag: (value: boolean) => void, on: boolean) => {
		clearTimeout(timers[key]);
		if (on) {
			flag(true);
			return;
		}
		timers[key] = setTimeout(() => flag(false), hideDelay());
	};

	const measure = (): void => {
		const el = viewportEl();
		if (el === null) return;
		const next: Metrics = {
			scrollWidth: el.scrollWidth,
			scrollHeight: el.scrollHeight,
			clientWidth: el.clientWidth,
			clientHeight: el.clientHeight,
			scrollLeft: Math.abs(el.scrollLeft),
			scrollTop: el.scrollTop,
		};
		const prev = untrack(() => metrics());
		if (
			prev.scrollWidth !== next.scrollWidth ||
			prev.scrollHeight !== next.scrollHeight ||
			prev.clientWidth !== next.clientWidth ||
			prev.clientHeight !== next.clientHeight ||
			prev.scrollLeft !== next.scrollLeft ||
			prev.scrollTop !== next.scrollTop
		) {
			metrics(next);
		}
	};

	const api: ScrollAreaApi = {
		viewport: () => viewportEl(),
		metrics: () => metrics(),
		enhanced: () => enhanced(),
		hasBar,
		overflows,
		shown,
		rtl: () => rtl(),
		setDragging: (value) => dragging(value),
		setBarHover: (value) => hold("bar", (v) => barHover(v), value),
	};
	provide<ScrollAreaApi>(ScrollAreaContext, api);

	onMount(() => {
		const el = document.getElementById(viewportId);
		if (el === null) return;
		viewportEl(el);
		rtl(getComputedStyle(el).direction === "rtl");
		measure();
		// The bars among the children, but not those of a nested area.
		const root = el.parentElement;
		const own = Array.from(
			el.querySelectorAll<HTMLElement>("[data-slot=scroll-area-scrollbar]"),
		).filter((bar) => bar.closest("[data-slot=scroll-area]") === root);
		registered({
			vertical: own.filter((b) => b.dataset.orientation === "vertical").length,
			horizontal: own.filter((b) => b.dataset.orientation === "horizontal")
				.length,
		});
		enhanced(true);
		const unwire = own.flatMap((bar) => {
			const thumb = bar.querySelector<HTMLElement>(
				"[data-slot=scroll-area-thumb]",
			);
			if (thumb === null) return [];
			return [
				wireBar(
					bar,
					thumb,
					bar.dataset.orientation === "horizontal" ? "horizontal" : "vertical",
					api,
				),
			];
		});

		const onScroll = (): void => {
			measure();
			scrolling(true);
			clearTimeout(timers.scroll);
			timers.scroll = setTimeout(() => scrolling(false), hideDelay());
		};
		el.addEventListener("scroll", onScroll, { passive: true });

		let observer: ResizeObserver | undefined;
		let mutations: MutationObserver | undefined;
		if (typeof ResizeObserver !== "undefined") {
			observer = new ResizeObserver(measure);
			observer.observe(el);
			const watchChildren = (): void => {
				observer?.disconnect();
				observer?.observe(el);
				for (const child of Array.from(el.children)) observer?.observe(child);
			};
			watchChildren();
			if (typeof MutationObserver !== "undefined") {
				mutations = new MutationObserver(() => {
					watchChildren();
					measure();
				});
				mutations.observe(el, {
					childList: true,
					subtree: true,
					characterData: true,
				});
			}
		}

		// A scrolling area is a tab stop, so the keyboard can reach it.
		const stopFocus = effect(() => {
			const scrolls = overflows("vertical") || overflows("horizontal");
			if (scrolls) {
				if (!el.hasAttribute("tabindex")) {
					el.setAttribute("tabindex", "0");
					el.setAttribute("data-scroll-focus", "");
				}
			} else if (el.hasAttribute("data-scroll-focus")) {
				el.removeAttribute("tabindex");
				el.removeAttribute("data-scroll-focus");
			}
		});

		return () => {
			el.removeEventListener("scroll", onScroll);
			observer?.disconnect();
			mutations?.disconnect();
			stopFocus?.();
			for (const stop of unwire) stop();
			for (const key of Object.keys(timers)) clearTimeout(timers[key]);
		};
	});

	const axisClass = (): string => {
		const axis = orientation();
		if (axis === "horizontal") return "overflow-x-auto overflow-y-hidden";
		if (axis === "both") return "overflow-auto";
		return "overflow-y-auto overflow-x-hidden";
	};

	const bar = (which: ScrollBarOrientation) =>
		hasBar(which) && registered()[which] === 0
			? html`${AutoScrollBar({ orientation: which })}`
			: null;

	return html`<div
		data-slot="scroll-area"
		class="${() => cn("group/scroll-area relative", read(props.class))}"
		@pointerenter="${(event: PointerEvent) => {
			if (event.pointerType !== "touch")
				hold("hover", (v) => hovering(v), true);
		}}"
		@pointerleave="${(event: PointerEvent) => {
			if (event.pointerType !== "touch")
				hold("hover", (v) => hovering(v), false);
		}}"
	><div
		id="${viewportId}"
		data-slot="scroll-area-viewport"
		class="${() =>
			cn(
				scrollAreaClasses,
				"static size-full max-h-[inherit] max-w-[inherit] rounded-[inherit]",
				axisClass(),
				"group-has-[[data-slot=scroll-area-scrollbar][data-orientation=horizontal]]/scroll-area:overflow-x-auto group-has-[[data-slot=scroll-area-scrollbar][data-orientation=vertical]]/scroll-area:overflow-y-auto",
				enhanced() && HIDE_NATIVE,
			)}"
	>${slot(props.children)}</div>${() =>
		enhanced() ? html`${bar("vertical")}${bar("horizontal")}` : null}</div>`;
});

export interface ScrollBarProps {
	/** Which axis the bar follows. Default `"vertical"`. */
	orientation?: ScrollBarOrientation;
	class?: Reactive<string>;
}

/** Wire one bar element to its area: thumb geometry, drag, track click, state. */
function wireBar(
	bar: HTMLElement,
	thumb: HTMLElement,
	which: ScrollBarOrientation,
	area: ScrollAreaApi,
): () => void {
	const vertical = which === "vertical";
	{
		interface Geometry {
			track: number;
			thumb: number;
			start: number;
			scrollRange: number;
		}
		const geometry = (): Geometry | null => {
			const m = area.metrics();
			const viewSize = vertical ? m.clientHeight : m.clientWidth;
			const contentSize = vertical ? m.scrollHeight : m.scrollWidth;
			if (contentSize - viewSize <= OVERFLOW_EPSILON || viewSize <= 0) {
				return null;
			}
			const cs = getComputedStyle(bar);
			const pad = vertical
				? Number.parseFloat(cs.paddingTop) + Number.parseFloat(cs.paddingBottom)
				: Number.parseFloat(cs.paddingLeft) +
					Number.parseFloat(cs.paddingRight);
			const full = vertical ? bar.clientHeight : bar.clientWidth;
			const track = Math.max(0, full - (Number.isNaN(pad) ? 0 : pad));
			const size = Math.min(
				track,
				Math.max(MIN_THUMB, (track * viewSize) / contentSize),
			);
			return {
				track,
				thumb: size,
				start: vertical ? m.scrollTop : m.scrollLeft,
				scrollRange: contentSize - viewSize,
			};
		};

		const stop = effect(() => {
			const g = geometry();
			if (g === null) {
				thumb.style.display = "none";
				return;
			}
			thumb.style.display = "";
			const offset = (g.start / g.scrollRange) * (g.track - g.thumb);
			const signed = area.rtl() && !vertical ? -offset : offset;
			if (vertical) {
				thumb.style.height = `${g.thumb}px`;
				thumb.style.transform = `translate3d(0, ${signed}px, 0)`;
			} else {
				thumb.style.width = `${g.thumb}px`;
				thumb.style.transform = `translate3d(${signed}px, 0, 0)`;
			}
		});

		const stopState = effect(() => {
			bar.setAttribute("data-state", area.shown(which) ? "visible" : "hidden");
		});

		// Where the thumb's start sits relative to the pointer when grabbed.
		let grab = 0;
		let active = false;
		const pointerAt = (event: PointerEvent): number =>
			vertical ? event.clientY : event.clientX;
		const scrollTo = (event: PointerEvent): void => {
			const view = area.viewport();
			const g = geometry();
			if (view === null || g === null) return;
			const rect = bar.getBoundingClientRect();
			const cs = getComputedStyle(bar);
			let trackStart: number;
			let position: number;
			if (vertical) {
				trackStart = rect.top + Number.parseFloat(cs.paddingTop);
				position = pointerAt(event) - trackStart - grab;
			} else if (area.rtl()) {
				trackStart = rect.right - Number.parseFloat(cs.paddingRight);
				position = trackStart - pointerAt(event) - grab;
			} else {
				trackStart = rect.left + Number.parseFloat(cs.paddingLeft);
				position = pointerAt(event) - trackStart - grab;
			}
			const room = g.track - g.thumb;
			const ratio = room <= 0 ? 0 : Math.min(1, Math.max(0, position / room));
			const target = ratio * g.scrollRange;
			if (vertical) view.scrollTop = target;
			else view.scrollLeft = area.rtl() ? -target : target;
		};

		const onDown = (event: PointerEvent): void => {
			// A touch scrolls the content; the bar is a gauge for it.
			if (event.pointerType === "touch" || event.button !== 0) return;
			const g = geometry();
			if (g === null) return;
			event.preventDefault();
			const thumbRect = thumb.getBoundingClientRect();
			if (event.target instanceof Node && thumb.contains(event.target)) {
				const edge = vertical
					? thumbRect.top
					: area.rtl()
						? thumbRect.right
						: thumbRect.left;
				grab =
					area.rtl() && !vertical
						? edge - event.clientX
						: pointerAt(event) - edge;
			} else {
				grab = g.thumb / 2;
			}
			active = true;
			area.setDragging(true);
			bar.setPointerCapture(event.pointerId);
			scrollTo(event);
		};
		const onMove = (event: PointerEvent): void => {
			if (active) scrollTo(event);
		};
		const onUp = (): void => {
			if (!active) return;
			active = false;
			area.setDragging(false);
		};
		const onEnter = (event: PointerEvent): void => {
			if (event.pointerType !== "touch") area.setBarHover(true);
		};
		const onLeave = (event: PointerEvent): void => {
			if (event.pointerType !== "touch") area.setBarHover(false);
		};
		bar.addEventListener("pointerdown", onDown);
		bar.addEventListener("pointermove", onMove);
		bar.addEventListener("pointerup", onUp);
		bar.addEventListener("pointercancel", onUp);
		bar.addEventListener("lostpointercapture", onUp);
		bar.addEventListener("pointerenter", onEnter);
		bar.addEventListener("pointerleave", onLeave);
		return () => {
			stop?.();
			stopState?.();
			bar.removeEventListener("pointerdown", onDown);
			bar.removeEventListener("pointermove", onMove);
			bar.removeEventListener("pointerup", onUp);
			bar.removeEventListener("pointercancel", onUp);
			bar.removeEventListener("lostpointercapture", onUp);
			bar.removeEventListener("pointerenter", onEnter);
			bar.removeEventListener("pointerleave", onLeave);
		};
	}
}

function scrollBarMarkup(props: ScrollBarProps) {
	const which: ScrollBarOrientation = props.orientation ?? "vertical";
	const vertical = which === "vertical";
	const group =
		"group-has-[[data-slot=scroll-area-scrollbar][data-orientation=";
	return html`<div
		data-slot="scroll-area-scrollbar"
		data-orientation="${which}"
		data-state="hidden"
		aria-hidden="true"
		class="${() =>
			cn(
				"absolute flex p-px transition-opacity duration-150 select-none",
				"data-[state=hidden]:pointer-events-none data-[state=hidden]:opacity-0",
				// A coarse pointer scrolls the content: the bar never takes the touch.
				"[@media(pointer:coarse)]:pointer-events-none",
				vertical
					? `end-0 top-0 bottom-0 w-2.5 flex-col border-s border-s-transparent ${group}horizontal]]/scroll-area:bottom-2.5`
					: `start-0 bottom-0 h-2.5 w-full flex-row border-t border-t-transparent ${group}vertical]]/scroll-area:w-[calc(100%-0.625rem)]`,
				read(props.class),
			)}"
	><div
		data-slot="scroll-area-thumb"
		class="bg-border relative flex-none rounded-full"
	></div></div>`;
}

/**
 * shadcn's `ScrollBar`: a drawn scrollbar for the enclosing `ScrollArea`.
 * Place it among the area's children, in any template; `orientation` picks
 * the axis. It renders only its markup: the area finds it once mounted and
 * wires it.
 */
export const ScrollBar = component<ScrollBarProps>((props) =>
	scrollBarMarkup(props),
);

const AutoScrollBar = component<ScrollBarProps>((props) => {
	const area = inject(ScrollAreaContext);
	const which: ScrollBarOrientation = props.orientation ?? "vertical";
	const id = uid("scroll-area-auto-bar");
	onMount(() => {
		const wrapper = document.getElementById(id);
		const bar = wrapper?.querySelector<HTMLElement>(
			"[data-slot=scroll-area-scrollbar]",
		);
		const thumb = bar?.querySelector<HTMLElement>(
			"[data-slot=scroll-area-thumb]",
		);
		if (!bar || !thumb) return;
		return wireBar(bar, thumb, which, area);
	});
	return html`<div id="${id}" data-slot="scroll-area-autobar" class="contents">${scrollBarMarkup(props)}</div>`;
});

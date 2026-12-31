/**
 * Carousel — a horizontally scrolling strip of slides.
 *
 * shadcn wraps `embla-carousel`, which animates a transform with its own
 * requestAnimationFrame loop and reimplements drag physics on top. nebula uses
 * CSS scroll-snap and `scrollBy`.
 *
 * That is not only smaller, it is better behaved. Native scrolling brings
 * touch momentum, trackpad gestures, the platform's own overscroll, and
 * keyboard scrolling — all things a transform-based carousel has to rebuild
 * and usually gets partly wrong. `scroll-behavior: smooth` handles the
 * animation, and `prefers-reduced-motion` turns it off without a branch here.
 *
 * The strip is a `region` with `aria-roledescription="carousel"`, and slides
 * are `group`s labelled "N of M". A screen reader user otherwise has no way to
 * tell how much is off-screen — the visual affordance of a strip running off
 * the edge carries none of that. When the selected slide changes, a polite
 * live region says "Slide 2 of 5": scrolling moves no focus and changes no
 * markup, so nothing else would be announced.
 *
 * shadcn hands out embla's API through `setApi` and `useCarousel()`. nebula
 * does the same with a `CarouselApi` of signals (the selected index, the
 * count, which arrows can scroll, `scrollTo`/`scrollPrev`/`scrollNext`,
 * `onSelect`) that also answers embla's own names: `selectedScrollSnap`,
 * `scrollSnapList`, `on("select")`.
 *
 * `opts` takes the embla options a scroll strip can honour. `loop` pads the
 * strip with inert copies of the slides (script only: without script the strip
 * is the plain snap strip) and swaps the copy for the real slide once the
 * scroll rests, which looks the same, so nothing rewinds. `autoplay` rotates
 * the strip, holds on hover and focus, stops under `prefers-reduced-motion`,
 * and a `CarouselPlayPause` lets a person stop it (WCAG 2.2.2).
 *
 * There is no drag handling here, and no aurora `@swipe` or `@pan`: a finger
 * scrolls the strip natively, with its momentum and the snap, and either
 * gesture would set a `touch-action` that stops that scroll.
 */

import {
	component,
	createContext,
	debounce,
	html,
	inject,
	memo,
	on,
	onMount,
	onUnmount,
	provide,
	type ReadSignal,
	type Ref,
	ref,
	signal,
	untrack,
} from "@c9up/aurora";
import { type ButtonVariants, buttonVariants } from "../atoms/Button.js";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { ChevronLeftIcon, ChevronRightIcon } from "../lib/icons.js";
import { type Reactive, read } from "../lib/props.js";

/** The events `on` and `off` know, as embla's `select` and `settle`. */
export type CarouselEvent = "select" | "settle";

/**
 * What a Carousel exposes, through `setApi` or `useCarousel()`: shadcn's
 * embla API reduced to what a scroll strip can answer. The state is in
 * signals, and embla's own method names (`selectedScrollSnap`,
 * `scrollSnapList`, `on("select")`) answer too, so shadcn's examples run as
 * written.
 */
export interface CarouselApi {
	readonly orientation: "horizontal" | "vertical";
	/** The snap at the start of the view, from 0. */
	readonly selectedIndex: ReadSignal<number>;
	/** How many slides the strip holds. */
	readonly count: ReadSignal<number>;
	/** How many snaps the strip has: `slidesToScroll` and the end of the strip shape them. */
	readonly snapCount: ReadSignal<number>;
	readonly canScrollPrev: ReadSignal<boolean>;
	readonly canScrollNext: ReadSignal<boolean>;
	/** Whether the autoplay is running (it is paused, not stopped, while hovered or focused). */
	readonly isPlaying: ReadSignal<boolean>;
	/** Scroll so snap `index` (from 0) starts the view. `jump` skips the animation. */
	scrollTo(index: number, jump?: boolean): void;
	scrollPrev(): void;
	scrollNext(): void;
	/** The selected snap, from 0: embla's `selectedScrollSnap()`. */
	selectedScrollSnap(): number;
	/** Each snap's place along the strip, from 0 to 1: embla's `scrollSnapList()`. */
	scrollSnapList(): number[];
	/**
	 * Call `listener` with the new index each time the selection changes.
	 * Returns what removes it.
	 */
	onSelect(listener: (index: number) => void): () => void;
	/** Embla's `on`: call `listener` with the API on each `event`. Returns the API. */
	on(event: CarouselEvent, listener: (api: CarouselApi) => void): CarouselApi;
	/** Embla's `off`: remove a listener given to `on`. Returns the API. */
	off(event: CarouselEvent, listener: (api: CarouselApi) => void): CarouselApi;
	/** Start the autoplay (a no-op without the `autoplay` prop). */
	play(): void;
	/** Stop the autoplay until `play()`. */
	stop(): void;
}

interface CarouselInternals {
	readonly api: CarouselApi;
	/** The scrolling element, which `CarouselContent` binds. */
	readonly trackRef: Ref<HTMLDivElement>;
	readonly horizontal: boolean;
	readonly align: "start" | "center" | "end";
	readonly dragFree: boolean;
	readonly autoplay: boolean;
	/** True once the script has run: a part that needs it shows itself then. */
	readonly ready: ReadSignal<boolean>;
	/** Claim the next slide's position, for its "n of m" label. */
	claimSlide(): number;
	onScroll(): void;
	onScrollEnd(): void;
	/** The user's own play or pause: it also lifts a hover or focus hold. */
	toggle(): void;
	readonly reducedMotion: ReadSignal<boolean>;
}

const CarouselContext = createContext<CarouselInternals>("Carousel");

/**
 * The enclosing Carousel's API, for a part of your own (a counter, dots).
 * Call it during a component's setup, inside `Carousel`.
 */
export function useCarousel(): CarouselApi {
	return inject(CarouselContext).api;
}

/** How long a strip must stay still to count as settled, without `scrollend`. */
const SETTLE_MS = 120;

/** Embla's options that a scroll strip can honour. */
export interface CarouselOptions {
	/** Go from the last slide to the first, and back, with no rewind. Default `false`. */
	loop?: boolean;
	/** Where a selected slide sits in the view. Default `"start"`. */
	align?: "start" | "center" | "end";
	/** Slides one step moves: a number, or `"auto"` for as many as fit. Default `1`. */
	slidesToScroll?: number | "auto";
	/** The snap shown first. Default `0`. */
	startIndex?: number;
	/** Scroll freely: no snapping, the selection follows where the strip rests. Default `false`. */
	dragFree?: boolean;
}

/** The automatic rotation, as embla's Autoplay plugin names it where it can. */
export interface CarouselAutoplayOptions {
	/** Milliseconds between two moves. Default `4000`. */
	delay?: number;
	/** Hold while the pointer is over the carousel. Default `true`. */
	pauseOnHover?: boolean;
	/** Hold while focus is inside the carousel. Default `true`. */
	pauseOnFocus?: boolean;
	/** Stop for good on a pointer press or an arrow key. Default `true`. */
	stopOnInteraction?: boolean;
	/** Start rotating once the page is ready. Default `true`. */
	playOnInit?: boolean;
	/** Stop at the last snap instead of going back to the first. Default `false`; a loop never ends. */
	stopOnLastSnap?: boolean;
}

export interface CarouselProps {
	/** Announced before the slides. */
	label?: string;
	/** What a screen reader calls the region. Default `"carousel"`. */
	roleDescription?: string;
	orientation?: "horizontal" | "vertical";
	/** Embla's options; read once. */
	opts?: CarouselOptions;
	/**
	 * Rotate on its own: `true` for the defaults, a number for the delay in
	 * milliseconds, or the options. Never starts under `prefers-reduced-motion`.
	 * Add a `CarouselPlayPause` so a person can stop it.
	 */
	autoplay?: boolean | number | CarouselAutoplayOptions;
	/** Handed the carousel's API once, when it is ready (mounted and measured). */
	setApi?: (api: CarouselApi) => void;
	/**
	 * What the polite live region says when the selection changes, from the
	 * slide's position (from 1) and the count. Default `"Slide 2 of 5"`.
	 */
	announcement?: (position: number, count: number) => string;
	class?: Reactive<string>;
	children?: Parts;
}

/** Where every snap sits, in scroll coordinates, and the slide each one starts. */
interface Snaps {
	targets: number[];
	slides: number[];
	/** The width of one lap, in a loop; 0 otherwise. */
	period: number;
	/** The furthest the strip can scroll; `Infinity` while it has no layout. */
	max: number;
}

export const Carousel = component<CarouselProps>((props) => {
	const trackRef = ref<HTMLDivElement>();
	const rootRef = ref<HTMLDivElement>();
	const horizontal = props.orientation !== "vertical";
	const options = props.opts ?? {};
	const loop = options.loop === true;
	const align = options.align ?? "start";
	const dragFree = options.dragFree === true;
	const stwOption = options.slidesToScroll ?? 1;
	const auto = normalizeAutoplay(props.autoplay);
	const atStart = signal(true);
	const atEnd = signal(false);
	const slides = signal(0);
	const snapTotal = signal(0);
	const selected = signal(0);
	const announced = signal("");
	const ready = signal(false);
	const wanted = signal(auto?.playOnInit === true);
	const reduced = signal(false);
	const hovering = signal(false);
	const focusing = signal(false);
	const listeners = new Set<(index: number) => void>();
	const events: Record<CarouselEvent, Set<(api: CarouselApi) => void>> = {
		select: new Set(),
		settle: new Set(),
	};
	// Where the last scroll asked for ends, until the strip comes to rest or a
	// person moves it. The animation is still on its way there when the next
	// press comes, so that press counts from here, not from what is on screen.
	let heading: number | undefined;
	// Both end with the carousel: a waiting call is dropped when it unmounts.
	// The first is the fallback where the browser has no `scrollend`, the
	// second the autoplay's next move.
	const settleLater = debounce(() => settle(), SETTLE_MS);
	const moveLater = debounce(() => tick(), auto?.delay ?? 0);

	const playing = memo(() => wanted() && !reduced());
	const rotating = memo(() => playing() && !hovering() && !focusing());

	// Untracked: an app's effect that scrolls or asks for the snaps does not
	// run again because the element arrived or left.
	function track(): HTMLElement | null {
		return untrack(() => trackRef());
	}

	/**
	 * How far the strip is scrolled, as a distance from its start.
	 *
	 * Absolute, because a right-to-left strip scrolls to negative `scrollLeft`
	 * values: without it the start reads as "already at the start" forever.
	 */
	function scrolled(element: HTMLElement): number {
		return Math.abs(horizontal ? element.scrollLeft : element.scrollTop);
	}

	/** The scroll direction's sign: right-to-left strips scroll negative. */
	function sign(element: HTMLElement): 1 | -1 {
		return horizontal && getComputedStyle(element).direction === "rtl" ? -1 : 1;
	}

	function jumpTo(
		element: HTMLElement,
		position: number,
		smooth: boolean,
	): void {
		const distance = position * sign(element);
		const behavior = smooth ? "smooth" : "instant";
		element.scrollTo(
			horizontal ? { left: distance, behavior } : { top: distance, behavior },
		);
	}

	/**
	 * Which arrows are usable, read from the scroll position.
	 *
	 * Derived rather than tracked: the track is a scroll container, so a drag,
	 * a wheel, a trackpad swipe and the buttons all move it, and only the
	 * element knows where it ended up. A loop has no edge.
	 */
	function syncEdges(): void {
		const element = track();
		if (element === null) return;
		if (loop) {
			const open = slides() > 1;
			atStart(!open);
			atEnd(!open);
			return;
		}
		const position = scrolled(element);
		const total = horizontal ? element.scrollWidth : element.scrollHeight;
		const visible = horizontal ? element.clientWidth : element.clientHeight;
		atStart(position <= 1);
		atEnd(position + visible >= total - 1);
	}

	function real(element: HTMLElement): HTMLElement[] {
		return [...element.children].filter(
			(child): child is HTMLElement =>
				child instanceof HTMLElement && !child.hasAttribute("data-clone"),
		);
	}

	/**
	 * The snaps: one every `slidesToScroll` slides, each at the scroll position
	 * that puts its slide where `align` says.
	 *
	 * Without a loop a snap cannot lie past the ends of the strip, so the ones
	 * that would are merged into the last reachable one, as embla trims them.
	 * Without a layout (nothing measured yet) every group is a snap.
	 */
	function snaps(element: HTMLElement): Snaps {
		const own = real(element);
		const first = element.firstElementChild;
		if (own.length === 0 || !(first instanceof HTMLElement)) {
			return {
				targets: [],
				slides: [],
				period: 0,
				max: Number.POSITIVE_INFINITY,
			};
		}
		const place = (item: HTMLElement): number =>
			horizontal ? item.offsetLeft : item.offsetTop;
		const extent = (item: HTMLElement): number =>
			horizontal ? item.offsetWidth : item.offsetHeight;
		const origin = place(first);
		const firstOwn = own[0] ?? first;
		const lastOwn = own[own.length - 1] ?? first;
		const view = horizontal ? element.clientWidth : element.clientHeight;
		const total = horizontal ? element.scrollWidth : element.scrollHeight;
		const measured = view > 0 && total > 0;
		const max =
			measured && !loop ? Math.max(total - view, 0) : Number.POSITIVE_INFINITY;
		const firstSize = extent(firstOwn);
		const step =
			stwOption === "auto"
				? firstSize > 0
					? Math.max(1, Math.floor(view / firstSize))
					: 1
				: Math.max(1, Math.floor(stwOption));
		const targets: number[] = [];
		const startSlides: number[] = [];
		for (let index = 0; index < own.length; index += step) {
			const item = own[index];
			if (item === undefined) break;
			const start = Math.abs(place(item) - origin);
			const room = view - extent(item);
			const shift = align === "center" ? room / 2 : align === "end" ? room : 0;
			let target = start - shift;
			if (!loop) target = Math.min(Math.max(target, 0), max);
			const previous = targets[targets.length - 1];
			if (
				measured &&
				previous !== undefined &&
				Math.abs(previous - target) < 1
			) {
				continue;
			}
			targets.push(target);
			startSlides.push(index);
		}
		let period = 0;
		if (loop) {
			const lastReal = lastOwn;
			const after = lastReal.nextElementSibling;
			const firstReal = firstOwn;
			period =
				after instanceof HTMLElement
					? Math.abs(place(after) - place(firstReal))
					: Math.abs(place(lastReal) - place(firstReal)) + extent(lastReal);
		}
		return { targets, slides: startSlides, period, max };
	}

	function refreshSnaps(): void {
		const element = track();
		if (element === null) return;
		snapTotal(snaps(element).targets.length);
	}

	function emit(event: CarouselEvent): void {
		for (const listener of events[event]) listener(api);
	}

	function select(index: number): void {
		if (index === selected()) return;
		selected(index);
		const element = track();
		const first = element === null ? undefined : snaps(element).slides[index];
		announced(
			(props.announcement ?? slideAnnouncement)((first ?? index) + 1, slides()),
		);
		for (const listener of listeners) listener(index);
		emit("select");
		rearm();
	}

	/**
	 * Read the selection back from where the strip came to rest: the snap
	 * nearest the scroll position.
	 *
	 * A loop first leaves the copies: resting on one, the strip jumps by a
	 * lap to the slide it copies, which looks the same, so there is no rewind.
	 *
	 * NAMED DEVIATION - embla selects a snap and decides itself which snaps
	 * exist; here the snaps are derived from the layout (`slidesToScroll`,
	 * `align`, the ends of the strip), which comes to the same list for the
	 * usual strips.
	 */
	function settle(): void {
		settleLater.cancel();
		const element = track();
		if (element === null) return;
		heading = undefined;
		const found = snaps(element);
		const list = found.targets;
		const origin = list[0];
		if (origin === undefined) return;
		let position = scrolled(element);
		if (loop && found.period > 0) {
			const low = origin - 1;
			const high = origin + found.period - 1;
			if (position < low) {
				position += Math.ceil((low - position) / found.period) * found.period;
				jumpTo(element, position, false);
			} else if (position >= high) {
				position -=
					(Math.floor((position - high) / found.period) + 1) * found.period;
				jumpTo(element, position, false);
			}
		}
		let nearest = 0;
		let best = Math.abs(origin - position);
		list.forEach((target, index) => {
			if (Math.abs(target - position) < best) {
				nearest = index;
				best = Math.abs(target - position);
			}
		});
		if (loop && Math.abs(origin + found.period - position) < best) nearest = 0;
		snapTotal(list.length);
		select(nearest);
		emit("settle");
	}

	function onScroll(): void {
		syncEdges();
		// `scrollend` settles it at once where the browser has it; the timer
		// is the fallback for those that do not.
		settleLater();
	}

	/** The furthest the strip can scroll; 0 while it has no layout. */
	function reach(element: HTMLElement): number {
		return horizontal
			? element.scrollWidth - element.clientWidth
			: element.scrollHeight - element.clientHeight;
	}

	/**
	 * Scroll a loop to `goal`. One that lies past the copies is brought back by
	 * whole laps, the strip moving with it first: a lap away looks the same.
	 */
	function travel(
		element: HTMLElement,
		period: number,
		goal: number,
		smooth: boolean,
	): void {
		const end = reach(element);
		if (period > 0 && end > 0 && (goal < 0 || goal > end)) {
			const here = scrolled(element);
			// As far from the edge the scroll heads to as the copies allow.
			const laps =
				goal > here
					? Math.floor(here / period)
					: -Math.floor((end - here) / period);
			jumpTo(element, here - laps * period, false);
			goal -= laps * period;
			while (goal > end) goal -= period;
			while (goal < 0) goal += period;
		}
		heading = goal;
		jumpTo(element, goal, smooth);
	}

	/**
	 * One step forward or back, as embla's `scrollNext` with its
	 * `slidesToScroll`: with several slides in view (`basis-1/3`), an arrow
	 * moves one of them, not the whole view. The step is the first slide's
	 * size, gutter included, since every slide pads its own gutter.
	 *
	 * The selection moves at once, as embla's does on `select`, rather than
	 * when the smooth scroll lands. A loop wraps: the strip scrolls on into the
	 * copy of the slide it is going to, and `settle` swaps it for the real one.
	 */
	function scrollByPage(direction: 1 | -1): void {
		const element = track();
		if (element === null) return;
		const found = snaps(element);
		const count = found.targets.length;
		const here = scrolled(element);
		const from = heading ?? here;
		if (loop && count > 0) {
			const wrapped = (selected() + direction + count) % count;
			let goal = found.targets[wrapped] ?? 0;
			// The first copy of that snap past `from`, the way the arrow points.
			if (found.period > 0) {
				const laps = Math.ceil(((from - goal) * direction + 1) / found.period);
				goal += laps * direction * found.period;
			}
			travel(element, found.period, goal, true);
			select(wrapped);
			return;
		}
		const first = real(element)[0];
		const slide =
			first === undefined
				? 0
				: horizontal
					? first.offsetWidth
					: first.offsetHeight;
		const per = found.slides[1] ?? 1;
		const step =
			slide > 0
				? slide * per
				: horizontal
					? element.clientWidth
					: element.clientHeight;
		const end = reach(element);
		let goal = Math.max(from + step * direction, 0);
		if (end > 0) goal = Math.min(goal, end);
		heading = goal;
		const distance = (goal - here) * sign(element);
		element.scrollBy(
			horizontal
				? { left: distance, behavior: "smooth" }
				: { top: distance, behavior: "smooth" },
		);
		select(
			Math.min(Math.max(selected() + direction, 0), Math.max(count - 1, 0)),
		);
	}

	function scrollTo(index: number, jump = false): void {
		const element = track();
		if (element === null) return;
		const found = snaps(element);
		const count = found.targets.length;
		if (count === 0) return;
		const target = Math.min(Math.max(Math.round(index), 0), count - 1);
		let position = found.targets[target] ?? 0;
		if (loop && found.period > 0) {
			// The shortest way round: the target itself or the same snap a lap away.
			const from = heading ?? scrolled(element);
			position += Math.round((from - position) / found.period) * found.period;
		}
		travel(element, found.period, position, !jump);
		select(target);
	}

	// NAMED DEVIATION - shadcn's carousel answers ArrowLeft and ArrowRight in
	// both orientations. A vertical strip here answers ArrowUp and ArrowDown,
	// the keys that match its axis (accessibility).
	function onKeyDown(event: KeyboardEvent): void {
		const back = horizontal ? "ArrowLeft" : "ArrowUp";
		const forward = horizontal ? "ArrowRight" : "ArrowDown";
		if (event.key === back) {
			event.preventDefault();
			interact();
			scrollByPage(-1);
		} else if (event.key === forward) {
			event.preventDefault();
			interact();
			scrollByPage(1);
		}
	}

	/** Autoplay: schedule the next move, or none when it should not rotate. */
	function rearm(): void {
		if (auto === undefined || !rotating()) {
			moveLater.cancel();
			return;
		}
		// Calling it again starts the delay over.
		moveLater();
	}

	function tick(): void {
		if (!rotating()) return;
		if (document.hidden) {
			rearm();
			return;
		}
		if (!loop && atEnd()) {
			if (auto?.stopOnLastSnap === true) {
				stop();
				return;
			}
			scrollTo(0);
		} else {
			scrollByPage(1);
		}
		rearm();
	}

	function play(): void {
		if (auto === undefined) return;
		wanted(true);
		rearm();
	}

	function stop(): void {
		wanted(false);
		rearm();
	}

	/** The user's own press on the play/pause button. */
	function toggle(): void {
		if (reduced()) return;
		if (wanted()) {
			stop();
			return;
		}
		// An explicit "play" outranks the hover and focus that are still on the
		// button the person just pressed, until the pointer or focus moves.
		hovering(false);
		focusing(false);
		play();
	}

	/** A person took over: stop the rotation for good, when it is set to. */
	function interact(): void {
		if (auto?.stopOnInteraction === true && wanted()) stop();
	}

	function onPointerDown(event: Event): void {
		const target = event.target;
		if (
			target instanceof Element &&
			target.closest("[data-slot=carousel-autoplay]")
		) {
			return;
		}
		takeOver(event);
		interact();
	}

	/** A press or a wheel on the strip itself moves it away from where it was headed. */
	function takeOver(event: Event): void {
		if (event.target instanceof Node && track()?.contains(event.target)) {
			heading = undefined;
		}
	}

	function onFocusOut(event: FocusEvent): void {
		const next = event.relatedTarget;
		if (next instanceof Node && rootRef()?.contains(next) === true) return;
		focusing(false);
		rearm();
	}

	// The queries here look inside elements already held, whose content is the
	// app's.
	function clones(element: HTMLElement): void {
		const own = real(element);
		if (own.length === 0 || element.querySelector("[data-clone]") !== null)
			return;
		const copy = (item: HTMLElement): HTMLElement => {
			const twin = item.cloneNode(true);
			if (!(twin instanceof HTMLElement)) return item;
			twin.setAttribute("data-clone", "");
			twin.setAttribute("aria-hidden", "true");
			twin.setAttribute("inert", "");
			twin.removeAttribute("id");
			for (const inner of twin.querySelectorAll("[id]"))
				inner.removeAttribute("id");
			return twin;
		};
		const before = own.map(copy);
		const after = own.map(copy);
		element.prepend(...before);
		element.append(...after);
	}

	on("window", "resize", onResize);

	onMount(() => {
		const element = track();
		if (element !== null) {
			if (loop) clones(element);
			const found = snaps(element);
			snapTotal(found.targets.length);
			const start = Math.min(
				Math.max(Math.floor(options.startIndex ?? 0), 0),
				Math.max(found.targets.length - 1, 0),
			);
			if (loop || start > 0) {
				jumpTo(element, found.targets[start] ?? 0, false);
				selected(start);
			}
		}
		syncEdges();
		// Some test hosts have no `matchMedia`.
		if (typeof window.matchMedia === "function") {
			const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
			reduced(motion.matches);
			on(motion, "change", () => {
				reduced(motion.matches);
				rearm();
			});
		}
		ready(true);
		props.setApi?.(api);
		rearm();
	});

	function onResize(): void {
		// The snaps moved, and with them where the last scroll was headed.
		heading = undefined;
		syncEdges();
		refreshSnaps();
	}

	onUnmount(() => {
		listeners.clear();
		for (const set of Object.values(events)) set.clear();
	});

	const api: CarouselApi = {
		orientation: horizontal ? "horizontal" : "vertical",
		selectedIndex: memo(() => selected()),
		count: memo(() => slides()),
		snapCount: memo(() => snapTotal()),
		canScrollPrev: memo(() => !atStart()),
		canScrollNext: memo(() => !atEnd()),
		isPlaying: memo(() => playing()),
		scrollTo,
		scrollPrev: () => scrollByPage(-1),
		scrollNext: () => scrollByPage(1),
		selectedScrollSnap: () => selected(),
		scrollSnapList() {
			const element = track();
			if (element === null) return [];
			const found = snaps(element);
			const span = loop ? found.period : found.max;
			const first = found.targets[0] ?? 0;
			return found.targets.map((target) =>
				Number.isFinite(span) && span > 0 ? (target - first) / span : 0,
			);
		},
		onSelect(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		on(event, listener) {
			events[event].add(listener);
			return api;
		},
		off(event, listener) {
			events[event].delete(listener);
			return api;
		},
		play,
		stop,
	};

	provide<CarouselInternals>(CarouselContext, {
		api,
		trackRef,
		horizontal,
		align,
		dragFree,
		autoplay: auto !== undefined,
		ready,
		reducedMotion: reduced,
		claimSlide() {
			slides(slides() + 1);
			return slides();
		},
		onScroll,
		onScrollEnd: settle,
		toggle,
	});

	// The live region starts empty, so nothing is read on load; it speaks when
	// the selection changes, as WAI-ARIA's carousel pattern asks of a carousel
	// that does not rotate on its own. While it rotates the region is `off`
	// (a new slide every few seconds would talk over the reader), and it is
	// polite again as soon as a hover or the focus holds the rotation.
	return html`<div
		ref=${rootRef}
		data-slot="carousel"
		role="region"
		aria-roledescription="${props.roleDescription ?? "carousel"}"
		aria-label="${props.label ?? "Carousel"}"
		class="${() => cn("relative", read(props.class))}"
		@keydown="${onKeyDown}"
		@pointerdown="${onPointerDown}"
		@wheel="${takeOver}"
		@mouseenter="${() => {
			if (auto?.pauseOnHover === false) return;
			hovering(true);
			rearm();
		}}"
		@mouseleave="${() => {
			hovering(false);
			rearm();
		}}"
		@focusin="${() => {
			if (auto?.pauseOnFocus === false) return;
			focusing(true);
			rearm();
		}}"
		@focusout="${onFocusOut}"
	>${props.children?.()}<div
		data-slot="carousel-status"
		aria-live="${() => (rotating() ? "off" : "polite")}"
		aria-atomic="true"
		class="sr-only"
	>${() => announced()}</div></div>`;
});

interface ResolvedAutoplay {
	delay: number;
	pauseOnHover: boolean;
	pauseOnFocus: boolean;
	stopOnInteraction: boolean;
	playOnInit: boolean;
	stopOnLastSnap: boolean;
}

function normalizeAutoplay(
	value: CarouselProps["autoplay"],
): ResolvedAutoplay | undefined {
	if (value === undefined || value === false) return undefined;
	const given: CarouselAutoplayOptions =
		value === true ? {} : typeof value === "number" ? { delay: value } : value;
	return {
		delay: Math.max(given.delay ?? 4000, 0),
		pauseOnHover: given.pauseOnHover !== false,
		pauseOnFocus: given.pauseOnFocus !== false,
		stopOnInteraction: given.stopOnInteraction !== false,
		playOnInit: given.playOnInit !== false,
		stopOnLastSnap: given.stopOnLastSnap === true,
	};
}

function slideAnnouncement(position: number, count: number): string {
	return `Slide ${position} of ${count}`;
}

export interface CarouselContentProps {
	children?: Slot;
	class?: Reactive<string>;
}

/**
 * The viewport and, inside it, the scroll track.
 *
 * The track is pulled out by `-ml-4` and every slide pads itself by `pl-4`:
 * the gutter between slides is part of each slide, so one slide is exactly
 * one track width and a page of scrolling lands on the next slide's edge.
 * The viewport clips the pulled-out gutter.
 */
export const CarouselContent = component<CarouselContentProps>((props) => {
	const carousel = inject(CarouselContext);
	return html`<div data-slot="carousel-content" class="overflow-hidden">
		<div
			ref=${carousel.trackRef}
			tabindex="0"
			@scroll="${() => carousel.onScroll()}"
			@scrollend="${() => carousel.onScrollEnd()}"
			class="${() =>
				cn(
					"flex",
					carousel.horizontal ? "-ml-4" : "-mt-4 flex-col",
					"overflow-auto scroll-smooth outline-none motion-reduce:scroll-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
					carousel.dragFree
						? "snap-none"
						: carousel.horizontal
							? "snap-mandatory snap-x"
							: "snap-mandatory snap-y",
					!carousel.horizontal && "max-h-96",
					read(props.class),
				)}"
		>${slot(props.children)}</div>
	</div>`;
});

export interface CarouselItemProps {
	children?: Slot;
	/** What a screen reader calls one slide. Default `"slide"`. */
	roleDescription?: string;
	/** The slide's name from its position. Default `"3 of 7"`. */
	label?: (position: number, count: number) => string;
	class?: Reactive<string>;
}

/**
 * One slide.
 *
 * Claims its position as it is built, which is what `"3 of 7"` needs — and the
 * count is only final once every slide has been built, so the label reads it
 * lazily rather than capturing it.
 */
export const CarouselItem = component<CarouselItemProps>((props) => {
	const carousel = inject(CarouselContext);
	const position = carousel.claimSlide();
	return html`<div
		data-slot="carousel-item"
		role="group"
		aria-roledescription="${props.roleDescription ?? "slide"}"
		aria-label="${() => (props.label ?? slideOf)(position, carousel.api.count())}"
		class="${() =>
			cn(
				"min-w-0 shrink-0 grow-0 basis-full",
				carousel.horizontal ? "pl-4" : "pt-4",
				carousel.align === "center"
					? "snap-center"
					: carousel.align === "end"
						? "snap-end"
						: "snap-start",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`;
});

function slideOf(position: number, count: number): string {
	return `${position} of ${count}`;
}

export interface CarouselButtonProps {
	/** The arrow's accessible name. Default `"Previous slide"` / `"Next slide"`. */
	label?: string;
	/** Default `"outline"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"icon-sm"`. */
	size?: ButtonVariants["size"];
	class?: Reactive<string>;
}

const arrowClasses = "absolute touch-manipulation rounded-full";

export const CarouselPrevious = component<CarouselButtonProps>((props) => {
	const carousel = inject(CarouselContext);
	return html`<button
		type="button"
		data-slot="carousel-previous"
		aria-label="${props.label ?? "Previous slide"}"
		?disabled="${() => !carousel.api.canScrollPrev()}"
		class="${() =>
			cn(
				buttonVariants({
					variant: props.variant ?? "outline",
					size: props.size ?? "icon-sm",
				}),
				arrowClasses,
				carousel.horizontal
					? "inset-y-0 -left-12 my-auto"
					: "-top-12 left-1/2 -translate-x-1/2 rotate-90",
				read(props.class),
			)}"
		@click="${() => carousel.api.scrollPrev()}"
	>${ChevronLeftIcon({ class: "rtl:rotate-180" })}</button>`;
});

export const CarouselNext = component<CarouselButtonProps>((props) => {
	const carousel = inject(CarouselContext);
	return html`<button
		type="button"
		data-slot="carousel-next"
		aria-label="${props.label ?? "Next slide"}"
		?disabled="${() => !carousel.api.canScrollNext()}"
		class="${() =>
			cn(
				buttonVariants({
					variant: props.variant ?? "outline",
					size: props.size ?? "icon-sm",
				}),
				arrowClasses,
				carousel.horizontal
					? "inset-y-0 -right-12 my-auto"
					: "-bottom-12 left-1/2 -translate-x-1/2 rotate-90",
				read(props.class),
			)}"
		@click="${() => carousel.api.scrollNext()}"
	>${ChevronRightIcon({ class: "rtl:rotate-180" })}</button>`;
});

export interface CarouselPlayPauseProps {
	/** The button's name while the carousel rotates. Default `"Pause autoplay"`. */
	pauseLabel?: string;
	/** The button's name while it is stopped. Default `"Start autoplay"`. */
	playLabel?: string;
	/** Default `"outline"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"icon-sm"`. */
	size?: ButtonVariants["size"];
	class?: Reactive<string>;
}

const pauseIcon = html`<svg
	xmlns="http://www.w3.org/2000/svg"
	width="24"
	height="24"
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="2"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
><rect x="14" y="3" width="5" height="18" rx="1" /><rect x="5" y="3" width="5" height="18" rx="1" /></svg>`;

const playIcon = html`<svg
	xmlns="http://www.w3.org/2000/svg"
	width="24"
	height="24"
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="2"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
><polygon points="6 3 20 12 6 21 6 3" /></svg>`;

/**
 * The pause/play button of a carousel that rotates (WCAG 2.2.2: moving content
 * can be stopped). Named by what pressing it does, so its name changes with
 * the state rather than a pressed state on a fixed name. It stays hidden until
 * the script runs, because without script nothing rotates and it would do
 * nothing, and it is disabled under `prefers-reduced-motion`, where nothing
 * rotates either.
 */
export const CarouselPlayPause = component<CarouselPlayPauseProps>((props) => {
	const carousel = inject(CarouselContext);
	return html`<button
		type="button"
		data-slot="carousel-autoplay"
		aria-label="${() =>
			carousel.api.isPlaying()
				? (props.pauseLabel ?? "Pause autoplay")
				: (props.playLabel ?? "Start autoplay")}"
		?disabled="${() => carousel.reducedMotion()}"
		class="${() =>
			cn(
				buttonVariants({
					variant: props.variant ?? "outline",
					size: props.size ?? "icon-sm",
				}),
				"absolute right-0 -top-10 touch-manipulation rounded-full",
				(!carousel.autoplay || !carousel.ready()) && "hidden",
				read(props.class),
			)}"
		@click="${() => carousel.toggle()}"
	>${() => (carousel.api.isPlaying() ? pauseIcon : playIcon)}</button>`;
});

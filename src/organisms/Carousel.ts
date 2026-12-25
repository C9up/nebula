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
 * does the same with a `CarouselApi` of signals: the selected index, the
 * count, which arrows can scroll, `scrollTo`/`scrollPrev`/`scrollNext` and
 * `onSelect`.
 */

import {
	component,
	createContext,
	html,
	inject,
	memo,
	onMount,
	onUnmount,
	provide,
	type ReadSignal,
	signal,
} from "@c9up/aurora";
import { type ButtonVariants, buttonVariants } from "../atoms/Button.js";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { ChevronLeftIcon, ChevronRightIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import type { Rect } from "../primitives/floating.js";
import { type Layers, platform } from "../primitives/platform.js";

/**
 * What a Carousel exposes, through `setApi` or `useCarousel()`: shadcn's
 * embla API reduced to what a scroll strip can answer, in signals.
 */
export interface CarouselApi {
	readonly orientation: "horizontal" | "vertical";
	/** The slide at the start of the view, from 0. */
	readonly selectedIndex: ReadSignal<number>;
	/** How many slides the strip holds. */
	readonly count: ReadSignal<number>;
	readonly canScrollPrev: ReadSignal<boolean>;
	readonly canScrollNext: ReadSignal<boolean>;
	/** Scroll so slide `index` (from 0) starts the view. */
	scrollTo(index: number): void;
	scrollPrev(): void;
	scrollNext(): void;
	/**
	 * Call `listener` with the new index each time the selection changes.
	 * Returns what removes it.
	 */
	onSelect(listener: (index: number) => void): () => void;
}

interface CarouselInternals {
	readonly api: CarouselApi;
	readonly trackId: string;
	readonly horizontal: boolean;
	/** Claim the next slide's position, for its "n of m" label. */
	claimSlide(): number;
	/** Where there is no DOM: the strip is moved, not scrolled. */
	readonly drawn: DrawnStrip | null;
	onScroll(): void;
	onScrollEnd(): void;
}

/** A strip where nothing scrolls sideways: it slides under its viewport. */
interface DrawnStrip {
	/** Call from a slide's setup, for its element's `id`. */
	slide(): string;
	/** How far it slid, in px (reactive). */
	readonly moved: () => number;
	/** It follows a drag: no transition then. */
	readonly dragged: () => boolean;
	onPan(event: Event): void;
	/** A trackpad, or a wheel turned sideways. */
	onWheel(event: WheelEvent): void;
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

/** How fast a drag ends for the strip to go on to the next slide, in px/s. */
const THROWN = 300;

export interface CarouselProps {
	/** Announced before the slides. */
	label?: string;
	/** What a screen reader calls the region. Default `"carousel"`. */
	roleDescription?: string;
	orientation?: "horizontal" | "vertical";
	/** Handed the carousel's API once, while it is set up. */
	setApi?: (api: CarouselApi) => void;
	/**
	 * What the polite live region says when the selection changes, from the
	 * slide's position (from 1) and the count. Default `"Slide 2 of 5"`.
	 */
	announcement?: (position: number, count: number) => string;
	class?: Reactive<string>;
	children?: Parts;
}

export const Carousel = component<CarouselProps>((props) => {
	const trackId = uid("carousel-track");
	const horizontal = props.orientation !== "vertical";
	const atStart = signal(true);
	const atEnd = signal(false);
	const slides = signal(0);
	const selected = signal(0);
	const announced = signal("");
	const listeners = new Set<(index: number) => void>();
	let settleTimer: ReturnType<typeof setTimeout> | undefined;

	function track(): HTMLElement | null {
		return document.getElementById(trackId);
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

	/**
	 * Which arrows are usable, read from the scroll position.
	 *
	 * Derived rather than tracked: the track is a scroll container, so a drag,
	 * a wheel, a trackpad swipe and the buttons all move it, and only the
	 * element knows where it ended up.
	 */
	function syncEdges(): void {
		const element = track();
		if (element === null) return;
		const position = scrolled(element);
		const total = horizontal ? element.scrollWidth : element.scrollHeight;
		const visible = horizontal ? element.clientWidth : element.clientHeight;
		atStart(position <= 1);
		atEnd(position + visible >= total - 1);
	}

	/** Each slide's distance from the strip's start. */
	function offsets(element: HTMLElement): number[] {
		const items = [...element.children].filter(
			(child): child is HTMLElement => child instanceof HTMLElement,
		);
		const first = items[0];
		if (first === undefined) return [];
		const origin = horizontal ? first.offsetLeft : first.offsetTop;
		return items.map((item) =>
			Math.abs((horizontal ? item.offsetLeft : item.offsetTop) - origin),
		);
	}

	function clamp(index: number): number {
		return Math.min(Math.max(index, 0), Math.max(slides() - 1, 0));
	}

	function select(index: number): void {
		if (index === selected()) return;
		selected(index);
		announced((props.announcement ?? slideAnnouncement)(index + 1, slides()));
		for (const listener of listeners) listener(index);
	}

	/**
	 * Read the selection back from where the strip came to rest: the slide
	 * whose start is nearest the scroll position.
	 *
	 * NAMED DEVIATION — embla selects a snap point, and with several slides
	 * in view it trims the snaps the strip cannot reach. A scroll strip has no
	 * snap list to ask, so the selection is a slide, and with three slides in
	 * view the last two are never the first one in view.
	 */
	function settle(): void {
		if (settleTimer !== undefined) clearTimeout(settleTimer);
		settleTimer = undefined;
		const element = track();
		if (element === null) return;
		const position = scrolled(element);
		let nearest = 0;
		offsets(element).forEach((offset, index, all) => {
			const best = all[nearest] ?? 0;
			if (Math.abs(offset - position) < Math.abs(best - position)) {
				nearest = index;
			}
		});
		select(nearest);
	}

	// ── Without a DOM ───────────────────────────────────────────────────────

	const { layers } = platform();
	const slideIds: string[] = [];
	const moved = signal(0);
	const dragged = signal(false);
	let from = 0;

	/** Each slide's distance from the first, and the furthest it slides. */
	function measure(on: Layers): { offsets: number[]; most: number } | null {
		const boxOf = (id: string): Rect | null => {
			let found: Rect | null = null;
			on.watchBox(id, (box) => {
				found = box;
			})();
			return found;
		};
		const boxes = slideIds.map(boxOf).filter((box) => box !== null);
		const [first, last, strip] = [boxes[0], boxes.at(-1), boxOf(trackId)];
		if (first === undefined || last === undefined || strip === null)
			return null;
		const start = (box: Rect) => (horizontal ? box.x : box.y);
		const long = (box: Rect) => (horizontal ? box.width : box.height);
		return {
			offsets: boxes.map((box) => start(box) - start(first)),
			most: Math.max(start(last) + long(last) - start(first) - long(strip), 0),
		};
	}

	/** Slide so `index` starts the view, or as near as the strip goes. */
	function slideTo(on: Layers, index: number): void {
		const strip = measure(on);
		if (strip === null) return;
		const to = Math.min(strip.offsets[index] ?? 0, strip.most);
		moved(to);
		atStart(to <= 1);
		atEnd(to >= strip.most - 1);
	}

	function stepBy(on: Layers, direction: 1 | -1): void {
		const strip = measure(on);
		if (strip === null) return;
		// The last slides in view all rest at the end: the first of them is
		// as far as an arrow goes, and where it goes back from.
		const last = strip.offsets.findIndex((offset) => offset >= strip.most - 1);
		const end = last === -1 ? slides() - 1 : last;
		const to = clamp(Math.min(Math.min(selected(), end) + direction, end));
		slideTo(on, to);
		select(to);
	}

	/** It follows the drag, then rests on the slide that is nearest. */
	function onPan(event: Event): void {
		if (layers === null) return;
		const number = (key: string): number => {
			const value = Number(Reflect.get(event, key));
			return Number.isFinite(value) ? value : 0;
		};
		const phase: unknown = Reflect.get(event, "phase");
		const strip = measure(layers);
		if (strip === null) return;
		if (phase === "start") from = moved();
		const to = Math.min(
			Math.max(from - number(horizontal ? "dx" : "dy"), 0),
			strip.most,
		);
		if (phase === "start" || phase === "move") {
			dragged(true);
			moved(to);
			return;
		}
		dragged(false);
		if (phase === "cancel") {
			slideTo(layers, selected());
			return;
		}
		const speed = number(horizontal ? "vx" : "vy");
		let nearest = 0;
		strip.offsets.forEach((offset, index) => {
			const best = strip.offsets[nearest] ?? 0;
			if (Math.abs(offset - to) < Math.abs(best - to)) nearest = index;
		});
		// Thrown: on to the next one that way, however near this one is.
		const rest = strip.offsets[nearest] ?? 0;
		if (speed < -THROWN && rest < to) nearest = clamp(nearest + 1);
		if (speed > THROWN && rest > to) nearest = clamp(nearest - 1);
		slideTo(layers, nearest);
		select(nearest);
	}

	/** It follows a trackpad, then rests on a slide, a moment after. */
	function onWheel(event: WheelEvent): void {
		if (layers === null || !horizontal || event.deltaX === 0) return;
		const strip = measure(layers);
		if (strip === null) return;
		dragged(true);
		moved(Math.min(Math.max(moved() + event.deltaX, 0), strip.most));
		if (settleTimer !== undefined) clearTimeout(settleTimer);
		const way = Math.sign(event.deltaX);
		settleTimer = setTimeout(() => {
			settleTimer = undefined;
			dragged(false);
			const now = measure(layers);
			if (now === null) return;
			// On to the next slide that way: a notch is less than one.
			const on = now.offsets.findIndex((offset) => offset >= moved() - 1);
			const back = now.offsets.findLastIndex((offset) => offset <= moved() + 1);
			const at = clamp(way > 0 ? (on === -1 ? slides() - 1 : on) : back);
			slideTo(layers, at);
			select(at);
		}, SETTLE_MS);
	}

	function onScroll(): void {
		syncEdges();
		// `scrollend` settles it at once where the browser has it; the timer
		// is the fallback for those that do not.
		if (settleTimer !== undefined) clearTimeout(settleTimer);
		settleTimer = setTimeout(settle, SETTLE_MS);
	}

	/**
	 * One slide forward or back, as embla's `scrollNext` with its default
	 * `slidesToScroll: 1`: with several slides in view (`basis-1/3`), an arrow
	 * moves one of them, not the whole view. The step is the first slide's
	 * size, gutter included, since every slide pads its own gutter.
	 *
	 * The selection moves at once, as embla's does on `select`, rather than
	 * when the smooth scroll lands.
	 */
	function scrollByPage(direction: 1 | -1): void {
		if (layers !== null) {
			stepBy(layers, direction);
			return;
		}
		const element = track();
		if (element === null) return;
		const first = element.firstElementChild;
		const slide =
			first instanceof HTMLElement
				? horizontal
					? first.offsetWidth
					: first.offsetHeight
				: 0;
		const step =
			slide > 0
				? slide
				: horizontal
					? element.clientWidth
					: element.clientHeight;
		const distance = step * direction * sign(element);
		element.scrollBy(
			horizontal
				? { left: distance, behavior: "smooth" }
				: { top: distance, behavior: "smooth" },
		);
		select(clamp(selected() + direction));
	}

	function scrollTo(index: number): void {
		if (layers !== null) {
			slideTo(layers, clamp(index));
			select(clamp(index));
			return;
		}
		const element = track();
		if (element === null) return;
		const target = clamp(index);
		const distance = (offsets(element)[target] ?? 0) * sign(element);
		element.scrollTo(
			horizontal
				? { left: distance, behavior: "smooth" }
				: { top: distance, behavior: "smooth" },
		);
		select(target);
	}

	// NAMED DEVIATION — shadcn's carousel answers ArrowLeft and ArrowRight in
	// both orientations. A vertical strip here answers ArrowUp and ArrowDown,
	// the keys that match its axis (accessibility).
	function onKeyDown(event: KeyboardEvent): void {
		const back = horizontal ? "ArrowLeft" : "ArrowUp";
		const forward = horizontal ? "ArrowRight" : "ArrowDown";
		if (event.key === back) {
			event.preventDefault();
			scrollByPage(-1);
		} else if (event.key === forward) {
			event.preventDefault();
			scrollByPage(1);
		}
	}

	let unwatch: (() => void) | undefined;
	onMount(() => {
		if (layers !== null) {
			unwatch = layers.watchBox(trackId, () => {
				if (!dragged()) slideTo(layers, selected());
			});
			return;
		}
		syncEdges();
		window.addEventListener("resize", syncEdges);
	});

	onUnmount(() => {
		if (settleTimer !== undefined) clearTimeout(settleTimer);
		if (layers === null) window.removeEventListener("resize", syncEdges);
		unwatch?.();
		listeners.clear();
	});

	const api: CarouselApi = {
		orientation: horizontal ? "horizontal" : "vertical",
		selectedIndex: memo(() => selected()),
		count: memo(() => slides()),
		canScrollPrev: memo(() => !atStart()),
		canScrollNext: memo(() => !atEnd()),
		scrollTo,
		scrollPrev: () => scrollByPage(-1),
		scrollNext: () => scrollByPage(1),
		onSelect(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
	};

	provide<CarouselInternals>(CarouselContext, {
		api,
		trackId,
		horizontal,
		claimSlide() {
			slides(slides() + 1);
			return slides();
		},
		drawn:
			layers === null
				? null
				: {
						slide() {
							const id = uid("carousel-slide");
							slideIds.push(id);
							onUnmount(() => {
								slideIds.splice(slideIds.indexOf(id), 1);
							});
							return id;
						},
						moved: () => moved(),
						dragged: () => dragged(),
						onPan,
						onWheel,
					},
		onScroll,
		onScrollEnd: settle,
	});

	props.setApi?.(api);

	// The live region starts empty, so nothing is read on load; it speaks when
	// the selection changes, as WAI-ARIA's carousel pattern asks of a carousel
	// that does not rotate on its own.
	return html`<div
		data-slot="carousel"
		role="region"
		aria-roledescription="${props.roleDescription ?? "carousel"}"
		aria-label="${props.label ?? "Carousel"}"
		class="${() => cn("relative", read(props.class))}"
		@keydown="${onKeyDown}"
	>${props.children?.()}<div
		data-slot="carousel-status"
		aria-live="polite"
		aria-atomic="true"
		class="sr-only"
	>${() => announced()}</div></div>`;
});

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
	const { drawn } = carousel;
	if (drawn !== null)
		return html`<div data-slot="carousel-content" class="overflow-hidden">
		<div
			id="${carousel.trackId}"
			tabindex="0"
			@pan="${drawn.onPan}"
			@wheel="${drawn.onWheel}"
			class="${() =>
				cn(
					"flex outline-none",
					carousel.horizontal ? "-ml-4" : "-mt-4 max-h-96 flex-col",
					!drawn.dragged() &&
						"transition-transform duration-300 motion-reduce:transition-none",
					read(props.class),
				)}"
			.style="${() =>
				carousel.horizontal
					? `translate:${-drawn.moved()}px 0px`
					: `translate:0px ${-drawn.moved()}px`}"
		>${slot(props.children)}</div>
	</div>`;
	return html`<div data-slot="carousel-content" class="overflow-hidden">
		<div
			id="${carousel.trackId}"
			tabindex="0"
			@scroll="${() => carousel.onScroll()}"
			@scrollend="${() => carousel.onScrollEnd()}"
			class="${() =>
				cn(
					"flex",
					carousel.horizontal ? "-ml-4" : "-mt-4 flex-col",
					"snap-mandatory overflow-auto scroll-smooth outline-none motion-reduce:scroll-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
					carousel.horizontal ? "snap-x" : "snap-y max-h-96",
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
		id="${carousel.drawn?.slide()}"
		data-slot="carousel-item"
		role="group"
		aria-roledescription="${props.roleDescription ?? "slide"}"
		aria-label="${() => (props.label ?? slideOf)(position, carousel.api.count())}"
		class="${() =>
			cn(
				"min-w-0 shrink-0 grow-0 basis-full",
				carousel.horizontal ? "pl-4" : "pt-4",
				"snap-start",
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

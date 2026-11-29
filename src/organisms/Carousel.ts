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
 * the edge carries none of that.
 */

import {
	component,
	createContext,
	html,
	inject,
	onMount,
	onUnmount,
	provide,
	signal,
} from "@c9up/aurora";
import { type ButtonVariants, buttonVariants } from "../atoms/Button.js";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { ChevronLeftIcon, ChevronRightIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";

interface CarouselApi {
	readonly trackId: string;
	readonly horizontal: boolean;
	readonly atStart: () => boolean;
	readonly atEnd: () => boolean;
	/** Claim the next slide's position, for its "n of m" label. */
	claimSlide(): number;
	readonly slideCount: () => number;
	scrollByPage(direction: 1 | -1): void;
	syncEdges(): void;
}

const CarouselContext = createContext<CarouselApi>("Carousel");

export interface CarouselProps {
	/** Announced before the slides. */
	label?: string;
	/** What a screen reader calls the region. Default `"carousel"`. */
	roleDescription?: string;
	orientation?: "horizontal" | "vertical";
	class?: Reactive<string>;
	children?: Parts;
}

export const Carousel = component<CarouselProps>((props) => {
	const trackId = uid("carousel-track");
	const horizontal = props.orientation !== "vertical";
	const atStart = signal(true);
	const atEnd = signal(false);
	let slides = 0;

	function track(): HTMLElement | null {
		return document.getElementById(trackId);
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
		const position = horizontal ? element.scrollLeft : element.scrollTop;
		const total = horizontal ? element.scrollWidth : element.scrollHeight;
		const visible = horizontal ? element.clientWidth : element.clientHeight;
		atStart(position <= 1);
		atEnd(position + visible >= total - 1);
	}

	/**
	 * One slide forward or back, as embla's `scrollNext` with its default
	 * `slidesToScroll: 1`: with several slides in view (`basis-1/3`), an arrow
	 * moves one of them, not the whole view. The step is the first slide's
	 * size, gutter included, since every slide pads its own gutter.
	 */
	function scrollByPage(direction: 1 | -1): void {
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
		const distance = step * direction;
		element.scrollBy(
			horizontal
				? { left: distance, behavior: "smooth" }
				: { top: distance, behavior: "smooth" },
		);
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

	onMount(() => {
		syncEdges();
		const element = track();
		element?.addEventListener("scroll", syncEdges, { passive: true });
		window.addEventListener("resize", syncEdges);
	});

	onUnmount(() => {
		track()?.removeEventListener("scroll", syncEdges);
		window.removeEventListener("resize", syncEdges);
	});

	provide<CarouselApi>(CarouselContext, {
		trackId,
		horizontal,
		atStart: () => atStart(),
		atEnd: () => atEnd(),
		claimSlide() {
			slides += 1;
			return slides;
		},
		slideCount: () => slides,
		scrollByPage,
		syncEdges,
	});

	return html`<div
		data-slot="carousel"
		role="region"
		aria-roledescription="${props.roleDescription ?? "carousel"}"
		aria-label="${props.label ?? "Carousel"}"
		class="${() => cn("relative", read(props.class))}"
		@keydown="${onKeyDown}"
	>${props.children?.()}</div>`;
});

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
			id="${carousel.trackId}"
			tabindex="0"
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
		data-slot="carousel-item"
		role="group"
		aria-roledescription="${props.roleDescription ?? "slide"}"
		aria-label="${() => (props.label ?? slideOf)(position, carousel.slideCount())}"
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
		?disabled="${() => carousel.atStart()}"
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
		@click="${() => carousel.scrollByPage(-1)}"
	>${ChevronLeftIcon({ class: "rtl:rotate-180" })}</button>`;
});

export const CarouselNext = component<CarouselButtonProps>((props) => {
	const carousel = inject(CarouselContext);
	return html`<button
		type="button"
		data-slot="carousel-next"
		aria-label="${props.label ?? "Next slide"}"
		?disabled="${() => carousel.atEnd()}"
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
		@click="${() => carousel.scrollByPage(1)}"
	>${ChevronRightIcon({ class: "rtl:rotate-180" })}</button>`;
});

/**
 * The Carousel's embla-like options (`loop`, `align`, `slidesToScroll`,
 * `startIndex`, `dragFree`) and the API names shadcn's examples call.
 */

import { html, renderToString } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	Carousel,
	type CarouselApi,
	CarouselContent,
	CarouselItem,
	type CarouselOptions,
} from "../../src/organisms/Carousel.js";
import { mount } from "./helpers.js";

const SLIDE = 200;
const VIEW = 600;
const proto = HTMLElement.prototype;
const saved = new Map<string, PropertyDescriptor | undefined>();
const scrolls: { left: number; behavior: string | undefined }[] = [];

function stub(name: string, get: (this: HTMLElement) => number): void {
	saved.set(name, Object.getOwnPropertyDescriptor(proto, name));
	Object.defineProperty(proto, name, { configurable: true, get });
}

/** A strip of 200 px slides in a 600 px view: jsdom lays nothing out. */
beforeEach(() => {
	scrolls.length = 0;
	const isTrack = (element: HTMLElement): boolean =>
		element.parentElement?.getAttribute("data-slot") === "carousel-content";
	const isSlide = (element: HTMLElement): boolean =>
		element.getAttribute("data-slot") === "carousel-item";
	stub("offsetWidth", function () {
		return isSlide(this) ? SLIDE : 0;
	});
	stub("offsetLeft", function () {
		const parent = this.parentElement;
		return parent === null ? 0 : [...parent.children].indexOf(this) * SLIDE;
	});
	stub("clientWidth", function () {
		return isTrack(this) ? VIEW : 0;
	});
	stub("scrollWidth", function () {
		return isTrack(this) ? this.children.length * SLIDE : 0;
	});
	saved.set("scrollTo", Object.getOwnPropertyDescriptor(proto, "scrollTo"));
	saved.set("scrollBy", Object.getOwnPropertyDescriptor(proto, "scrollBy"));
	Object.defineProperty(proto, "scrollTo", {
		configurable: true,
		value(this: HTMLElement, options: ScrollToOptions) {
			scrolls.push({ left: options.left ?? 0, behavior: options.behavior });
			this.scrollLeft = options.left ?? 0;
		},
	});
	Object.defineProperty(proto, "scrollBy", {
		configurable: true,
		value(this: HTMLElement, options: ScrollToOptions) {
			scrolls.push({
				left: this.scrollLeft + (options.left ?? 0),
				behavior: options.behavior,
			});
		},
	});
});

afterEach(() => {
	document.body.innerHTML = "";
	for (const [name, descriptor] of saved) {
		if (descriptor === undefined) Reflect.deleteProperty(proto, name);
		else Object.defineProperty(proto, name, descriptor);
	}
	saved.clear();
});

function build(
	opts: CarouselOptions,
	count = 5,
): { api: CarouselApi | undefined; track: HTMLElement | null } {
	let api: CarouselApi | undefined;
	mount(
		Carousel({
			opts,
			setApi: (given) => {
				api = given;
			},
			children: () =>
				html`${CarouselContent({
					children: Array.from({ length: count }, (_unused, index) =>
						CarouselItem({ children: String(index + 1) }),
					),
				})}`,
		}),
	);
	return {
		api,
		track: document.querySelector<HTMLElement>(
			"[data-slot=carousel-content] > div",
		),
	};
}

describe("nebula > Carousel options", () => {
	it("hands setApi the API once mounted, with the embla names", () => {
		const { api } = build({});
		// 5 slides of 200 px in 600: the end trims the last two snaps.
		expect(api?.scrollSnapList()).toEqual([0, 0.5, 1]);
		expect(api?.snapCount()).toBe(3);
		expect(api?.count()).toBe(5);
		expect(api?.selectedScrollSnap()).toBe(0);
		expect(api?.canScrollNext()).toBe(true);
		expect(api?.canScrollPrev()).toBe(false);
	});

	it("calls on('select') with the API, until off() removes it", () => {
		const { api } = build({});
		const seen: number[] = [];
		const listener = (given: CarouselApi): void => {
			seen.push(given.selectedScrollSnap());
		};
		expect(api?.on("select", listener)).toBe(api);
		api?.scrollNext();
		api?.scrollNext();
		api?.off("select", listener);
		api?.scrollPrev();
		expect(seen).toEqual([1, 2]);
	});

	it("moves by slidesToScroll", () => {
		const { api } = build({ slidesToScroll: 2 }, 6);
		// Groups start at slides 0, 2 and 4; the last is clamped to the end (600).
		expect(api?.scrollSnapList().length).toBe(3);
		api?.scrollNext();
		expect(scrolls[0]).toEqual({ left: 400, behavior: "smooth" });
		expect(api?.selectedScrollSnap()).toBe(1);
	});

	it("takes slidesToScroll auto as the slides that fit", () => {
		const { api } = build({ slidesToScroll: "auto" }, 6);
		api?.scrollNext();
		expect(scrolls[0]?.left).toBe(600);
	});

	it("starts on startIndex without an animation or an announcement", () => {
		const { api } = build({ startIndex: 2 });
		expect(api?.selectedScrollSnap()).toBe(2);
		expect(scrolls).toEqual([{ left: 400, behavior: "instant" }]);
		expect(
			document.querySelector("[data-slot=carousel-status]")?.textContent,
		).toBe("");
	});

	it("aligns the snaps and the slides' snap classes", () => {
		const centered = build({ align: "center" });
		// Slide 1 centred in 600 starts at 200 - 200 = 0, slide 2 at 400 - 200.
		expect(centered.api?.scrollSnapList().length).toBeGreaterThan(1);
		expect(
			document
				.querySelector("[data-slot=carousel-item]")
				?.classList.contains("snap-center"),
		).toBe(true);
		document.body.innerHTML = "";
		build({ align: "end" });
		expect(
			document
				.querySelector("[data-slot=carousel-item]")
				?.classList.contains("snap-end"),
		).toBe(true);
	});

	it("drops snapping on dragFree and keeps it otherwise", () => {
		const free = build({ dragFree: true });
		expect(free.track?.classList.contains("snap-none")).toBe(true);
		expect(free.track?.classList.contains("snap-mandatory")).toBe(false);
		document.body.innerHTML = "";
		const snapped = build({});
		expect(snapped.track?.classList.contains("snap-mandatory")).toBe(true);
		expect(snapped.track?.classList.contains("snap-x")).toBe(true);
	});

	it("carries the server's slides without a style attribute", () => {
		const markup = renderToString(
			Carousel({
				opts: { loop: true, align: "center" },
				autoplay: true,
				children: () =>
					html`${CarouselContent({ children: [CarouselItem({ children: "a" })] })}`,
			}),
		);
		expect(markup).not.toMatch(/\sstyle=/);
		expect(markup).not.toContain("data-clone");
	});
});

describe("nebula > Carousel loop", () => {
	it("pads the strip with aria-hidden copies and starts on the real first slide", () => {
		const { track } = build({ loop: true });
		const copies = track?.querySelectorAll("[data-clone]") ?? [];
		expect(copies.length).toBe(10);
		for (const copy of copies) {
			expect(copy.getAttribute("aria-hidden")).toBe("true");
			expect(copy.hasAttribute("inert")).toBe(true);
		}
		// Five copies before: the first real slide starts at 5 * 200.
		expect(scrolls[0]).toEqual({ left: 1000, behavior: "instant" });
	});

	it("scrolls from the last slide on to a copy of the first, then jumps", () => {
		const { api, track } = build({ loop: true });
		if (track === null) throw new Error("no track");
		expect(api?.canScrollPrev()).toBe(true);
		api?.scrollTo(4, true);
		// The jump comes to rest, which brings the strip back to the real slide.
		track.dispatchEvent(new Event("scrollend"));
		scrolls.length = 0;
		api?.scrollNext();
		// One lap on: the copy of slide 1 after the last real slide (6 * 200 * ... ).
		expect(scrolls[0]).toEqual({ left: 2000, behavior: "smooth" });
		expect(api?.selectedScrollSnap()).toBe(0);
		// The scroll lands on the copy; settling swaps it for the real slide.
		track.scrollLeft = 2000;
		track.dispatchEvent(new Event("scrollend"));
		expect(scrolls[scrolls.length - 1]).toEqual({
			left: 1000,
			behavior: "instant",
		});
		expect(api?.selectedScrollSnap()).toBe(0);
	});

	it("goes back from the first slide into the copies before it", () => {
		const { api, track } = build({ loop: true });
		scrolls.length = 0;
		api?.scrollPrev();
		expect(scrolls[0]).toEqual({ left: 800, behavior: "smooth" });
		expect(api?.selectedScrollSnap()).toBe(4);
		if (track === null) throw new Error("no track");
		track.scrollLeft = 800;
		track.dispatchEvent(new Event("scrollend"));
		expect(api?.selectedScrollSnap()).toBe(4);
		expect(scrolls[scrolls.length - 1]).toEqual({
			left: 1800,
			behavior: "instant",
		});
	});

	it("does not announce the copies as slides", () => {
		build({ loop: true });
		expect(
			document.querySelectorAll("[data-slot=carousel-item]:not([data-clone])")
				.length,
		).toBe(5);
	});
});

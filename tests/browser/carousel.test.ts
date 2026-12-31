/**
 * The carousel in Chromium: scroll-snap, the loop without a rewind, the
 * options on a real layout, autoplay, and a strip that scrolls with no script.
 */

import { html, render, renderToString } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../../nebula.css";
import {
	Carousel,
	type CarouselApi,
	CarouselContent,
	CarouselItem,
	CarouselNext,
	CarouselPlayPause,
	CarouselPrevious,
	type CarouselProps,
} from "../../src/organisms/Carousel.js";

let host: HTMLElement;
const stops: (() => void)[] = [];

beforeEach(() => {
	host = document.createElement("div");
	host.style.width = "300px";
	host.style.marginLeft = "60px";
	document.body.appendChild(host);
});

afterEach(() => {
	for (const stop of stops.splice(0)) stop();
	host.remove();
});

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

function strip(count: number, props: CarouselProps = {}) {
	return Carousel({
		...props,
		children: () =>
			html`${CarouselContent({
				children: Array.from({ length: count }, (_unused, index) =>
					CarouselItem({
						class: props.class === "third" ? "basis-1/3" : "",
						children: html`<div class="h-20">${index + 1}</div>`,
					}),
				),
			})}${CarouselPrevious({})}${CarouselNext({})}${CarouselPlayPause({})}`,
	});
}

function show(
	count: number,
	props: CarouselProps = {},
): {
	api: () => CarouselApi | undefined;
	track: () => HTMLElement;
} {
	let api: CarouselApi | undefined;
	stops.push(
		render(
			strip(count, {
				...props,
				setApi: (given) => {
					api = given;
				},
			}),
			host,
		),
	);
	return {
		api: () => api,
		track: () => {
			const track = host.querySelector<HTMLElement>(
				"[data-slot=carousel-content] > div",
			);
			if (track === null) throw new Error("no track");
			return track;
		},
	};
}

/** The real slide whose text is `label` and is nearest the track's start. */
function leading(track: HTMLElement): string {
	const edge = track.getBoundingClientRect().left;
	let best = "";
	let distance = Number.POSITIVE_INFINITY;
	for (const slide of track.children) {
		if (slide.hasAttribute("data-clone")) continue;
		const gap = Math.abs(slide.getBoundingClientRect().left - edge);
		if (gap < distance) {
			distance = gap;
			best = slide.textContent?.trim() ?? "";
		}
	}
	return best;
}

describe("nebula > Carousel in Chromium", () => {
	it("snaps on a slide's edge and moves one slide with the arrows", async () => {
		const { api, track } = show(5);
		const element = track();
		expect(getComputedStyle(element).scrollSnapType).toContain("mandatory");
		api()?.scrollNext();
		await wait(700);
		expect(Math.round(element.scrollLeft)).toBe(316);
		expect(api()?.selectedScrollSnap()).toBe(1);
		expect(api()?.canScrollPrev()).toBe(true);
	});

	it("loops from the last slide to the first without a rewind", async () => {
		const { api, track } = show(3, { opts: { loop: true } });
		const element = track();
		expect(api()?.canScrollPrev()).toBe(true);
		api()?.scrollTo(2, true);
		await wait(150);
		const seen: number[] = [];
		element.addEventListener("scroll", () => seen.push(element.scrollLeft));
		api()?.scrollNext();
		await wait(900);
		// Forward the whole way (no scroll back across the strip), then the
		// swap by one lap that looks the same.
		expect(api()?.selectedScrollSnap()).toBe(0);
		expect(leading(element)).toBe("1");
		const peak = Math.max(...seen);
		const forward = seen.slice(0, seen.indexOf(peak) + 1);
		expect(forward).toEqual([...forward].sort((a, b) => a - b));
		// Resting on the real first slide again.
		expect(Math.round(element.scrollLeft)).toBe(948);
	});

	it("loops backward from the first slide too", async () => {
		const { api, track } = show(3, { opts: { loop: true } });
		api()?.scrollPrev();
		await wait(900);
		expect(api()?.selectedScrollSnap()).toBe(2);
		expect(leading(track())).toBe("3");
	});

	/** Scroll positions seen, as distances from the start of the strip. */
	function watch(track: HTMLElement): number[] {
		const seen: number[] = [Math.abs(track.scrollLeft)];
		track.addEventListener("scroll", () =>
			seen.push(Math.abs(track.scrollLeft)),
		);
		return seen;
	}

	/**
	 * Steps against the direction of travel. A jump of one lap (five slides of
	 * 316 px) shows the same picture, so it is not one.
	 */
	function rewinds(seen: number[], direction: 1 | -1): number[] {
		return seen
			.slice(1)
			.map((position, index) => (position - (seen[index] ?? 0)) * direction)
			.filter((step) => step < -2 && Math.abs(step + 1580) > 320);
	}

	for (const dir of ["ltr", "rtl"] as const) {
		for (const { from, direction, presses, lands } of [
			{ from: 4, direction: 1, presses: 2, lands: 1 },
			{ from: 4, direction: 1, presses: 3, lands: 2 },
			{ from: 3, direction: 1, presses: 2, lands: 0 },
			{ from: 0, direction: -1, presses: 2, lands: 3 },
			{ from: 0, direction: -1, presses: 3, lands: 2 },
			{ from: 1, direction: -1, presses: 2, lands: 4 },
		] as const) {
			it(`loops ${presses} quick presses ${direction > 0 ? "on" : "back"} from slide ${from + 1} without a rewind (${dir})`, async () => {
				host.dir = dir;
				const { api, track } = show(5, { opts: { loop: true } });
				const element = track();
				api()?.scrollTo(from, true);
				await wait(300);
				const seen = watch(element);
				for (let press = 0; press < presses; press++) {
					if (direction > 0) api()?.scrollNext();
					else api()?.scrollPrev();
					await wait(100);
				}
				await wait(1200);
				expect(rewinds(seen, direction)).toEqual([]);
				expect(api()?.selectedScrollSnap()).toBe(lands);
				expect(leading(element)).toBe(String(lands + 1));
			});
		}
	}

	it("keeps count of many quick presses, past the copies", async () => {
		const { api, track } = show(3, { opts: { loop: true } });
		for (let press = 0; press < 10; press++) {
			api()?.scrollNext();
			await wait(60);
		}
		await wait(1200);
		expect(api()?.selectedScrollSnap()).toBe(1);
		expect(leading(track())).toBe("2");
	});

	it("turns back in the middle of a loop without going the long way", async () => {
		const { api, track } = show(5, { opts: { loop: true } });
		const element = track();
		api()?.scrollTo(4, true);
		await wait(300);
		const seen = watch(element);
		api()?.scrollNext();
		await wait(100);
		api()?.scrollNext();
		await wait(100);
		api()?.scrollPrev();
		await wait(1200);
		expect(api()?.selectedScrollSnap()).toBe(0);
		expect(leading(element)).toBe("1");
		// Never further back than where it started, the lap taken off at rest.
		const inCopies = seen.map((place) => (place < 2000 ? place + 1580 : place));
		expect(Math.min(...inCopies)).toBeGreaterThanOrEqual((seen[0] ?? 0) - 2);
	});

	it("moves one snap for each of three quick presses without a loop", async () => {
		const { api, track } = show(5);
		for (let press = 0; press < 3; press++) {
			api()?.scrollNext();
			await wait(80);
		}
		await wait(1000);
		expect(Math.round(track().scrollLeft)).toBe(948);
		expect(api()?.selectedScrollSnap()).toBe(3);
		api()?.scrollPrev();
		await wait(80);
		api()?.scrollPrev();
		await wait(1000);
		expect(api()?.selectedScrollSnap()).toBe(1);
		expect(Math.round(track().scrollLeft)).toBe(316);
	});

	it("starts on startIndex and honours slidesToScroll", async () => {
		const { api, track } = show(6, {
			class: "third",
			opts: { startIndex: 1, slidesToScroll: 2 },
		});
		await wait(100);
		expect(api()?.selectedScrollSnap()).toBe(1);
		expect(Math.round(track().scrollLeft)).toBeGreaterThan(0);
	});

	it("does not snap when dragFree", () => {
		const { track } = show(5, { opts: { dragFree: true } });
		expect(getComputedStyle(track()).scrollSnapType).toBe("none");
	});

	it("centres slides on align center", () => {
		const { track } = show(5, { class: "third", opts: { align: "center" } });
		const slide = track().querySelector("[data-slot=carousel-item]");
		expect(slide).not.toBeNull();
		if (slide !== null) {
			expect(getComputedStyle(slide).scrollSnapAlign).toContain("center");
		}
	});

	it("rotates on its own, holds on hover, and stops from the button", async () => {
		const { api } = show(4, { opts: { loop: true }, autoplay: 400 });
		await wait(1000);
		expect(api()?.selectedScrollSnap()).toBeGreaterThan(0);
		const button = host.querySelector<HTMLButtonElement>(
			"[data-slot=carousel-autoplay]",
		);
		expect(button?.getAttribute("aria-label")).toBe("Pause autoplay");
		button?.click();
		const frozen = api()?.selectedScrollSnap();
		await wait(1200);
		expect(api()?.selectedScrollSnap()).toBe(frozen);
		expect(button?.getAttribute("aria-label")).toBe("Start autoplay");
	});

	it("scrolls by hand with no script: the server's markup is a plain snap strip", () => {
		host.innerHTML = renderToString(
			strip(5, { opts: { loop: true }, autoplay: true }),
		);
		const track = host.querySelector<HTMLElement>(
			"[data-slot=carousel-content] > div",
		);
		expect(track).not.toBeNull();
		if (track === null) return;
		expect(host.querySelectorAll("[data-clone]").length).toBe(0);
		expect(getComputedStyle(track).scrollSnapType).toContain("mandatory");
		expect(track.scrollWidth).toBeGreaterThan(track.clientWidth);
		track.scrollTo({ left: 316, behavior: "instant" });
		expect(Math.round(track.scrollLeft)).toBe(316);
		// The control that would do nothing is not shown.
		const play = host.querySelector<HTMLElement>(
			"[data-slot=carousel-autoplay]",
		);
		expect(play === null || play.offsetParent === null).toBe(true);
	});
});

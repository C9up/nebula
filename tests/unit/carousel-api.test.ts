/**
 * The Carousel hands out its state, as shadcn's does through embla's API:
 * `setApi` for the owner, `useCarousel()` for a part inside.
 */

import { component, html } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	Carousel,
	type CarouselApi,
	CarouselContent,
	CarouselItem,
	CarouselNext,
	CarouselPrevious,
	useCarousel,
} from "../../src/organisms/Carousel.js";
import { disposeAll, mount, press } from "./helpers.js";

afterEach(() => {
	disposeAll();
	document.body.innerHTML = "";
});

/** Five slides of 200 px in a 200 px view, laid out by hand: jsdom has no layout. */
function layout(): HTMLElement | null {
	const track = document.querySelector<HTMLElement>(
		"[data-slot=carousel-content] > div",
	);
	if (track === null) return null;
	Object.defineProperty(track, "clientWidth", { value: 200 });
	Object.defineProperty(track, "scrollWidth", { value: 1000 });
	const scrolls: number[] = [];
	track.scrollBy = (options?: ScrollToOptions | number) => {
		if (typeof options === "object") scrolls.push(options.left ?? 0);
	};
	track.scrollTo = (options?: ScrollToOptions | number) => {
		if (typeof options === "object") scrolls.push(options.left ?? 0);
	};
	[...track.children].forEach((slide, index) => {
		Object.defineProperty(slide, "offsetWidth", { value: 200 });
		Object.defineProperty(slide, "offsetLeft", { value: index * 200 });
	});
	Object.defineProperty(track, "scrolls", { value: scrolls });
	return track;
}

function slides(count: number) {
	return Array.from({ length: count }, (_unused, index) =>
		CarouselItem({ children: String(index + 1) }),
	);
}

function setup(): { api: CarouselApi | undefined; track: HTMLElement | null } {
	let api: CarouselApi | undefined;
	mount(
		Carousel({
			setApi: (given) => {
				api = given;
			},
			children: () =>
				html`${CarouselContent({ children: slides(5) })}${CarouselPrevious({})}${CarouselNext({})}`,
		}),
	);
	return { api, track: layout() };
}

describe("nebula > Carousel API", () => {
	it("hands its API to setApi, with the count and the first slide selected", () => {
		const { api } = setup();
		expect(api?.count()).toBe(5);
		expect(api?.selectedIndex()).toBe(0);
		expect(api?.canScrollPrev()).toBe(false);
		expect(api?.orientation).toBe("horizontal");
	});

	it("moves the selection with scrollNext, scrollPrev and scrollTo", () => {
		const { api, track } = setup();
		const seen: number[] = [];
		const stop = api?.onSelect((index) => seen.push(index));
		api?.scrollNext();
		expect(api?.selectedIndex()).toBe(1);
		api?.scrollTo(3);
		expect(api?.selectedIndex()).toBe(3);
		api?.scrollPrev();
		expect(api?.selectedIndex()).toBe(2);
		// Past the end is the last slide.
		api?.scrollTo(9);
		expect(api?.selectedIndex()).toBe(4);
		expect(seen).toEqual([1, 3, 2, 4]);
		stop?.();
		api?.scrollTo(0);
		expect(seen).toEqual([1, 3, 2, 4]);
		// scrollTo lands on the slide's own offset.
		const scrolls = track === null ? [] : Reflect.get(track, "scrolls");
		// The strip here never moves, so `scrollPrev` counts from where `scrollTo`
		// asked it to go: 400, one slide short of 600.
		expect(scrolls).toEqual([200, 600, 400, 800, 0]);
	});

	it("counts from what is on screen again once a wheel moved the strip", () => {
		const { api, track } = setup();
		api?.scrollTo(3);
		if (track !== null) track.scrollLeft = 600;
		track?.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
		api?.scrollPrev();
		const scrolls = track === null ? [] : Reflect.get(track, "scrolls");
		expect(scrolls).toEqual([600, -200]);
	});

	it("reads the selection back from where a scroll came to rest", () => {
		const { api, track } = setup();
		if (track === null) throw new Error("no track");
		track.scrollLeft = 590;
		track.dispatchEvent(new Event("scroll"));
		expect(api?.canScrollPrev()).toBe(true);
		track.dispatchEvent(new Event("scrollend"));
		expect(api?.selectedIndex()).toBe(3);
	});

	it("announces the selected slide politely, and only once it changes", () => {
		const { api } = setup();
		const status = document.querySelector("[data-slot=carousel-status]");
		expect(status?.getAttribute("aria-live")).toBe("polite");
		expect(status?.textContent).toBe("");
		api?.scrollNext();
		expect(status?.textContent).toBe("Slide 2 of 5");
		document
			.querySelector("[data-slot=carousel]")
			?.dispatchEvent(press("ArrowRight"));
		expect(status?.textContent).toBe("Slide 3 of 5");
	});

	it("takes a translated announcement", () => {
		let api: CarouselApi | undefined;
		mount(
			Carousel({
				setApi: (given) => {
					api = given;
				},
				announcement: (position, count) =>
					`Diapositive ${position} sur ${count}`,
				children: () => html`${CarouselContent({ children: slides(3) })}`,
			}),
		);
		layout();
		api?.scrollNext();
		expect(
			document.querySelector("[data-slot=carousel-status]")?.textContent,
		).toBe("Diapositive 2 sur 3");
	});

	it("gives a part inside the same API through useCarousel", () => {
		const Counter = component(() => {
			const carousel = useCarousel();
			return html`<p data-testid="counter">${() =>
				`${carousel.selectedIndex() + 1}/${carousel.count()}`}</p>`;
		});
		mount(
			Carousel({
				children: () =>
					html`${CarouselContent({ children: slides(4) })}${CarouselNext({})}${Counter({})}`,
			}),
		);
		const track = layout();
		track?.dispatchEvent(new Event("scroll"));
		const counter = document.querySelector("[data-testid=counter]");
		expect(counter?.textContent).toBe("1/4");
		document
			.querySelector<HTMLButtonElement>("[data-slot=carousel-next]")
			?.click();
		expect(counter?.textContent).toBe("2/4");
	});

	it("throws when useCarousel is called outside a Carousel", () => {
		const Stray = component(() => {
			useCarousel();
			return html``;
		});
		expect(() => mount(Stray({}))).toThrow(/Carousel/);
	});
});

/**
 * The Carousel's automatic rotation: the delay, the hold on hover and focus,
 * the pause/play button, `prefers-reduced-motion`, and what is announced.
 */

import { html } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	Carousel,
	type CarouselApi,
	type CarouselAutoplayOptions,
	CarouselContent,
	CarouselItem,
	CarouselNext,
	CarouselPlayPause,
} from "../../src/organisms/Carousel.js";
import { mount } from "./helpers.js";

const proto = HTMLElement.prototype;
let moves = 0;
let reduce = false;
let change: (() => void) | undefined;

beforeEach(() => {
	vi.useFakeTimers();
	moves = 0;
	reduce = false;
	change = undefined;
	Object.defineProperty(proto, "scrollBy", {
		configurable: true,
		value() {
			moves += 1;
		},
	});
	Object.defineProperty(proto, "scrollTo", {
		configurable: true,
		value() {
			moves += 1;
		},
	});
	Object.defineProperty(window, "matchMedia", {
		configurable: true,
		value: () => ({
			get matches() {
				return reduce;
			},
			addEventListener: (_type: string, listener: () => void) => {
				change = listener;
			},
			removeEventListener: () => {},
		}),
	});
});

afterEach(() => {
	vi.useRealTimers();
	document.body.innerHTML = "";
	Reflect.deleteProperty(proto, "scrollBy");
	Reflect.deleteProperty(proto, "scrollTo");
	Reflect.deleteProperty(window, "matchMedia");
});

function build(autoplay: boolean | number | CarouselAutoplayOptions): {
	api: CarouselApi | undefined;
	root: HTMLElement | null;
} {
	let api: CarouselApi | undefined;
	mount(
		Carousel({
			autoplay,
			setApi: (given) => {
				api = given;
			},
			children: () =>
				html`${CarouselContent({
					children: [1, 2, 3].map((index) =>
						CarouselItem({ children: String(index) }),
					),
				})}${CarouselNext({})}${CarouselPlayPause({})}`,
		}),
	);
	return { api, root: document.querySelector("[data-slot=carousel]") };
}

const button = (): HTMLButtonElement | null =>
	document.querySelector("[data-slot=carousel-autoplay]");
const status = (): string | null | undefined =>
	document
		.querySelector("[data-slot=carousel-status]")
		?.getAttribute("aria-live");

describe("nebula > Carousel autoplay", () => {
	it("moves one slide each delay, 4 s by default", () => {
		const { api } = build(true);
		expect(api?.isPlaying()).toBe(true);
		vi.advanceTimersByTime(3999);
		expect(moves).toBe(0);
		vi.advanceTimersByTime(1);
		expect(moves).toBe(1);
		vi.advanceTimersByTime(4000);
		expect(moves).toBe(2);
	});

	it("takes the delay as a number or an option, and does nothing when off", () => {
		build(1000);
		vi.advanceTimersByTime(1000);
		expect(moves).toBe(1);
		document.body.innerHTML = "";
		moves = 0;
		build({ delay: 500, playOnInit: false });
		vi.advanceTimersByTime(5000);
		expect(moves).toBe(0);
		document.body.innerHTML = "";
		build(false);
		vi.advanceTimersByTime(5000);
		expect(moves).toBe(0);
	});

	it("holds while the pointer is over the carousel and resumes after", () => {
		const { root, api } = build(1000);
		root?.dispatchEvent(new Event("mouseenter"));
		vi.advanceTimersByTime(5000);
		expect(moves).toBe(0);
		expect(api?.isPlaying()).toBe(true);
		root?.dispatchEvent(new Event("mouseleave"));
		vi.advanceTimersByTime(1000);
		expect(moves).toBe(1);
	});

	it("holds while focus is inside and resumes when it leaves", () => {
		const { root } = build(1000);
		root?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
		vi.advanceTimersByTime(5000);
		expect(moves).toBe(0);
		root?.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
		vi.advanceTimersByTime(1000);
		expect(moves).toBe(1);
	});

	it("keeps rotating over a hover when pauseOnHover is off", () => {
		const { root } = build({ delay: 1000, pauseOnHover: false });
		root?.dispatchEvent(new Event("mouseenter"));
		vi.advanceTimersByTime(1000);
		expect(moves).toBe(1);
	});

	it("names its button by what pressing it does, and stops and starts on it", () => {
		build(1000);
		expect(button()?.getAttribute("aria-label")).toBe("Pause autoplay");
		expect(button()?.classList.contains("hidden")).toBe(false);
		button()?.click();
		expect(button()?.getAttribute("aria-label")).toBe("Start autoplay");
		vi.advanceTimersByTime(5000);
		expect(moves).toBe(0);
		button()?.click();
		expect(button()?.getAttribute("aria-label")).toBe("Pause autoplay");
		vi.advanceTimersByTime(1000);
		expect(moves).toBe(1);
	});

	it("plays on a press of the button even while the pointer is on it", () => {
		const { root } = build(1000);
		button()?.click();
		root?.dispatchEvent(new Event("mouseenter"));
		button()?.click();
		vi.advanceTimersByTime(1000);
		expect(moves).toBe(1);
	});

	it("takes custom button names", () => {
		mount(
			Carousel({
				autoplay: true,
				children: () =>
					html`${CarouselContent({ children: [CarouselItem({})] })}${CarouselPlayPause({ pauseLabel: "Arreter", playLabel: "Lancer" })}`,
			}),
		);
		expect(button()?.getAttribute("aria-label")).toBe("Arreter");
		button()?.click();
		expect(button()?.getAttribute("aria-label")).toBe("Lancer");
	});

	it("stops for good on an arrow key or a press on the strip, not on its own button", () => {
		const { root, api } = build(1000);
		button()?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
		expect(api?.isPlaying()).toBe(true);
		root?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
		expect(api?.isPlaying()).toBe(false);
		vi.advanceTimersByTime(5000);
		expect(moves).toBe(0);
	});

	it("keeps rotating after an interaction when stopOnInteraction is off", () => {
		const { root, api } = build({ delay: 1000, stopOnInteraction: false });
		root?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
		expect(api?.isPlaying()).toBe(true);
	});

	it("never starts under prefers-reduced-motion, and stops if it turns on", () => {
		reduce = true;
		const { api } = build(1000);
		expect(api?.isPlaying()).toBe(false);
		expect(button()?.disabled).toBe(true);
		vi.advanceTimersByTime(5000);
		expect(moves).toBe(0);
		reduce = false;
		change?.();
		expect(api?.isPlaying()).toBe(true);
		vi.advanceTimersByTime(1000);
		expect(moves).toBe(1);
		reduce = true;
		change?.();
		expect(api?.isPlaying()).toBe(false);
		vi.advanceTimersByTime(5000);
		expect(moves).toBe(1);
	});

	it("announces the slide only while it is not rotating", () => {
		const { root, api } = build(1000);
		expect(status()).toBe("off");
		root?.dispatchEvent(new Event("mouseenter"));
		expect(status()).toBe("polite");
		root?.dispatchEvent(new Event("mouseleave"));
		expect(status()).toBe("off");
		api?.stop();
		expect(status()).toBe("polite");
	});

	it("is polite without autoplay, and has no button to show", () => {
		mount(
			Carousel({
				children: () =>
					html`${CarouselContent({ children: [CarouselItem({})] })}${CarouselPlayPause({})}`,
			}),
		);
		expect(status()).toBe("polite");
		expect(button()?.classList.contains("hidden")).toBe(true);
	});

	it("goes back to the first slide at the end, or stops there on request", () => {
		const { api } = build({ delay: 1000, stopOnLastSnap: true });
		const track = document.querySelector<HTMLElement>(
			"[data-slot=carousel-content] > div",
		);
		if (track === null) throw new Error("no track");
		// No layout: the strip reads as at its end after a scroll event.
		Object.defineProperty(track, "scrollWidth", { value: 100 });
		Object.defineProperty(track, "clientWidth", { value: 100 });
		track.dispatchEvent(new Event("scroll"));
		vi.advanceTimersByTime(1000);
		expect(api?.isPlaying()).toBe(false);
		expect(moves).toBe(0);
	});
});

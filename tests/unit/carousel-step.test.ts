/**
 * The arrows move one slide, as embla's `scrollNext` does by default, even
 * when several slides share the view.
 */

import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	Carousel,
	CarouselContent,
	CarouselItem,
	CarouselNext,
	CarouselPrevious,
} from "../../src/organisms/Carousel.js";
import { disposeAll, mount } from "./helpers.js";

afterEach(() => {
	disposeAll();
	document.body.innerHTML = "";
});

function sized(element: Element | null, width: number): void {
	if (element === null) return;
	Object.defineProperty(element, "offsetWidth", { value: width });
	Object.defineProperty(element, "clientWidth", { value: width });
}

describe("nebula > Carousel step", () => {
	it("scrolls by one slide, not by the whole view", () => {
		mount(
			Carousel({
				children: () =>
					html`${CarouselContent({
						children: [1, 2, 3, 4].map((index) =>
							CarouselItem({ class: "basis-1/3", children: String(index) }),
						),
					})}${CarouselPrevious({})}${CarouselNext({})}`,
			}),
		);
		const track = document.querySelector("[data-slot=carousel-content] > div");
		sized(track, 600);
		sized(document.querySelector("[data-slot=carousel-item]"), 200);
		// Four slides of 200 px: room to scroll, so the next arrow is enabled.
		if (track !== null) {
			Object.defineProperty(track, "scrollWidth", { value: 800 });
			track.dispatchEvent(new Event("scroll"));
		}
		const steps: number[] = [];
		if (track instanceof HTMLElement) {
			track.scrollBy = (options?: ScrollToOptions | number) => {
				if (typeof options === "object") steps.push(options.left ?? 0);
			};
		}
		document
			.querySelector<HTMLButtonElement>("[data-slot=carousel-next]")
			?.click();
		expect(steps).toEqual([200]);
	});
});

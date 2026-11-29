import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	InlineCitationCard,
	InlineCitationCardBody,
	InlineCitationCardTrigger,
	InlineCitationCarousel,
	InlineCitationCarouselContent,
	InlineCitationCarouselHeader,
	InlineCitationCarouselIndex,
	InlineCitationCarouselItem,
	InlineCitationCarouselNext,
	InlineCitationCarouselPrev,
	InlineCitationSource,
} from "../../src/organisms/InlineCitation.js";
import { mount, portalContent, press } from "./helpers.js";

afterEach(() => {
	vi.useRealTimers();
	document.body.innerHTML = "";
});

function citation(sources: readonly string[]) {
	return InlineCitationCard({
		children: () =>
			html`${InlineCitationCardTrigger({ sources })}${InlineCitationCardBody({
				children: InlineCitationSource({
					title: "Suspense",
					description: "Display a fallback.",
					url: sources[0],
				}),
			})}`,
	});
}

describe("InlineCitation", () => {
	it("names its button after the first source's host and the others' count", () => {
		const view = mount(
			citation(["https://www.react.dev/a", "https://nextjs.org/b"]),
		);
		const button = view.host.querySelector("button");
		expect(button?.textContent).toBe("react.dev +1");
		expect(button?.dataset.variant).toBe("secondary");
		expect(button?.dataset.size).toBe("xs");
		view.dispose();
	});

	it("opens the card when the button takes focus, after the short delay", () => {
		vi.useFakeTimers();
		const view = mount(
			citation(["https://react.dev/reference/react/Suspense"]),
		);
		view.host
			.querySelector("button")
			?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
		expect(portalContent()).toBeNull();
		vi.advanceTimersByTime(10);
		const card = portalContent();
		expect(card?.getAttribute("role")).toBe("dialog");
		const link = card?.querySelector("a");
		expect(link?.getAttribute("href")).toBe(
			"https://react.dev/reference/react/Suspense",
		);
		expect(link?.getAttribute("target")).toBe("_blank");
		expect(link?.textContent).toContain("(opens in a new tab)");
		view.dispose();
	});

	it("shows no link for a URL that is not a web page", () => {
		const view = mount(
			InlineCitationSource({ title: "x", url: "javascript:alert(1)" }),
		);
		expect(view.host.querySelector("a")).toBeNull();
		view.dispose();
	});
});

describe("InlineCitationCarousel", () => {
	function pager() {
		return InlineCitationCarousel({
			children: () =>
				html`${InlineCitationCarouselHeader({
					children: html`${InlineCitationCarouselPrev({})}${InlineCitationCarouselNext(
						{},
					)}${InlineCitationCarouselIndex({})}`,
				})}${InlineCitationCarouselContent({
					children: ["one", "two", "three"].map((title) =>
						InlineCitationCarouselItem({ children: title }),
					),
				})}`,
		});
	}

	it("shows one source at a time and steps with the buttons and the arrows", () => {
		const view = mount(pager());
		const items = [
			...view.host.querySelectorAll<HTMLElement>(
				"[data-slot='inline-citation-carousel-item']",
			),
		];
		const index = view.host.querySelector(
			"[data-slot='inline-citation-carousel-index']",
		);
		const [prev, next] = [...view.host.querySelectorAll("button")];
		expect(items.map((item) => item.hidden)).toEqual([false, true, true]);
		expect(items[1]?.getAttribute("aria-label")).toBe("2 of 3");
		expect(index?.textContent).toBe("1/3");
		expect(index?.getAttribute("aria-live")).toBe("polite");
		expect(prev?.hasAttribute("disabled")).toBe(true);

		next?.click();
		expect(items.map((item) => item.hidden)).toEqual([true, false, true]);
		expect(index?.textContent).toBe("2/3");

		view.host
			.querySelector("[data-slot='inline-citation-carousel']")
			?.dispatchEvent(press("ArrowRight"));
		expect(index?.textContent).toBe("3/3");
		expect(next?.hasAttribute("disabled")).toBe(true);
		view.dispose();
	});

	it("moves focus off a button its own step disabled, so the card keeps it", () => {
		const view = mount(pager());
		const [prev, next] = [...view.host.querySelectorAll("button")];
		next?.focus();
		next?.click();
		expect(document.activeElement).toBe(next);
		next?.click();
		expect(next?.hasAttribute("disabled")).toBe(true);
		expect(document.activeElement).toBe(prev);
		view.dispose();
	});
});

describe("InlineCitation > keyboard", () => {
	it("Tab from the focused button enters the card and reaches the source's link", () => {
		vi.useFakeTimers();
		const view = mount(citation(["https://react.dev/reference"]));
		view.host.querySelector("button")?.focus();
		vi.advanceTimersByTime(10);
		const event = press("Tab", { cancelable: true });
		document.activeElement?.dispatchEvent(event);
		expect(event.defaultPrevented).toBe(true);
		expect(document.activeElement?.getAttribute("href")).toBe(
			"https://react.dev/reference",
		);
		view.dispose();
	});
});

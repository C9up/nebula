import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	Source,
	Sources,
	SourcesContent,
	SourcesTrigger,
} from "../../src/organisms/Sources.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

function sources(urls: readonly string[], defaultOpen = false) {
	return Sources({
		defaultOpen,
		children: () =>
			html`${SourcesTrigger({ count: urls.length })}${SourcesContent({
				children: urls.map((href) => Source({ href, title: href })),
			})}`,
	});
}

describe("Sources", () => {
	it("says how many sources the closed list holds, and opens on click", () => {
		const view = mount(sources(["https://pnpm.io/cli/create"]));
		const trigger = view.host.querySelector<HTMLButtonElement>(
			"[data-slot='trace-collapsible-trigger']",
		);
		expect(trigger?.textContent).toContain("Used 1 sources");
		expect(trigger?.getAttribute("aria-expanded")).toBe("false");
		expect(
			view.host
				.querySelector("[data-slot='trace-collapsible-content']")
				?.hasAttribute("hidden"),
		).toBe(true);
		trigger?.click();
		expect(trigger?.getAttribute("aria-expanded")).toBe("true");
		view.dispose();
	});

	it("opens each web page in a new tab and tells a screen reader", () => {
		const view = mount(sources(["https://pnpm.io/cli/create"], true));
		const link = view.host.querySelector("a[data-slot='source']");
		expect(link?.getAttribute("href")).toBe("https://pnpm.io/cli/create");
		expect(link?.getAttribute("target")).toBe("_blank");
		expect(link?.getAttribute("rel")).toBe("noreferrer");
		expect(link?.querySelector(".sr-only")?.textContent).toBe(
			" (opens in a new tab)",
		);
		view.dispose();
	});

	it("does not turn a script URL from the model into a link", () => {
		const view = mount(sources(["javascript:alert(1)"], true));
		const link = view.host.querySelector("[data-slot='source']");
		expect(link?.hasAttribute("href")).toBe(false);
		expect(link?.querySelector(".sr-only")).toBeNull();
		view.dispose();
	});

	it("falls back to the host when a source has no title", () => {
		const view = mount(
			Sources({
				defaultOpen: true,
				children: () =>
					SourcesContent({
						children: Source({ href: "https://docs.astro.build/en/" }),
					}),
			}),
		);
		expect(
			view.host.querySelector("[data-slot='trace-title']")?.textContent,
		).toContain("docs.astro.build");
		view.dispose();
	});
});

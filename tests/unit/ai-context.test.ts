import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Context,
	ContextCacheUsage,
	ContextContent,
	ContextContentBody,
	ContextContentFooter,
	ContextContentHeader,
	ContextInputUsage,
	ContextOutputUsage,
	type ContextProps,
	ContextTrigger,
} from "../../src/organisms/Context.js";
import { mount } from "./helpers.js";

afterEach(() => {
	vi.useRealTimers();
	document.body.innerHTML = "";
});

function card(props: Omit<ContextProps, "children">) {
	return mount(
		Context({
			...props,
			children: () => html`
				${ContextTrigger({})}
				${ContextContent({
					children: html`
						${ContextContentHeader({})}
						${ContextContentBody({
							children: html`${ContextInputUsage({})}${ContextOutputUsage({})}${ContextCacheUsage({})}`,
						})}
						${ContextContentFooter({})}
					`,
				})}
			`,
		}),
	);
}

function open(): void {
	vi.useFakeTimers();
	document
		.querySelector("[data-slot=hover-card-trigger]")
		?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
	vi.runOnlyPendingTimers();
}

describe("Context", () => {
	it("shows the share used on a real button", () => {
		const view = card({ usedTokens: 10_660, maxTokens: 128_000 });
		const button = document.querySelector(
			"[data-slot=hover-card-trigger] button",
		);
		expect(button?.textContent).toBe("8% context");
		view.dispose();
	});

	it("opens on focus with the counts, a named bar and the rows it has", () => {
		const view = card({
			usedTokens: 10_660,
			maxTokens: 128_000,
			usage: { inputTokens: 8420, outputTokens: 1260 },
		});
		open();
		const content = document.querySelector("[data-slot=hover-card-content]");
		expect(content?.getAttribute("role")).toBe("dialog");
		expect(content?.textContent).toContain("10.7K / 128K");
		const bar = document.querySelector("[role=progressbar]");
		expect(bar?.getAttribute("aria-label")).toBe("Context used");
		expect(bar?.getAttribute("aria-valuenow")).toBe("8");
		expect(
			document.querySelector("[data-slot=context-input-usage]")?.textContent,
		).toContain("8.4K");
		expect(
			document.querySelector("[data-slot=context-output-usage]")?.textContent,
		).toContain("1.3K");
		// No cache tokens reported: no row, rather than a "0".
		expect(
			document.querySelector("[data-slot=context-cache-usage]"),
		).toBeNull();
		// No cost given: no "$0.00" footer.
		expect(
			document.querySelector("[data-slot=context-content-footer]"),
		).toBeNull();
		view.dispose();
	});

	it("follows the usage while a reply streams", () => {
		const used = signal(1000);
		const view = card({ usedTokens: used, maxTokens: 10_000 });
		const button = document.querySelector(
			"[data-slot=hover-card-trigger] button",
		);
		expect(button?.textContent).toBe("10% context");
		used(5000);
		expect(button?.textContent).toBe("50% context");
		view.dispose();
	});

	it("shows the cost the app gives, in its currency and locale", () => {
		const view = card({
			usedTokens: 1000,
			maxTokens: 10_000,
			cost: 0.04,
			currency: "EUR",
			locale: "fr-FR",
		});
		open();
		const footer = document.querySelector("[data-slot=context-content-footer]");
		expect(footer?.textContent).toContain("Total cost");
		expect(footer?.textContent?.replace(/\s/g, " ")).toContain("0,04 €");
		view.dispose();
	});

	it("reads an empty window as nothing used, not Infinity", () => {
		const view = card({ usedTokens: 500, maxTokens: 0 });
		const button = document.querySelector(
			"[data-slot=hover-card-trigger] button",
		);
		expect(button?.textContent).toBe("0% context");
		view.dispose();
	});
});

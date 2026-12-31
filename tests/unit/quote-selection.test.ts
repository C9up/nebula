/**
 * QuoteSelection without a layout: the Markdown of a quote, the server's
 * markup, hydration and what an unmount leaves.
 */

import { html, hydrate, renderToString, resetIds } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	QuoteSelection,
	toMarkdownQuote,
} from "../../src/organisms/QuoteSelection.js";
import { layerCount } from "../../src/primitives/dismissable.js";
import { disposeAll, mount, portals } from "./helpers.js";

afterEach(() => {
	disposeAll();
	vi.useRealTimers();
	document.body.innerHTML = "";
});

describe("toMarkdownQuote", () => {
	it("marks every line, blank ones too, so it stays one quote", () => {
		expect(toMarkdownQuote("\none\r\n\r\ntwo\n")).toBe("> one\n>\n> two");
	});
});

describe("QuoteSelection", () => {
	const page = () =>
		html`${QuoteSelection({ onQuote: () => {}, children: html`<p>Some words.</p>` })}`;

	it("is rendered by the server with its content and no button", () => {
		const markup = renderToString(page());
		expect(markup).toContain("Some words.");
		expect(markup).toContain('data-slot="quote-selection"');
		expect(markup).not.toContain("<button");
	});

	function selectIn(host: HTMLElement): void {
		const paragraph = host.querySelector("p");
		if (paragraph === null) throw new Error("no paragraph");
		document.getSelection()?.selectAllChildren(paragraph);
		document.dispatchEvent(new Event("selectionchange"));
	}

	it("works once hydrated, and leaves nothing when unmounted", () => {
		vi.useFakeTimers();
		// jsdom has no layout for a range.
		Range.prototype.getBoundingClientRect = () => new DOMRect(10, 10, 50, 20);
		const host = document.createElement("div");
		document.body.append(host);
		resetIds();
		host.innerHTML = renderToString(page());
		resetIds();
		const stop = hydrate(host, page);
		selectIn(host);
		vi.advanceTimersByTime(299);
		expect(portals()).toHaveLength(0);
		vi.advanceTimersByTime(1);
		expect(portals()).toHaveLength(1);
		stop();
		expect(portals()).toHaveLength(0);
		expect(layerCount()).toBe(0);
		selectIn(host);
		vi.advanceTimersByTime(1000);
		expect(portals()).toHaveLength(0);
	});

	it("keeps one button through changes close together, and after a remount", () => {
		vi.useFakeTimers();
		Range.prototype.getBoundingClientRect = () => new DOMRect(10, 10, 50, 20);
		for (let i = 0; i < 2; i += 1) {
			const view = mount(page());
			selectIn(view.host);
			vi.advanceTimersByTime(100);
			selectIn(view.host);
			vi.advanceTimersByTime(300);
			selectIn(view.host);
			vi.advanceTimersByTime(300);
			expect(portals()).toHaveLength(1);
			view.dispose();
			expect(portals()).toHaveLength(0);
		}
	});
});

/**
 * ScrollArea's structure and wiring without a layout engine: the server's
 * markup is a plain scrolling box, bars appear once mounted, ScrollBar
 * follows shadcn's names, and the area keeps scrolling natively.
 */

import { html, renderToString, resetIds } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	ScrollArea,
	ScrollBar,
	scrollAreaClasses,
} from "../../src/atoms/ScrollArea.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

describe("ScrollArea server markup", () => {
	it("is a scrolling viewport with the native thin bar and no style or tabindex", () => {
		resetIds();
		const markup = renderToString(
			ScrollArea({ class: "h-40", children: html`<p>x</p>` }),
		);
		expect(markup).toContain('data-slot="scroll-area"');
		expect(markup).toContain('data-slot="scroll-area-viewport"');
		expect(markup).toContain("overflow-y-auto");
		expect(markup).toContain("[scrollbar-width:thin]");
		expect(markup).not.toContain("[scrollbar-width:none]");
		expect(markup).not.toMatch(/\sstyle=/);
		expect(markup).not.toContain("tabindex");
		expect(markup).not.toContain('data-slot="scroll-area-scrollbar"');
	});

	it("renders a ScrollBar child as a hidden shadcn part the CSS can see", () => {
		resetIds();
		const markup = renderToString(
			ScrollArea({
				children: html`<div>x</div>${ScrollBar({ orientation: "horizontal" })}`,
			}),
		);
		expect(markup).toContain('data-slot="scroll-area-scrollbar"');
		expect(markup).toContain('data-orientation="horizontal"');
		expect(markup).toContain('data-state="hidden"');
		expect(markup).toContain('aria-hidden="true"');
		expect(markup).toContain(
			"scroll-area-scrollbar][data-orientation=horizontal",
		);
	});

	it("keeps scrollAreaClasses for plain scrolling elements", () => {
		expect(scrollAreaClasses).toContain("overflow-auto");
		expect(scrollAreaClasses).toContain("[scrollbar-width:thin]");
	});
});

describe("ScrollArea once mounted", () => {
	it("draws the vertical bar, hides the native one and leaves content native", async () => {
		const view = mount(
			ScrollArea({ type: "always", children: html`<p>content</p>` }),
		);
		await tick();
		const viewport = view.host.querySelector<HTMLElement>(
			"[data-slot=scroll-area-viewport]",
		);
		expect(viewport?.className).toContain("[scrollbar-width:none]");
		const bars = view.host.querySelectorAll(
			"[data-slot=scroll-area-scrollbar]",
		);
		expect(bars.length).toBe(1);
		expect(bars[0]?.getAttribute("data-orientation")).toBe("vertical");
		expect(bars[0]?.getAttribute("data-state")).toBe("visible");
		expect(viewport?.textContent).toContain("content");
		view.dispose();
	});

	it("draws both bars for both axes and no duplicate when a ScrollBar is given", async () => {
		const both = mount(ScrollArea({ orientation: "both", children: html`x` }));
		await tick();
		expect(
			both.host.querySelectorAll("[data-slot=scroll-area-scrollbar]").length,
		).toBe(2);
		both.dispose();

		const given = mount(
			ScrollArea({
				children: html`x${ScrollBar({ orientation: "vertical" })}`,
			}),
		);
		await tick();
		expect(
			given.host.querySelectorAll("[data-slot=scroll-area-scrollbar]").length,
		).toBe(1);
		given.dispose();
	});

	it("gives a horizontal ScrollBar's axis room to scroll", async () => {
		const view = mount(
			ScrollArea({
				children: html`x${ScrollBar({ orientation: "horizontal" })}`,
			}),
		);
		await tick();
		const viewport = view.host.querySelector<HTMLElement>(
			"[data-slot=scroll-area-viewport]",
		);
		expect(viewport?.className).toContain("overflow-x-auto");
		expect(
			view.host.querySelectorAll("[data-orientation=vertical]").length,
		).toBe(1);
		view.dispose();
	});

	it("hides a bar with nothing to scroll for type auto", async () => {
		const view = mount(ScrollArea({ type: "auto", children: html`x` }));
		await tick();
		const bar = view.host.querySelector("[data-slot=scroll-area-scrollbar]");
		expect(bar?.getAttribute("data-state")).toBe("hidden");
		view.dispose();
	});

	it("wires a ScrollBar given in a plain template, not an accessor", async () => {
		const view = mount(
			ScrollArea({
				type: "always",
				children: html`<div>x</div>${ScrollBar({ orientation: "horizontal" })}`,
			}),
		);
		await tick();
		const bars = view.host.querySelectorAll(
			"[data-slot=scroll-area-scrollbar]",
		);
		expect(bars.length).toBe(2);
		for (const bar of bars)
			expect(bar.getAttribute("data-state")).toBe("visible");
		view.dispose();
	});

	it("renders a ScrollBar alone without a ScrollArea", () => {
		resetIds();
		expect(renderToString(ScrollBar({}))).toContain("scroll-area-scrollbar");
	});
});

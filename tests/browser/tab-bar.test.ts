/**
 * TabBar in Chromium: its height, the marks of the current entry, the keyboard,
 * and where the count sits.
 */

import "../../nebula.css";
import { html, renderToString } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { TabBar, TabBarItem } from "../../src/organisms/TabBar.js";

let host: HTMLElement | undefined;

afterEach(() => {
	host?.remove();
});

const icon = () => html`<svg viewBox="0 0 24 24" width="24" height="24"></svg>`;

function show(position?: "fixed"): HTMLElement {
	host = document.createElement("div");
	host.setAttribute("style", "width: 360px");
	host.innerHTML = renderToString(
		TabBar({
			position,
			children: html`${TabBarItem({ href: "#a", icon, label: "Inbox", active: true, count: 120 })}${TabBarItem(
				{ href: "#b", icon, label: "A very long label that cannot fit here" },
			)}${TabBarItem({ href: "#c", icon, label: "All" })}`,
		}),
	);
	document.body.appendChild(host);
	return host;
}

function all(root: HTMLElement, selector: string): HTMLElement[] {
	return [...root.querySelectorAll<HTMLElement>(selector)];
}

describe("TabBar", () => {
	it("shares the width between entries of 56 px", () => {
		const links = all(show(), "a");
		const boxes = links.map((link) => link.getBoundingClientRect());
		expect(boxes.map((box) => box.height)).toEqual([56, 56, 56]);
		expect(boxes.map((box) => Math.round(box.width))).toEqual([120, 120, 120]);
	});

	it("tells the current entry apart without colour", () => {
		const [current, other] = all(show(), "a");
		if (!current || !other) throw new Error("no links");
		expect(getComputedStyle(current).fontWeight).toBe("600");
		expect(getComputedStyle(other).fontWeight).toBe("400");
		expect(getComputedStyle(current, "::before").borderTopWidth).toBe("2px");
		expect(getComputedStyle(other, "::before").content).toBe("none");
	});

	it("reads the safe area of the screen under and beside the entries", () => {
		const nav = all(show(), "nav")[0];
		// Zero on a desktop: only the declarations can be checked here.
		const declared = [...document.styleSheets]
			.flatMap((sheet) => [...sheet.cssRules])
			.map((rule) => rule.cssText)
			.join("\n");
		for (const side of ["bottom", "left", "right"]) {
			expect(declared).toContain(
				`padding-${side}: env(safe-area-inset-${side})`,
			);
			expect(nav?.className).toContain(`env(safe-area-inset-${side})`);
		}
	});

	it("keeps the count on the icon, inside the bar, over no label", () => {
		const root = show();
		const [link] = all(root, "a");
		const [count] = all(root, "[data-slot=tab-bar-count]");
		const [glyph] = all(root, "[data-slot=tab-bar-icon] svg");
		const [label] = all(root, "[data-slot=tab-bar-label]");
		if (!link || !count || !glyph || !label) throw new Error("missing part");
		const badge = count.getBoundingClientRect();
		expect(badge.top).toBeGreaterThanOrEqual(link.getBoundingClientRect().top);
		expect(badge.left).toBeLessThan(glyph.getBoundingClientRect().right);
		expect(badge.bottom).toBeLessThanOrEqual(label.getBoundingClientRect().top);
	});

	it("is walked by Tab, and the arrows move nothing", async () => {
		const links = all(show(), "a");
		links[0]?.focus();
		await userEvent.keyboard("{ArrowRight}");
		expect(document.activeElement).toBe(links[0]);
		await userEvent.tab();
		expect(document.activeElement).toBe(links[1]);
	});

	it("sits at the bottom of the screen when fixed", () => {
		const [nav] = all(show("fixed"), "nav");
		expect(nav?.getBoundingClientRect().bottom).toBe(window.innerHeight);
		expect(nav?.getBoundingClientRect().width).toBe(window.innerWidth);
	});
});

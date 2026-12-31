/**
 * QuoteSelection in Chromium: real selections made by a mouse and by the
 * keyboard, a scripted one under a coarse pointer, and where the button lands.
 */

/// <reference types="@vitest/browser-playwright" />

import "../../nebula.css";
import { html, render, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import {
	type Quote,
	QuoteSelection,
	type QuoteSelectionProps,
} from "../../src/organisms/QuoteSelection.js";

let host: HTMLElement;
let quotes: Quote[] = [];
const cleanups: (() => void)[] = [];
const extra = signal("");

beforeEach(async () => {
	await page.viewport(800, 600);
	quotes = [];
	extra("");
	document.getSelection()?.removeAllRanges();
	host = document.createElement("div");
	host.style.padding = "40px";
	document.body.append(host);
});
afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
	window.scrollTo(0, 0);
});

function show(props: Partial<QuoteSelectionProps> = {}): void {
	cleanups.push(
		render(
			html`${QuoteSelection({
				onQuote: (quote) => quotes.push(quote),
				children: html`<p id="first">The quick brown fox jumps over the lazy dog.</p><p id="second">Pack my box with five dozen liquor jugs.</p><textarea id="field">inside a field</textarea><p>${extra}</p>`,
				...props,
			})}<p id="outside">Outside the content entirely.</p>`,
			host,
		),
	);
}

const byId = (id: string): HTMLElement => {
	const found = document.getElementById(id);
	if (found === null) throw new Error(`no ${id}`);
	return found;
};
const text = (id: string): Text => {
	const node = [...byId(id).childNodes].find((child) => child instanceof Text);
	if (!(node instanceof Text)) throw new Error(`no text in ${id}`);
	return node;
};
/** The rectangle of some characters of a paragraph. */
function chars(id: string, from: number, to: number): DOMRect {
	const range = document.createRange();
	range.setStart(text(id), from);
	range.setEnd(text(id), to);
	return range.getBoundingClientRect();
}
function select(from: [string, number], to: [string, number]): void {
	document
		.getSelection()
		?.setBaseAndExtent(text(from[0]), from[1], text(to[0]), to[1]);
}
const button = () =>
	document.querySelector<HTMLButtonElement>(
		'[data-slot="quote-selection-button"]',
	);
const shownRect = (): DOMRect => {
	const found = button();
	if (found === null) throw new Error("no button");
	return found.getBoundingClientRect();
};
const wait = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));
const live = () => host.querySelector("[aria-live]")?.textContent;

function onPage(x: number, y: number): { x: number; y: number } {
	const outer = window.frameElement;
	if (outer === null) return { x, y };
	const rect = outer.getBoundingClientRect();
	const scale = rect.width / window.innerWidth;
	return { x: rect.left + x * scale, y: rect.top + y * scale };
}
async function mouse(
	type: "mousePressed" | "mouseMoved" | "mouseReleased",
	x: number,
	y: number,
): Promise<void> {
	await cdp().send("Input.dispatchMouseEvent", {
		type,
		...onPage(x, y),
		button: "left",
		buttons: type === "mouseReleased" ? 0 : 1,
		clickCount: 1,
	});
}
/** Drag from before the 5th character of the first paragraph to after "brown". */
async function dragQuickBrown(release = true): Promise<void> {
	const a = chars("first", 4, 5);
	const b = chars("first", 14, 15);
	const y = a.top + a.height / 2;
	await mouse("mousePressed", a.left + 0.5, y);
	await mouse("mouseMoved", (a.left + b.left) / 2, y);
	await mouse("mouseMoved", b.right - 0.5, y);
	if (release) await mouse("mouseReleased", b.right - 0.5, y);
}

describe("with a mouse", () => {
	it("shows on release, near the selection, and hands over text and range", async () => {
		show();
		await dragQuickBrown(false);
		await wait(450);
		expect(button()).toBeNull();
		const at = chars("first", 4, 15);
		await mouse("mouseReleased", at.right, at.top + at.height / 2);
		await expect.poll(button).not.toBeNull();
		const selected = document.getSelection()?.toString() ?? "";
		expect(selected).toContain("quick brown");
		const rect = shownRect();
		const passage = document
			.getSelection()
			?.getRangeAt(0)
			.getBoundingClientRect();
		if (passage === undefined) throw new Error("no selection");
		expect(Math.round(rect.top - passage.bottom)).toBeGreaterThanOrEqual(7);
		expect(Math.round(rect.top - passage.bottom)).toBeLessThanOrEqual(9);
		expect(
			Math.abs(rect.left + rect.width / 2 - (passage.left + passage.width / 2)),
		).toBeLessThan(2);
		expect(live()).toBe("Quote button available. Press Tab to reach it.");
		await mouse("mousePressed", rect.left + 10, rect.top + 10);
		expect(document.getSelection()?.toString()).toBe(selected);
		await mouse("mouseReleased", rect.left + 10, rect.top + 10);
		expect(quotes.map((q) => [q.text, q.range.toString()])).toEqual([
			[selected, selected],
		]);
		expect(button()).toBeNull();
		expect(document.getSelection()?.isCollapsed).toBe(true);
	});

	it("goes away with the selection, and comes back for the next", async () => {
		show();
		await dragQuickBrown();
		await expect.poll(button).not.toBeNull();
		const away = byId("outside").getBoundingClientRect();
		await mouse("mousePressed", away.right - 5, away.top + 5);
		await mouse("mouseReleased", away.right - 5, away.top + 5);
		await wait(50);
		expect(button()).toBeNull();
		expect(live()).toBe("");
		await dragQuickBrown();
		await expect.poll(button).not.toBeNull();
		document.getSelection()?.removeAllRanges();
		await expect.poll(button).toBeNull();
	});

	it("announces each selection, two drags in a row", async () => {
		show();
		await dragQuickBrown();
		await expect.poll(button).not.toBeNull();
		const seen: string[] = [];
		const region = host.querySelector("[aria-live]");
		if (region === null) throw new Error("no live region");
		const observer = new MutationObserver(() => seen.push(live() ?? ""));
		observer.observe(region, {
			subtree: true,
			childList: true,
			characterData: true,
		});
		const at = chars("second", 0, 8);
		await mouse("mousePressed", at.left + 1, at.top + 4);
		await mouse("mouseMoved", at.right - 1, at.top + 4);
		await mouse("mouseReleased", at.right - 1, at.top + 4);
		await expect.poll(button).not.toBeNull();
		observer.disconnect();
		expect(seen).toEqual([
			"",
			"Quote button available. Press Tab to reach it.",
		]);
	});

	it("takes a triple click on a paragraph", async () => {
		show();
		const at = chars("second", 6, 7);
		for (const clickCount of [1, 2, 3])
			for (const type of ["mousePressed", "mouseReleased"] as const)
				await cdp().send("Input.dispatchMouseEvent", {
					type,
					...onPage(at.left, at.top + 4),
					button: "left",
					clickCount,
				});
		await expect.poll(button).not.toBeNull();
	});
});

describe("what does not count", () => {
	it("a selection that runs outside, a blank one, or one in a field", async () => {
		show();
		select(["second", 0], ["outside", 5]);
		await wait(400);
		expect(button()).toBeNull();
		select(["outside", 0], ["outside", 7]);
		await wait(400);
		expect(button()).toBeNull();
		select(["first", 3], ["first", 4]);
		await wait(400);
		expect(button()).toBeNull();
		const field = byId("field");
		if (!(field instanceof HTMLTextAreaElement)) throw new Error("no field");
		field.focus();
		field.setSelectionRange(0, 6);
		await wait(400);
		expect(button()).toBeNull();
	});
});

describe("with the keyboard", () => {
	it("shows after a pause, is reached by Tab, and closes on Escape", async () => {
		show();
		// Keys move an existing selection (a caret in plain text needs caret
		// browsing): a real drag over "q", its button closed, then the keys.
		const q = chars("first", 4, 5);
		await mouse("mousePressed", q.left + 0.5, q.top + 4);
		await mouse("mouseMoved", q.right - 0.5, q.top + 4);
		await mouse("mouseReleased", q.right - 0.5, q.top + 4);
		await expect.poll(button).not.toBeNull();
		await userEvent.keyboard("{Escape}");
		expect(button()).toBeNull();
		for (let i = 0; i < 4; i += 1)
			await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
		expect(document.getSelection()?.toString()).toBe("quick");
		expect(button()).toBeNull();
		await expect.poll(button).not.toBeNull();
		const passage = chars("first", 4, 9);
		expect(shownRect().top - passage.bottom).toBeLessThan(12);
		expect(shownRect().top).toBeGreaterThan(passage.bottom);
		// Extending keeps the one button and the one announcement.
		const first = button();
		await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
		await wait(400);
		expect(button()).toBe(first);
		await userEvent.keyboard("{Tab}");
		expect(document.activeElement).toBe(button());
		expect(document.getSelection()?.toString()).toBe("quick ");
		await userEvent.keyboard("{Escape}");
		expect(button()).toBeNull();
		expect(document.getSelection()?.toString()).toBe("quick ");
		await wait(400);
		expect(button()).toBeNull();
		await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
		await expect.poll(button).not.toBeNull();
		await userEvent.keyboard("{Tab}{Enter}");
		expect(quotes.map((q) => q.text)).toEqual(["quick b"]);
	});

	it("does not hold the focus on the button", async () => {
		show();
		select(["first", 4], ["first", 9]);
		await expect.poll(button).not.toBeNull();
		await userEvent.keyboard("{Tab}");
		expect(document.activeElement).toBe(button());
		await userEvent.keyboard("{Tab}");
		expect(document.activeElement).not.toBe(button());
		await userEvent.keyboard("{Tab}");
		expect(document.activeElement).not.toBe(button());
	});
});

describe("by touch", () => {
	afterEach(async () => {
		await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
	});

	it("shows lower under a coarse pointer, and a tap quotes", async () => {
		await cdp().send("Emulation.setTouchEmulationEnabled", {
			enabled: true,
			maxTouchPoints: 1,
		});
		expect(matchMedia("(pointer: coarse)").matches).toBe(true);
		show({ maxLength: 9, label: "Citer" });
		select(["first", 4], ["first", 19]);
		await expect.poll(button).not.toBeNull();
		const passage = chars("first", 4, 19);
		expect(Math.round(shownRect().top - passage.bottom)).toBeGreaterThanOrEqual(
			31,
		);
		const rect = shownRect();
		const point = onPage(rect.left + 10, rect.top + 10);
		await cdp().send("Input.dispatchTouchEvent", {
			type: "touchStart",
			touchPoints: [point],
		});
		await cdp().send("Input.dispatchTouchEvent", {
			type: "touchEnd",
			touchPoints: [],
		});
		await expect.poll(() => quotes.map((q) => q.text)).toEqual(["quick bro…"]);
		expect(quotes[0]?.range.toString()).toBe("quick brown fox");
	});
});

describe("while the page moves", () => {
	it("follows the scroll of the page, and leaves with the passage", async () => {
		host.style.height = "2000px";
		show();
		window.scrollTo(0, 0);
		select(["second", 0], ["second", 4]);
		await expect.poll(button).not.toBeNull();
		const before = shownRect().top;
		window.scrollTo(0, 30);
		await expect.poll(() => Math.round(before - shownRect().top)).toBe(30);
		window.scrollTo(0, 500);
		await expect.poll(() => shownRect().height).toBe(0);
		window.scrollTo(0, 0);
		await expect
			.poll(() => Math.round(shownRect().top))
			.toBe(Math.round(before));
	});

	it("hides a passage scrolled out of a box that clips it", async () => {
		show({ class: "h-16 overflow-auto" });
		select(["first", 0], ["first", 9]);
		await expect.poll(button).not.toBeNull();
		const content = host.querySelector('[data-slot="quote-selection"]');
		if (content === null) throw new Error("no content");
		content.scrollTop = 200;
		await expect.poll(() => shownRect().height).toBe(0);
		content.scrollTop = 0;
		await expect.poll(() => shownRect().height).toBeGreaterThan(0);
	});

	it("follows content that grows above, and leaves nothing behind", async () => {
		show();
		select(["second", 0], ["second", 4]);
		await expect.poll(button).not.toBeNull();
		const before = shownRect().top;
		byId("first").append(document.createElement("br"), "more");
		await expect.poll(() => shownRect().top).toBeGreaterThan(before + 10);
		for (const cleanup of cleanups.splice(0)) cleanup();
		expect(document.querySelector("[data-nebula-portal]")).toBeNull();
		host.innerHTML = '<p id="second">again</p>';
		select(["second", 0], ["second", 4]);
		await wait(400);
		expect(button()).toBeNull();
	});
});

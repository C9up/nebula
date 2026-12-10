/**
 * LogView in Chromium: a log of 500,000 lines builds only the lines in view,
 * follows its end as lines arrive, holds its place once scrolled up, and comes
 * back with its button; a selection copies the text without its codes.
 */

import "../../nebula.css";
import { render, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LogView } from "../../src/organisms/LogView.js";

const ESC = "\u001b";

let host: HTMLElement;
const cleanups: (() => void)[] = [];
const errors: string[] = [];
const onError = (event: ErrorEvent): void => {
	errors.push(event.message);
};

beforeEach(() => {
	host = document.createElement("div");
	host.style.width = "800px";
	document.body.appendChild(host);
	errors.length = 0;
	window.addEventListener("error", onError);
});

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
	window.removeEventListener("error", onError);
	location.hash = "";
});

const frame = () =>
	new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function settle(frames = 4): Promise<void> {
	for (let i = 0; i < frames; i++) await frame();
}

function makeLines(count: number, from = 0): string[] {
	return Array.from({ length: count }, (_, index) => {
		const n = from + index + 1;
		return n % 7 === 0
			? `${ESC}[31merror${ESC}[0m request ${n} failed`
			: `${ESC}[32minfo${ESC}[0m request ${n} ok`;
	});
}

const linesIn = (root: HTMLElement): HTMLElement[] => [
	...root.querySelectorAll<HTMLElement>("[data-slot=log-line]"),
];

function scroller(): HTMLElement {
	const element = host.querySelector<HTMLElement>("[role=region]");
	if (element === null) throw new Error("no scroller");
	return element;
}

const atEnd = (element: HTMLElement): boolean =>
	element.scrollHeight - element.scrollTop - element.clientHeight < 2;

describe("LogView in Chromium", () => {
	it("builds fewer than 80 lines of 500,000, at the end, and follows new ones", async () => {
		const lines = signal<readonly string[]>(makeLines(500_000));
		cleanups.push(render(LogView({ lines }), host));
		await settle();
		const view = scroller();
		expect(view.scrollHeight).toBeGreaterThan(500_000 * 20 - 1);
		expect(linesIn(host).length).toBeLessThan(80);
		expect(atEnd(view)).toBe(true);
		expect(linesIn(host).at(-1)?.getAttribute("data-line")).toBe("500000");

		lines([...lines(), ...makeLines(3, 500_000)]);
		await settle();
		expect(atEnd(view)).toBe(true);
		expect(linesIn(host).at(-1)?.textContent).toContain(
			"request 500003 failed",
		);
		expect(linesIn(host).length).toBeLessThan(80);
		expect(errors).toEqual([]);
	});

	it("holds its place once scrolled up, and comes back with its button", async () => {
		const lines = signal<readonly string[]>(makeLines(10_000));
		cleanups.push(render(LogView({ lines }), host));
		await settle();
		const view = scroller();
		expect(host.querySelector("[data-slot=log-jump]")).toBeNull();

		view.scrollTop = 1000 * 20;
		await settle();
		const top = view.scrollTop;
		lines([...lines(), ...makeLines(50, 10_000)]);
		await settle();
		expect(view.scrollTop).toBe(top);
		expect(linesIn(host)[0]?.getAttribute("data-line")).not.toBe("10050");

		const jump = host.querySelector<HTMLElement>("[data-slot=log-jump]");
		expect(jump?.textContent).toContain("Jump to the end");
		jump?.click();
		await settle();
		expect(atEnd(view)).toBe(true);
		expect(host.querySelector("[data-slot=log-jump]")).toBeNull();
		expect(linesIn(host).at(-1)?.getAttribute("data-line")).toBe("10050");
	});

	it("scrolls to the line of a link, and copies text without codes or numbers", async () => {
		const lines = makeLines(5_000);
		cleanups.push(render(LogView({ lines, follow: false }), host));
		await settle();
		location.hash = "#L2500";
		await settle(6);
		const target = host.querySelector<HTMLElement>("[data-target]");
		expect(target?.getAttribute("data-line")).toBe("2500");
		const view = scroller().getBoundingClientRect();
		const box = target?.getBoundingClientRect();
		expect(box?.top).toBeGreaterThan(view.top);
		expect(box?.bottom).toBeLessThan(view.bottom);

		if (target === undefined || target === null) throw new Error("no line");
		const range = document.createRange();
		range.selectNodeContents(target);
		const selection = window.getSelection();
		selection?.removeAllRanges();
		selection?.addRange(range);
		const copied = selection?.toString() ?? "";
		expect(target?.textContent).toBe("2500 info request 2500 ok");
		expect(copied).toContain("info request 2500 ok");
		expect(copied).not.toContain(ESC);
		// The number is `select-none`: a selection across lines leaves it out.
		const number = target.querySelector("[data-slot=log-line-number]");
		if (number === null) throw new Error("no line number");
		expect(getComputedStyle(number).userSelect).toBe("none");
	});
});

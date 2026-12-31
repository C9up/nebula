/**
 * Sortable in Chromium: what needs a layout and a real pointer. The touch cases
 * go through the browser's own input, as Kanban's.
 */

/// <reference types="@vitest/browser-playwright" />

import "../../nebula.css";
import { html, render, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cdp, page } from "vitest/browser";
import {
	moveItem,
	Sortable,
	type SortableProps,
} from "../../src/organisms/Sortable.js";

const names = signal<readonly string[]>([]);
let moves: [string, number, number][] = [];
let host: HTMLElement;
const cleanups: (() => void)[] = [];

beforeEach(async () => {
	await page.viewport(800, 600);
	names(["Alpha", "Beta", "Gamma", "Delta"]);
	moves = [];
	host = document.createElement("div");
	host.style.width = "400px";
	document.body.append(host);
});
afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
	window.scrollTo(0, 0);
});

function show(props: Partial<SortableProps<string>> = {}): void {
	cleanups.push(
		render(
			Sortable<string>({
				label: "Names",
				items: names,
				itemKey: (name) => name,
				itemLabel: (name) => name,
				onMove: ({ item, from, to }) => {
					moves.push([item, from, to]);
					names(moveItem(names(), from, to));
				},
				...props,
			}),
			host,
		),
	);
}

const row = (name: string): HTMLElement => {
	const found = [
		...host.querySelectorAll<HTMLElement>('[data-slot="sortable-item"]'),
	].find((one) => one.dataset.key === name);
	if (found === undefined) throw new Error(`no row ${name}`);
	return found;
};
const handle = (name: string): HTMLElement => {
	const found = row(name).querySelector<HTMLElement>("button");
	if (found === null) throw new Error(`no handle ${name}`);
	return found;
};
const copy = (): HTMLElement | null =>
	document.querySelector('[data-slot="sortable-copy"]');

interface Point {
	x: number;
	y: number;
}
const center = (element: Element): Point => {
	const rect = element.getBoundingClientRect();
	return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
};
/** Just under the middle of a row: what is held lands after it. */
const past = (name: string): Point => {
	const at = center(row(name));
	return { x: at.x, y: at.y + 4 };
};

/** The tests run in a frame: the browser counts from the corner of the page. */
function onPage({ x, y }: Point): Point {
	const frame = window.frameElement;
	if (frame === null) return { x, y };
	const rect = frame.getBoundingClientRect();
	const scale = rect.width / window.innerWidth;
	return { x: rect.left + x * scale, y: rect.top + y * scale };
}
async function mouse(
	type: "mousePressed" | "mouseMoved" | "mouseReleased",
	at: Point,
): Promise<void> {
	await cdp().send("Input.dispatchMouseEvent", {
		type,
		...onPage(at),
		button: "left",
		buttons: type === "mouseReleased" ? 0 : 1,
		clickCount: 1,
	});
}
async function touch(
	type: "touchStart" | "touchMove" | "touchEnd",
	at?: Point,
): Promise<void> {
	await cdp().send("Input.dispatchTouchEvent", {
		type,
		touchPoints: at === undefined ? [] : [onPage(at)],
	});
}
async function drag(from: Point, to: Point): Promise<void> {
	await mouse("mousePressed", from);
	for (const part of [0.1, 0.5, 1])
		await mouse("mouseMoved", {
			x: from.x + (to.x - from.x) * part,
			y: from.y + (to.y - from.y) * part,
		});
}

describe("Sortable with a mouse", () => {
	it("marks where the row would land, and drops it there", async () => {
		show();
		const to = past("Beta");
		await drag(center(handle("Alpha")), to);
		expect(copy()).not.toBeNull();
		expect(row("Alpha").dataset.held).toBe("");
		expect(row("Gamma").dataset.drop).toBe("");
		const line = getComputedStyle(row("Gamma"), "::before");
		expect([line.height, line.position]).toEqual(["2px", "absolute"]);
		await mouse("mouseReleased", to);
		expect(moves).toEqual([["Alpha", 0, 1]]);
		expect(names()).toEqual(["Beta", "Alpha", "Gamma", "Delta"]);
		expect(copy()).toBeNull();
		await expect.poll(() => document.activeElement).toBe(handle("Alpha"));
	});

	it("goes up, and to the end past the last row", async () => {
		show();
		const up = { x: 60, y: row("Alpha").getBoundingClientRect().top + 2 };
		await drag(center(handle("Gamma")), up);
		await mouse("mouseReleased", up);
		const down = {
			x: 60,
			y: row("Delta").getBoundingClientRect().bottom + 80,
		};
		await drag(center(handle("Alpha")), down);
		expect(
			host.querySelector<HTMLElement>('[data-slot="sortable-end"]')?.dataset
				.drop,
		).toBe("");
		await mouse("mouseReleased", down);
		expect(moves).toEqual([
			["Gamma", 2, 0],
			["Alpha", 1, 3],
		]);
		expect(names()).toEqual(["Gamma", "Beta", "Delta", "Alpha"]);
	});

	it("measures rows of different heights", async () => {
		show({
			renderItem: (name) =>
				html`<p class="${() => (name() === "Beta" ? "h-40" : "h-8")}">${name}</p>`,
		});
		const beta = row("Beta").getBoundingClientRect();
		const above = { x: 60, y: beta.top + 60 };
		await drag(center(handle("Alpha")), above);
		// Over the upper half of a tall row: still before it.
		expect(host.querySelector("[data-drop]")).toBeNull();
		await mouse("mouseMoved", { x: 60, y: beta.top + 100 });
		expect(row("Gamma").dataset.drop).toBe("");
		await mouse("mouseReleased", { x: 60, y: beta.top + 100 });
		expect(moves).toEqual([["Alpha", 0, 1]]);
	});

	it("puts the row back on Escape, and where it was dropped at home", async () => {
		show();
		const to = past("Gamma");
		await drag(center(handle("Alpha")), to);
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		expect(copy()).toBeNull();
		expect(host.querySelector("[data-held], [data-drop]")).toBeNull();
		await mouse("mouseReleased", to);
		const near = { ...center(handle("Beta")), x: 120 };
		await drag(center(handle("Beta")), near);
		await mouse("mouseReleased", near);
		expect(moves).toEqual([]);
	});

	it("drags by the handle only", async () => {
		show();
		const content = row("Alpha").querySelector(
			'[data-slot="sortable-content"]',
		);
		if (content === null) throw new Error("no content");
		await drag(center(content), past("Gamma"));
		expect(copy()).toBeNull();
		await mouse("mouseReleased", past("Gamma"));
		expect(moves).toEqual([]);
	});

	it("lets go of a row that leaves, of a list that is disabled or taken away", async () => {
		const disabled = signal(false);
		show({ disabled });
		await drag(center(handle("Alpha")), past("Beta"));
		names(names().filter((name) => name !== "Alpha"));
		expect(copy()).toBeNull();
		await mouse("mouseReleased", past("Beta"));
		await drag(center(handle("Beta")), past("Gamma"));
		expect(copy()).not.toBeNull();
		disabled(true);
		expect(copy()).toBeNull();
		await mouse("mouseReleased", past("Gamma"));
		disabled(false);
		const to = past("Gamma");
		await drag(center(handle("Beta")), to);
		for (const cleanup of cleanups.splice(0)) cleanup();
		expect(copy()).toBeNull();
		await mouse("mouseReleased", to);
		expect(moves).toEqual([]);
	});

	it("scrolls near an edge, and counts what scrolled under a still pointer", async () => {
		names(Array.from({ length: 60 }, (_unused, index) => `Row ${index}`));
		host.style.height = "240px";
		host.style.overflowY = "auto";
		show();
		const at = { x: 60, y: host.getBoundingClientRect().bottom - 4 };
		await drag(center(handle("Row 0")), at);
		await expect
			.poll(() => host.scrollTop, { timeout: 3000 })
			.toBeGreaterThan(200);
		await mouse("mouseReleased", at);
		expect(moves[0]?.[2]).toBeGreaterThan(8);
	});
});

describe("Sortable with a finger", () => {
	it("moves a row by its handle at once, without scrolling the page", async () => {
		names(Array.from({ length: 40 }, (_unused, index) => `Row ${index}`));
		show();
		const from = center(handle("Row 1"));
		const to = past("Row 4");
		await touch("touchStart", from);
		for (let part = 0.1; part <= 1; part += 0.1)
			await touch("touchMove", {
				x: from.x,
				y: from.y + (to.y - from.y) * part,
			});
		await touch("touchMove", { x: from.x, y: to.y });
		expect(copy()).not.toBeNull();
		await touch("touchEnd");
		await expect.poll(() => moves).toEqual([["Row 1", 1, 4]]);
		expect(window.scrollY).toBe(0);
	});

	it("scrolls the page from the rest of a row", async () => {
		names(Array.from({ length: 60 }, (_unused, index) => `Row ${index}`));
		show();
		const from = { x: 200, y: 400 };
		await touch("touchStart", from);
		for (let y = 0; y <= 200; y += 20)
			await touch("touchMove", { x: from.x, y: from.y - y });
		await touch("touchEnd");
		await expect.poll(() => window.scrollY).toBeGreaterThan(80);
		expect(moves).toEqual([]);
	});
});

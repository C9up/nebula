/// <reference types="@vitest/browser-playwright" />
/**
 * MonthView in Chromium: what depends on its width, and a real mouse or finger.
 */

import "../../nebula.css";
import { render, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cdp, page } from "vitest/browser";
import {
	MonthView,
	type MonthViewChange,
	type MonthViewEntry,
	type MonthViewProps,
} from "../../src/organisms/MonthView.js";

let host: HTMLElement;
let changes: MonthViewChange[] = [];
let activated: string[] = [];
const entries = signal<readonly MonthViewEntry[]>([]);
const cleanups: (() => void)[] = [];

beforeEach(async () => {
	await page.viewport(1000, 1100);
	changes = [];
	activated = [];
	entries([
		{ key: "a", date: "2026-03-10", title: "Write", time: "09:00" },
		{ key: "b", date: "2026-03-10", title: "Read", movable: false },
		{ key: "c", date: "2026-03-14", title: "Send", tone: "success" },
	]);
	host = document.createElement("div");
	document.body.append(host);
});
afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
	window.scrollTo(0, 0);
});

function show(props: Partial<MonthViewProps> = {}, width = 900): void {
	host.style.width = `${width}px`;
	cleanups.push(
		render(
			MonthView({
				label: "Tasks",
				entries,
				today: "2026-03-14",
				locale: "en-GB",
				onMove: (change) => {
					changes.push(change);
				},
				onActivate: (entry) => {
					activated.push(entry.key);
				},
				...props,
			}),
			host,
		),
	);
}

const one = (slot: string, key: string): HTMLElement => {
	const found = [
		...host.querySelectorAll<HTMLElement>(`[data-slot="${slot}"]`),
	].find((element) => element.dataset.key === key);
	if (found === undefined) throw new Error(`no ${slot} ${key}`);
	return found;
};
const cell = (day: string): HTMLElement => one("month-view-cell", day);
const copy = (): Element | null =>
	document.querySelector('[data-slot="month-view-copy"]');
const picked = (): string | undefined =>
	host.querySelector<HTMLElement>("[data-picked]")?.dataset.key;
const isDrawn = (element: Element | null): boolean =>
	(element?.getBoundingClientRect().height ?? 0) > 0;

interface Point {
	x: number;
	y: number;
}
const center = (element: Element): Point => {
	const rect = element.getBoundingClientRect();
	return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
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

describe("MonthView and its width", () => {
	it("draws entries where there is room, and dots on a phone", () => {
		show();
		const day = cell("2026-03-10");
		const dots = day.querySelector('[data-slot="month-view-dots"]');
		expect(isDrawn(one("month-view-pill", "a"))).toBe(true);
		expect(isDrawn(dots)).toBe(false);
		host.style.width = "360px";
		expect(isDrawn(one("month-view-pill", "a"))).toBe(false);
		expect(isDrawn(dots)).toBe(true);
		expect(dots?.children).toHaveLength(2);
		// Seven days across, each wide enough for a finger, none cut off.
		expect(day.getBoundingClientRect().width).toBeGreaterThan(44);
		expect(host.scrollWidth).toBe(360);
	});
});

describe("MonthView and what is seen of it", () => {
	it("rings the day that has the focus, and the one an entry would go to", async () => {
		show();
		const ring = (day: string): string => getComputedStyle(cell(day)).boxShadow;
		expect(ring("2026-03-14")).toBe("none");
		cell("2026-03-14").focus();
		cell("2026-03-14").dispatchEvent(
			new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
		);
		await expect.poll(() => ring("2026-03-21")).toMatch(/2px inset/);
		await drag(center(one("month-view-pill", "a")), center(cell("2026-03-19")));
		expect(ring("2026-03-19")).toMatch(/2px inset/);
		await mouse("mouseReleased", center(cell("2026-03-19")));
	});

	it("gives an entry the edge of its tone", () => {
		show();
		expect(
			getComputedStyle(one("month-view-pill", "c")).borderInlineStartWidth,
		).toBe("2px");
	});
});

describe("MonthView with a mouse", () => {
	it("drags an entry to another day", async () => {
		show();
		const to = center(cell("2026-03-19"));
		await drag(center(one("month-view-pill", "a")), to);
		expect(cell("2026-03-19").dataset.over).toBe("");
		expect(copy()?.textContent).toBe("Write");
		await mouse("mouseReleased", to);
		expect(changes.map((c) => [c.entry.key, c.date])).toEqual([
			["a", "2026-03-19"],
		]);
		expect(copy()).toBeNull();
		// The click that ends a drag chooses nothing.
		expect(activated).toEqual([]);
		expect(picked()).toBe("2026-03-14");
	});

	it("drags an entry from the list to a day", async () => {
		show();
		const to = center(cell("2026-03-20"));
		await drag(center(one("month-view-entry", "c")), to);
		await mouse("mouseReleased", to);
		expect(changes.map((c) => [c.entry.key, c.date])).toEqual([
			["c", "2026-03-20"],
		]);
	});

	it("puts it back off the grid, on a refusal and on Escape", async () => {
		show({ canMove: (_entry, date) => date !== "2026-03-19" });
		const from = center(one("month-view-pill", "a"));
		const refused = center(cell("2026-03-19"));
		for (const to of [{ x: 960, y: from.y }, refused, from]) {
			await drag(from, to);
			if (to !== from) expect(copy()).not.toBeNull();
			expect(host.querySelector("[data-over]")).toBeNull();
			await mouse("mouseReleased", to);
		}
		const free = center(cell("2026-03-20"));
		await drag(from, free);
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		expect(copy()).toBeNull();
		await mouse("mouseReleased", free);
		expect(changes).toEqual([]);
	});

	it("chooses nothing when an entry comes back to where it was", async () => {
		show();
		const at = center(one("month-view-pill", "a"));
		await drag(at, { x: at.x + 30, y: at.y });
		await mouse("mouseReleased", { x: at.x + 30, y: at.y });
		expect(changes).toEqual([]);
		expect(activated).toEqual([]);
		expect(picked()).toBe("2026-03-14");
	});

	it("holds one entry at a time", async () => {
		show();
		one("month-view-move", "c").click();
		const to = center(cell("2026-03-19"));
		await drag(center(one("month-view-pill", "a")), to);
		expect(copy()).toBeNull();
		await mouse("mouseReleased", to);
		expect(changes).toEqual([]);
	});

	it("lets go of an entry that someone else removed", async () => {
		show();
		const to = center(cell("2026-03-19"));
		await drag(center(one("month-view-pill", "a")), to);
		entries(entries().slice(1));
		expect(copy()).toBeNull();
		await mouse("mouseReleased", to);
		expect(changes).toEqual([]);
	});

	it("opens an entry that is pressed, and looks at its day", async () => {
		show();
		const at = center(one("month-view-pill", "a"));
		await mouse("mousePressed", at);
		await mouse("mouseMoved", { x: at.x + 2, y: at.y });
		await mouse("mouseReleased", at);
		expect(activated).toEqual(["a"]);
		expect(picked()).toBe("2026-03-10");
	});

	it("does not lift an entry that stays on its day", async () => {
		show();
		const to = center(cell("2026-03-19"));
		await drag(center(one("month-view-pill", "b")), to);
		expect(copy()).toBeNull();
		await mouse("mouseReleased", to);
		expect(changes).toEqual([]);
	});

	it("follows a page that scrolls under a still pointer", async () => {
		host.style.paddingBottom = "2000px";
		show();
		const at = center(cell("2026-03-10"));
		await drag(center(one("month-view-pill", "a")), { x: at.x + 200, y: at.y });
		const { height } = cell("2026-03-10").getBoundingClientRect();
		window.scrollTo(0, height);
		await expect
			.poll(() => host.querySelector<HTMLElement>("[data-over]")?.dataset.key)
			.toMatch(/^2026-03-(18|19)$/);
		await mouse("mouseReleased", { x: at.x + 200, y: at.y });
		expect(changes).toHaveLength(1);
	});

	it("leaves nothing behind when it goes away in the middle of a move", async () => {
		show();
		const to = center(cell("2026-03-19"));
		await drag(center(one("month-view-pill", "a")), to);
		for (const cleanup of cleanups.splice(0)) cleanup();
		expect(copy()).toBeNull();
		await mouse("mouseReleased", to);
		expect(changes).toEqual([]);
	});
});

describe("MonthView with a finger", () => {
	async function tap(at: Point): Promise<void> {
		await touch("touchStart", at);
		await touch("touchEnd");
	}

	it("moves an entry with two taps", async () => {
		await page.viewport(390, 900);
		show({}, 370);
		await tap(center(cell("2026-03-10")));
		await expect.poll(picked).toBe("2026-03-10");
		await tap(center(one("month-view-move", "a")));
		await expect
			.poll(() => host.querySelector('[data-slot="month-view-moving"]'))
			.not.toBeNull();
		await tap(center(cell("2026-03-26")));
		await expect
			.poll(() => changes.map((c) => [c.entry.key, c.date]))
			.toEqual([["a", "2026-03-26"]]);
	});

	it("moves nothing when it slides sideways", async () => {
		show();
		// To the left: the other way, the browser would leave the page.
		const from = center(one("month-view-pill", "c"));
		await touch("touchStart", from);
		for (let x = 0; x <= 300; x += 20)
			await touch("touchMove", { x: from.x - x, y: from.y });
		expect(copy()).toBeNull();
		await touch("touchEnd");
		expect(changes).toEqual([]);
	});

	it("scrolls the page over an entry, and moves nothing", async () => {
		host.style.paddingBottom = "3000px";
		show();
		const from = center(one("month-view-pill", "a"));
		await touch("touchStart", from);
		for (let y = 0; y <= 120; y += 10)
			await touch("touchMove", { x: from.x, y: from.y - y });
		await touch("touchEnd");
		await expect.poll(() => window.scrollY).toBeGreaterThan(40);
		expect(copy()).toBeNull();
		expect(changes).toEqual([]);
	});
});

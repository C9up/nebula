/**
 * Kanban in Chromium: what needs a layout and a real pointer. The touch cases
 * go through the browser's own input, because whether a finger scrolls the
 * page or moves the card is decided there and nowhere else.
 */

/// <reference types="@vitest/browser-playwright" />

import "../../nebula.css";
import { render, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cdp, page } from "vitest/browser";
import {
	Kanban,
	type KanbanCard,
	type KanbanChange,
	type KanbanProps,
} from "../../src/organisms/Kanban.js";

const columns = [
	{ key: "todo", label: "To do" },
	{ key: "doing", label: "Doing" },
	{ key: "done", label: "Done" },
];
const many = (column: string, count: number): KanbanCard[] =>
	Array.from({ length: count }, (_unused, index) => ({
		key: `${column}-${index}`,
		column,
		title: `${column} ${index}`,
	}));

let host: HTMLElement;
let changes: KanbanChange[] = [];
let activated: string[] = [];
const cards = signal<readonly KanbanCard[]>([]);
const cleanups: (() => void)[] = [];

beforeEach(async () => {
	await page.viewport(1000, 800);
	changes = [];
	activated = [];
	cards([...many("todo", 3), ...many("done", 2)]);
	host = document.createElement("div");
	document.body.append(host);
});
afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
	window.scrollTo(0, 0);
});

function show(props: Partial<KanbanProps> = {}, width = 900): void {
	host.style.width = `${width}px`;
	cleanups.push(
		render(
			Kanban({
				label: "Tasks",
				columns,
				cards,
				columnClass: "sm:w-64",
				onMove: (change) => {
					changes.push(change);
				},
				onActivate: (card) => {
					activated.push(card.key);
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
const board = (): HTMLElement => {
	const found = host.querySelector<HTMLElement>('[data-slot="kanban-board"]');
	if (found === null) throw new Error("no board");
	return found;
};
const copy = (): HTMLElement | null =>
	document.querySelector('[data-slot="kanban-copy"]');
const wait = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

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

const summary = (): unknown[] =>
	changes.map((c) => [c.card.key, c.column, c.before, c.index]);

describe("Kanban with a mouse", () => {
	it("marks the place under the pointer, and drops the card there", async () => {
		show();
		const target = one("kanban-item", "done-1").getBoundingClientRect();
		await drag(center(one("kanban-card", "todo-0")), {
			x: target.left + 40,
			y: target.top + 3,
		});
		expect(one("kanban-item", "done-1").dataset.drop).toBe("");
		expect(one("kanban-column", "done").dataset.over).toBe("");
		const line = getComputedStyle(one("kanban-item", "done-1"), "::before");
		expect([line.height, line.position]).toEqual(["2px", "absolute"]);
		// The copy is under the pointer, and the card is still in its column.
		const held = copy();
		if (held === null) throw new Error("nothing follows the pointer");
		const rect = held.getBoundingClientRect();
		expect(rect.left).toBeLessThan(target.left + 40);
		expect(rect.right).toBeGreaterThan(target.left + 40);
		expect(one("kanban-card", "todo-0").dataset.held).toBe("");
		await mouse("mouseReleased", { x: target.left + 40, y: target.top + 3 });
		expect(summary()).toEqual([["todo-0", "done", "done-1", 1]]);
		expect(copy()).toBeNull();
		expect(activated).toEqual([]);
	});

	it("drops into a column that has no card", async () => {
		show();
		const from = center(one("kanban-card", "todo-1"));
		const to = center(one("kanban-column", "doing"));
		await drag(from, to);
		await mouse("mouseReleased", to);
		expect(summary()).toEqual([["todo-1", "doing", null, 0]]);
	});

	it("puts the card back off the board, on a refusal and on Escape", async () => {
		show({ canMove: (_card, column) => column.key !== "doing" });
		const from = center(one("kanban-card", "todo-0"));
		const off = { x: from.x, y: board().getBoundingClientRect().bottom + 60 };
		for (const to of [off, center(one("kanban-column", "doing"))]) {
			await drag(from, to);
			expect(copy()).not.toBeNull();
			await mouse("mouseReleased", to);
		}
		const done = center(one("kanban-column", "done"));
		await drag(from, done);
		window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		expect(copy()).toBeNull();
		await mouse("mouseReleased", done);
		expect(changes).toEqual([]);
	});

	it("chooses a card that is pressed without moving", async () => {
		show();
		const at = center(one("kanban-card", "todo-0"));
		await mouse("mousePressed", at);
		await mouse("mouseMoved", { x: at.x + 2, y: at.y });
		await mouse("mouseReleased", at);
		expect(activated).toEqual(["todo-0"]);
		// After a move that ended on the card itself, nothing is chosen.
		await drag(at, { x: at.x + 20, y: at.y });
		await mouse("mouseReleased", { x: at.x + 20, y: at.y });
		expect(activated).toEqual(["todo-0"]);
	});

	it("counts a card for nothing in its own column", async () => {
		show();
		const at = center(one("kanban-card", "todo-1"));
		// Over the upper half of the card itself.
		const near = { x: at.x + 30, y: at.y - 8 };
		await drag(at, near);
		expect(copy()).not.toBeNull();
		expect(host.querySelector("[data-drop]")).toBeNull();
		await mouse("mouseReleased", near);
		expect(changes).toEqual([]);
	});

	it("does not lift a card that stays where it is", async () => {
		cards(many("todo", 2).map((card) => ({ ...card, movable: false })));
		show();
		const to = center(one("kanban-column", "done"));
		await drag(center(one("kanban-card", "todo-0")), to);
		expect(copy()).toBeNull();
		await mouse("mouseReleased", to);
		expect(changes).toEqual([]);
	});

	it("lets go of a card that someone else removed", async () => {
		show();
		const to = center(one("kanban-column", "done"));
		await drag(center(one("kanban-card", "todo-0")), to);
		cards(cards().slice(1));
		expect(copy()).toBeNull();
		expect(host.querySelector("[data-over]")).toBeNull();
		await mouse("mouseReleased", to);
		expect(changes).toEqual([]);
	});

	it("scrolls the board and the column near their edges", async () => {
		cards([...many("todo", 3), ...many("done", 40)]);
		show({ listClass: "max-h-48", columnClass: "sm:w-64 sm:grow-0" }, 500);
		const area = board().getBoundingClientRect();
		await drag(center(one("kanban-card", "todo-0")), {
			x: area.right - 6,
			y: area.top + 90,
		});
		await expect
			.poll(() => board().scrollLeft, { timeout: 3000 })
			.toBeGreaterThan(200);
		const list = one("kanban-list", "done");
		const rect = list.getBoundingClientRect();
		await mouse("mouseMoved", { x: area.right - 120, y: rect.bottom - 4 });
		await expect
			.poll(() => list.scrollTop, { timeout: 3000 })
			.toBeGreaterThan(100);
		await mouse("mouseReleased", { x: area.right - 120, y: rect.bottom - 4 });
		const [change] = changes;
		// What scrolled under a still pointer counts.
		expect(change?.column).toBe("done");
		expect(change?.index).toBeGreaterThan(3);
	});

	it("leaves nothing behind when it goes away in the middle of a move", async () => {
		show();
		const to = center(one("kanban-column", "done"));
		await drag(center(one("kanban-card", "todo-0")), to);
		for (const cleanup of cleanups.splice(0)) cleanup();
		expect(copy()).toBeNull();
		await mouse("mouseReleased", to);
		expect(changes).toEqual([]);
	});
});

describe("Kanban with a finger", () => {
	it("scrolls when the finger moves at once", async () => {
		cards(many("todo", 60));
		show({ listClass: "max-h-64" });
		const list = one("kanban-list", "todo");
		const from = center(one("kanban-card", "todo-2"));
		await touch("touchStart", from);
		for (let y = 0; y <= 100; y += 10)
			await touch("touchMove", { x: from.x, y: from.y - y });
		await touch("touchEnd");
		await expect.poll(() => list.scrollTop).toBeGreaterThan(40);
		expect(copy()).toBeNull();
		expect(changes).toEqual([]);
	});

	it("moves a card after a long press, without scrolling under it", async () => {
		cards([...many("todo", 60), ...many("done", 2)]);
		show({ listClass: "max-h-64" });
		const list = one("kanban-list", "todo");
		const from = center(one("kanban-card", "todo-2"));
		const to = center(one("kanban-column", "done"));
		await touch("touchStart", from);
		await wait(350);
		expect(copy()).not.toBeNull();
		for (let part = 0.05; part <= 1; part += 0.05)
			await touch("touchMove", {
				x: from.x + (to.x - from.x) * part,
				y: from.y - 20 * part,
			});
		expect(one("kanban-column", "done").dataset.over).toBe("");
		await touch("touchEnd");
		await wait(50);
		expect(changes.map((c) => [c.card.key, c.column])).toEqual([
			["todo-2", "done"],
		]);
		expect(list.scrollTop).toBe(0);
		expect(activated).toEqual([]);
	});

	it("reaches the columns out of view on a phone", async () => {
		await page.viewport(390, 780);
		show({ columnClass: undefined }, 380);
		const from = center(one("kanban-card", "todo-0"));
		await touch("touchStart", from);
		await wait(350);
		await touch("touchMove", { x: 300, y: from.y });
		await touch("touchMove", { x: 374, y: from.y });
		await expect
			.poll(() => one("kanban-column", "done").dataset.over, { timeout: 4000 })
			.toBe("");
		await touch("touchEnd");
		await expect
			.poll(() => changes.map((c) => [c.card.key, c.column]))
			.toEqual([["todo-0", "done"]]);
	});

	it("chooses a card by a tap, and nothing by a long press alone", async () => {
		show();
		const at = center(one("kanban-card", "todo-0"));
		await touch("touchStart", at);
		await touch("touchEnd");
		await expect.poll(() => activated).toEqual(["todo-0"]);
		await touch("touchStart", at);
		await wait(350);
		await touch("touchEnd");
		await wait(100);
		expect(activated).toEqual(["todo-0"]);
		expect(changes).toEqual([]);
	});
});

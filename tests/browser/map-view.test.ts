/**
 * MapView in Chromium: which tiles are asked for, and what the browser's own
 * mouse, fingers and wheel do to the map and to the page around it.
 */

/// <reference types="@vitest/browser-playwright" />

import "../../nebula.css";
import { render, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import {
	MapView,
	type MapViewPlace,
	type MapViewPosition,
	type MapViewProps,
	type MapViewTiles,
} from "../../src/organisms/MapView.js";

const PLACES: MapViewPlace[] = [
	{ id: "geneva", name: "Geneva", lat: 46.204, lng: 6.143 },
	{ id: "bern", name: "Bern", lat: 46.948, lng: 7.447 },
	{ id: "zurich", name: "Zurich", lat: 47.377, lng: 8.541 },
];
const image = (color: string) =>
	`data:image/svg+xml,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="${color}"/></svg>`,
	)}`;

let host: HTMLElement;
let tail: HTMLElement;
let asked: string[] = [];
let views: MapViewPosition[] = [];
let changes: (string | null)[] = [];
const cleanups: (() => void)[] = [];

const tiles: MapViewTiles = {
	url: ({ z, x, y }) => {
		asked.push(`${z}/${x}/${y}`);
		return image("teal");
	},
	attribution: "© Survey",
};

beforeEach(async () => {
	await page.viewport(800, 600);
	asked = [];
	views = [];
	changes = [];
	host = document.createElement("div");
	host.style.cssText = "width:600px;height:400px";
	tail = document.createElement("div");
	tail.style.height = "2000px";
	document.body.style.paddingTop = "100px";
	document.body.append(host, tail);
});
afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
	tail.remove();
	document.body.style.paddingTop = "";
	window.scrollTo(0, 0);
});

const wait = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

function part(slot: string): HTMLElement {
	const found = host.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
	if (found === null) throw new Error(`no ${slot}`);
	return found;
}
const box = () => part("map-view-frame").getBoundingClientRect();
const images = () => [
	...host.querySelectorAll<HTMLImageElement>('[data-slot="map-view-tile"]'),
];
const pin = (index: number): HTMLElement => {
	const found = host.querySelectorAll<HTMLElement>(
		'[data-slot="map-view-place"]',
	)[index];
	if (found === undefined) throw new Error(`no place ${index}`);
	return found;
};
/** The point of the ground a pin marks, from the frame's corner. */
const ground = (index: number): Point => {
	const rect = pin(index).getBoundingClientRect();
	return {
		x: rect.left + rect.width / 2 - box().left,
		y: rect.bottom - box().top,
	};
};
const last = (): MapViewPosition => {
	const found = views.at(-1);
	if (found === undefined) throw new Error("no view");
	return found;
};

async function show(props: Partial<MapViewProps> = {}): Promise<void> {
	cleanups.push(
		render(
			MapView({
				label: "Offices",
				places: PLACES,
				tiles,
				class: "h-full",
				onViewChange: (view) => views.push(view),
				onValueChange: (id) => changes.push(id),
				...props,
			}),
			host,
		),
	);
	await expect.poll(() => images().length).toBeGreaterThan(0);
	await ready();
}
/** Every tile has its image, and none is left from another zoom. */
const ready = () =>
	expect
		.poll(
			() =>
				images().every((tile) => tile.complete) &&
				new Set(images().map((tile) => tile.style.zIndex)).size === 1,
		)
		.toBe(true);

interface Point {
	x: number;
	y: number;
}
const at = (x: number, y: number): Point => ({
	x: box().left + x,
	y: box().top + y,
});
/** The tests run in a frame: the browser counts from the corner of the page. */
function onPage({ x, y }: Point): Point {
	const outer = window.frameElement;
	if (outer === null) return { x, y };
	const rect = outer.getBoundingClientRect();
	const ratio = rect.width / window.innerWidth;
	return { x: rect.left + x * ratio, y: rect.top + y * ratio };
}
const mouse = (
	type: "mousePressed" | "mouseMoved" | "mouseReleased",
	point: Point,
	held = true,
) =>
	cdp().send("Input.dispatchMouseEvent", {
		type,
		...onPage(point),
		button: held ? "left" : "none",
		buttons: held && type !== "mouseReleased" ? 1 : 0,
		clickCount: 1,
	});
async function click(point: Point): Promise<void> {
	await Promise.all([
		mouse("mousePressed", point),
		mouse("mouseReleased", point),
	]);
}
async function drag(from: Point, to: Point): Promise<void> {
	await mouse("mousePressed", from);
	for (const share of [0.02, 0.5, 1])
		await mouse("mouseMoved", {
			x: from.x + (to.x - from.x) * share,
			y: from.y + (to.y - from.y) * share,
		});
	await mouse("mouseReleased", to);
}
const touch = (
	type: "touchStart" | "touchMove" | "touchEnd",
	...points: Point[]
) =>
	cdp().send("Input.dispatchTouchEvent", {
		type,
		touchPoints: points.map((point, id) => ({ ...onPage(point), id })),
	});
const wheel = (point: Point, deltaY: number, ctrl: boolean) =>
	cdp().send("Input.dispatchMouseEvent", {
		type: "mouseWheel",
		...onPage(point),
		deltaX: 0,
		deltaY,
		modifiers: ctrl ? 2 : 0,
	});
const key = (name: string) =>
	part("map-view-frame").dispatchEvent(
		new KeyboardEvent("keydown", { key: name, bubbles: true }),
	);

describe("MapView's tiles", () => {
	it("asks for the tiles in view, once each, and covers the frame", async () => {
		await show();
		expect(asked).toHaveLength(images().length);
		expect(new Set(asked).size).toBe(asked.length);
		const frame = box();
		let area = 0;
		for (const tile of images()) {
			const rect = tile.getBoundingClientRect();
			const width =
				Math.min(rect.right, frame.right) - Math.max(rect.left, frame.left);
			const height =
				Math.min(rect.bottom, frame.bottom) - Math.max(rect.top, frame.top);
			expect(width).toBeGreaterThan(0);
			expect(height).toBeGreaterThan(0);
			area += width * height;
		}
		expect(area).toBeCloseTo(frame.width * frame.height, -1);
	});

	it("keeps the images it has while the map moves, however tiles is written", async () => {
		await show({ tiles: () => ({ ...tiles }) });
		const [first] = images();
		const count = asked.length;
		key("ArrowRight");
		await ready();
		expect(images()).toContain(first);
		expect(asked.length).toBeLessThan(count * 2);
		expect(new Set(asked).size).toBe(asked.length);
	});

	it("leaves the old zoom under the new one until its tiles are there", async () => {
		await show();
		// `complete` is true a little before `load` is sent.
		await wait(50);
		const old = images();
		part("map-view-zoom-in").click();
		const under = images().filter((tile) => tile.style.zIndex === "0");
		expect(under.length).toBeGreaterThan(0);
		expect(under.every((tile) => old.includes(tile))).toBe(true);
		await ready();
		expect(images().some((tile) => old.includes(tile))).toBe(false);
	});

	it("does not wait for a tile the server does not have", async () => {
		await show({
			tiles: {
				...tiles,
				url: ({ x }) => (x % 2 === 0 ? image("teal") : "data:image/png,no"),
			},
		});
		part("map-view-zoom-in").click();
		await ready();
	});

	it("changes tiles with the application, at a zoom they have", async () => {
		const source = signal<MapViewTiles>(tiles);
		await show({ tiles: source });
		expect(last().zoom).toBeGreaterThan(5);
		source({ url: () => image("navy"), attribution: "© Other", maxZoom: 5 });
		await ready();
		expect(last().zoom).toBe(5);
		expect(part("map-view-attribution").textContent).toBe("© Other");
		expect(images().every((tile) => tile.src === image("navy"))).toBe(true);
	});

	it("draws tiles of 512 pixels at their size", async () => {
		await show({
			tiles: { ...tiles, tileSize: 512 },
			defaultView: { lat: 46.8, lng: 8, zoom: 8 },
		});
		expect(asked.every((tile) => tile.startsWith("7/"))).toBe(true);
		expect(images()[0]?.getBoundingClientRect().width).toBe(512);
	});
});

describe("MapView's view", () => {
	it("frames every place until it is moved, and again on demand", async () => {
		const places = signal(PLACES);
		await show({ places });
		const inside = () => {
			for (const index of places().keys()) {
				const { x, y } = ground(index);
				expect(x).toBeGreaterThan(40);
				expect(x).toBeLessThan(box().width - 40);
				expect(y).toBeGreaterThan(40);
				expect(y).toBeLessThan(box().height - 40);
			}
		};
		inside();
		places([...PLACES, { id: "rome", name: "Rome", lat: 41.9, lng: 12.5 }]);
		inside();
		host.style.width = "320px";
		await vi.waitFor(() => {
			expect(box().width).toBe(320);
			inside();
		});
		key("+");
		const { zoom } = last();
		host.style.width = "600px";
		await wait(100);
		expect(last().zoom).toBe(zoom);
		key("0");
		inside();
	});

	it("starts where it is told", async () => {
		await show({ defaultView: { lat: 40, lng: -74, zoom: 11 } });
		expect(asked.every((tile) => tile.startsWith("11/"))).toBe(true);
		expect(getComputedStyle(pin(0).closest("li") ?? pin(0)).opacity).toBe("0");
	});
});

describe("MapView's gestures", () => {
	it("is dragged by the mouse, from a place too, without selecting it", async () => {
		await show();
		const before = ground(0);
		await drag(at(300, 300), at(360, 260));
		expect(ground(0).x - before.x).toBeCloseTo(60, -0.5);
		expect(ground(0).y - before.y).toBeCloseTo(-40, -0.5);
		const from = ground(1);
		await drag(at(from.x, from.y - 15), at(from.x - 50, from.y - 15));
		expect(ground(1).x - from.x).toBeCloseTo(-50, -0.5);
		expect(changes).toEqual([]);
		const still = ground(1);
		await click(at(still.x, still.y - 15));
		expect(changes).toEqual(["bern"]);
		await drag(at(300, 380), at(320, 380));
		// Chromium sends a drag's click to the frame; another browser may send it
		// to the place, and it is no press. The keyboard's, of detail 0, is one.
		pin(0).dispatchEvent(
			new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }),
		);
		expect(changes).toEqual(["bern"]);
		pin(1).click();
		expect(changes).toEqual(["bern", null]);
	});

	it("lets go of a mouse released out of the frame", async () => {
		await show();
		const before = ground(0);
		await mouse("mousePressed", at(300, 1));
		await mouse("mouseReleased", at(300, -4));
		await mouse("mouseMoved", at(300, 100), false);
		await mouse("mouseMoved", at(400, 200), false);
		expect(ground(0)).toEqual(before);
	});

	it("moves with one finger and zooms with two, the page still", async () => {
		await show();
		const before = ground(0);
		await touch("touchStart", at(300, 300));
		for (let step = 1; step <= 5; step++)
			await touch("touchMove", at(300, 300 - step * 20));
		await touch("touchEnd");
		await expect.poll(() => ground(0).y - before.y).toBeCloseTo(-100, -0.5);
		expect(window.scrollY).toBe(0);

		const { zoom } = last();
		const middle = ground(1);
		const fingers = (apart: number) => [
			at(middle.x - apart, middle.y),
			at(middle.x + apart, middle.y),
		];
		await touch("touchStart", ...fingers(40));
		for (let step = 1; step <= 8; step++)
			await touch("touchMove", ...fingers(40 + step * 5));
		await touch("touchEnd");
		await expect.poll(() => last().zoom).toBeCloseTo(zoom + 1, 1);
		expect(Math.abs(ground(1).x - middle.x)).toBeLessThan(6);
		expect(Math.abs(ground(1).y - middle.y)).toBeLessThan(6);
		expect(changes).toEqual([]);
	});

	it("selects a place with a tap", async () => {
		await show();
		const { x, y } = ground(2);
		await touch("touchStart", at(x, y - 15));
		await touch("touchEnd");
		await expect.poll(() => changes).toEqual(["zurich"]);
	});

	it("zooms with Ctrl and the wheel; a plain wheel scrolls the page", async () => {
		await show();
		const { zoom } = last();
		const before = ground(0);
		await wheel(at(before.x, before.y), -50, true);
		await expect.poll(() => last().zoom).toBeGreaterThan(zoom + 0.5);
		expect(Math.abs(ground(0).x - before.x)).toBeLessThan(2);
		expect(window.scrollY).toBe(0);
		const after = last();
		await wheel(at(100, 100), 100, false);
		await expect.poll(() => window.scrollY).toBeGreaterThan(50);
		expect(last()).toBe(after);
	});

	it("zooms in by one on a double click, not on a place", async () => {
		await show();
		const { zoom } = last();
		const { x, y } = ground(1);
		await Promise.all([click(at(x, y - 15)), click(at(x, y - 15))]);
		await expect.poll(() => changes).toEqual(["bern", null]);
		expect(last().zoom).toBe(zoom);
		const free = at(20, 380);
		await Promise.all([click(free), click(free)]);
		await expect.poll(() => last().zoom).toBe(zoom + 1);
	});
});

describe("MapView's keyboard", () => {
	it("has two tab stops, and brings the focused place into view", async () => {
		const before = document.createElement("button");
		host.before(before);
		cleanups.push(() => before.remove());
		await show({ defaultView: { lat: 46.204, lng: 6.143, zoom: 12 } });
		before.focus();
		await userEvent.keyboard("{Tab}");
		expect(document.activeElement).toBe(part("map-view-frame"));
		await userEvent.keyboard("{Tab}");
		expect(document.activeElement).toBe(pin(0));
		await userEvent.keyboard("{ArrowRight}");
		expect(document.activeElement).toBe(pin(1));
		const inside = () => {
			const { x, y } = ground(1);
			expect(x).toBeGreaterThan(0);
			expect(x).toBeLessThan(600);
			expect(y).toBeGreaterThan(0);
			expect(y).toBeLessThan(400);
		};
		inside();
		expect(getComputedStyle(pin(1).closest("li") ?? pin(1)).opacity).toBe("1");
		expect(window.scrollY).toBe(0);
		await userEvent.keyboard("{Enter}");
		expect(changes).toEqual(["bern"]);
		await userEvent.keyboard("{Tab}");
		expect(document.activeElement).toBe(part("map-view-zoom-in"));
	});

	it("shows a place selected by the application", async () => {
		const value = signal<string | null>(null);
		await show({ value, defaultView: { lat: 46.204, lng: 6.143, zoom: 12 } });
		value("zurich");
		const { x, y } = ground(2);
		expect(x).toBeGreaterThan(0);
		expect(x).toBeLessThan(600);
		expect(y).toBeGreaterThan(0);
		expect(y).toBeLessThan(400);
		expect(getComputedStyle(part("map-view-place-name")).display).toBe("none");
	});
});

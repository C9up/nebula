/**
 * ImageView in Chromium: the bounds need a layout, and whether a finger
 * scrolls the page or moves the picture is decided by the browser's own input.
 */

/// <reference types="@vitest/browser-playwright" />

import "../../nebula.css";
import { render, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cdp, page } from "vitest/browser";
import { containBox } from "../../src/lib/zoom.js";
import {
	ImageView,
	type ImageViewProps,
} from "../../src/organisms/ImageView.js";

/** A picture of a given natural size. */
const picture = (width: number, height: number): string =>
	`data:image/svg+xml,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="teal"/></svg>`,
	)}`;
const PORTRAIT = picture(100, 200);
const LANDSCAPE = picture(400, 100);

let host: HTMLElement;
let tail: HTMLElement;
let scales: number[] = [];
const src = signal(PORTRAIT);
const cleanups: (() => void)[] = [];

beforeEach(async () => {
	await page.viewport(800, 600);
	scales = [];
	src(PORTRAIT);
	host = document.createElement("div");
	// Room to scroll the page, under and over the frame.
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
const frame = () => part("image-view-frame");
const box = () => frame().getBoundingClientRect();
const image = (): HTMLImageElement => {
	const found = part("image-view-image");
	if (!(found instanceof HTMLImageElement)) throw new Error("no image");
	return found;
};

/** The painted picture, in the page. */
function painted() {
	const rect = image().getBoundingClientRect();
	const fit = containBox(
		{ width: rect.width, height: rect.height },
		{ width: image().naturalWidth, height: image().naturalHeight },
	);
	const left = rect.left + fit.x;
	const top = rect.top + fit.y;
	return {
		left,
		top,
		width: fit.width,
		height: fit.height,
		right: left + fit.width,
		bottom: top + fit.height,
	};
}

const scale = () => image().getBoundingClientRect().width / box().width;

/** A picture larger than the frame covers it; a smaller one is centred in it. */
function expectInside(): void {
	const shown = painted();
	const room = box();
	for (const [start, end, length, from, to, size] of [
		[shown.left, shown.right, shown.width, room.left, room.right, room.width],
		[shown.top, shown.bottom, shown.height, room.top, room.bottom, room.height],
	] as const) {
		if (length >= size - 0.5) {
			expect(start).toBeLessThanOrEqual(from + 0.5);
			expect(end).toBeGreaterThanOrEqual(to - 0.5);
		} else {
			expect((start + end) / 2).toBeCloseTo((from + to) / 2, 0);
		}
	}
}

async function show(
	props: Partial<ImageViewProps> = {},
	width = 400,
	height = 300,
): Promise<void> {
	host.style.width = `${width}px`;
	host.style.height = `${height}px`;
	cleanups.push(
		render(
			ImageView({
				src,
				alt: "Plan",
				class: "h-full",
				onScaleChange: (value) => scales.push(value),
				...props,
			}),
			host,
		),
	);
	await expect.poll(() => image().naturalWidth).toBeGreaterThan(0);
	await wait(50);
}

interface Point {
	x: number;
	y: number;
}

/** A point of the frame, from its top-left corner. */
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

async function mouse(
	type: "mousePressed" | "mouseMoved" | "mouseReleased",
	point: Point,
): Promise<void> {
	await cdp().send("Input.dispatchMouseEvent", {
		type,
		...onPage(point),
		button: "left",
		buttons: type === "mouseReleased" ? 0 : 1,
		clickCount: 1,
	});
}

async function wheel(point: Point, deltaY: number, ctrl: boolean) {
	await cdp().send("Input.dispatchMouseEvent", {
		type: "mouseWheel",
		...onPage(point),
		deltaX: 0,
		deltaY,
		modifiers: ctrl ? 2 : 0,
	});
}

async function touch(
	type: "touchStart" | "touchMove" | "touchEnd",
	...points: Point[]
): Promise<void> {
	await cdp().send("Input.dispatchTouchEvent", {
		type,
		touchPoints: points.map((point, id) => ({ ...onPage(point), id })),
	});
}

async function drag(from: Point, to: Point): Promise<void> {
	await mouse("mousePressed", from);
	for (const share of [0.1, 0.5, 1])
		await mouse("mouseMoved", {
			x: from.x + (to.x - from.x) * share,
			y: from.y + (to.y - from.y) * share,
		});
	await mouse("mouseReleased", to);
}

/** Two fingers, each from one point to another, in small steps. */
async function pinch(from: [Point, Point], to: [Point, Point]): Promise<void> {
	await touch("touchStart", ...from);
	for (let step = 1; step <= 10; step++) {
		const between = (a: Point, b: Point): Point => ({
			x: a.x + ((b.x - a.x) * step) / 10,
			y: a.y + ((b.y - a.y) * step) / 10,
		});
		await touch("touchMove", between(from[0], to[0]), between(from[1], to[1]));
	}
	await touch("touchEnd");
	await wait(100);
}

async function swipe(from: Point, dy: number): Promise<void> {
	await touch("touchStart", from);
	for (let step = 1; step <= 10; step++)
		await touch("touchMove", { x: from.x, y: from.y + (dy * step) / 10 });
	await touch("touchEnd");
	await wait(300);
}

const key = (name: string): void => {
	frame().dispatchEvent(
		new KeyboardEvent("keydown", { key: name, bubbles: true }),
	);
};

describe("ImageView", () => {
	it("shows the whole image at scale 1", async () => {
		await show();
		expect(scale()).toBeCloseTo(1);
		expect(painted().height).toBeCloseTo(300, 0);
		expect(painted().width).toBeCloseTo(150, 0);
		expectInside();
		expect(getComputedStyle(frame()).touchAction).toBe("pan-x pan-y");
	});

	it("zooms around the middle of two fingers and pans with them", async () => {
		src(LANDSCAPE);
		await show();
		const middle = at(200, 150);
		await pinch([at(170, 150), at(230, 150)], [at(140, 150), at(260, 150)]);
		expect(scale()).toBeCloseTo(2, 1);
		expect(painted().left + painted().width / 2).toBeCloseTo(middle.x, -1);
		expect(window.scrollY).toBe(0);
		const left = painted().left;
		await pinch([at(140, 150), at(260, 150)], [at(200, 150), at(320, 150)]);
		expect(scale()).toBeCloseTo(2, 1);
		expect(painted().left - left).toBeCloseTo(60, -1);
		expectInside();
		expect(getComputedStyle(frame()).touchAction).toBe("none");
	});

	it("leaves one finger to the page at scale 1, and pans with it once zoomed", async () => {
		await show();
		await swipe(at(200, 200), -150);
		expect(window.scrollY).toBeGreaterThan(60);
		expect(scales).toEqual([]);
		// The page may still glide from the swipe.
		await vi.waitFor(async () => {
			window.scrollTo(0, 0);
			await wait(100);
			expect(window.scrollY).toBe(0);
		});

		key("+");
		key("+");
		const top = painted().top;
		await swipe(at(200, 200), -100);
		expect(window.scrollY).toBe(0);
		expect(painted().top).toBeLessThan(top - 60);
		expectInside();
	});

	it("does not scroll the page under two fingers at scale 1", async () => {
		await show();
		await pinch([at(150, 200), at(250, 200)], [at(150, 60), at(250, 60)]);
		expect(window.scrollY).toBe(0);
		expect(scale()).toBeCloseTo(1);
	});

	it("is dragged by the mouse once zoomed only", async () => {
		src(LANDSCAPE);
		await show();
		const before = painted().left;
		await drag(at(200, 150), at(300, 150));
		expect(painted().left).toBe(before);
		await wait(400);
		key("+");
		key("+");
		const zoomed = painted().left;
		await drag(at(200, 150), at(260, 150));
		expect(painted().left - zoomed).toBeCloseTo(60, 0);
		// Past the frame, the drag goes on and stops at the edge.
		await drag(at(200, 150), at(1200, 900));
		expect(painted().left).toBeCloseTo(box().left, 0);
		expectInside();
	});

	for (const [name, source, width, height] of [
		["a portrait in a landscape frame", PORTRAIT, 500, 200],
		["a landscape in a portrait frame", LANDSCAPE, 250, 400],
	] as const) {
		it(`never lets ${name} leave it, resized while zoomed too`, async () => {
			src(source);
			await show({}, width, height);
			expectInside();
			const middle = () => at(width / 2, height / 2);
			const far = async (x: number, y: number) => {
				await drag(middle(), { x: middle().x + x, y: middle().y + y });
				expectInside();
			};
			for (let zooms = 0; zooms < 4; zooms++) {
				key("+");
				expectInside();
				await far(900, 900);
				await far(-900, -900);
				await far(900, -900);
			}
			// Into a corner, then the frame grows, shrinks and turns.
			await far(-900, -900);
			for (const [w, h] of [
				[700, 500],
				[120, 90],
				[height, width],
				[width, height],
			]) {
				host.style.width = `${w}px`;
				host.style.height = `${h}px`;
				// The frame is measured again a frame later.
				await vi.waitFor(expectInside);
			}
			key("0");
			expect(scale()).toBeCloseTo(1);
			expectInside();
		});
	}

	it("forgets a mouse released outside the frame", async () => {
		await show();
		await mouse("mousePressed", at(200, 150));
		await mouse("mouseReleased", at(500, 150));
		await wheel(at(200, 150), -100, true);
		await expect.poll(scale).toBeGreaterThan(1);
		const before = painted();
		await cdp().send("Input.dispatchMouseEvent", {
			type: "mouseMoved",
			...onPage(at(100, 100)),
			button: "none",
			buttons: 0,
		});
		await wait(50);
		expect(painted()).toEqual(before);
	});

	it("returns to the whole image when src changes", async () => {
		await show();
		key("+");
		key("+");
		key("ArrowDown");
		src(LANDSCAPE);
		await expect.poll(() => image().naturalWidth).toBe(400);
		await wait(50);
		expect(scale()).toBeCloseTo(1);
		expect(painted().left).toBeCloseTo(box().left, 0);
		expectInside();
		expect(frame().dataset.zoomed).toBeUndefined();
	});

	it("zooms around the pointer with Ctrl and the wheel; a plain wheel scrolls", async () => {
		src(LANDSCAPE);
		await show();
		await wheel(at(100, 150), 100, false);
		await expect.poll(() => window.scrollY).toBeGreaterThan(50);
		expect(scales).toEqual([]);
		window.scrollTo(0, 0);
		await wait(150);
		const point = at(100, 150);
		const share = (point.x - painted().left) / painted().width;
		await wheel(point, -50, true);
		await expect.poll(scale).toBeGreaterThan(1.5);
		expect((point.x - painted().left) / painted().width).toBeCloseTo(share, 2);
		expect(window.scrollY).toBe(0);
	});

	it("goes between 1 and 2.5 on a double click and on a double tap", async () => {
		await show();
		const point = at(200, 100);
		const click = () =>
			Promise.all([
				mouse("mousePressed", point),
				mouse("mouseReleased", point),
			]);
		const tap = () =>
			Promise.all([touch("touchStart", point), touch("touchEnd")]);
		// Sent together: on a busy machine, waiting for the first to be answered
		// would make them two taps.
		for (const press of [click, tap]) {
			await Promise.all([press(), press()]);
			await expect.poll(scale).toBeCloseTo(2.5);
			await wait(400);
			await Promise.all([press(), press()]);
			await expect.poll(scale).toBeCloseTo(1);
			await wait(400);
		}
		// Two taps apart in time are two taps.
		await tap();
		await wait(400);
		await tap();
		await wait(100);
		expect(scales).toEqual([2.5, 1, 2.5, 1]);
	});

	it("is driven by its keys and buttons, which keep the focus at a bound", async () => {
		await show({ maxScale: 2 });
		const zoomIn = part("image-view-zoom-in");
		const zoomOut = part("image-view-zoom-out");
		expect(zoomOut.getAttribute("aria-disabled")).toBe("true");
		zoomIn.focus();
		zoomIn.click();
		zoomIn.click();
		zoomIn.click();
		expect(scale()).toBeCloseTo(2);
		expect(zoomIn.getAttribute("aria-disabled")).toBe("true");
		expect(document.activeElement).toBe(zoomIn);
		const top = painted().top;
		key("ArrowDown");
		expect(painted().top).toBeCloseTo(top - 50, 0);
		key("-");
		expect(scale()).toBeCloseTo(4 / 3);
		part("image-view-reset").click();
		expect(scale()).toBeCloseTo(1);
		zoomOut.click();
		expect(scales).toEqual([1.5, 2, 4 / 3, 1]);
		await expect.poll(() => part("image-view-status").textContent).toBe("100%");
	});
});

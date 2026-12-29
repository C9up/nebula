/// <reference types="@vitest/browser-playwright" />
/**
 * Resizable in Chromium: real layout. A real finger and a real mouse drag a
 * handle, the panes follow in pixels, a collapsible pane snaps shut, a nested
 * group moves on its own, and the server markup of a layout needs no script.
 */

import "../../nebula.css";
import { html, render, renderToString } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cdp } from "vitest/browser";
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from "../../src/molecules/Resizable.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
	host = document.createElement("div");
	host.style.width = "601px";
	host.style.height = "300px";
	document.body.appendChild(host);
});

afterEach(() => {
	dispose?.();
	dispose = undefined;
	host.remove();
});

const wait = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

const panes = (root: ParentNode = host): HTMLElement[] => [
	...root.querySelectorAll<HTMLElement>("[data-slot='resizable-panel']"),
];
const handles = (root: ParentNode = host): HTMLElement[] => [
	...root.querySelectorAll<HTMLElement>("[data-slot='resizable-handle']"),
];
const widths = (): number[] =>
	panes().map((pane) => Math.round(pane.getBoundingClientRect().width));

/** The viewport of the top page: the test runs in a scaled iframe of it. */
function topPoint(x: number, y: number): { x: number; y: number } {
	const frame = window.frameElement?.getBoundingClientRect();
	const scale = frame === undefined ? 1 : frame.width / window.innerWidth;
	return {
		x: x * scale + (frame?.left ?? 0),
		y: y * scale + (frame?.top ?? 0),
	};
}

function centre(node: HTMLElement): { x: number; y: number } {
	const box = node.getBoundingClientRect();
	return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

async function touchDrag(
	start: { x: number; y: number },
	dx: number,
	dy: number,
): Promise<void> {
	const session = cdp();
	const at = (fx: number, fy: number) => {
		const point = topPoint(start.x + dx * fx, start.y + dy * fy);
		return [{ x: point.x, y: point.y, id: 1 }];
	};
	await session.send("Input.dispatchTouchEvent", {
		type: "touchStart",
		touchPoints: at(0, 0),
	});
	for (const fraction of [0.25, 0.5, 0.75, 1]) {
		await wait(16);
		await session.send("Input.dispatchTouchEvent", {
			type: "touchMove",
			touchPoints: at(fraction, fraction),
		});
	}
	await session.send("Input.dispatchTouchEvent", {
		type: "touchEnd",
		touchPoints: [],
	});
}

async function mouseDrag(
	start: { x: number; y: number },
	dx: number,
	dy: number,
): Promise<void> {
	const session = cdp();
	const first = topPoint(start.x, start.y);
	await session.send("Input.dispatchMouseEvent", {
		type: "mouseMoved",
		...first,
	});
	await session.send("Input.dispatchMouseEvent", {
		type: "mousePressed",
		...first,
		button: "left",
		clickCount: 1,
	});
	for (const fraction of [0.25, 0.5, 0.75, 1]) {
		await wait(16);
		await session.send("Input.dispatchMouseEvent", {
			type: "mouseMoved",
			...topPoint(start.x + dx * fraction, start.y + dy * fraction),
			button: "left",
			buttons: 1,
		});
	}
	const last = topPoint(start.x + dx, start.y + dy);
	await session.send("Input.dispatchMouseEvent", {
		type: "mouseReleased",
		...last,
		button: "left",
		clickCount: 1,
	});
}

function three(options: { collapsible?: boolean } = {}) {
	return ResizablePanelGroup({
		class: "h-full",
		children: () =>
			html`${ResizablePanel({
				defaultSize: 20,
				minSize: 10,
				collapsible: options.collapsible,
				children: "A",
			})}${ResizableHandle({ label: "first" })}${ResizablePanel({
				defaultSize: 50,
				minSize: 10,
				children: "B",
			})}${ResizableHandle({ label: "second" })}${ResizablePanel({
				defaultSize: 30,
				minSize: 10,
				children: "C",
			})}`,
	});
}

describe("Resizable in Chromium", () => {
	it("lays N panes out by their share of what the handles leave", async () => {
		dispose = render(three(), host);
		await wait(50);
		// 601px minus two 1px handles leaves 599px, shared 20, 50 and 30.
		const [a, b, c] = widths();
		expect(a).toBeCloseTo(120, -1);
		expect(b).toBeCloseTo(300, -1);
		expect(c).toBeCloseTo(180, -1);
		expect((a ?? 0) + (b ?? 0) + (c ?? 0)).toBeGreaterThanOrEqual(598);
		expect(host.querySelector("[style*='flex']")).not.toBeNull();
	});

	it("follows a real finger, and the touch does not scroll the page", async () => {
		dispose = render(three(), host);
		await wait(50);
		const [first] = handles();
		if (first === undefined) throw new Error("no handle");
		expect(getComputedStyle(first).touchAction).toBe("none");
		const before = widths();
		await touchDrag(centre(first), 60, 0);
		await wait(50);
		const after = widths();
		expect((after[0] ?? 0) - (before[0] ?? 0)).toBeGreaterThanOrEqual(55);
		expect((after[0] ?? 0) - (before[0] ?? 0)).toBeLessThanOrEqual(65);
		expect(after[2]).toBe(before[2]);
	});

	it("follows a real mouse, taking from the next pane at its minimum", async () => {
		dispose = render(three(), host);
		await wait(50);
		const [first] = handles();
		if (first === undefined) throw new Error("no handle");
		await mouseDrag(centre(first), 480, 0);
		await wait(50);
		const [a, b, c] = widths();
		// The second pane stops at its 10% minimum; the third gave the rest.
		expect(b).toBeCloseTo(60, -1);
		expect(c).toBeCloseTo(60, -1);
		expect((a ?? 0) + (b ?? 0) + (c ?? 0)).toBeGreaterThanOrEqual(598);
	});

	it("has a hit area a finger can hit on a coarse pointer", async () => {
		dispose = render(three(), host);
		await wait(50);
		const [first] = handles();
		if (first === undefined) throw new Error("no handle");
		const after = getComputedStyle(first, "::after");
		expect(Number.parseFloat(after.width)).toBeGreaterThanOrEqual(4);
		expect(after.position).toBe("absolute");
	});

	it("collapses a collapsible pane dragged shut", async () => {
		dispose = render(three({ collapsible: true }), host);
		await wait(50);
		const [first] = handles();
		if (first === undefined) throw new Error("no handle");
		await touchDrag(centre(first), -118, 0);
		await wait(50);
		expect(widths()[0]).toBe(0);
		expect(panes()[0]?.dataset.state).toBe("collapsed");
	});

	it("keeps a nested handle from moving the parent group", async () => {
		dispose = render(
			ResizablePanelGroup({
				orientation: "vertical",
				children: () =>
					html`${ResizablePanel({
						children: ResizablePanelGroup({
							children: () =>
								html`${ResizablePanel({ children: "a" })}${ResizableHandle({ label: "inner" })}${ResizablePanel({ children: "b" })}`,
						}),
					})}${ResizableHandle({ label: "outer" })}${ResizablePanel({ children: "c" })}`,
			}),
			host,
		);
		await wait(50);
		const outer = host.querySelector<HTMLElement>("[aria-label=outer]");
		const inner = host.querySelector<HTMLElement>("[aria-label=inner]");
		if (outer === null || inner === null) throw new Error("no handle");
		const outerBefore = outer.getBoundingClientRect().top;
		await mouseDrag(centre(inner), 100, 400);
		await wait(50);
		expect(outer.getBoundingClientRect().top).toBe(outerBefore);
		expect(outer.getAttribute("aria-valuenow")).toBe("50");
		expect(Number(inner.getAttribute("aria-valuenow"))).toBeGreaterThan(50);
	});

	it("shows the server's layout before any script, with no style attribute", async () => {
		const markup = renderToString(
			ResizablePanelGroup({
				defaultLayout: [20, 50, 30],
				class: "h-full",
				children: () =>
					html`${ResizablePanel({ children: "A" })}${ResizableHandle({})}${ResizablePanel({ children: "B" })}${ResizableHandle({})}${ResizablePanel({ children: "C" })}`,
			}),
		);
		expect(markup).not.toContain("style=");
		host.innerHTML = markup;
		await wait(50);
		const [a, b, c] = widths();
		expect(a).toBeCloseTo(120, -1);
		expect(b).toBeCloseTo(300, -1);
		expect(c).toBeCloseTo(180, -1);
	});
});

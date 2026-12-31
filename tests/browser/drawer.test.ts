/**
 * Drawer in Chromium: snap points park the panel at the heights they name,
 * the handle moves between them by key and reads the height, a touch drag
 * lands on a point (and still closes a drawer with none), and a drawer opened
 * over another makes it recede while Escape closes the top one first.
 */

import "../../nebula.css";
import { html, render } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import {
	Drawer,
	DrawerContent,
	DrawerNestedRoot,
	DrawerTitle,
	DrawerTrigger,
} from "../../src/organisms/Drawer.js";

let host: HTMLElement;
const cleanups: (() => void)[] = [];

beforeEach(() => {
	host = document.createElement("div");
	document.body.appendChild(host);
});

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
	document.body.style.cssText = "";
});

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const panels = (): HTMLElement[] => [
	...document.querySelectorAll<HTMLElement>("[data-slot=drawer-content]"),
];
const panel = (): HTMLElement => {
	const found = panels()[0];
	if (found === undefined) throw new Error("no panel");
	return found;
};
const handle = (): HTMLElement => {
	const found = document.querySelector<HTMLElement>(
		"[data-slot=drawer-handle]",
	);
	if (found === null) throw new Error("no handle");
	return found;
};

function mountDrawer(options: {
	snapPoints?: (number | string)[];
	fadeFromIndex?: number;
	snapToSequentialPoint?: boolean;
}) {
	cleanups.push(
		render(
			Drawer({
				...options,
				children: () =>
					html`${DrawerTrigger({ children: "Open" })}${DrawerContent({
						children: () =>
							html`${DrawerTitle({ children: "Sheet" })}<p class="p-4">Body</p>`,
					})}`,
			}),
			host,
		),
	);
	document.querySelector<HTMLElement>("[data-slot=drawer-trigger]")?.click();
}

/** A touch drag on the panel, over `ms`, from `fromY` to `toY`. */
async function touchDrag(fromY: number, toY: number, ms: number) {
	const target = panel();
	const init = {
		bubbles: true,
		pointerId: 7,
		pointerType: "touch",
		isPrimary: true,
		button: 0,
		clientX: window.innerWidth / 2,
	};
	target.dispatchEvent(
		new PointerEvent("pointerdown", { ...init, clientY: fromY }),
	);
	const steps = 8;
	for (let i = 1; i <= steps; i += 1) {
		await wait(ms / steps);
		target.dispatchEvent(
			new PointerEvent("pointermove", {
				...init,
				clientY: fromY + ((toY - fromY) * i) / steps,
			}),
		);
	}
	target.dispatchEvent(
		new PointerEvent("pointerup", { ...init, clientY: toY }),
	);
}

const top = (): number => panel().getBoundingClientRect().top;

describe("snap points in Chromium", () => {
	it("parks the panel at the height of the first point", async () => {
		mountDrawer({ snapPoints: [0.3, 0.6, 1] });
		await wait(800);
		const height = window.innerHeight;
		expect(Math.abs(top() - height * 0.7)).toBeLessThan(2);
		expect(panel().getBoundingClientRect().height).toBeCloseTo(height, 0);
		// Opted out of the browser's own gestures, so a touch drag is ours.
		expect(getComputedStyle(panel()).touchAction).toBe("none");
	});

	it("moves by key and reads the height", async () => {
		mountDrawer({ snapPoints: ["200px", 0.6, 1] });
		await wait(800);
		handle().focus();
		expect(document.activeElement).toBe(handle());
		handle().dispatchEvent(
			new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }),
		);
		await wait(800);
		const height = window.innerHeight;
		expect(Math.abs(top() - height * 0.4)).toBeLessThan(2);
		expect(handle().getAttribute("aria-valuenow")).toBe("1");
		expect(handle().getAttribute("aria-valuetext")).toBe("60%");
		handle().dispatchEvent(
			new KeyboardEvent("keydown", { key: "Home", bubbles: true }),
		);
		await wait(800);
		expect(Math.abs(top() - (height - 200))).toBeLessThan(2);
	});

	it("reads a height in pixels against the window's current size", async () => {
		const { innerWidth, innerHeight } = window;
		cleanups.push(() => void page.viewport(innerWidth, innerHeight));
		await page.viewport(400, 400);
		mountDrawer({ snapPoints: ["200px", 1] });
		await wait(700);
		expect(handle().getAttribute("aria-valuetext")).toBe("50%");
		await page.viewport(400, 800);
		await wait(100);
		expect(handle().getAttribute("aria-valuetext")).toBe("25%");
	});

	it("shows the backdrop only from the fade index", async () => {
		mountDrawer({ snapPoints: [0.3, 1] });
		await wait(800);
		const overlay = document.querySelector("[data-slot=drawer-overlay]");
		if (overlay === null) throw new Error("no backdrop");
		expect(Number(getComputedStyle(overlay).opacity)).toBe(0);
		handle().dispatchEvent(
			new KeyboardEvent("keydown", { key: "End", bubbles: true }),
		);
		await wait(800);
		expect(Number(getComputedStyle(overlay).opacity)).toBe(1);
	});

	it("lands a touch drag on the nearest point", async () => {
		mountDrawer({ snapPoints: [0.3, 0.6, 1] });
		await wait(800);
		const height = window.innerHeight;
		const from = height * 0.8;
		// Up by 0.3 of the viewport over 600ms: slow enough to settle by position.
		await touchDrag(from, from - height * 0.3, 600);
		await wait(800);
		expect(Math.abs(top() - height * 0.4)).toBeLessThan(2);
		expect(handle().getAttribute("aria-valuenow")).toBe("1");
	});

	it("skips to the last point on a fling", async () => {
		mountDrawer({ snapPoints: [0.3, 0.6, 1] });
		await wait(800);
		const height = window.innerHeight;
		await touchDrag(height * 0.9, height * 0.5, 30);
		await wait(800);
		expect(handle().getAttribute("aria-valuenow")).toBe("2");
	});

	it("moves one point on the same fling when sequential", async () => {
		mountDrawer({ snapPoints: [0.3, 0.6, 1], snapToSequentialPoint: true });
		await wait(800);
		const height = window.innerHeight;
		await touchDrag(height * 0.9, height * 0.5, 30);
		await wait(800);
		expect(handle().getAttribute("aria-valuenow")).toBe("1");
	});

	it("closes when dragged down from the first point", async () => {
		mountDrawer({ snapPoints: [0.3, 0.6, 1] });
		await wait(800);
		const height = window.innerHeight;
		await touchDrag(height * 0.8, height * 0.98, 500);
		await wait(900);
		expect(panels()).toHaveLength(0);
	});
});

describe("a drawer without snap points", () => {
	it("still closes on a touch drag toward its edge", async () => {
		mountDrawer({});
		await wait(800);
		const box = panel().getBoundingClientRect();
		await touchDrag(box.top + 20, box.top + box.height, 300);
		await wait(900);
		expect(panels()).toHaveLength(0);
	});

	it("springs back from a short drag", async () => {
		mountDrawer({});
		await wait(800);
		const before = top();
		await touchDrag(before + 20, before + 40, 600);
		await wait(800);
		expect(Math.abs(top() - before)).toBeLessThan(2);
		expect(panels()).toHaveLength(1);
	});
});

describe("nested drawers in Chromium", () => {
	function mountNested() {
		cleanups.push(
			render(
				Drawer({
					children: () =>
						html`${DrawerTrigger({ children: "Outer" })}${DrawerContent({
							children: () =>
								html`${DrawerTitle({ children: "Outer" })}${DrawerNestedRoot({
									children: () =>
										html`${DrawerTrigger({ children: "Inner" })}${DrawerContent(
											{
												children: () =>
													html`${DrawerTitle({ children: "Inner" })}<p class="p-4">In</p>`,
											},
										)}`,
								})}`,
						})}`,
				}),
				host,
			),
		);
		document.querySelector<HTMLElement>("[data-slot=drawer-trigger]")?.click();
	}

	it("shrinks the outer panel under the inner one, and Escape closes the inner first", async () => {
		mountNested();
		await wait(800);
		const outer = panel();
		const wide = outer.getBoundingClientRect().width;
		const triggers = document.querySelectorAll<HTMLElement>(
			"[data-slot=drawer-trigger]",
		);
		triggers[triggers.length - 1]?.click();
		await wait(800);
		expect(panels()).toHaveLength(2);
		expect(outer.getBoundingClientRect().width).toBeLessThan(wide - 10);
		expect(document.activeElement?.closest("[data-slot=drawer-content]")).toBe(
			panels()[1],
		);
		document.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);
		await wait(900);
		expect(panels()).toHaveLength(1);
		expect(Math.abs(outer.getBoundingClientRect().width - wide)).toBeLessThan(
			2,
		);
		document.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);
		await wait(900);
		expect(panels()).toHaveLength(0);
	});
});

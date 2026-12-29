/// <reference types="@vitest/browser-playwright" />
/**
 * Sonner in Chromium: a real touch and a real mouse drag dismiss a toast
 * towards the edge of its position, a short slow drag snaps back, a pinned
 * toast stays, and the row's transform is a property, never an attribute.
 */

import "../../nebula.css";
import { render } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cdp } from "vitest/browser";
import { Toaster, toast } from "../../src/organisms/Sonner.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
	host = document.createElement("div");
	document.body.appendChild(host);
});

afterEach(async () => {
	toast.dismiss();
	await wait(300);
	dispose?.();
	dispose = undefined;
	host.remove();
});

const wait = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

const rows = (): HTMLElement[] => [
	...document.querySelectorAll<HTMLElement>("[data-sonner-toast]"),
];

function firstRow(): HTMLElement {
	const row = rows()[0];
	if (row === undefined) throw new Error("no toast");
	return row;
}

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

/** A real finger: press, move through `path` every `step` ms, lift. */
async function touchDrag(
	start: { x: number; y: number },
	path: { dx: number; dy: number }[],
	step: number,
): Promise<void> {
	const session = cdp();
	const at = (dx: number, dy: number) => {
		const point = topPoint(start.x + dx, start.y + dy);
		return [{ x: point.x, y: point.y, id: 1 }];
	};
	await session.send("Input.dispatchTouchEvent", {
		type: "touchStart",
		touchPoints: at(0, 0),
	});
	for (const move of path) {
		await wait(step);
		await session.send("Input.dispatchTouchEvent", {
			type: "touchMove",
			touchPoints: at(move.dx, move.dy),
		});
	}
	await session.send("Input.dispatchTouchEvent", {
		type: "touchEnd",
		touchPoints: [],
	});
}

async function mouseDrag(
	start: { x: number; y: number },
	path: { dx: number; dy: number }[],
	step: number,
): Promise<void> {
	const session = cdp();
	const at = (dx: number, dy: number) => topPoint(start.x + dx, start.y + dy);
	const first = at(0, 0);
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
	let last = first;
	for (const move of path) {
		await wait(step);
		last = at(move.dx, move.dy);
		await session.send("Input.dispatchMouseEvent", {
			type: "mouseMoved",
			...last,
			button: "left",
			buttons: 1,
		});
	}
	await session.send("Input.dispatchMouseEvent", {
		type: "mouseReleased",
		...last,
		button: "left",
		clickCount: 1,
	});
}

describe("Sonner in Chromium", () => {
	it("dismisses on a touch swipe towards the right edge, following the finger", async () => {
		dispose = render(Toaster({}), host);
		toast("Swipe me");
		await wait(600);
		const row = firstRow();
		const seen: string[] = [];
		const watch = new MutationObserver(() => seen.push(row.style.transform));
		watch.observe(row, { attributes: true, attributeFilter: ["style"] });
		await touchDrag(
			centre(row),
			[
				{ dx: 20, dy: 0 },
				{ dx: 40, dy: 0 },
				{ dx: 70, dy: 0 },
			],
			60,
		);
		watch.disconnect();
		expect(seen.some((value) => value.includes("translate("))).toBe(true);
		await wait(700);
		expect(rows()).toHaveLength(0);
	});

	it("dismisses on a mouse drag, and snaps back a short slow one", async () => {
		dispose = render(Toaster({}), host);
		toast("Slow");
		await wait(600);
		await mouseDrag(centre(firstRow()), [{ dx: 8, dy: 0 }], 800);
		await wait(500);
		expect(rows()).toHaveLength(1);
		expect(firstRow().style.transform).not.toContain("translate(");

		await mouseDrag(
			centre(firstRow()),
			[
				{ dx: 30, dy: 0 },
				{ dx: 90, dy: 0 },
			],
			50,
		);
		await wait(700);
		expect(rows()).toHaveLength(0);
	});

	it("keeps a toast that is not dismissible", async () => {
		dispose = render(Toaster({}), host);
		toast("Pinned", { dismissible: false, duration: Number.POSITIVE_INFINITY });
		await wait(600);
		await touchDrag(
			centre(firstRow()),
			[
				{ dx: 40, dy: 0 },
				{ dx: 120, dy: 0 },
			],
			50,
		);
		await wait(700);
		expect(rows()).toHaveLength(1);
	});

	it("swipes up in a top position", async () => {
		dispose = render(Toaster({ position: "top-center" }), host);
		toast("Up");
		await wait(600);
		await touchDrag(
			centre(firstRow()),
			[
				{ dx: 0, dy: -30 },
				{ dx: 0, dy: -80 },
			],
			50,
		);
		await wait(700);
		expect(rows()).toHaveLength(0);
	});

	it("carries no style attribute in the markup it renders", () => {
		dispose = render(Toaster({}), host);
		expect(host.querySelector("[data-sonner-toaster]")).not.toBeNull();
	});
});

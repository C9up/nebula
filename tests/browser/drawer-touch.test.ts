/**
 * Drawer under a real finger, in Chromium (CDP touch): the panel is dragged
 * away, its content scrolls, and a tap stays a tap.
 */

import "../../nebula.css";
import { html, render } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cdp } from "vitest/browser";
import {
	Drawer,
	DrawerContent,
	DrawerTitle,
} from "../../src/organisms/Drawer.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;
let taps = 0;

beforeEach(() => {
	host = document.createElement("div");
	document.body.appendChild(host);
	taps = 0;
});

afterEach(() => {
	dispose?.();
	dispose = undefined;
	host.remove();
	document.body.style.cssText = "";
});

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function find(selector: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}
const panel = () => find("[data-slot=drawer-content]");
const list = () => find("#list");

/** Open, and wait past the entrance, during which a press never drags. */
async function open(snapPoints?: number[]): Promise<void> {
	dispose = render(
		Drawer({
			defaultOpen: true,
			snapPoints,
			children: () =>
				DrawerContent({
					children: () =>
						html`${DrawerTitle({ children: "Rows" })}<button id="tap" type="button" @click=${() => {
							taps += 1;
						}}>Tap</button><div id="list" style="height: 150px; overflow-y: auto">${Array.from(
							{ length: 40 },
							(_, i) => html`<p style="height: 30px">Row ${i}</p>`,
						)}</div>`,
				}),
		}),
		host,
	);
	await wait(800);
}

/** A point of the test's viewport in the top page, which scales its iframe. */
function topPoint(x: number, y: number): { x: number; y: number } {
	const frame = window.frameElement?.getBoundingClientRect();
	const scale = frame === undefined ? 1 : frame.width / window.innerWidth;
	return {
		x: x * scale + (frame?.left ?? 0),
		y: y * scale + (frame?.top ?? 0),
	};
}

/** A real finger going `dy` down from the middle of `node`, over `ms`. */
async function swipe(node: HTMLElement, dy: number, ms: number): Promise<void> {
	const box = node.getBoundingClientRect();
	const x = box.left + box.width / 2;
	const y = box.top + box.height / 2;
	const session = cdp();
	const at = (offset: number) => [{ ...topPoint(x, y + offset), id: 1 }];
	await session.send("Input.dispatchTouchEvent", {
		type: "touchStart",
		touchPoints: at(0),
	});
	const steps = 8;
	for (let i = 1; i <= steps; i += 1) {
		await wait(ms / steps);
		await session.send("Input.dispatchTouchEvent", {
			type: "touchMove",
			touchPoints: at((dy * i) / steps),
		});
	}
	await session.send("Input.dispatchTouchEvent", {
		type: "touchEnd",
		touchPoints: [],
	});
}

const closed = () =>
	vi.waitFor(() =>
		expect(document.querySelector("[data-slot=drawer-content]")).toBeNull(),
	);

describe("a drawer under a finger", () => {
	it("is flicked away", async () => {
		await open();
		await swipe(find("[data-slot=drawer-title]"), 80, 60);
		await closed();
	});

	it("closes when dragged past a quarter of its height", async () => {
		await open();
		const height = panel().getBoundingClientRect().height;
		await swipe(find("[data-slot=drawer-title]"), height * 0.5, 2000);
		await closed();
	});

	it("springs back from a short slow drag", async () => {
		await open();
		const top = panel().getBoundingClientRect().top;
		await swipe(find("[data-slot=drawer-title]"), 30, 500);
		await wait(800);
		expect(Math.abs(panel().getBoundingClientRect().top - top)).toBeLessThan(2);
	});

	it("follows the finger from the first pixels", async () => {
		await open();
		const title = find("[data-slot=drawer-title]");
		const box = title.getBoundingClientRect();
		const session = cdp();
		const at = (dy: number) => [
			{ ...topPoint(box.left + 20, box.top + 4 + dy), id: 1 },
		];
		await session.send("Input.dispatchTouchEvent", {
			type: "touchStart",
			touchPoints: at(0),
		});
		await session.send("Input.dispatchTouchEvent", {
			type: "touchMove",
			touchPoints: at(6),
		});
		await vi.waitFor(() =>
			expect(panel().style.transform).toMatch(/translate3d\(0px, [1-9]/),
		);
		await session.send("Input.dispatchTouchEvent", {
			type: "touchCancel",
			touchPoints: [],
		});
		await vi.waitFor(() => expect(panel().style.transform).toBe(""));
	});

	it("scrolls its content, without moving", async () => {
		await open();
		const top = panel().getBoundingClientRect().top;
		await swipe(list(), -100, 300);
		await vi.waitFor(() => expect(list().scrollTop).toBeGreaterThan(20));
		expect(panel().style.transform).toBe("");
		expect(panel().getBoundingClientRect().top).toBeCloseTo(top, 0);
	});

	it("scrolls back up a list scrolled down, without closing", async () => {
		await open();
		list().scrollTop = 400;
		await swipe(list(), 100, 300);
		await vi.waitFor(() => expect(list().scrollTop).toBeLessThan(380));
		await wait(800);
		expect(panel().dataset.state).toBe("open");
		expect(panel().style.transform).toBe("");
	});

	it("takes a tap as a click", async () => {
		await open();
		await swipe(find("#tap"), 0, 40);
		await vi.waitFor(() => expect(taps).toBe(1));
	});

	it("lands on the next snap point", async () => {
		await open([0.5, 1]);
		await swipe(
			find("[data-slot=drawer-title]"),
			-window.innerHeight * 0.35,
			900,
		);
		await wait(800);
		expect(
			find("[data-slot=drawer-handle]").getAttribute("aria-valuenow"),
		).toBe("1");
	});
});

/**
 * MessageScroller under a finger (CDP touch) in Chromium: the log scrolls with
 * the finger, keeps its momentum once lifted, and a reader who left the end
 * this way is not pulled back by the next message.
 */

import "../../nebula.css";
import { html, render, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cdp } from "vitest/browser";
import {
	MessageScroller,
	MessageScrollerContent,
	MessageScrollerItems,
	MessageScrollerProvider,
	MessageScrollerViewport,
} from "../../src/organisms/MessageScroller.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
	host = document.createElement("div");
	host.style.width = "300px";
	host.style.height = "400px";
	document.body.appendChild(host);
});

afterEach(() => {
	dispose?.();
	dispose = undefined;
	host.remove();
});

const wait = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The viewport of the top page: the test runs in a scaled iframe of it. */
function topPoint(x: number, y: number): { x: number; y: number } {
	const frame = window.frameElement?.getBoundingClientRect();
	const scale = frame === undefined ? 1 : frame.width / window.innerWidth;
	return {
		x: x * scale + (frame?.left ?? 0),
		y: y * scale + (frame?.top ?? 0),
	};
}

/** A quick swipe of one finger, from `start` down by `dy` pixels. */
async function flick(start: { x: number; y: number }, dy: number) {
	const session = cdp();
	const at = (offset: number) => [
		{ ...topPoint(start.x, start.y + offset), id: 1 },
	];
	await session.send("Input.dispatchTouchEvent", {
		type: "touchStart",
		touchPoints: at(0),
	});
	for (let step = 1; step <= 6; step++) {
		await wait(16);
		await session.send("Input.dispatchTouchEvent", {
			type: "touchMove",
			touchPoints: at((dy * step) / 6),
		});
	}
	await session.send("Input.dispatchTouchEvent", {
		type: "touchEnd",
		touchPoints: [],
	});
}

describe("MessageScroller under a finger", () => {
	it("scrolls with momentum and stays where the reader went", async () => {
		const messages = signal(
			Array.from({ length: 400 }, (_, index) => `Message ${index}`),
		);
		dispose = render(
			html`${MessageScrollerProvider({
				autoScroll: true,
				children: () =>
					MessageScroller({
						children: () =>
							MessageScrollerViewport({
								children: MessageScrollerContent({
									children: () =>
										MessageScrollerItems<string>({
											items: messages,
											messageId: (text) => text,
											render: (text) => () =>
												html`<div style="height:40px">${text}</div>`,
											// The real height: no estimate to correct, so
											// `scrollTop` moves by the finger's scroll alone.
											estimateSize: 40,
										}),
								}),
							}),
					}),
			})}`,
			host,
		);
		const box = host.querySelector<HTMLElement>(
			"[data-slot=message-scroller-viewport]",
		);
		if (box === null) throw new Error("no viewport");
		const end = () => box.scrollHeight - box.clientHeight;
		await vi.waitFor(() =>
			expect(end() - box.scrollTop).toBeLessThanOrEqual(2),
		);
		// The end is settled before the finger arrives.
		await wait(300);
		expect(getComputedStyle(box).touchAction).toBe("auto");

		const rect = box.getBoundingClientRect();
		const start = { x: rect.left + rect.width / 2, y: rect.top + 80 };
		// The speed of a swipe sent over the protocol varies, and with it the
		// fling: one of a few swipes must carry the log past the finger.
		let furthest = 0;
		for (let swipe = 0; swipe < 6 && furthest <= 300; swipe++) {
			const before = box.scrollTop;
			await flick(start, 240);
			await wait(600);
			const moved = before - box.scrollTop;
			// The finger's own travel, less the touch slop.
			expect(moved).toBeGreaterThan(200);
			furthest = Math.max(furthest, moved);
		}
		expect(furthest).toBeGreaterThan(300);

		messages([...messages(), "A new one"]);
		await wait(300);
		expect(end() - box.scrollTop).toBeGreaterThan(200);
	});
});

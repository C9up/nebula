/// <reference types="@vitest/browser-playwright" />
/**
 * The toast regions on a page the server rendered, in Chromium: the elements
 * are reached through refs, which only hold them once the page is hydrated, so
 * nothing depends on the server's ids matching the browser's. Real keys, and a
 * real finger on a Toast.
 */

import "../../nebula.css";
import { component, html, hydrate, renderToString } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import {
	Toaster as SonnerToaster,
	toast as sonner,
} from "../../src/organisms/Sonner.js";
import { Toaster, toast } from "../../src/organisms/Toast.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
	host = document.createElement("div");
	document.body.appendChild(host);
});

afterEach(async () => {
	sonner.dismiss();
	toast.close();
	await wait(600);
	dispose?.();
	dispose = undefined;
	host.remove();
});

const wait = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

function find(selector: string): HTMLElement {
	const found = host.querySelector<HTMLElement>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

/** Server markup first, then the same component taking it over. */
async function hydrated(content: () => unknown): Promise<HTMLElement> {
	const Page = component(
		() => html`<button id="behind">Behind</button>${content()}`,
	);
	host.innerHTML = renderToString(Page());
	const behind = find("#behind");
	dispose = hydrate(host, Page);
	expect(find("#behind")).toBe(behind);
	await wait(50);
	return behind;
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

describe("a hydrated Sonner", () => {
	it("takes the focus on Alt+T and folds back on Escape", async () => {
		await hydrated(() => SonnerToaster({}));
		sonner("One");
		sonner("Two");
		await wait(600);
		await userEvent.keyboard("{Alt>}t{/Alt}");
		expect(document.activeElement).toBe(find("[data-sonner-toaster]"));
		const rows = () => [...host.querySelectorAll("[data-sonner-toast]")];
		await vi.waitFor(() =>
			expect(rows()[1]?.getAttribute("data-expanded")).toBe("true"),
		);
		await userEvent.keyboard("{Escape}");
		await vi.waitFor(() =>
			expect(rows()[1]?.getAttribute("data-expanded")).toBe("false"),
		);
	});
});

describe("a hydrated Toast", () => {
	it("takes the focus on F6 and gives it back on Shift+Tab", async () => {
		const behind = await hydrated(() => Toaster({}));
		toast.add({ title: "Reach me" });
		await wait(600);
		behind.focus();
		await userEvent.keyboard("{F6}");
		expect(document.activeElement).toBe(find("[data-slot=toast-viewport]"));
		await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
		expect(document.activeElement).toBe(behind);
	});

	it("closes on a touch swipe down, and stays after a short one", async () => {
		await hydrated(() => Toaster({}));
		toast.add({ title: "Swipe me", timeout: 0 });
		await wait(700);
		await touchDrag(centre(find("[data-slot=toast]")), [{ dx: 0, dy: 20 }], 60);
		await wait(700);
		expect(host.querySelector("[data-slot=toast]")).not.toBeNull();
		await touchDrag(
			centre(find("[data-slot=toast]")),
			[
				{ dx: 0, dy: 20 },
				{ dx: 0, dy: 50 },
				{ dx: 0, dy: 90 },
			],
			60,
		);
		await vi.waitFor(() =>
			expect(host.querySelector("[data-slot=toast]")).toBeNull(),
		);
	});
});

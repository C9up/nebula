/**
 * Anchored toasts in Chromium: placed next to the anchor with the popover
 * positioning, flipped at the viewport edge, following the anchor when the
 * page scrolls, gone when the timer ends.
 */

import "../../nebula.css";
import { render } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createToastManager, Toaster } from "../../src/organisms/Toast.js";

let host: HTMLElement;
let stop: (() => void) | undefined;

beforeEach(() => {
	host = document.createElement("div");
	document.body.appendChild(host);
});

afterEach(() => {
	stop?.();
	stop = undefined;
	host.remove();
	document.body.style.height = "";
	window.scrollTo(0, 0);
});

function anchorAt(top: number, left = 200): HTMLButtonElement {
	const button = document.createElement("button");
	button.textContent = "Copy";
	button.className = "absolute h-9 w-20 border";
	button.style.top = `${top}px`;
	button.style.left = `${left}px`;
	document.body.appendChild(button);
	return button;
}

const frame = (): Promise<void> =>
	new Promise((resolve) => requestAnimationFrame(() => resolve()));

async function until(check: () => boolean, tries = 60): Promise<void> {
	for (let at = 0; at < tries && !check(); at += 1) {
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
}

describe("Toast > anchored (Chromium)", () => {
	it("sits above its anchor by default and flips below at the top edge", async () => {
		const manager = createToastManager();
		stop = render(Toaster({ toastManager: manager }), host);
		const roomy = anchorAt(300);
		manager.add({
			description: "Copied",
			timeout: 0,
			positionerProps: { anchor: roomy, sideOffset: 10 },
		});
		await until(
			() => document.querySelector("[data-slot=toast-positioner]") !== null,
		);
		await frame();
		const positioner = document.querySelector<HTMLElement>(
			"[data-slot=toast-positioner]",
		);
		expect(positioner?.getAttribute("data-side")).toBe("top");
		const placed = positioner?.getBoundingClientRect();
		const target = roomy.getBoundingClientRect();
		expect(placed?.bottom).toBeLessThanOrEqual(target.top - 10 + 1);
		expect(placed?.bottom).toBeGreaterThan(target.top - 30);

		manager.close();
		await until(
			() => document.querySelector("[data-slot=toast-positioner]") === null,
		);

		const cramped = anchorAt(2);
		manager.add({
			description: "Copied",
			timeout: 0,
			positionerProps: { anchor: cramped, sideOffset: 10 },
		});
		await until(
			() => document.querySelector("[data-slot=toast-positioner]") !== null,
		);
		await frame();
		const flipped = document.querySelector<HTMLElement>(
			"[data-slot=toast-positioner]",
		);
		expect(flipped?.getAttribute("data-side")).toBe("bottom");
		expect(flipped?.getBoundingClientRect().top).toBeGreaterThanOrEqual(
			cramped.getBoundingClientRect().bottom,
		);
		roomy.remove();
		cramped.remove();
	});

	it("keeps clear of the viewport edge when the anchor is at the side", async () => {
		const manager = createToastManager();
		stop = render(Toaster({ toastManager: manager }), host);
		const edge = anchorAt(300, 0);
		manager.add({
			description: "Copied to the clipboard",
			timeout: 0,
			positionerProps: { anchor: edge },
		});
		await until(
			() => document.querySelector("[data-slot=toast-positioner]") !== null,
		);
		await frame();
		const rect = document
			.querySelector("[data-slot=toast-positioner]")
			?.getBoundingClientRect();
		expect(rect?.left).toBeGreaterThanOrEqual(5);
		edge.remove();
	});

	it("follows the anchor when the page scrolls", async () => {
		const manager = createToastManager();
		document.body.style.height = "3000px";
		stop = render(Toaster({ toastManager: manager }), host);
		const anchor = anchorAt(500);
		manager.add({
			description: "Copied",
			timeout: 0,
			positionerProps: { anchor },
		});
		await until(
			() => document.querySelector("[data-slot=toast-positioner]") !== null,
		);
		await frame();
		const positioner = document.querySelector<HTMLElement>(
			"[data-slot=toast-positioner]",
		);
		const gap = (): number =>
			(anchor.getBoundingClientRect().top ?? 0) -
			(positioner?.getBoundingClientRect().bottom ?? 0);
		const before = gap();
		const top = positioner?.getBoundingClientRect().top ?? 0;
		window.scrollTo(0, 120);
		await until(() => (positioner?.getBoundingClientRect().top ?? 0) !== top);
		await frame();
		expect(positioner?.getBoundingClientRect().top).toBeCloseTo(top - 120, 0);
		expect(gap()).toBeCloseTo(before, 0);
		anchor.remove();
	});

	it("closes after its timeout and leaves the list", async () => {
		const manager = createToastManager();
		stop = render(Toaster({ toastManager: manager }), host);
		const anchor = anchorAt(300);
		let closed = false;
		manager.add({
			description: "Copied",
			timeout: 300,
			onClose: () => {
				closed = true;
			},
			positionerProps: { anchor },
		});
		await until(
			() => document.querySelector("[data-slot=toast-positioner]") !== null,
		);
		expect(closed).toBe(false);
		await until(() => closed, 100);
		expect(closed).toBe(true);
		await until(
			() => document.querySelector("[data-slot=toast-positioner]") === null,
			100,
		);
		expect(document.querySelector("[data-slot=toast-positioner]")).toBeNull();
		anchor.remove();
	});
});

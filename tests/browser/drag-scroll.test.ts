/// <reference types="@vitest/browser-playwright" />
/**
 * The dragged and scrolled components on a page the server rendered, in
 * Chromium, with ids that differ between the server and the browser: each one
 * reaches its elements through refs, measures them once hydrated and lets go
 * of everything when it unmounts. A real finger still scrolls the strips.
 */

import "../../nebula.css";
import { html, hydrate, render, renderToString, resetIds } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import { ScrollArea } from "../../src/atoms/ScrollArea.js";
import { Slider, type SliderProps } from "../../src/atoms/Slider.js";
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
	type ResizablePanelHandle,
} from "../../src/molecules/Resizable.js";
import { Canvas } from "../../src/organisms/Canvas.js";
import {
	Carousel,
	type CarouselApi,
	CarouselContent,
	CarouselItem,
	CarouselNext,
} from "../../src/organisms/Carousel.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
	host = document.createElement("div");
	host.style.width = "300px";
	host.style.marginLeft = "60px";
	document.body.appendChild(host);
});

afterEach(() => {
	dispose?.();
	dispose = undefined;
	host.remove();
	vi.restoreAllMocks();
});

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

function find<T extends HTMLElement = HTMLElement>(selector: string): T {
	const found = host.querySelector<T>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

/** The server renders, then the browser hydrates with its ids further on. */
function hydrated(view: () => ReturnType<typeof html>): void {
	resetIds();
	host.innerHTML = renderToString(view());
	expect(host.innerHTML).not.toMatch(/\sstyle=/);
	dispose = hydrate(host, view);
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

async function swipe(node: Element, dx: number, dy: number): Promise<void> {
	const box = node.getBoundingClientRect();
	const x = box.left + box.width / 2 - dx / 2;
	const y = box.top + box.height / 2 - dy / 2;
	const session = cdp();
	const at = (fraction: number) => [
		{ ...topPoint(x + dx * fraction, y + dy * fraction), id: 1 },
	];
	await session.send("Input.dispatchTouchEvent", {
		type: "touchStart",
		touchPoints: at(0),
	});
	for (const fraction of [0.2, 0.4, 0.6, 0.8, 1]) {
		await wait(16);
		await session.send("Input.dispatchTouchEvent", {
			type: "touchMove",
			touchPoints: at(fraction),
		});
	}
	await session.send("Input.dispatchTouchEvent", {
		type: "touchEnd",
		touchPoints: [],
	});
}

/** Counts the resize observers that still watch an element. */
function watchResizeObservers(): () => number {
	const watched = new Map<ResizeObserver, Set<Element>>();
	const { observe, unobserve, disconnect } = ResizeObserver.prototype;
	vi.spyOn(ResizeObserver.prototype, "observe").mockImplementation(function (
		this: ResizeObserver,
		target,
		options,
	) {
		watched.set(this, (watched.get(this) ?? new Set()).add(target));
		observe.call(this, target, options);
	});
	vi.spyOn(ResizeObserver.prototype, "unobserve").mockImplementation(function (
		this: ResizeObserver,
		target,
	) {
		watched.get(this)?.delete(target);
		unobserve.call(this, target);
	});
	vi.spyOn(ResizeObserver.prototype, "disconnect").mockImplementation(function (
		this: ResizeObserver,
	) {
		watched.delete(this);
		disconnect.call(this);
	});
	return () => [...watched.values()].filter(({ size }) => size > 0).length;
}

/** The window and document listeners still on once `run` has unmounted. */
async function leftBehind(run: () => Promise<void>): Promise<string[]> {
	const on = new Map<EventListenerOrEventListenerObject, string>();
	for (const [label, target] of [
		["window", window],
		["document", document],
	] as const) {
		const add = target.addEventListener.bind(target);
		const remove = target.removeEventListener.bind(target);
		vi.spyOn(target, "addEventListener").mockImplementation(
			(type: string, listener, options) => {
				if (listener !== null) on.set(listener, `${label} ${type}`);
				add(type, listener, options);
			},
		);
		vi.spyOn(target, "removeEventListener").mockImplementation(
			(type: string, listener, options) => {
				if (listener !== null) on.delete(listener);
				remove(type, listener, options);
			},
		);
	}
	await run();
	dispose?.();
	dispose = undefined;
	const left = [...on.values()];
	vi.restoreAllMocks();
	return left;
}

const area = () =>
	ScrollArea({
		type: "always",
		class: "h-48 w-48",
		children: html`<div class="h-[2000px]">tall</div>`,
	});

const strip = (given: (api: CarouselApi) => void) => () =>
	Carousel({
		setApi: given,
		children: () =>
			html`${CarouselContent({
				children: [1, 2, 3, 4, 5].map((index) =>
					CarouselItem({
						children: html`<div class="h-20">${index}</div>`,
					}),
				),
			})}${CarouselNext({})}`,
	});

describe("hydrated, with ids that differ", () => {
	it("ScrollArea measures on mount, follows a scroll and lets go", async () => {
		const left = await leftBehind(async () => {
			hydrated(area);
			await wait(50);
			const viewport = find("[data-slot=scroll-area-viewport]");
			const thumb = find("[data-slot=scroll-area-thumb]");
			const track = find("[data-slot=scroll-area-scrollbar]").clientHeight - 2;
			expect(Number.parseFloat(thumb.style.height)).toBeCloseTo(
				Math.max(18, (track * 192) / 2000),
				0,
			);
			const before = thumb.style.transform;
			viewport.scrollTop = 800;
			await wait(50);
			expect(thumb.style.transform).not.toBe(before);
		});
		expect(left).toEqual([]);
	});

	it("Resizable knows its panes' pixels and lets go", async () => {
		let pane: ResizablePanelHandle | undefined;
		const left = await leftBehind(async () => {
			hydrated(() =>
				ResizablePanelGroup({
					class: "h-40",
					children: () =>
						html`${ResizablePanel({
							defaultSize: 40,
							panelRef: (handle) => {
								pane = handle;
							},
							children: "A",
						})}${ResizableHandle({})}${ResizablePanel({ children: "B" })}`,
				}),
			);
			expect(pane?.getSize().inPixels).toBeCloseTo(0.4 * 299, 0);
			const handle = find("[data-slot=resizable-handle]");
			handle.focus();
			await userEvent.keyboard("{ArrowRight}");
			expect(handle.getAttribute("aria-valuenow")).toBe("45");
		});
		expect(left).toEqual([]);
	});

	it("Carousel measures on mount, moves and lets go", async () => {
		let api: CarouselApi | undefined;
		const view = strip((given) => {
			api = given;
		});
		const left = await leftBehind(async () => {
			hydrated(view);
			expect(api?.snapCount()).toBe(5);
			expect(api?.canScrollPrev()).toBe(false);
			expect(api?.canScrollNext()).toBe(true);
			api?.scrollNext();
			await wait(700);
			expect(api?.selectedScrollSnap()).toBe(1);
		});
		expect(left).toEqual([]);
	});

	it("Canvas fits its cards once hydrated, pans and lets go", async () => {
		const observing = watchResizeObservers();
		const left = await leftBehind(async () => {
			hydrated(() =>
				Canvas({
					nodes: [
						{ id: "a", label: "A", position: { x: 0, y: 0 } },
						{ id: "b", label: "B", position: { x: 900, y: 0 } },
					],
				}),
			);
			await wait(50);
			const view = find("[data-slot=canvas-viewport]");
			expect(view.style.transform).toMatch(/scale\(0\.\d+\)/);
			const before = view.style.transform;
			find("[data-slot=canvas-node]").focus();
			await userEvent.keyboard("{ArrowRight}");
			expect(view.style.transform).not.toBe(before);
			expect(observing()).toBeGreaterThan(0);
		});
		expect(observing()).toBe(0);
		expect(left).toEqual([]);
	});
});

describe("Slider moved before hydration", () => {
	function moved(props: SliderProps): HTMLInputElement {
		const view = () => Slider({ label: "Volume", ...props });
		resetIds();
		host.innerHTML = renderToString(view());
		const input = find<HTMLInputElement>("input");
		input.value = "80";
		dispose = hydrate(host, view);
		return input;
	}
	const range = () => find("[data-slot=slider-range] rect");

	it("keeps the value, takes it over and reports it", () => {
		const onValueChange = vi.fn();
		const onValueCommit = vi.fn();
		const input = moved({ defaultValue: 20, onValueChange, onValueCommit });
		expect(input.value).toBe("80");
		expect(range().getAttribute("transform")).toBe("translate(-20 0)");
		expect(onValueChange).toHaveBeenCalledExactlyOnceWith(
			80,
			expect.any(Event),
		);
		expect(onValueCommit).toHaveBeenCalledOnce();
	});

	it("leaves a controlled slider on its value when the caller keeps it", () => {
		const onValueChange = vi.fn();
		const input = moved({ value: () => 20, onValueChange });
		expect(input.value).toBe("20");
		expect(onValueChange).toHaveBeenCalledOnce();
	});

	it("reports nothing for an untouched one, snapped to its step or not", () => {
		const onValueChange = vi.fn();
		hydrated(() => Slider({ defaultValue: 23, step: 10, onValueChange }));
		expect(find<HTMLInputElement>("input").value).toBe("20");
		expect(onValueChange).not.toHaveBeenCalled();
	});
});

describe("a finger on what scrolls", () => {
	it("scrolls a ScrollArea's content by touch", async () => {
		dispose = render(area(), host);
		await wait(50);
		const viewport = find("[data-slot=scroll-area-viewport]");
		expect(getComputedStyle(viewport).touchAction).toBe("auto");
		await swipe(viewport, 0, -120);
		await wait(1200);
		// The finger's travel less the touch slop, and whatever the fling adds.
		expect(viewport.scrollTop).toBeGreaterThan(80);
	});

	it("swipes a Carousel to another slide, which it snaps on", async () => {
		let api: CarouselApi | undefined;
		dispose = render(
			strip((given) => {
				api = given;
			})(),
			host,
		);
		const track = find("[data-slot=carousel-content] > div");
		expect(getComputedStyle(track).touchAction).toBe("auto");
		await swipe(track, -200, 0);
		await wait(1200);
		expect(api?.selectedScrollSnap()).toBeGreaterThan(0);
		const step = find("[data-slot=carousel-item]").offsetWidth;
		expect(track.scrollLeft % step).toBeLessThan(2);
	});
});

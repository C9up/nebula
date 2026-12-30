/**
 * What the dragged and scrolled components leave behind when they unmount: no
 * listener on the window or the document, and no timer.
 */

import { html, render } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScrollArea } from "../../src/atoms/ScrollArea.js";
import { Slider } from "../../src/atoms/Slider.js";
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from "../../src/molecules/Resizable.js";
import { Canvas } from "../../src/organisms/Canvas.js";
import {
	Carousel,
	type CarouselApi,
	CarouselContent,
	CarouselItem,
} from "../../src/organisms/Carousel.js";

const listening = new Set<string>();
let serial = 0;
const names = new WeakMap<object, number>();
const key = (on: string, type: string, listener: object): string => {
	const known = names.get(listener) ?? ++serial;
	names.set(listener, known);
	return `${on} ${type} ${known}`;
};

function watch(label: string, target: EventTarget): void {
	const add = target.addEventListener.bind(target);
	const remove = target.removeEventListener.bind(target);
	vi.spyOn(target, "addEventListener").mockImplementation(
		(type, listener, options) => {
			if (listener !== null) listening.add(key(label, type, listener));
			add(type, listener, options);
		},
	);
	vi.spyOn(target, "removeEventListener").mockImplementation(
		(type, listener, options) => {
			if (listener !== null) listening.delete(key(label, type, listener));
			remove(type, listener, options);
		},
	);
}

beforeEach(() => {
	vi.useFakeTimers();
	listening.clear();
	Object.defineProperty(HTMLElement.prototype, "scrollBy", {
		configurable: true,
		value() {},
	});
	Object.defineProperty(HTMLElement.prototype, "scrollTo", {
		configurable: true,
		value() {},
	});
	watch("window", window);
	watch("document", document);
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
	Reflect.deleteProperty(HTMLElement.prototype, "scrollBy");
	Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
	Reflect.deleteProperty(window, "matchMedia");
	document.body.innerHTML = "";
});

function mounted(view: Parameters<typeof render>[0]): () => void {
	const host = document.createElement("div");
	document.body.appendChild(host);
	return render(view, host);
}

describe("unmounting leaves nothing behind", () => {
	it("stops a Carousel's autoplay in the middle of a rotation", () => {
		const media = new EventTarget();
		watch("media", media);
		Object.defineProperty(window, "matchMedia", {
			configurable: true,
			value: () => Object.assign(media, { matches: false }),
		});
		let api: CarouselApi | undefined;
		const moved = vi.fn();
		const dispose = mounted(
			Carousel({
				autoplay: 1000,
				setApi: (given) => {
					api = given;
				},
				children: () =>
					html`${CarouselContent({
						children: [1, 2, 3].map((index) =>
							CarouselItem({ children: String(index) }),
						),
					})}`,
			}),
		);
		api?.onSelect(moved);
		const track = document.querySelector("[data-slot=carousel-content] > div");
		vi.advanceTimersByTime(1500);
		// A scroll under way has its settle timer waiting too.
		track?.dispatchEvent(new Event("scroll"));
		expect(vi.getTimerCount()).toBeGreaterThan(0);
		expect(listening.size).toBeGreaterThan(0);
		const before = moved.mock.calls.length;
		dispose();
		expect(vi.getTimerCount()).toBe(0);
		expect([...listening]).toEqual([]);
		api?.play();
		vi.advanceTimersByTime(5000);
		expect(vi.getTimerCount()).toBe(0);
		expect(moved.mock.calls.length).toBe(before);
	});

	it("drops a ScrollArea's pending hides", () => {
		const dispose = mounted(
			ScrollArea({ type: "hover", children: html`<p>text</p>` }),
		);
		const root = document.querySelector("[data-slot=scroll-area]");
		const viewport = document.querySelector("[data-slot=scroll-area-viewport]");
		root?.dispatchEvent(new PointerEvent("pointerleave"));
		viewport?.dispatchEvent(new Event("scroll"));
		expect(vi.getTimerCount()).toBe(2);
		dispose();
		expect(vi.getTimerCount()).toBe(0);
		expect([...listening]).toEqual([]);
	});

	it("leaves nothing from a Slider, a Resizable or a Canvas", () => {
		const disposers = [
			mounted(Slider({ label: "Volume" })),
			mounted(
				ResizablePanelGroup({
					children: () =>
						html`${ResizablePanel({ children: "A" })}${ResizableHandle({})}${ResizablePanel({ children: "B" })}`,
				}),
			),
			mounted(
				Canvas({
					nodes: [{ id: "a", label: "A", position: { x: 0, y: 0 } }],
				}),
			),
		];
		for (const dispose of disposers) dispose();
		expect(vi.getTimerCount()).toBe(0);
		expect([...listening]).toEqual([]);
	});
});

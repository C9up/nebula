/**
 * The virtual list primitives and the components over them end what they
 * start: once unmounted, no listener stays on the window or the document and
 * no timer or frame is left.
 */

import { component, effect, html, onMount, render, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LogView } from "../../src/organisms/LogView.js";
import {
	MessageScroller,
	MessageScrollerContent,
	MessageScrollerItems,
	MessageScrollerProvider,
	MessageScrollerViewport,
} from "../../src/organisms/MessageScroller.js";
import { Tree } from "../../src/organisms/Tree.js";
import {
	virtualActive,
	virtualList,
} from "../../src/primitives/virtualList.js";

let listening: { target: EventTarget; type: string; listener: unknown }[] = [];
let host: HTMLElement;

beforeEach(() => {
	vi.useFakeTimers();
	host = document.createElement("div");
	document.body.appendChild(host);
	listening = [];
	const targets: EventTarget[] = [window, document];
	for (const target of targets) {
		const add = target.addEventListener.bind(target);
		const remove = target.removeEventListener.bind(target);
		vi.spyOn(target, "addEventListener").mockImplementation(
			(type, listener, options) => {
				listening.push({ target, type, listener });
				add(type, listener, options);
			},
		);
		vi.spyOn(target, "removeEventListener").mockImplementation(
			(type, listener, options) => {
				listening = listening.filter(
					(entry) =>
						entry.target !== target ||
						entry.type !== type ||
						entry.listener !== listener,
				);
				remove(type, listener, options);
			},
		);
	}
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
	host.remove();
});

const types = () => listening.map((entry) => entry.type);

function press(element: Element, key: string): void {
	element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
}

describe("virtual list primitives", () => {
	it("end their listeners with the component that uses them", async () => {
		const Probe = component(() => {
			let box: HTMLElement | null = null;
			const list = virtualList({
				container: () => box,
				count: 100,
				size: 20,
			});
			const keys = virtualActive({
				list,
				container: () => box,
				count: 100,
				id: (index) => `probe-${index}`,
			});
			onMount(() => {
				box = host.querySelector("div");
				list.attach();
				keys.setActive(50);
			});
			// No `destroy()`: what aurora ends is what is asserted. A list that
			// scrolls the window is checked in Chromium: jsdom's `window` is no
			// instance of its `Window`.
			return html`<div></div>`;
		});
		const dispose = render(Probe(), host);
		await vi.advanceTimersByTimeAsync(0);
		expect(types()).toContain("keydown");
		dispose();
		expect(types()).toEqual([]);
		expect(vi.getTimerCount()).toBe(0);
	});
});

describe("unmounting", () => {
	it("LogView: hash listener, frames and the announcement's delay", async () => {
		const lines = signal(["one"]);
		const dispose = render(LogView({ lines: () => lines() }), host);
		expect(types()).toContain("hashchange");
		lines([...lines(), "two"]);
		await vi.advanceTimersByTimeAsync(20);
		expect(vi.getTimerCount()).toBeGreaterThan(0);
		dispose();
		expect(types()).toEqual([]);
		expect(vi.getTimerCount()).toBe(0);
		await vi.advanceTimersByTimeAsync(2000);
	});

	it("LogView still announces once a second", async () => {
		const lines = signal(["one"]);
		const dispose = render(LogView({ lines: () => lines() }), host);
		const said = () => host.querySelector("[role=log]")?.textContent;
		lines([...lines(), "two"]);
		await vi.advanceTimersByTimeAsync(600);
		lines([...lines(), "three"]);
		await vi.advanceTimersByTimeAsync(500);
		expect(said()).toBe("2 new lines");
		lines([...lines(), "four"]);
		await vi.advanceTimersByTimeAsync(1100);
		expect(said()).toBe("four");
		dispose();
	});

	it("Tree: the typeahead's delay", () => {
		const dispose = render(
			Tree({ items: ["alpha", "beta"], itemId: (name) => name }),
			host,
		);
		const tree = host.querySelector("[role=tree]");
		if (tree === null) throw new Error("no tree");
		press(tree, "b");
		expect(vi.getTimerCount()).toBeGreaterThan(0);
		dispose();
		expect(types()).toEqual([]);
		// The frame of the scroll to the row is cancelled with the list.
		expect(vi.getTimerCount()).toBe(0);
	});

	it("MessageScroller: the autoscroll delay and the frames", async () => {
		const dispose = render(
			html`${MessageScrollerProvider({
				autoScroll: true,
				children: () =>
					MessageScroller({
						children: () =>
							MessageScrollerViewport({
								children: MessageScrollerContent({
									children: () =>
										MessageScrollerItems<string>({
											items: ["a", "b"],
											messageId: (text) => text,
											render: (text) => () => text(),
										}),
								}),
							}),
					}),
			})}`,
			host,
		);
		await Promise.resolve();
		dispose();
		await Promise.resolve();
		expect(types()).toEqual([]);
		expect(vi.getTimerCount()).toBe(0);
	});
});

describe("virtualList attached from inside an effect", () => {
	it("keeps its scroll listener when that effect runs again", () => {
		const box = document.createElement("div");
		host.appendChild(box);
		const removed: string[] = [];
		const remove = box.removeEventListener.bind(box);
		vi.spyOn(box, "removeEventListener").mockImplementation(
			(type, listener, options) => {
				removed.push(type);
				remove(type, listener, options);
			},
		);
		const list = virtualList({ container: () => box, count: 100, size: 20 });
		const open = signal(true);
		const stop = effect(() => {
			if (open()) list.attach();
		});
		open(false);
		open(true);
		expect(removed).toEqual([]);
		stop();
		expect(removed).toEqual([]);
		list.destroy();
		expect(removed).toContain("scroll");
	});
});

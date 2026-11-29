/**
 * MessageScroller's parts, with the behaviour of `@shadcn/react`'s primitive:
 * the first measure hides the viewport until it sits at the end, the edges
 * say which way there is more to read, the end button is active only then,
 * and a wheel hands the viewport to the reader.
 *
 * jsdom has no layout, so the viewport and the items get a geometry: a 100 px
 * viewport over five 100 px items.
 */

import { html, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	MessageScroller,
	MessageScrollerButton,
	MessageScrollerContent,
	MessageScrollerItem,
	MessageScrollerProvider,
	MessageScrollerViewport,
	useMessageScroller,
} from "../../src/organisms/MessageScroller.js";
import { mount } from "./helpers.js";

const VIEWPORT = 100;
const ITEM = 100;
let top = 0;
const scrolls: ScrollToOptions[] = [];

function isViewport(element: Element): boolean {
	return element.getAttribute("data-slot") === "message-scroller-viewport";
}

const saved = {
	scrollTop: Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop"),
	clientHeight: Object.getOwnPropertyDescriptor(
		Element.prototype,
		"clientHeight",
	),
	scrollHeight: Object.getOwnPropertyDescriptor(
		Element.prototype,
		"scrollHeight",
	),
	scrollTo: Object.getOwnPropertyDescriptor(Element.prototype, "scrollTo"),
	rect: Object.getOwnPropertyDescriptor(
		Element.prototype,
		"getBoundingClientRect",
	),
};

function restore(
	name: string,
	descriptor: PropertyDescriptor | undefined,
): void {
	if (descriptor === undefined) Reflect.deleteProperty(Element.prototype, name);
	else Object.defineProperty(Element.prototype, name, descriptor);
}

beforeEach(() => {
	top = 0;
	scrolls.length = 0;
	Object.defineProperty(Element.prototype, "scrollTop", {
		configurable: true,
		get(this: Element) {
			return isViewport(this) ? top : 0;
		},
		set(this: Element, value: number) {
			if (isViewport(this)) top = value;
		},
	});
	Object.defineProperty(Element.prototype, "clientHeight", {
		configurable: true,
		get(this: Element) {
			return isViewport(this) ? VIEWPORT : 0;
		},
	});
	Object.defineProperty(Element.prototype, "scrollHeight", {
		configurable: true,
		get(this: Element) {
			return isViewport(this) ? 5 * ITEM : 0;
		},
	});
	Object.defineProperty(Element.prototype, "scrollTo", {
		configurable: true,
		value(this: Element, options: ScrollToOptions) {
			scrolls.push(options);
			if (!isViewport(this)) return;
			top = options.top ?? top;
			this.dispatchEvent(new Event("scroll"));
		},
	});
	Object.defineProperty(Element.prototype, "getBoundingClientRect", {
		configurable: true,
		value(this: Element) {
			if (isViewport(this)) return DOMRect.fromRect({ y: 0, height: VIEWPORT });
			const items = [
				...document.querySelectorAll("[data-slot=message-scroller-item]"),
			];
			const index = items.indexOf(this);
			if (index === -1) return DOMRect.fromRect({});
			return DOMRect.fromRect({ y: index * ITEM - top, height: ITEM });
		},
	});
});

afterEach(() => {
	restore("scrollTop", saved.scrollTop);
	restore("clientHeight", saved.clientHeight);
	restore("scrollHeight", saved.scrollHeight);
	restore("scrollTo", saved.scrollTo);
	restore("getBoundingClientRect", saved.rect);
	document.body.innerHTML = "";
	vi.useRealTimers();
});

const turns = (): ReturnType<typeof MessageScrollerItem>[] =>
	[1, 2, 3, 4, 5].map((index) =>
		MessageScrollerItem({ messageId: `m${index}`, children: `Turn ${index}` }),
	);

const one = (selector: string): HTMLElement | null =>
	document.querySelector<HTMLElement>(selector);
const button = (): HTMLButtonElement | null =>
	document.querySelector<HTMLButtonElement>(
		"[data-slot=message-scroller-button]",
	);

function scrollTo(position: number): void {
	const viewport = one("[data-slot=message-scroller-viewport]");
	viewport?.dispatchEvent(new WheelEvent("wheel"));
	top = position;
	viewport?.dispatchEvent(new Event("scroll"));
}

describe("nebula > MessageScroller parts", () => {
	it("opens at the end, then shows the viewport", () => {
		mount(MessageScroller({ children: turns() }));
		expect(top).toBe(4 * ITEM);
		expect(
			one("[data-slot=message-scroller]")?.hasAttribute("data-pending-scroll"),
		).toBe(false);
		expect(
			one("[data-slot=message-scroller-viewport]")?.getAttribute(
				"data-scrollable",
			),
		).toBe("start");
	});

	it("keeps the end button inert until there is more below", () => {
		mount(MessageScroller({ children: turns() }));
		expect(button()?.getAttribute("data-active")).toBe("false");
		expect(button()?.hasAttribute("inert")).toBe(true);
		expect(button()?.getAttribute("tabindex")).toBe("-1");

		scrollTo(ITEM);
		expect(button()?.getAttribute("data-active")).toBe("true");
		expect(button()?.hasAttribute("inert")).toBe(false);
		expect(
			one("[data-slot=message-scroller-viewport]")?.getAttribute(
				"data-scrollable",
			),
		).toBe("start end");
	});

	it("scrolls smoothly to the end from the button", () => {
		mount(MessageScroller({ children: turns() }));
		scrollTo(ITEM);
		scrolls.length = 0;
		button()?.click();
		expect(scrolls).toEqual([{ top: 4 * ITEM, behavior: "smooth" }]);
	});

	it("composes as shadcn's parts under a provider, with the commands", () => {
		let commands: ReturnType<typeof useMessageScroller> | undefined;
		const Probe = (): ReturnType<typeof html> => {
			commands = useMessageScroller();
			return html``;
		};
		mount(
			MessageScrollerProvider({
				children: () =>
					html`${Probe()}${MessageScroller({
						children: html`${MessageScrollerViewport({
							label: "Chat",
							children: MessageScrollerContent({ children: turns() }),
						})}${MessageScrollerButton({ direction: "start" })}`,
					})}`,
			}),
		);
		expect(
			one("[data-slot=message-scroller-viewport]")?.getAttribute("role"),
		).toBe("region");
		expect(
			one("[data-slot=message-scroller-content]")?.getAttribute("role"),
		).toBe("log");
		expect(button()?.getAttribute("data-direction")).toBe("start");
		// At the end there is more above: the start button is active.
		expect(button()?.getAttribute("data-active")).toBe("true");
		scrolls.length = 0;
		expect(commands?.scrollToMessage("m2")).toBe(true);
		expect(scrolls.at(-1)?.top).toBe(ITEM);
	});

	it("drops the spacer in a viewport that grows with its content", async () => {
		// No height of its own: the viewport is as tall as what it holds.
		Object.defineProperty(Element.prototype, "clientHeight", {
			configurable: true,
			get(this: Element) {
				if (!isViewport(this)) return 0;
				const items = document.querySelectorAll(
					"[data-slot=message-scroller-item]",
				).length;
				const spacer = document.querySelector<HTMLElement>(
					"[data-message-scroller-spacer]",
				);
				return items * ITEM + Number.parseFloat(spacer?.style.height || "0");
			},
		});
		Object.defineProperty(Element.prototype, "scrollHeight", {
			configurable: true,
			get(this: Element) {
				return isViewport(this) ? this.clientHeight : 0;
			},
		});
		const resized: (() => void)[] = [];
		vi.stubGlobal(
			"ResizeObserver",
			class {
				readonly #callback: () => void;
				constructor(callback: () => void) {
					this.#callback = callback;
					resized.push(() => this.#callback());
				}
				observe(): void {}
				disconnect(): void {}
			},
		);
		const items = signal([1, 2]);
		mount(
			MessageScrollerProvider({
				children: () =>
					html`${MessageScroller({
						children: MessageScrollerViewport({
							children: MessageScrollerContent({
								children: () =>
									items().map((index) =>
										MessageScrollerItem({
											messageId: `m${index}`,
											scrollAnchor: index === 3,
											children: `Turn ${index}`,
										}),
									),
							}),
						}),
					})}`,
			}),
		);
		items([1, 2, 3]);
		await new Promise((resolve) => setTimeout(resolve, 0));
		const spacer = (): number =>
			Number.parseFloat(
				document.querySelector<HTMLElement>("[data-message-scroller-spacer]")
					?.style.height || "0",
			);
		for (let round = 0; round < 5; round += 1) {
			for (const run of resized) run();
			await new Promise((resolve) => setTimeout(resolve, 40));
		}
		expect(spacer()).toBe(0);
		vi.unstubAllGlobals();
	});

	it("needs a provider for its parts", () => {
		expect(() => mount(MessageScrollerViewport({}))).toThrow(
			/MessageScrollerProvider/u,
		);
	});
});

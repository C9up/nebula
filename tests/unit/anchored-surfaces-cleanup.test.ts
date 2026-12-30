/**
 * Unmounting an anchored surface, after it was used and closed or while its
 * delay is running, leaves no listener on `window` or `document` and no timer.
 */

import { component, html, render } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuTrigger,
} from "../../src/organisms/ContextMenu.js";
import {
	HoverCard,
	HoverCardContent,
	HoverCardTrigger,
} from "../../src/organisms/HoverCard.js";
import {
	Menubar,
	MenubarContent,
	MenubarItem,
	MenubarMenu,
	MenubarTrigger,
} from "../../src/organisms/Menubar.js";
import {
	NavigationMenu,
	NavigationMenuContent,
	NavigationMenuItem,
	NavigationMenuList,
	NavigationMenuTrigger,
} from "../../src/organisms/NavigationMenu.js";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "../../src/organisms/Tooltip.js";

type Live = Set<string>;

const live: Live = new Set();
const ids = new Map<unknown, number>();
const idOf = (listener: unknown): number => {
	const known = ids.get(listener);
	if (known !== undefined) return known;
	ids.set(listener, ids.size);
	return ids.size - 1;
};

/** Keep count of what listens on `target`. */
function watch(target: Window | Document, name: string): void {
	const add = target.addEventListener.bind(target);
	const remove = target.removeEventListener.bind(target);
	const key = (type: string, listener: unknown, options: unknown): string => {
		const capture =
			options === true ||
			(typeof options === "object" &&
				options !== null &&
				"capture" in options &&
				options.capture === true);
		return `${name} ${type} ${idOf(listener)} ${capture}`;
	};
	vi.spyOn(target, "addEventListener").mockImplementation(
		(type: string, listener: EventListenerOrEventListenerObject, options) => {
			live.add(key(type, listener, options));
			add(type, listener, options);
		},
	);
	vi.spyOn(target, "removeEventListener").mockImplementation(
		(type: string, listener: EventListenerOrEventListenerObject, options) => {
			live.delete(key(type, listener, options));
			remove(type, listener, options);
		},
	);
}

beforeEach(() => {
	vi.useFakeTimers();
	live.clear();
	watch(window, "window");
	watch(document, "document");
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
	document.body.innerHTML = "";
});

function show(view: () => unknown): () => void {
	const host = document.createElement("div");
	document.body.appendChild(host);
	const Page = component(() => html`<div>${view()}</div>`);
	return render(Page(), host);
}

function fire(slot: string, type: string): void {
	const element = document.querySelector(`[data-slot=${slot}]`);
	if (element === null) throw new Error(`no ${slot}`);
	const event = new MouseEvent(type, { bubbles: true, cancelable: true });
	Object.defineProperty(event, "pointerType", { value: "touch" });
	element.dispatchEvent(event);
}

const pressEscape = (): void => {
	document.dispatchEvent(
		new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
	);
};

/** Unmount, and expect nothing to be left running or listening. */
function leaves(dispose: () => void): void {
	dispose();
	expect(vi.getTimerCount()).toBe(0);
	expect([...live]).toEqual([]);
}

describe("an unmounted anchored surface", () => {
	const tooltip = () =>
		Tooltip({
			delayDuration: 500,
			children: () =>
				html`${TooltipTrigger({ children: "?" })}${TooltipContent({ children: "Help" })}`,
		});

	it("Tooltip waiting to open, with the pointer still down", () => {
		const dispose = show(tooltip);
		fire("tooltip-trigger", "pointerdown");
		fire("tooltip-trigger", "pointerenter");
		expect(vi.getTimerCount()).toBeGreaterThan(0);
		leaves(dispose);
	});

	it("Tooltip opened after its delay, then closed", () => {
		const dispose = show(tooltip);
		fire("tooltip-trigger", "pointerenter");
		vi.advanceTimersByTime(499);
		expect(document.querySelector("[data-slot=tooltip-content]")).toBeNull();
		vi.advanceTimersByTime(1);
		expect(
			document.querySelector("[data-slot=tooltip-content]"),
		).not.toBeNull();
		pressEscape();
		vi.runAllTimers();
		leaves(dispose);
	});

	const card = () =>
		HoverCard({
			children: () =>
				html`${HoverCardTrigger({ children: "@" })}${HoverCardContent({ children: "Card" })}`,
		});

	it("HoverCard keeps its delays, and drops the one running", () => {
		const dispose = show(card);
		fire("hover-card-trigger", "pointerenter");
		vi.advanceTimersByTime(699);
		expect(document.querySelector("[data-slot=hover-card-content]")).toBeNull();
		vi.advanceTimersByTime(1);
		const content = () =>
			document.querySelector<HTMLElement>("[data-slot=hover-card-content]");
		expect(content()?.dataset.state).toBe("open");
		fire("hover-card-trigger", "pointerleave");
		vi.advanceTimersByTime(299);
		expect(content()?.dataset.state).toBe("open");
		vi.advanceTimersByTime(1);
		vi.runAllTimers();
		expect(content()).toBeNull();
		fire("hover-card-trigger", "pointerenter");
		leaves(dispose);
	});

	it("ContextMenu in the middle of a long press, and after a menu", () => {
		const dispose = show(() =>
			ContextMenu({
				children: () =>
					html`${ContextMenuTrigger({ children: "Here" })}${ContextMenuContent({
						children: () => ContextMenuItem({ children: "Cut" }),
					})}`,
			}),
		);
		fire("context-menu-trigger", "pointerdown");
		vi.advanceTimersByTime(500);
		expect(
			document.querySelector("[data-slot=context-menu-content]"),
		).not.toBeNull();
		pressEscape();
		vi.runAllTimers();
		fire("context-menu-trigger", "pointerdown");
		expect(vi.getTimerCount()).toBeGreaterThan(0);
		leaves(dispose);
	});

	it("Menubar", () => {
		const dispose = show(() =>
			Menubar({
				children: () =>
					MenubarMenu({
						children: () =>
							html`${MenubarTrigger({ children: "File" })}${MenubarContent({
								children: () => MenubarItem({ children: "New" }),
							})}`,
					}),
			}),
		);
		fire("menubar-trigger", "click");
		pressEscape();
		vi.runAllTimers();
		leaves(dispose);
	});

	const navigation = () =>
		NavigationMenu({
			children: () =>
				NavigationMenuList({
					children: () =>
						NavigationMenuItem({
							children: () =>
								html`${NavigationMenuTrigger({ children: "Products" })}${NavigationMenuContent({ children: () => "Panel" })}`,
						}),
				}),
		});

	it("NavigationMenu opened, then closed", () => {
		const dispose = show(navigation);
		const expanded = () =>
			document
				.querySelector("[data-slot=navigation-menu-trigger]")
				?.getAttribute("aria-expanded");
		fire("navigation-menu-trigger", "click");
		expect(expanded()).toBe("true");
		pressEscape();
		vi.runAllTimers();
		expect(expanded()).toBe("false");
		leaves(dispose);
	});

	it("NavigationMenu waiting to open", () => {
		const dispose = show(navigation);
		fire("navigation-menu-trigger", "pointerenter");
		expect(vi.getTimerCount()).toBeGreaterThan(0);
		leaves(dispose);
	});
});

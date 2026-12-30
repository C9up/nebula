/**
 * Unmounting a component leaves nothing of its primitives behind: no listener
 * on the window or the document, no timer.
 */

import { component, html, onMount, ref } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Tabs, TabsList, TabsTrigger } from "../../src/molecules/Tabs.js";
import {
	Dialog,
	DialogContent,
	DialogTrigger,
} from "../../src/organisms/Dialog.js";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "../../src/organisms/DropdownMenu.js";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "../../src/organisms/Popover.js";
import { presence } from "../../src/primitives/presence.js";
import { computedStyle, disposeAll, mount } from "./helpers.js";

/** The listeners on the window and the document, added and not yet removed. */
const listening = new Set<string>();
const ids = new Map<unknown, number>();

function key(
	target: string,
	type: string,
	listener: unknown,
	options: unknown,
): string {
	let id = ids.get(listener);
	if (id === undefined) {
		id = ids.size;
		ids.set(listener, id);
	}
	const capture =
		typeof options === "boolean"
			? options
			: typeof options === "object" &&
				options !== null &&
				Reflect.get(options, "capture") === true;
	return `${target} ${type} ${id} ${capture}`;
}

function watch(target: Window | Document, name: string): void {
	const add = target.addEventListener.bind(target);
	const remove = target.removeEventListener.bind(target);
	vi.spyOn(target, "addEventListener").mockImplementation(
		(type, listener, options) => {
			listening.add(key(name, type, listener, options));
			add(type, listener, options);
		},
	);
	vi.spyOn(target, "removeEventListener").mockImplementation(
		(type, listener, options) => {
			listening.delete(key(name, type, listener, options));
			remove(type, listener, options);
		},
	);
}

beforeEach(() => {
	// Timers only: a frame the components ask for is not one of the
	// primitives.
	vi.useFakeTimers({
		toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
	});
	listening.clear();
	watch(window, "window");
	watch(document, "document");
});

afterEach(() => {
	disposeAll();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.useRealTimers();
	document.body.innerHTML = "";
});

function slot(name: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(`[data-slot='${name}']`);
	if (found === null) throw new Error(`no ${name}`);
	return found;
}

describe("nebula > primitives leave nothing behind at unmount", () => {
	it("floating surface and dismissable layer, under an open Popover", () => {
		const view = mount(
			Popover({
				defaultOpen: true,
				children: () =>
					html`${PopoverTrigger({ children: "Open" })}${PopoverContent({
						children: "Body",
					})}`,
			}),
		);
		expect(slot("popover-content")).toBeTruthy();
		expect(listening.size).toBeGreaterThan(0);

		view.dispose();

		expect([...listening]).toEqual([]);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("modal surface and focus trap, under an open Dialog", () => {
		const view = mount(
			Dialog({
				defaultOpen: true,
				children: () =>
					html`${DialogTrigger({ children: "Open" })}${DialogContent({
						children: () => "Body",
					})}`,
			}),
		);
		expect(listening.size).toBeGreaterThan(0);

		view.dispose();

		expect([...listening]).toEqual([]);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("menu, roving focus and typeahead, under an open DropdownMenu", () => {
		const view = mount(
			DropdownMenu({
				children: () =>
					html`${DropdownMenuTrigger({ children: "Account" })}${DropdownMenuContent(
						{ children: () => DropdownMenuItem({ children: "Export" }) },
					)}`,
			}),
		);
		slot("dropdown-menu-trigger").click();
		const panel = slot("dropdown-menu-content");
		panel.focus();
		panel.dispatchEvent(
			new KeyboardEvent("keydown", { key: "e", bubbles: true }),
		);
		// The typeahead's reset.
		expect(vi.getTimerCount()).toBeGreaterThan(0);

		view.dispose();

		expect([...listening]).toEqual([]);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("roving focus, under Tabs", () => {
		const view = mount(
			Tabs({
				children: () =>
					TabsList({
						children: () => TabsTrigger({ value: "a", children: "A" }),
					}),
			}),
		);
		expect(listening.size).toBeGreaterThan(0);

		view.dispose();

		expect([...listening]).toEqual([]);
	});

	it("presence drops its deadline and listeners without being disposed", () => {
		vi.stubGlobal("getComputedStyle", () =>
			computedStyle({
				animationName: "exit",
				animationDuration: "1s",
			}),
		);
		let node: HTMLElement | null = null;
		const removed: string[] = [];
		const Surface = component(() => {
			const motion = presence(true);
			const box = ref<HTMLElement>();
			onMount(() => {
				node = box();
				if (node === null) return;
				const remove = node.removeEventListener.bind(node);
				node.removeEventListener = (
					type: string,
					listener: EventListenerOrEventListenerObject,
				) => {
					removed.push(type);
					remove(type, listener);
				};
				motion.attach(node);
				motion.close();
			});
			return html`<div ref=${box}></div>`;
		});
		const view = mount(Surface({}));
		expect(node).not.toBeNull();
		expect(vi.getTimerCount()).toBe(1);

		view.dispose();

		expect(vi.getTimerCount()).toBe(0);
		expect(removed.sort()).toEqual([
			"animationcancel",
			"animationend",
			"transitioncancel",
			"transitionend",
		]);
	});
});

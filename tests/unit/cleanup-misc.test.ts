/**
 * Unmounting leaves no listener on window or document and no timer, and the
 * sidebar's shortcut ignores what an input method composes.
 */

import { html, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	MessageAction,
	MessageActions,
} from "../../src/organisms/MessageActions.js";
import {
	PromptInput,
	PromptInputTextarea,
} from "../../src/organisms/PromptInput.js";
import {
	Reasoning,
	ReasoningContent,
	ReasoningTrigger,
} from "../../src/organisms/Reasoning.js";
import {
	Sidebar,
	SidebarProvider,
	sidebarCollapsed,
} from "../../src/organisms/Sidebar.js";
import { mount } from "./helpers.js";

/** What listens on window and document now: added and not yet removed. */
function watchListeners(): () => string[] {
	const live = new Map<unknown, string>();
	for (const target of [window, document]) {
		const add = target.addEventListener.bind(target);
		const remove = target.removeEventListener.bind(target);
		vi.spyOn(target, "addEventListener").mockImplementation(
			(type: string, listener, options) => {
				live.set(listener, type);
				add(type, listener, options);
			},
		);
		vi.spyOn(target, "removeEventListener").mockImplementation(
			(type: string, listener, options) => {
				live.delete(listener);
				remove(type, listener, options);
			},
		);
	}
	return () => [...live.values()];
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	document.body.innerHTML = "";
});

const press = (target: EventTarget, init: KeyboardEventInit) => {
	const event = new KeyboardEvent("keydown", {
		bubbles: true,
		cancelable: true,
		...init,
	});
	target.dispatchEvent(event);
	return event;
};

function sidebar(cookie: string) {
	return SidebarProvider({
		cookie,
		children: () => html`${Sidebar({ children: () => "Nav" })}<input>`,
	});
}

describe("unmounting", () => {
	it("Sidebar lets go of its shortcut and its media query", () => {
		const media = {
			matches: false,
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
		};
		vi.stubGlobal("matchMedia", () => media);
		const listeners = watchListeners();
		const view = mount(sidebar("cleanup"));
		expect(listeners()).toContain("keydown");
		view.dispose();
		expect(listeners()).toEqual([]);
		expect(media.removeEventListener).toHaveBeenCalledOnce();
	});

	it("PromptInput lets go of the page-wide drop", () => {
		const listeners = watchListeners();
		const view = mount(
			PromptInput({
				globalDrop: true,
				onSubmit: () => {},
				children: () => PromptInputTextarea({}),
			}),
		);
		expect(listeners()).toEqual(expect.arrayContaining(["dragover", "drop"]));
		view.dispose();
		expect(listeners()).toEqual([]);
	});

	it("Reasoning drops the pending automatic close", () => {
		const streaming = signal(true);
		const view = mount(
			Reasoning({
				isStreaming: () => streaming(),
				children: () =>
					html`${ReasoningTrigger()}${ReasoningContent({ children: "Text" })}`,
			}),
		);
		streaming(false);
		expect(vi.getTimerCount()).toBeGreaterThan(0);
		view.dispose();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("MessageActions drops the copy delay", async () => {
		Object.defineProperty(navigator, "clipboard", {
			configurable: true,
			value: { writeText: () => Promise.resolve() },
		});
		const view = mount(
			MessageActions({
				children: MessageAction({ label: "Copy", copy: "x" }),
			}),
		);
		document.querySelector<HTMLButtonElement>("button")?.click();
		await vi.advanceTimersByTimeAsync(0);
		expect(vi.getTimerCount()).toBe(1);
		view.dispose();
		expect(vi.getTimerCount()).toBe(0);
	});
});

describe("Sidebar's mod+b", () => {
	it("toggles, from a field too, but not while composing", () => {
		vi.stubGlobal("matchMedia", () => ({
			matches: false,
			addEventListener: () => {},
			removeEventListener: () => {},
		}));
		const view = mount(sidebar("shortcut"));
		const field = document.querySelector("input");
		if (field === null) throw new Error("no input");
		const composing = press(field, {
			key: "b",
			ctrlKey: true,
			isComposing: true,
		});
		expect(composing.defaultPrevented).toBe(false);
		expect(sidebarCollapsed("shortcut")).toBe(false);
		expect(press(field, { key: "b" }).defaultPrevented).toBe(false);
		expect(sidebarCollapsed("shortcut")).toBe(false);
		expect(press(field, { key: "b", ctrlKey: true }).defaultPrevented).toBe(
			true,
		);
		expect(sidebarCollapsed("shortcut")).toBe(true);
		view.dispose();
		press(document, { key: "b", ctrlKey: true });
		expect(sidebarCollapsed("shortcut")).toBe(true);
	});
});

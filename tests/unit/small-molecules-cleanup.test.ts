/**
 * Unmounting the small molecules leaves no timer running and no listener on the
 * window or the document.
 */

import { html } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Avatar, AvatarFallback, AvatarImage } from "../../src/atoms/Avatar.js";
import { CodeBlockCopyButton } from "../../src/molecules/CodeBlock.js";
import { NumberField } from "../../src/molecules/NumberField.js";
import { PasswordInput } from "../../src/molecules/PasswordInput.js";
import { Tabs, TabsList, TabsTrigger } from "../../src/molecules/Tabs.js";
import { Toolbar, ToolbarButton } from "../../src/molecules/Toolbar.js";
import { disposeAll, mount } from "./helpers.js";

/** Listeners on the window and the document that are still there. */
const listening = new Set<string>();
const names = new Map<unknown, number>();
const nameOf = (listener: unknown): number => {
	let found = names.get(listener);
	if (found === undefined) {
		found = names.size;
		names.set(listener, found);
	}
	return found;
};

beforeEach(() => {
	vi.useFakeTimers();
	listening.clear();
	for (const [label, target] of [
		["window", window],
		["document", document],
	] as const) {
		const add = target.addEventListener.bind(target);
		const remove = target.removeEventListener.bind(target);
		vi.spyOn(target, "addEventListener").mockImplementation(
			(type, listener, options) => {
				listening.add(`${label} ${type} ${nameOf(listener)}`);
				add(type, listener, options);
			},
		);
		vi.spyOn(target, "removeEventListener").mockImplementation(
			(type, listener, options) => {
				listening.delete(`${label} ${type} ${nameOf(listener)}`);
				remove(type, listener, options);
			},
		);
	}
});

afterEach(() => {
	disposeAll();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

const click = (selector: string): void => {
	document.querySelector<HTMLElement>(selector)?.click();
};

describe("unmounting the small molecules", () => {
	it("ends the copy delay, and one copy restarts it", async () => {
		vi.stubGlobal("navigator", {
			clipboard: { writeText: () => Promise.resolve() },
		});
		const view = mount(html`${CodeBlockCopyButton({ value: "x" })}`);
		const copied = () =>
			view.host.querySelector("button")?.hasAttribute("data-copied");
		click("button");
		await vi.advanceTimersByTimeAsync(1500);
		click("button");
		await vi.advanceTimersByTimeAsync(1500);
		expect(copied()).toBe(true);
		await vi.advanceTimersByTimeAsync(500);
		expect(copied()).toBe(false);
		click("button");
		await vi.advanceTimersByTimeAsync(0);
		view.dispose();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("ends a held button's repeat", () => {
		const view = mount(html`${NumberField({ defaultValue: 0 })}`);
		view.host
			.querySelector("[data-slot=number-field-increment]")
			?.dispatchEvent(
				new MouseEvent("pointerdown", { button: 0, bubbles: true }),
			);
		vi.advanceTimersByTime(600);
		expect(vi.getTimerCount()).toBeGreaterThan(0);
		view.dispose();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("ends the fallback delay and the listeners on the picture", () => {
		const removed = vi.spyOn(HTMLImageElement.prototype, "removeEventListener");
		const view = mount(
			html`${Avatar({
				children: () =>
					html`${AvatarImage({ src: "/a.png" })}${AvatarFallback({ delayMs: 600, children: "AB" })}`,
			})}`,
		);
		view.dispose();
		expect(removed.mock.calls.map((call) => call[0]).sort()).toEqual([
			"error",
			"load",
		]);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("stops watching the form of a PasswordInput", () => {
		const removed = vi.spyOn(HTMLFormElement.prototype, "removeEventListener");
		const view = mount(html`<form>${PasswordInput({})}</form>`);
		click("[data-slot=password-input-toggle]");
		view.dispose();
		expect(removed.mock.calls.map((call) => call[0])).toContain("submit");
	});

	it("leaves nothing on the window or the document", () => {
		const view = mount(
			html`${Tabs({
				children: () =>
					html`${TabsList({ children: html`${TabsTrigger({ value: "a", children: "A" })}` })}`,
			})}${Toolbar({ children: html`${ToolbarButton({ children: "B" })}` })}`,
		);
		expect(listening.size).toBeGreaterThan(0);
		view.dispose();
		expect([...listening]).toEqual([]);
	});
});

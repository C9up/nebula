/**
 * The page shortcuts of the two toast regions, and what they leave behind once
 * the region unmounts: no listener on the window or the document, no timer.
 */

import { render } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	Toaster as SonnerToaster,
	toast as sonner,
} from "../../src/organisms/Sonner.js";
import { Toaster, toast } from "../../src/organisms/Toast.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;

const advance = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
	vi.useFakeTimers();
	host = document.createElement("div");
	document.body.appendChild(host);
});

afterEach(async () => {
	sonner.dismiss();
	await advance(1000);
	dispose?.();
	dispose = undefined;
	document.body.textContent = "";
	vi.useRealTimers();
});

/** Press keys on `target`, as a real key press does: the event bubbles. */
function press(target: EventTarget, init: KeyboardEventInit): void {
	target.dispatchEvent(
		new KeyboardEvent("keydown", { bubbles: true, ...init }),
	);
}

function field(): HTMLInputElement {
	const input = document.createElement("input");
	document.body.appendChild(input);
	input.focus();
	return input;
}

const list = () => host.querySelector<HTMLElement>("[data-sonner-toaster]");
const region = () =>
	host.querySelector<HTMLElement>("[data-slot=toast-viewport]");

describe("Sonner's hotkey", () => {
	async function mounted(hotkey?: string[]): Promise<void> {
		dispose = render(SonnerToaster({ hotkey }), host);
		sonner("One");
		await advance();
	}

	it("does not fire while an input method composes", async () => {
		await mounted();
		press(document.body, {
			altKey: true,
			key: "t",
			code: "KeyT",
			isComposing: true,
		});
		expect(document.activeElement).not.toBe(list());
	});

	it("reaches the region from a text field with Alt held, as sonner's does", async () => {
		await mounted();
		press(field(), { altKey: true, key: "t", code: "KeyT" });
		expect(document.activeElement).toBe(list());
	});

	it("does not fire from a text field when it holds no Ctrl, Cmd or Alt", async () => {
		await mounted(["KeyT"]);
		const input = field();
		press(input, { key: "t", code: "KeyT" });
		expect(document.activeElement).toBe(input);
		press(document.body, { key: "t", code: "KeyT" });
		expect(document.activeElement).toBe(list());
	});

	it("reads the flags and codes of the hotkey prop", async () => {
		await mounted(["ctrlKey", "shiftKey", "Digit1"]);
		press(document.body, { ctrlKey: true, key: "1", code: "Digit1" });
		expect(document.activeElement).not.toBe(list());
		press(document.body, {
			ctrlKey: true,
			shiftKey: true,
			key: "!",
			code: "Digit1",
		});
		expect(document.activeElement).toBe(list());
	});
});

describe("Toast's F6", () => {
	async function mounted(): Promise<void> {
		dispose = render(Toaster({}), host);
		toast.add({ title: "Reach me" });
		await advance();
	}

	it("does not fire while an input method composes", async () => {
		await mounted();
		press(document.body, { key: "F6", isComposing: true });
		expect(document.activeElement).not.toBe(region());
	});

	it("fires from a text field, as Base UI's does", async () => {
		await mounted();
		const input = field();
		input.focus();
		press(input, { key: "F6" });
		expect(document.activeElement).toBe(region());
	});
});

describe("an unmounted toast region", () => {
	/** The window and document listeners added and not removed since. */
	function watchListeners(): () => string[] {
		const held = new Map<string, Set<unknown>>();
		for (const [name, target] of [
			["window", window],
			["document", document],
		] as const) {
			const add = target.addEventListener.bind(target);
			const remove = target.removeEventListener.bind(target);
			vi.spyOn(target, "addEventListener").mockImplementation(
				(type, listener, options) => {
					const key = `${name} ${type}`;
					held.set(key, (held.get(key) ?? new Set()).add(listener));
					add(type, listener, options);
				},
			);
			vi.spyOn(target, "removeEventListener").mockImplementation(
				(type, listener, options) => {
					held.get(`${name} ${type}`)?.delete(listener);
					remove(type, listener, options);
				},
			);
		}
		return () =>
			[...held].filter(([, set]) => set.size > 0).map(([key]) => key);
	}

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("leaves no listener and no timer behind: Toast", async () => {
		const left = watchListeners();
		dispose = render(Toaster({}), host);
		toast.add({ title: "One" });
		await advance();
		press(document.body, { key: "F6" });
		// jsdom reports the focus move on a timer of its own.
		await advance();
		// Back to the window: a countdown resumes and a deferred call waits.
		window.dispatchEvent(new FocusEvent("focus"));
		expect(vi.getTimerCount()).toBeGreaterThan(0);
		expect(left()).not.toEqual([]);
		dispose();
		dispose = undefined;
		expect(left()).toEqual([]);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("leaves nothing behind once its toast has closed: Toast", async () => {
		const left = watchListeners();
		dispose = render(Toaster({}), host);
		const id = toast.add({ title: "One" });
		await advance();
		expect(host.querySelector("[data-slot=toast]")).not.toBeNull();
		toast.close(id);
		await advance(1000);
		expect(host.querySelector("[data-slot=toast]")).toBeNull();
		dispose();
		dispose = undefined;
		expect(left()).toEqual([]);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("leaves nothing behind once its toast has closed: Sonner", async () => {
		const left = watchListeners();
		dispose = render(SonnerToaster({}), host);
		const id = sonner("One");
		await advance();
		expect(host.querySelector("[data-sonner-toast]")).not.toBeNull();
		sonner.dismiss(id);
		await advance(1000);
		expect(host.querySelector("[data-sonner-toast]")).toBeNull();
		dispose();
		dispose = undefined;
		expect(left()).toEqual([]);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("leaves no listener and no timer behind: Sonner", async () => {
		const left = watchListeners();
		dispose = render(SonnerToaster({}), host);
		sonner("One");
		await advance();
		expect(left()).not.toEqual([]);
		dispose();
		dispose = undefined;
		expect(left()).toEqual([]);
		expect(vi.getTimerCount()).toBe(0);
	});
});

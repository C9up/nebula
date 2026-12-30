/**
 * Closing a Select, a Combobox, a Command or a TagsInput and unmounting it, or
 * unmounting it while open, leaves no listener on the window or the document
 * and no timer behind. TagsInput's out-of-date loads are aborted.
 */

import { html, type TemplateResult } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	Combobox,
	ComboboxContent,
	ComboboxInput,
	ComboboxItem,
	ComboboxList,
} from "../../src/organisms/Combobox.js";
import {
	Command,
	CommandInput,
	CommandItem,
	CommandList,
} from "../../src/organisms/Command.js";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectScrollDownButton,
	SelectTrigger,
} from "../../src/organisms/Select.js";
import { TagsInput } from "../../src/organisms/TagsInput.js";
import { type Mounted, mount, press, tick } from "./helpers.js";

/** The listeners on the window and the document that are still there. */
const listening = new Set<string>();
const names = new Map<unknown, number>();

function watch(target: Window | Document, label: string): void {
	const add = target.addEventListener.bind(target);
	const remove = target.removeEventListener.bind(target);
	const key = (
		type: string,
		listener: unknown,
		options?: boolean | EventListenerOptions,
	): string => {
		let id = names.get(listener);
		if (id === undefined) {
			id = names.size;
			names.set(listener, id);
		}
		const capture =
			typeof options === "boolean" ? options : options?.capture === true;
		return `${label} ${type} ${id} ${capture}`;
	};
	vi.spyOn(target, "addEventListener").mockImplementation(
		(
			type: string,
			listener: EventListenerOrEventListenerObject,
			options?: boolean | AddEventListenerOptions,
		) => {
			listening.add(key(type, listener, options));
			add(type, listener, options);
		},
	);
	vi.spyOn(target, "removeEventListener").mockImplementation(
		(
			type: string,
			listener: EventListenerOrEventListenerObject,
			options?: boolean | EventListenerOptions,
		) => {
			listening.delete(key(type, listener, options));
			remove(type, listener, options);
		},
	);
}

let view: Mounted | undefined;

beforeEach(() => {
	listening.clear();
	vi.useFakeTimers();
	watch(window, "window");
	watch(document, "document");
});

afterEach(() => {
	view?.dispose();
	view = undefined;
	document.body.innerHTML = "";
	vi.useRealTimers();
	vi.restoreAllMocks();
});

function find(selector: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

function keys(element: HTMLElement, ...sequence: string[]): void {
	element.focus();
	for (const name of sequence) element.dispatchEvent(press(name));
}

/** Unmount, then check what is left. */
function unmount(): void {
	view?.dispose();
	view = undefined;
	// The DOM library's own immediates are not the component's.
	vi.advanceTimersByTime(0);
	expect([...listening]).toEqual([]);
	expect(vi.getTimerCount()).toBe(0);
}

/** Let the exit animations of a closed surface finish. */
async function exited(): Promise<void> {
	await vi.advanceTimersByTimeAsync(1100);
}

const select = (): TemplateResult =>
	Select({
		children: () =>
			html`${SelectTrigger({})}${SelectContent({
				children: () =>
					html`${SelectItem({ value: "a", children: "Apple" })}${SelectItem({ value: "b", children: "Banana" })}${SelectScrollDownButton({})}`,
			})}`,
	});

const combobox = (): TemplateResult =>
	Combobox({
		children: () =>
			html`${ComboboxInput({})}${ComboboxContent({
				children: () =>
					ComboboxList({
						children: ComboboxItem({ value: "a", children: "Apple" }),
					}),
			})}`,
	});

describe("nebula > option lists > nothing left behind", () => {
	it("Select, closed then unmounted", async () => {
		view = mount(select());
		const trigger = find("[data-slot=select-trigger]");
		keys(trigger, "ArrowDown", "b", "Escape");
		await exited();
		unmount();
	});

	it("Select, unmounted while open and scrolling", () => {
		view = mount(select());
		keys(find("[data-slot=select-trigger]"), "ArrowDown", "b");
		find("[data-slot=select-scroll-down-button]").dispatchEvent(
			new Event("pointerenter"),
		);
		expect(vi.getTimerCount()).toBeGreaterThan(1);
		unmount();
	});

	it("Select forgets what was typed after a second", () => {
		view = mount(select());
		const trigger = find("[data-slot=select-trigger]");
		keys(trigger, "ArrowDown", "b");
		vi.advanceTimersByTime(1000);
		keys(trigger, "a", "Enter");
		expect(trigger.getAttribute("aria-expanded")).toBe("false");
		expect(document.querySelector("input[type=hidden]")).toHaveProperty(
			"value",
			"a",
		);
	});

	it("Combobox, closed then unmounted", async () => {
		view = mount(combobox());
		const field = find("[data-slot=input-group-control]");
		keys(field, "ArrowDown", "Escape");
		await exited();
		unmount();
	});

	it("Combobox, unmounted while open", () => {
		view = mount(combobox());
		keys(find("[data-slot=input-group-control]"), "ArrowDown");
		unmount();
	});

	it("Command", async () => {
		view = mount(
			Command({
				children: () =>
					html`${CommandInput({})}${CommandList({
						children: () => CommandItem({ value: "a", children: "Apple" }),
					})}`,
			}),
		);
		keys(find("[data-slot=command-input]"), "ArrowDown", "Enter");
		await vi.advanceTimersByTimeAsync(0);
		unmount();
	});

	it("TagsInput, unmounted while its suggestions load", () => {
		const signals: AbortSignal[] = [];
		view = mount(
			TagsInput({
				loadSuggestions: (_query, { signal }) => {
					signals.push(signal);
					return new Promise<readonly string[]>(() => {});
				},
			}),
		);
		keys(find("[data-slot=combobox-chip-input]"), "ArrowDown");
		unmount();
		expect(signals.map((signal) => signal.aborted)).toEqual([true]);
	});
});

describe("nebula > TagsInput > loading suggestions", () => {
	it("aborts the load that is out of date, and says when one runs", async () => {
		vi.useRealTimers();
		const answers: Array<(list: readonly string[]) => void> = [];
		const signals: AbortSignal[] = [];
		view = mount(
			html`${TagsInput({
				loadSuggestions: (_query, { signal }) => {
					signals.push(signal);
					return new Promise<readonly string[]>((resolve) =>
						answers.push(resolve),
					);
				},
			})}`,
		);
		const field = find("[data-slot=combobox-chip-input]");
		if (!(field instanceof HTMLInputElement)) throw new Error("not an input");
		const type = (text: string) => {
			field.value = text;
			field.dispatchEvent(new Event("input", { bubbles: true }));
		};
		field.focus();
		type("r");
		type("re");
		expect(signals.map((signal) => signal.aborted)).toEqual([
			true,
			true,
			false,
		]);
		const empty = () => find("[data-slot=combobox-empty]").textContent?.trim();
		expect(empty()).toBe("Loading…");
		answers[2]?.([]);
		await tick();
		expect(empty()).toBe("No suggestions.");
	});
});

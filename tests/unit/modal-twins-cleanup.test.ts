/**
 * What the modals leave behind once closed and unmounted: no listener on the
 * window or the document, no timer. And CommandDialog's page shortcut.
 */

import { html, render, type TemplateResult } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	AlertDialog,
	AlertDialogContent,
	AlertDialogTitle,
} from "../../src/organisms/AlertDialog.js";
import { CommandDialog } from "../../src/organisms/CommandDialog.js";
import {
	Drawer,
	DrawerContent,
	DrawerNestedRoot,
	DrawerTitle,
} from "../../src/organisms/Drawer.js";
import { Sheet, SheetContent, SheetTitle } from "../../src/organisms/Sheet.js";

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	document.body.innerHTML = "";
});

function mount(template: TemplateResult): () => void {
	const host = document.createElement("div");
	document.body.appendChild(host);
	return render(template, host);
}

/** Count the listeners still on the window and the document. */
function listeners(): () => string[] {
	const live: {
		target: string;
		type: string;
		fn: unknown;
		capture: boolean;
	}[] = [];
	for (const [name, target] of [
		["window", window],
		["document", document],
	] as const) {
		const add = target.addEventListener.bind(target);
		const remove = target.removeEventListener.bind(target);
		const capture = (options: unknown): boolean =>
			typeof options === "boolean"
				? options
				: typeof options === "object" &&
					options !== null &&
					Reflect.get(options, "capture") === true;
		const find = (type: string, fn: unknown, options: unknown): number =>
			live.findIndex(
				(l) =>
					l.target === name &&
					l.type === type &&
					l.fn === fn &&
					l.capture === capture(options),
			);
		vi.spyOn(target, "addEventListener").mockImplementation(
			(type: string, fn, options) => {
				if (find(type, fn, options) < 0) {
					live.push({ target: name, type, fn, capture: capture(options) });
				}
				add(type, fn, options);
			},
		);
		vi.spyOn(target, "removeEventListener").mockImplementation(
			(type: string, fn, options) => {
				const index = find(type, fn, options);
				if (index >= 0) live.splice(index, 1);
				remove(type, fn, options);
			},
		);
	}
	return () => live.map((l) => `${l.target}:${l.type}`);
}

const cases: [string, (open: boolean) => TemplateResult][] = [
	[
		"AlertDialog",
		(open) =>
			html`${AlertDialog({
				defaultOpen: open,
				children: () =>
					AlertDialogContent({
						children: () => AlertDialogTitle({ children: "T" }),
					}),
			})}`,
	],
	[
		"Sheet",
		(open) =>
			html`${Sheet({
				defaultOpen: open,
				children: () =>
					SheetContent({ children: () => SheetTitle({ children: "T" }) }),
			})}`,
	],
	[
		"Drawer with snap points and a nested one",
		(open) =>
			html`${Drawer({
				defaultOpen: open,
				snapPoints: [0.3, 1],
				children: () =>
					DrawerContent({
						children: () =>
							html`${DrawerTitle({ children: "T" })}${DrawerNestedRoot({
								defaultOpen: open,
								children: () =>
									DrawerContent({
										children: () => DrawerTitle({ children: "N" }),
									}),
							})}`,
					}),
			})}`,
	],
	[
		"CommandDialog",
		(open) => html`${CommandDialog({ defaultOpen: open, shortcut: "k" })}`,
	],
];

function pressEscape(): void {
	document.dispatchEvent(
		new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
	);
}

describe.each(cases)("%s", (_name, template) => {
	it.each([
		["closed then unmounted", true],
		["unmounted while open", false],
	])("leaves no listener and no timer, %s", (_how, close) => {
		// Only what the components can start: the DOM implementation queues
		// immediates of its own.
		vi.useFakeTimers({
			toFake: [
				"setTimeout",
				"clearTimeout",
				"setInterval",
				"clearInterval",
				"requestAnimationFrame",
				"cancelAnimationFrame",
			],
		});
		const left = listeners();
		const dispose = mount(template(true));
		vi.advanceTimersByTime(10);
		expect(left().length).toBeGreaterThan(0);
		if (close) {
			pressEscape();
			pressEscape();
		}
		dispose();
		expect(left()).toEqual([]);
		// The exit of a surface has its own fallback timer, cancelled with it.
		expect(vi.getTimerCount()).toBe(0);
	});
});

describe("CommandDialog shortcut", () => {
	const press = (
		init: KeyboardEventInit,
		target: EventTarget = document,
	): KeyboardEvent => {
		const event = new KeyboardEvent("keydown", {
			bubbles: true,
			cancelable: true,
			...init,
		});
		target.dispatchEvent(event);
		return event;
	};
	const open = () =>
		document.querySelector("[data-slot=command-dialog]") !== null;

	it("takes Cmd or Ctrl, and keeps the browser from acting", () => {
		for (const held of [{ metaKey: true }, { ctrlKey: true }]) {
			const dispose = mount(html`${CommandDialog({ shortcut: "K" })}`);
			expect(press({ key: "k", ...held }).defaultPrevented).toBe(true);
			expect(open()).toBe(true);
			dispose();
		}
	});

	it("leaves a character being composed, and a key without modifier in a field", () => {
		const dispose = mount(
			html`<input id="field">${CommandDialog({ shortcut: "k" })}`,
		);
		const field = document.querySelector("#field");
		if (field === null) throw new Error("no field");
		press({ key: "k", ctrlKey: true, isComposing: true });
		press({ key: "k" }, field);
		press({ key: "k", ctrlKey: true, shiftKey: true });
		expect(open()).toBe(false);
		press({ key: "k", ctrlKey: true }, field);
		expect(open()).toBe(true);
		dispose();
	});

	it("does not toggle again while the keys are held", () => {
		const dispose = mount(html`${CommandDialog({ shortcut: "k" })}`);
		press({ key: "k", ctrlKey: true });
		press({ key: "k", ctrlKey: true, repeat: true });
		expect(open()).toBe(true);
		dispose();
	});

	it("takes a sign that hotkey writes by name", () => {
		const dispose = mount(html`${CommandDialog({ shortcut: "+" })}`);
		press({ key: "+", ctrlKey: true });
		expect(open()).toBe(true);
		dispose();
	});
});

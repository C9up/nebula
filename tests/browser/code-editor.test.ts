/**
 * CodeEditor in Chromium: where the lines and their numbers really are, and
 * what the browser's own keys do (Tab, undo, leaving the field).
 */

/// <reference types="@vitest/browser-playwright" />

import "../../nebula.css";
import { html, render, type TemplateResult } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import {
	CodeEditor,
	type CodeEditorProps,
} from "../../src/molecules/CodeEditor.js";
import {
	Dialog,
	DialogContent,
	DialogTitle,
} from "../../src/organisms/Dialog.js";

let host: HTMLElement;
const cleanups: (() => void)[] = [];

beforeEach(async () => {
	await page.viewport(800, 700);
	host = document.createElement("div");
	host.style.width = "400px";
	document.body.append(host);
});
afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
});

function mount(template: TemplateResult): void {
	cleanups.push(render(template, host));
}
function find<T extends Element>(selector: string, type: new () => T): T {
	const found = document.querySelector(selector);
	if (!(found instanceof type)) throw new Error(`no ${selector}`);
	return found;
}
const field = () => find("textarea", HTMLTextAreaElement);
const numbers = () => find('[data-slot="code-editor-numbers"]', HTMLDivElement);
const frame = () =>
	new Promise<void>((resolve) =>
		requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
	);

function show(props: CodeEditorProps = {}): HTMLTextAreaElement {
	mount(
		html`<button type="button">before</button>${CodeEditor(props)}<button type="button">after</button>`,
	);
	return field();
}

function onPage(x: number, y: number): { x: number; y: number } {
	const outer = window.frameElement;
	if (outer === null) return { x, y };
	const rect = outer.getBoundingClientRect();
	const scale = rect.width / window.innerWidth;
	return { x: rect.left + x * scale, y: rect.top + y * scale };
}
async function click(x: number, y: number): Promise<void> {
	for (const type of ["mousePressed", "mouseReleased"] as const)
		await cdp().send("Input.dispatchMouseEvent", {
			type,
			...onPage(x, y),
			button: "left",
			clickCount: 1,
		});
}

/** Where the number of one line is drawn. */
function numberRect(line: number): DOMRect {
	const node = [...numbers().childNodes].find(
		(child): child is Text =>
			child instanceof Text && (child.textContent ?? "") !== "",
	);
	if (node === undefined) throw new Error("no numbers");
	const all = node.data;
	let at = 0;
	for (let i = 0; i < line; i += 1) at = all.indexOf("\n", at) + 1;
	const range = document.createRange();
	range.setStart(node, at);
	range.setEnd(node, at + String(line + 1).length);
	expect(range.toString()).toBe(String(line + 1));
	return range.getBoundingClientRect();
}
const lineOfCaret = (textarea: HTMLTextAreaElement) =>
	textarea.value.slice(0, textarea.selectionStart).split("\n").length - 1;

/** A real click level with a number lands on that line of the text. */
async function expectLevel(line: number): Promise<void> {
	const textarea = field();
	textarea.scrollTop = Math.max(0, line * 24 - 60);
	await frame();
	const number = numberRect(line);
	const middle = number.top + number.height / 2;
	const left = textarea.getBoundingClientRect().left + 30;
	// 10 px either side of the middle of a 24 px line: a drift of 3 px fails.
	for (const y of [middle - 10, middle + 10]) {
		textarea.setSelectionRange(0, 0);
		await click(left, y);
		expect([line, lineOfCaret(textarea)]).toEqual([line, line]);
	}
}

const long = Array.from({ length: 300 }, (_, i) => `line ${i + 1}`).join("\n");

describe("line numbers", () => {
	it("are level with their lines, first, middle and last, after scrolling", async () => {
		show({ defaultValue: long });
		for (const line of [0, 1, 150, 298, 299]) await expectLevel(line);
	});

	it("stay level with a horizontal scrollbar, at the bottom", async () => {
		const textarea = show({
			defaultValue: `${long}\n${"wide ".repeat(100)}\nlast`,
		});
		expect(textarea.scrollWidth).toBeGreaterThan(textarea.clientWidth);
		// Headless Chromium hides native scrollbars. A bottom border takes the
		// same room from the field, and not from the numbers.
		if (textarea.offsetHeight === textarea.clientHeight)
			textarea.style.borderBottom = "16px solid transparent";
		await frame();
		expect(textarea.offsetHeight - textarea.clientHeight).toBeGreaterThan(8);
		textarea.scrollTop = textarea.scrollHeight;
		textarea.scrollLeft = 200;
		await frame();
		const gap =
			textarea.getBoundingClientRect().top +
			8 -
			numbers().getBoundingClientRect().top -
			8;
		expect(Math.abs(gap - textarea.scrollTop)).toBeLessThan(1);
		for (const line of [0, 150, 297]) await expectLevel(line);
		textarea.scrollTop = textarea.scrollHeight;
		await frame();
		const number = numberRect(301);
		expect(number.bottom).toBeLessThanOrEqual(
			textarea.getBoundingClientRect().top + textarea.clientHeight,
		);
		await click(textarea.getBoundingClientRect().left + 30, number.top + 4);
		expect(lineOfCaret(textarea)).toBe(301);
	});

	it("follow typing and do not set the editor's height", async () => {
		const textarea = show();
		const editor = find('[data-slot="code-editor"]', HTMLDivElement);
		const empty = editor.getBoundingClientRect().height;
		textarea.focus();
		await userEvent.keyboard("a{Enter}b{Enter}c");
		expect(numbers().textContent).toBe("1\n2\n3");
		expect(editor.getBoundingClientRect().height).toBe(empty);
		for (const line of [0, 2]) await expectLevel(line);
	});
});

describe("keyboard", () => {
	it("indents and outdents one line, then several", async () => {
		const textarea = show({ defaultValue: "one\ntwo\n\nfour" });
		textarea.focus();
		textarea.setSelectionRange(5, 5);
		await userEvent.keyboard("{Tab}");
		expect(textarea.value).toBe("one\n  two\n\nfour");
		expect(textarea.selectionStart).toBe(7);
		expect(document.activeElement).toBe(textarea);
		await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
		expect(textarea.value).toBe("one\ntwo\n\nfour");
		expect(textarea.selectionStart).toBe(5);

		textarea.setSelectionRange(1, textarea.value.length);
		await userEvent.keyboard("{Tab}");
		expect(textarea.value).toBe("  one\n  two\n\n  four");
		expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([
			3,
			textarea.value.length,
		]);
		await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
		expect(textarea.value).toBe("one\ntwo\n\nfour");
		expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([
			1,
			textarea.value.length,
		]);
		// Ending at the start of a line leaves that line alone.
		textarea.setSelectionRange(0, 4);
		await userEvent.keyboard("{Tab}");
		expect(textarea.value).toBe("  one\ntwo\n\nfour");
	});

	it("is undone by the browser, one step a gesture", async () => {
		const textarea = show({ defaultValue: "one\ntwo" });
		textarea.focus();
		textarea.setSelectionRange(1, 1);
		await userEvent.keyboard("{Tab}");
		textarea.setSelectionRange(0, textarea.value.length);
		await userEvent.keyboard("{Tab}");
		expect(textarea.value).toBe("    one\n  two");
		await userEvent.keyboard("{Control>}z{/Control}");
		expect(textarea.value).toBe("  one\ntwo");
		await userEvent.keyboard("{Control>}z{/Control}");
		expect(textarea.value).toBe("one\ntwo");
		await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
		expect(textarea.value).toBe("  one\ntwo");
		// Outdent too.
		textarea.setSelectionRange(3, 3);
		await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
		expect(textarea.value).toBe("one\ntwo");
		await userEvent.keyboard("{Control>}z{/Control}");
		expect(textarea.value).toBe("  one\ntwo");
	});

	it("keeps the indentation on Enter, and undoes it", async () => {
		const seen: string[] = [];
		const textarea = show({
			defaultValue: "    deep",
			onValueChange: (value) => seen.push(value),
		});
		textarea.focus();
		textarea.setSelectionRange(8, 8);
		await userEvent.keyboard("{Enter}x");
		expect(textarea.value).toBe("    deep\n    x");
		expect(seen.at(-1)).toBe(textarea.value);
		expect(numbers().textContent).toBe("1\n2");
		await userEvent.keyboard("{Control>}z{/Control}{Control>}z{/Control}");
		expect(textarea.value).toBe("    deep");
		expect(numbers().textContent).toBe("1");
	});

	it("is left with Escape then Tab, or Escape then Shift+Tab", async () => {
		const textarea = show({ defaultValue: "a" });
		const [before, after] = host.querySelectorAll("button");
		textarea.focus();
		await userEvent.keyboard("{Escape}{Tab}");
		expect(document.activeElement).toBe(after);
		// Coming back, Tab is taken again.
		textarea.focus();
		await userEvent.keyboard("{Tab}");
		expect(document.activeElement).toBe(textarea);
		await userEvent.keyboard("{Escape}{Shift>}{Tab}{/Shift}");
		expect(document.activeElement).toBe(before);
		expect(textarea.value).toBe("  a");
		// Any other key re-arms the indentation.
		textarea.focus();
		await userEvent.keyboard("{Escape}{ArrowRight}{Tab}");
		expect(document.activeElement).toBe(textarea);
		expect(textarea.value).toBe("    a");
	});

	it("never takes Tab when read only", async () => {
		const textarea = show({ defaultValue: "a", readOnly: true });
		textarea.focus();
		await userEvent.keyboard("{Tab}");
		expect(document.activeElement).toBe(host.querySelectorAll("button")[1]);
		expect(textarea.value).toBe("a");
		expect(textarea.getAttribute("aria-describedby")).toBeNull();
	});

	it("does not close a dialog on the first Escape, even when focused as it opens", async () => {
		const changes: boolean[] = [];
		mount(
			Dialog({
				defaultOpen: true,
				onOpenChange: (open) => changes.push(open),
				children: () =>
					DialogContent({
						children: () =>
							html`${DialogTitle({ children: "Edit" })}${CodeEditor({ label: "Script" })}`,
					}),
			}),
		);
		await expect.poll(() => document.querySelector("textarea")).not.toBeNull();
		const textarea = field();
		// The dialog focused it while opening, before its own layer existed.
		await expect.poll(() => document.activeElement).toBe(textarea);
		await frame();
		await userEvent.keyboard("{Escape}");
		expect(changes).toEqual([]);
		await userEvent.keyboard("{Escape}");
		expect(changes).toEqual([false]);
	});

	it("posts its text, and a reset brings the numbers back", async () => {
		mount(
			html`<form>${CodeEditor({ name: "script", defaultValue: "a\nb" })}<button type="reset">Reset</button></form>`,
		);
		const form = find("form", HTMLFormElement);
		field().focus();
		field().setSelectionRange(3, 3);
		await userEvent.keyboard("{Enter}c");
		expect(new FormData(form).get("script")).toBe("a\nb\nc");
		await userEvent.click(find('button[type="reset"]', HTMLButtonElement));
		await expect.poll(() => numbers().textContent).toBe("1\n2");
		expect(new FormData(form).get("script")).toBe("a\nb");
	});
});

describe("5000 lines", () => {
	it("rebuilds the column only when the number of lines changes", async () => {
		const textarea = show({
			defaultValue: Array.from({ length: 5000 }, () => "x").join("\n"),
		});
		const seen: MutationRecord[] = [];
		const observer = new MutationObserver((records) => seen.push(...records));
		observer.observe(numbers(), {
			subtree: true,
			childList: true,
			characterData: true,
		});
		textarea.focus();
		textarea.setSelectionRange(1, 1);
		await userEvent.keyboard("abc{Tab}");
		await frame();
		expect(seen).toEqual([]);
		await userEvent.keyboard("{Enter}");
		await frame();
		expect(seen.length).toBeGreaterThan(0);
		observer.disconnect();
		await expectLevel(5000);
	});
});

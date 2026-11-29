import { html, renderToString, resetIds } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	CodeBlock,
	CodeBlockActions,
	CodeBlockContent,
	CodeBlockCopyButton,
	CodeBlockHeader,
	CodeBlockLine,
	CodeBlockTitle,
} from "../../src/molecules/CodeBlock.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const lines = (): HTMLElement[] => [
	...document.querySelectorAll<HTMLElement>("[data-slot='code-block-line']"),
];

describe("CodeBlock", () => {
	it("splits a string into numbered lines, starting at startLine", () => {
		const view = mount(
			CodeBlock({
				children: CodeBlockContent({
					lineNumbers: true,
					startLine: 10,
					children: "const a = 1\n\nconst b = 2\n",
				}),
			}),
		);
		expect(lines().map((line) => line.dataset.line)).toEqual([
			"10",
			"11",
			"12",
		]);
		// An empty line holds a newline, so a copied selection keeps it.
		expect(lines()[1]?.textContent).toBe("\n");
		expect(
			document
				.querySelector("[data-slot='code-block-content']")
				?.hasAttribute("data-numbered"),
		).toBe(true);
		view.dispose();
	});

	it("takes lines a highlighter built, with a variant per line", () => {
		const view = mount(
			CodeBlockContent({
				lineNumbers: true,
				lines: [html`<span class="token">import</span>`, html`<span>x</span>`],
				lineVariant: (index) => (index === 1 ? "highlighted" : "default"),
			}),
		);
		expect(lines()[0]?.querySelector(".token")?.textContent).toBe("import");
		expect(lines().map((line) => line.dataset.variant)).toEqual([
			"default",
			"highlighted",
		]);
		view.dispose();
	});

	it("shows a string as text, never as markup", () => {
		const view = mount(CodeBlockContent({ children: "<b>bold</b>" }));
		const code = document.querySelector("[data-slot='code-block-code']");
		expect(code?.querySelector("b")).toBeNull();
		expect(code?.textContent).toBe("<b>bold</b>");
		view.dispose();
	});

	it("writes no style attribute, even for a startLine", () => {
		resetIds();
		const markup = renderToString(
			CodeBlockContent({
				lineNumbers: true,
				startLine: 5,
				children: "a\nb",
			}),
		);
		expect(markup).not.toMatch(/\sstyle=/);
		expect(markup).toContain('data-line="5"');
	});

	it("keeps hand-written lines on the CSS counter", () => {
		const view = mount(
			CodeBlockContent({
				lineNumbers: true,
				children: html`${CodeBlockLine({ children: "a" })}${CodeBlockLine({
					variant: "added",
					children: "b",
				})}`,
			}),
		);
		expect(lines()[0]?.hasAttribute("data-line")).toBe(false);
		expect(lines()[1]?.dataset.variant).toBe("added");
		view.dispose();
	});

	it("is focusable and scrolls, as a pre", () => {
		const view = mount(CodeBlockContent({ children: "x" }));
		const pre = document.querySelector("[data-slot='code-block-content']");
		expect(pre?.getAttribute("tabindex")).toBe("0");
		expect(pre?.getAttribute("dir")).toBe("ltr");
		view.dispose();
	});

	it("marks wrapping on the content", () => {
		const view = mount(CodeBlockContent({ wrap: true, children: "x" }));
		expect(
			document
				.querySelector("[data-slot='code-block-content']")
				?.hasAttribute("data-wrap"),
		).toBe(true);
		view.dispose();
	});
});

describe("CodeBlockCopyButton", () => {
	function block() {
		return CodeBlock({
			children: CodeBlockHeader({
				children: html`${CodeBlockTitle({ children: "a.ts" })}${CodeBlockActions(
					{ children: CodeBlockCopyButton({ value: "const a = 1" }) },
				)}`,
			}),
		});
	}

	it("copies the value, says so politely, then goes back", async () => {
		const writeText = vi.fn<(text: string) => Promise<void>>(() =>
			Promise.resolve(),
		);
		vi.stubGlobal("navigator", { clipboard: { writeText } });
		vi.useFakeTimers();
		const view = mount(block());
		const button = document.querySelector<HTMLButtonElement>(
			"[data-slot='code-block-copy-button']",
		);
		const live = document.querySelector("[aria-live='polite']");
		expect(button?.getAttribute("aria-label")).toBe("Copy");

		button?.click();
		await vi.advanceTimersByTimeAsync(0);
		expect(writeText).toHaveBeenCalledWith("const a = 1");
		expect(button?.getAttribute("aria-label")).toBe("Copied");
		expect(button?.hasAttribute("data-copied")).toBe(true);
		expect(live?.textContent).toBe("Copied");

		await vi.advanceTimersByTimeAsync(2000);
		expect(button?.getAttribute("aria-label")).toBe("Copy");
		expect(live?.textContent).toBe("");
		view.dispose();
	});

	it("claims nothing when the clipboard refuses", async () => {
		vi.stubGlobal("navigator", {
			clipboard: { writeText: () => Promise.reject(new Error("denied")) },
		});
		const view = mount(block());
		const button = document.querySelector<HTMLButtonElement>(
			"[data-slot='code-block-copy-button']",
		);
		button?.click();
		await tick();
		expect(button?.getAttribute("aria-label")).toBe("Copy");
		view.dispose();
	});
});

/**
 * CodeEditor on the server and through hydration, and what jsdom can tell of
 * it: the fallback write, the values that change, what an unmount leaves.
 */

import {
	html,
	hydrate,
	renderToString,
	resetIds,
	signal,
	type TemplateResult,
} from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import { CodeEditor } from "../../src/molecules/CodeEditor.js";
import { layerCount } from "../../src/primitives/dismissable.js";
import { disposeAll, mount, press, tick } from "./helpers.js";

afterEach(() => {
	disposeAll();
	document.body.innerHTML = "";
});

function field(host: ParentNode): HTMLTextAreaElement {
	const found = host.querySelector("textarea");
	if (found === null) throw new Error("no textarea");
	return found;
}
const numbers = (host: ParentNode): string =>
	host.querySelector('[data-slot="code-editor-numbers"]')?.textContent ?? "";

function ssrThenHydrate(
	page: () => TemplateResult,
	before: (host: HTMLElement) => void = () => {},
): HTMLElement {
	const host = document.createElement("div");
	document.body.appendChild(host);
	resetIds();
	host.innerHTML = renderToString(page());
	before(host);
	resetIds();
	hydrate(host, page);
	return host;
}

describe("before the script", () => {
	it("is a field with its text and numbers, which a form posts", () => {
		const host = document.createElement("div");
		host.innerHTML = renderToString(
			html`<form>${CodeEditor({ name: "script", defaultValue: "a\n  <b>" })}</form>`,
		);
		const form = host.querySelector("form");
		if (form === null) throw new Error("no form");
		expect(new FormData(form).get("script")).toBe("a\n  <b>");
		expect(numbers(host)).toBe("1\n2");
		expect(field(host).getAttribute("wrap")).toBe("off");
		expect(
			host.querySelector('[data-slot="code-editor-gutter"]')?.ariaHidden ??
				host
					.querySelector('[data-slot="code-editor-gutter"]')
					?.getAttribute("aria-hidden"),
		).toBe("true");
		const hint = field(host).getAttribute("aria-describedby") ?? "";
		expect(host.querySelector(`#${hint}`)?.textContent).toContain("Escape");
	});

	it.each([
		["no value", {}],
		["a default value", { defaultValue: "start" }],
		["a controlled value", { value: "start" }],
	])("keeps what was typed, with %s", async (_name, props) => {
		const seen: string[] = [];
		const host = ssrThenHydrate(
			() =>
				html`${CodeEditor({ ...props, onValueChange: (v) => seen.push(v) })}`,
			(root) => {
				field(root).value = "one\ntwo\nthree";
			},
		);
		await tick();
		expect(field(host).value).toBe("one\ntwo\nthree");
		expect(numbers(host)).toBe("1\n2\n3");
		expect(seen).toEqual(["one\ntwo\nthree"]);
	});

	it("tells nothing when nothing was typed", async () => {
		const seen: string[] = [];
		const onValueChange = (v: string) => seen.push(v);
		ssrThenHydrate(
			() => html`${CodeEditor({ defaultValue: "a\r\nb", onValueChange })}`,
		);
		mount(html`${CodeEditor({ defaultValue: "a\nb", onValueChange })}`);
		await tick();
		expect(seen).toEqual([]);
	});
});

describe("after mounting", () => {
	it("follows a controlled value, and has no numbers when asked", () => {
		const value = signal("a");
		const view = mount(html`${CodeEditor({ value })}`);
		value("a\nb\nc");
		expect(field(view.host).value).toBe("a\nb\nc");
		expect(numbers(view.host)).toBe("1\n2\n3");
		const bare = mount(html`${CodeEditor({ lineNumbers: false })}`);
		expect(
			bare.host.querySelector('[data-slot="code-editor-gutter"]'),
		).toBeNull();
	});

	it("indents with a tab character without execCommand, and says so", async () => {
		const seen: string[] = [];
		const view = mount(
			html`${CodeEditor({ defaultValue: "a\nb", indentWith: "tab", onValueChange: (v) => seen.push(v) })}`,
		);
		await tick();
		const textarea = field(view.host);
		textarea.setSelectionRange(0, 3);
		textarea.dispatchEvent(press("Tab", { cancelable: true }));
		expect(textarea.value).toBe("\ta\n\tb");
		textarea.dispatchEvent(press("Tab", { shiftKey: true, cancelable: true }));
		expect(seen).toEqual(["\ta\n\tb", "a\nb"]);
	});

	it.each([{ disabled: true }, { readOnly: true }])(
		"takes no key when %o",
		async (props) => {
			const view = mount(
				html`${CodeEditor({ defaultValue: "  a", ...props })}`,
			);
			await tick();
			const textarea = field(view.host);
			for (const key of ["Tab", "Enter", "Escape"]) {
				const event = press(key, { cancelable: true });
				textarea.dispatchEvent(event);
				expect(event.defaultPrevented).toBe(false);
			}
			expect(textarea.value).toBe("  a");
		},
	);

	it("leaves no layer behind, and works again once remounted", async () => {
		for (let i = 0; i < 2; i += 1) {
			const view = mount(html`${CodeEditor({ defaultValue: "a" })}`);
			await tick();
			field(view.host).focus();
			await tick();
			expect(layerCount()).toBe(1);
			view.dispose();
			expect(layerCount()).toBe(0);
		}
	});
});

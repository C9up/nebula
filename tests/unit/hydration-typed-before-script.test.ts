/**
 * What the person typed or chose before the page's script ran, on the path a
 * real page takes: server render, then hydrate. A field given no value
 * belongs to the DOM, so hydration must not write over it.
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
import { Input } from "../../src/atoms/Input.js";
import { NativeSelect } from "../../src/atoms/NativeSelect.js";
import { Textarea } from "../../src/atoms/Textarea.js";
import {
	PromptInput,
	PromptInputSubmit,
	PromptInputTextarea,
} from "../../src/organisms/PromptInput.js";

afterEach(() => {
	document.body.innerHTML = "";
});

/** Server-render, let `before` act on the markup, then adopt it. */
function ssrThenHydrate(
	page: () => TemplateResult,
	before: (host: HTMLElement) => void = () => {},
): HTMLElement {
	const host = document.createElement("div");
	document.body.appendChild(host);
	resetIds();
	host.innerHTML = renderToString(page());
	before(host);
	hydrate(host, page);
	return host;
}

function element<T extends Element>(
	host: HTMLElement,
	selector: string,
	type: new () => T,
): T {
	const found = host.querySelector(selector);
	if (!(found instanceof type)) throw new Error(`no ${selector}`);
	return found;
}

const options = [
	{ value: "fr", label: "French" },
	{ value: "de", label: "German" },
];

describe("nebula > hydration > typed before the script", () => {
	it("keeps the text typed into an Input with no value", () => {
		const host = ssrThenHydrate(
			() => html`<form>${Input({ name: "email" })}</form>`,
			(root) => {
				element(root, "input", HTMLInputElement).value = "ana@example.ch";
			},
		);
		expect(element(host, "input", HTMLInputElement).value).toBe(
			"ana@example.ch",
		);
	});

	it("keeps the text typed into a Textarea with no value", () => {
		const host = ssrThenHydrate(
			() => html`<form>${Textarea({ name: "note" })}</form>`,
			(root) => {
				element(root, "textarea", HTMLTextAreaElement).value = "Hello";
			},
		);
		expect(element(host, "textarea", HTMLTextAreaElement).value).toBe("Hello");
	});

	it("keeps the option chosen in a NativeSelect with no value", () => {
		const host = ssrThenHydrate(
			() => html`<form>${NativeSelect({ name: "language", options })}</form>`,
			(root) => {
				element(root, "select", HTMLSelectElement).value = "de";
			},
		);
		expect(element(host, "select", HTMLSelectElement).value).toBe("de");
	});

	it("still drives a field given a value", () => {
		const email = signal("first@example.ch");
		const language = signal<string | undefined>("fr");
		const host = ssrThenHydrate(
			() =>
				html`<form>${Input({ name: "email", value: email })}${NativeSelect({
					name: "language",
					value: language,
					options,
				})}</form>`,
		);
		expect(element(host, "input", HTMLInputElement).value).toBe(
			"first@example.ch",
		);
		email("second@example.ch");
		language("de");
		expect(element(host, "input", HTMLInputElement).value).toBe(
			"second@example.ch",
		);
		expect(element(host, "select", HTMLSelectElement).value).toBe("de");
	});

	it("disables an empty PromptInput's send button once hydrated", () => {
		const host = ssrThenHydrate(() =>
			PromptInput({
				onSubmit: () => {},
				children: () =>
					html`${PromptInputTextarea({ label: "Message" })}${PromptInputSubmit({})}`,
			}),
		);
		expect(
			element(host, "button[type=submit]", HTMLButtonElement).disabled,
		).toBe(true);
	});
});

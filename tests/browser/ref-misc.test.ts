/**
 * Components that hold their elements by ref, on a page the server rendered
 * and the browser hydrated: the ids of the two differ, and they still work.
 */

import "../../nebula.css";
import { component, html, hydrate, renderToString, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { FileDropzone } from "../../src/organisms/FileDropzone.js";
import {
	MessageAction,
	MessageActions,
} from "../../src/organisms/MessageActions.js";
import {
	PromptInput,
	PromptInputButton,
	PromptInputTextarea,
	usePromptInputAttachments,
} from "../../src/organisms/PromptInput.js";
import {
	WebPreview,
	WebPreviewNavigation,
	WebPreviewUrl,
} from "../../src/organisms/WebPreview.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
	host = document.createElement("div");
	document.body.appendChild(host);
});

afterEach(() => {
	dispose?.();
	dispose = undefined;
	host.remove();
});

function hydrated(view: () => unknown): void {
	const Page = component(() => html`<div>${view()}</div>`);
	host.innerHTML = renderToString(Page());
	dispose = hydrate(host, Page);
}

function find<T extends HTMLElement>(selector: string): T {
	const found = host.querySelector<T>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

describe("after hydration, with ids that differ", () => {
	it("PromptInput opens its file dialog", async () => {
		const Attach = component(() => {
			const files = usePromptInputAttachments();
			return PromptInputButton({
				label: "Attach",
				onClick: () => files.openFileDialog(),
			});
		});
		hydrated(() =>
			PromptInput({
				onSubmit: () => {},
				children: () => html`${PromptInputTextarea({})}${Attach({})}`,
			}),
		);
		const clicked = vi.fn((event: Event) => event.preventDefault());
		find("input[type=file]").addEventListener("click", clicked);
		await userEvent.click(find("button[aria-label=Attach]"));
		expect(clicked).toHaveBeenCalledOnce();
	});

	it("PromptInput takes what was typed before hydration", async () => {
		const sent = vi.fn();
		const Page = component(
			() =>
				html`<div>${PromptInput({
					onSubmit: (message) => sent(message.text),
					children: () => PromptInputTextarea({}),
				})}</div>`,
		);
		host.innerHTML = renderToString(Page());
		await userEvent.type(find("textarea"), "hello");
		dispose = hydrate(host, Page);
		find("textarea").focus();
		await userEvent.keyboard("{Enter}");
		expect(sent).toHaveBeenCalledExactlyOnceWith("hello");
	});

	it("MessageActions moves between its buttons with the arrows", async () => {
		hydrated(() =>
			MessageActions({
				children: html`${MessageAction({ label: "Retry", children: "R" })}${MessageAction({ label: "Like", children: "L" })}`,
			}),
		);
		find("button[aria-label=Retry]").focus();
		await userEvent.keyboard("{ArrowRight}");
		expect(document.activeElement).toBe(find("button[aria-label=Like]"));
		expect(find("button[aria-label=Retry]").tabIndex).toBe(-1);
	});

	it("WebPreviewUrl follows the address", () => {
		const url = signal("https://example.com/a");
		hydrated(() =>
			WebPreview({
				url: () => url(),
				children: () => WebPreviewNavigation({ children: WebPreviewUrl({}) }),
			}),
		);
		url("https://example.com/b");
		expect(find<HTMLInputElement>("input").value).toBe("https://example.com/b");
	});

	it("WebPreviewUrl keeps and reports what was typed before hydration", async () => {
		const typed = signal("");
		const Page = component(
			() =>
				html`<div>${WebPreview({
					children: () =>
						WebPreviewNavigation({
							children: WebPreviewUrl({
								value: () => typed(),
								onChange: (value) => typed(value),
							}),
						}),
				})}</div>`,
		);
		host.innerHTML = renderToString(Page());
		await userEvent.type(find("input"), "https://example.com");
		dispose = hydrate(host, Page);
		expect(find<HTMLInputElement>("input").value).toBe("https://example.com");
		expect(typed()).toBe("https://example.com");
	});

	it("FileDropzone takes a file and gives the input the focus back", async () => {
		hydrated(() => FileDropzone({ id: undefined, name: "files" }));
		const input = find<HTMLInputElement>("input[type=file]");
		await userEvent.upload(input, new File(["a"], "a.txt"));
		expect(find("[data-slot=file-dropzone-item]").textContent).toContain(
			"a.txt",
		);
		await userEvent.click(find("[data-slot=attachment-action]"));
		expect(document.activeElement).toBe(input);
		expect(host.querySelector("[data-slot=file-dropzone-item]")).toBeNull();
	});
});

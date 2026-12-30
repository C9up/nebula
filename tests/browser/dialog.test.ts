/**
 * Dialog on a page the server rendered, in Chromium: real keys, real clicks and
 * the browser's own focus. The trigger and the panel are reached through refs,
 * which only hold them once the page is hydrated.
 */

import "../../nebula.css";
import { component, html, hydrate, renderToString, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
	Dialog,
	DialogClose,
	DialogContent,
	type DialogContentProps,
	DialogTitle,
	DialogTrigger,
} from "../../src/organisms/Dialog.js";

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

function find(selector: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

const panel = () => find("[data-slot=dialog-content]");
const closed = () =>
	vi.waitFor(() =>
		expect(document.querySelector("[data-slot=dialog-content]")).toBeNull(),
	);

const open = signal(false);

function hydrated(content: Omit<DialogContentProps, "children"> = {}): void {
	open(false);
	const Page = component(
		() =>
			html`<button id="behind">Behind</button>${Dialog({
				open: () => open(),
				onOpenChange: (next) => open(next),
				children: () =>
					html`${DialogTrigger({ children: "Edit" })}${DialogContent({
						...content,
						showCloseButton: false,
						children: () =>
							html`${DialogTitle({ children: "Edit" })}<input id="first">${DialogClose({ children: "Cancel" })}`,
					})}`,
			})}`,
	);
	host.innerHTML = renderToString(Page());
	const trigger = find("[data-slot=dialog-trigger]");
	dispose = hydrate(host, Page);
	expect(find("[data-slot=dialog-trigger]")).toBe(trigger);
}

describe("a hydrated Dialog", () => {
	it("traps the focus, closes on Escape and gives the focus back", async () => {
		hydrated();
		const trigger = find("[data-slot=dialog-trigger]");
		await userEvent.click(trigger);
		expect(document.activeElement).toBe(find("#first"));

		await userEvent.keyboard("{Tab}");
		expect(document.activeElement).toBe(find("[data-slot=dialog-close]"));
		await userEvent.keyboard("{Tab}");
		expect(document.activeElement).toBe(find("#first"));
		await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
		expect(document.activeElement).toBe(find("[data-slot=dialog-close]"));
		find("#behind").focus();
		expect(panel().contains(document.activeElement)).toBe(true);

		await userEvent.keyboard("{Escape}");
		expect(document.activeElement).toBe(trigger);
		await closed();
	});

	it("a click in the panel keeps it, one on the backdrop closes it", async () => {
		hydrated();
		await userEvent.click(find("[data-slot=dialog-trigger]"));
		await userEvent.click(find("[data-slot=dialog-title]"));
		expect(panel().dataset.state).toBe("open");
		await userEvent.click(find("[data-slot=dialog-overlay]"), {
			position: { x: 5, y: 5 },
		});
		await closed();
		expect(open()).toBe(false);
	});

	it("keeps a decision that must be made", async () => {
		hydrated({ dismissOnOutside: false, dismissOnEscape: false });
		await userEvent.click(find("[data-slot=dialog-trigger]"));
		await userEvent.keyboard("{Escape}");
		await userEvent.click(find("[data-slot=dialog-overlay]"), {
			position: { x: 5, y: 5 },
		});
		expect(panel().dataset.state).toBe("open");
	});

	it("opened by the app, gives the focus to its trigger; opens again", async () => {
		hydrated();
		open(true);
		expect(document.activeElement).toBe(find("#first"));
		await userEvent.click(find("[data-slot=dialog-close]"));
		expect(document.activeElement).toBe(find("[data-slot=dialog-trigger]"));
		await closed();

		await userEvent.keyboard("{Enter}");
		expect(document.activeElement).toBe(find("#first"));
		dispose?.();
		dispose = undefined;
		expect(document.querySelector("[data-nebula-portal]")).toBeNull();
	});
});

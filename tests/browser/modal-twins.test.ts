/**
 * The modals built like Dialog, on a page the server rendered, in Chromium:
 * AlertDialog, Sheet, Drawer and CommandDialog reach their trigger and panel
 * through refs, so ids that differ between the server and the browser change
 * nothing.
 */

import "../../nebula.css";
import {
	component,
	html,
	hydrate,
	renderToString,
	type TemplateResult,
} from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { uid } from "../../src/lib/id.js";
import {
	AlertDialog,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "../../src/organisms/AlertDialog.js";
import { CommandInput } from "../../src/organisms/Command.js";
import { CommandDialog } from "../../src/organisms/CommandDialog.js";
import {
	Drawer,
	DrawerContent,
	DrawerTitle,
	DrawerTrigger,
} from "../../src/organisms/Drawer.js";
import {
	Sheet,
	SheetContent,
	SheetTitle,
	SheetTrigger,
} from "../../src/organisms/Sheet.js";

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

/**
 * Render on the "server", then hydrate. The server pass mints one id more than
 * the browser does, so every later id differs between the two.
 */
function hydrated(parts: () => TemplateResult): void {
	let server = true;
	const Page = component(() => {
		if (server) uid("server-only");
		return html`<button id="behind">Behind</button>${parts()}`;
	});
	host.innerHTML = renderToString(Page());
	server = false;
	dispose = hydrate(host, Page);
}

const inputs = () => html`<input id="first"><input id="second">`;

const cases: {
	name: string;
	slot: string;
	/** Where the focus lands, then every other Tab stop. */
	stops: string[];
	page: () => TemplateResult;
}[] = [
	{
		name: "AlertDialog",
		slot: "alert-dialog",
		stops: ["[data-slot=alert-dialog-cancel]", "#first", "#second"],
		page: () =>
			html`${AlertDialog({
				children: () =>
					html`${AlertDialogTrigger({ children: "Delete" })}${AlertDialogContent(
						{
							children: () =>
								html`${AlertDialogTitle({ children: "Delete?" })}${inputs()}${AlertDialogCancel({ children: "Cancel" })}`,
						},
					)}`,
			})}`,
	},
	{
		name: "Sheet",
		slot: "sheet",
		stops: ["#first", "#second", "[data-slot=sheet-close]"],
		page: () =>
			html`${Sheet({
				children: () =>
					html`${SheetTrigger({ children: "Edit" })}${SheetContent({
						children: () =>
							html`${SheetTitle({ children: "Edit" })}${inputs()}`,
					})}`,
			})}`,
	},
	{
		name: "Drawer",
		slot: "drawer",
		stops: ["#first", "#second"],
		page: () =>
			html`${Drawer({
				children: () =>
					html`${DrawerTrigger({ children: "Edit" })}${DrawerContent({
						children: () =>
							html`${DrawerTitle({ children: "Edit" })}${inputs()}`,
					})}`,
			})}`,
	},
];

describe.each(cases)("a hydrated $name", ({ slot, stops, page }) => {
	it("traps the focus, closes on Escape and gives the focus back", async () => {
		hydrated(page);
		const trigger = find(`[data-slot=${slot}-trigger]`);
		await userEvent.click(trigger);
		const content = `[data-slot=${slot}-content]`;
		for (const stop of [...stops, stops[0] ?? ""]) {
			expect(document.activeElement).toBe(find(stop));
			await userEvent.keyboard("{Tab}");
		}
		find("#behind").focus();
		expect(find(content).contains(document.activeElement)).toBe(true);

		await userEvent.keyboard("{Escape}");
		expect(document.activeElement).toBe(trigger);
		await vi.waitFor(() => expect(document.querySelector(content)).toBeNull());
	});
});

describe("a hydrated CommandDialog", () => {
	it("opens on its shortcut, traps, closes on Escape and gives the focus back", async () => {
		hydrated(
			() =>
				html`${CommandDialog({ shortcut: "k", children: () => CommandInput({}) })}`,
		);
		const behind = find("#behind");
		behind.focus();
		await userEvent.keyboard("{Control>}k{/Control}");
		const content = "[data-slot=command-dialog]";
		const input = find(`${content} input`);
		expect(document.activeElement).toBe(input);
		await userEvent.keyboard("{Tab}");
		expect(document.activeElement).toBe(input);

		await userEvent.keyboard("{Escape}");
		expect(document.activeElement).toBe(behind);
		await vi.waitFor(() => expect(document.querySelector(content)).toBeNull());
	});
});

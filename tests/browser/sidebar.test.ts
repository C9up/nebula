/**
 * What a `Sidebar` holds, in Chromium: it works in the column and in the phone
 * drawer, and after the window went from one to the other.
 */

import "../../nebula.css";
import { html, render } from "@c9up/aurora";
import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "../../src/organisms/DropdownMenu.js";
import {
	Sidebar,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarProvider,
	SidebarTrigger,
} from "../../src/organisms/Sidebar.js";

let host: HTMLElement;
let cleanup: (() => void) | undefined;

beforeEach(() => {
	host = document.createElement("div");
	document.body.appendChild(host);
});

afterEach(() => {
	cleanup?.();
	host.remove();
});

const wait = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

const button = (text: string): HTMLElement => {
	const found = [...document.querySelectorAll<HTMLElement>("button")].find(
		(element) => element.textContent?.trim() === text,
	);
	if (found === undefined) throw new Error(`no button ${text}`);
	return found;
};

function mount(): void {
	cleanup = render(
		SidebarProvider({
			children: () =>
				html`${Sidebar({
					children: () =>
						html`${SidebarMenu({
							children: SidebarMenuItem({
								children: SidebarMenuButton({ href: "#a", children: "Home" }),
							}),
						})}${DropdownMenu({
							children: () =>
								html`${DropdownMenuTrigger({ children: "Account" })}${DropdownMenuContent(
									{
										children: () => DropdownMenuItem({ children: "Sign out" }),
									},
								)}`,
						})}`,
				})}${SidebarTrigger({})}`,
		}),
		host,
	);
}

async function expectMenuOpens(): Promise<void> {
	const trigger = button("Account");
	await page.elementLocator(trigger).click();
	await wait(200);
	expect(trigger.getAttribute("aria-expanded")).toBe("true");
	expect(document.querySelector("[role=menuitem]")?.textContent).toContain(
		"Sign out",
	);
	document.activeElement?.dispatchEvent(
		new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
	);
	await wait(200);
}

const openDrawer = async (): Promise<void> => {
	document.querySelector<HTMLElement>("[data-slot=sidebar-trigger]")?.click();
	await wait(400);
};

it("opens a menu in the phone drawer", async () => {
	await page.viewport(390, 700);
	mount();
	await wait(100);
	await openDrawer();
	await expectMenuOpens();
});

it("opens a menu in the column, then in the drawer, then in the column", async () => {
	await page.viewport(1200, 700);
	mount();
	await wait(100);
	await expectMenuOpens();
	await page.viewport(390, 700);
	await wait(200);
	await openDrawer();
	await expectMenuOpens();
	await page.viewport(1200, 700);
	await wait(400);
	await expectMenuOpens();
});

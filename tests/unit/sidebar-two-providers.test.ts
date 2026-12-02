/**
 * Two sidebars on one page: a left menu and a right-hand information panel.
 *
 * Each provider keeps its state in its own cookie, so closing the panel
 * leaves the menu open, and only the provider that keeps the shortcut
 * answers cmd/ctrl + B.
 */

import { html } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	Sidebar,
	type SidebarApi,
	SidebarInset,
	SidebarProvider,
	SidebarTrigger,
	sidebarCollapsed,
	sidebarState,
	useSidebar,
} from "../../src/organisms/Sidebar.js";
import { type Mounted, mount } from "./helpers.js";

const PANEL_COOKIE = "nebula:panel";

let view: Mounted | undefined;

beforeEach(() => {
	// A wide window: the shortcut folds the column, not the phone's drawer.
	vi.stubGlobal("matchMedia", (query: string) => ({
		matches: false,
		media: query,
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
});

afterEach(() => {
	view?.dispose();
	view = undefined;
	vi.unstubAllGlobals();
	sidebarState()(true);
	sidebarState(true, PANEL_COOKIE)(true);
});

function stateOf(side: "left" | "right"): string | null | undefined {
	return document
		.querySelector(`[data-slot='sidebar'][data-side='${side}']`)
		?.getAttribute("data-state");
}

function triggerOf(name: string): HTMLButtonElement | null {
	return document.querySelector<HTMLButtonElement>(
		`button[aria-label='${name}']`,
	);
}

function pressShortcut(): void {
	document.dispatchEvent(
		new KeyboardEvent("keydown", { key: "b", ctrlKey: true, bubbles: true }),
	);
}

function page(panelShortcut: boolean): SidebarApi {
	let panel: SidebarApi | undefined;
	view = mount(
		SidebarProvider({
			children: () =>
				html`${Sidebar({ label: "Menu" })}${SidebarInset({
					children: SidebarProvider({
						cookie: PANEL_COOKIE,
						shortcut: panelShortcut,
						children: () => {
							panel = useSidebar();
							return html`${SidebarTrigger({ label: "Toggle panel" })}${Sidebar(
								{ side: "right", collapsible: "offcanvas", label: "Details" },
							)}`;
						},
					}),
				})}`,
		}),
	);
	if (panel === undefined) throw new Error("the panel provider did not run");
	return panel;
}

describe("Sidebar > two providers on one page", () => {
	it("closes the right panel and leaves the left menu open", () => {
		page(false);
		expect(stateOf("left")).toBe("expanded");
		expect(stateOf("right")).toBe("expanded");

		triggerOf("Toggle panel")?.click();

		expect(stateOf("right")).toBe("collapsed");
		expect(stateOf("left")).toBe("expanded");
		expect(sidebarCollapsed(PANEL_COOKIE)).toBe(true);
		expect(sidebarCollapsed()).toBe(false);
	});

	it("closes the panel from useSidebar().setOpen without folding the menu", () => {
		const panel = page(false);
		panel.setOpen(false);
		expect(stateOf("right")).toBe("collapsed");
		expect(stateOf("left")).toBe("expanded");
	});

	it("keeps each state in its own cookie", () => {
		page(false);
		triggerOf("Toggle panel")?.click();
		const cookies = document.cookie;
		expect(cookies).toContain(`${encodeURIComponent(PANEL_COOKIE)}=`);
		expect(sidebarState(true, PANEL_COOKIE)()).toBe(false);
		expect(sidebarState()()).toBe(true);
	});

	it("toggles only the provider that keeps the shortcut", () => {
		page(false);
		pressShortcut();
		expect(stateOf("left")).toBe("collapsed");
		expect(stateOf("right")).toBe("expanded");
		pressShortcut();
		expect(stateOf("left")).toBe("expanded");
		expect(stateOf("right")).toBe("expanded");
	});

	it("binds the shortcut on every provider that does not opt out", () => {
		page(true);
		pressShortcut();
		expect(stateOf("left")).toBe("collapsed");
		expect(stateOf("right")).toBe("collapsed");
	});
});

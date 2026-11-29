/**
 * `mobileBreakpoint` moves the width under which the column becomes a sheet:
 * a sidebar in a frame narrower than 768 px can keep its desktop layout.
 */

import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Sidebar,
	SidebarProvider,
	useSidebar,
} from "../../src/organisms/Sidebar.js";
import { mount } from "./helpers.js";

const queries: string[] = [];

function window(width: number): void {
	vi.stubGlobal("matchMedia", (query: string) => {
		queries.push(query);
		const limit = Number(/max-width: (\d+)px/u.exec(query)?.[1] ?? "0");
		return {
			matches: width <= limit,
			media: query,
			addEventListener: () => {},
			removeEventListener: () => {},
		};
	});
}

afterEach(() => {
	vi.unstubAllGlobals();
	queries.length = 0;
	document.body.innerHTML = "";
});

function mobileAt(width: number, breakpoint?: number): boolean | undefined {
	window(width);
	let api: ReturnType<typeof useSidebar> | undefined;
	const view = mount(
		SidebarProvider({
			...(breakpoint === undefined ? {} : { mobileBreakpoint: breakpoint }),
			children: () => {
				api = useSidebar();
				return html`${Sidebar({})}`;
			},
		}),
	);
	const mobile = api?.isMobile();
	view.dispose();
	return mobile;
}

describe("Sidebar > mobileBreakpoint", () => {
	it("is shadcn's 768 px by default", () => {
		expect(mobileAt(700)).toBe(true);
		expect(queries).toContain("(max-width: 767px)");
	});

	it("keeps the desktop column above a lower breakpoint", () => {
		expect(mobileAt(700, 640)).toBe(false);
		expect(queries).toContain("(max-width: 639px)");
		expect(mobileAt(600, 640)).toBe(true);
	});

	it("drops the md: hiding when the breakpoint is not 768 px", () => {
		window(700);
		mount(
			SidebarProvider({
				mobileBreakpoint: 640,
				children: () => html`${Sidebar({})}`,
			}),
		);
		const container = document.querySelector("[data-slot=sidebar-container]");
		expect(container?.classList.contains("flex")).toBe(true);
		expect(container?.classList.contains("hidden")).toBe(false);
	});

	it("keeps shadcn's md: classes at the default breakpoint", () => {
		window(1024);
		mount(SidebarProvider({ children: () => html`${Sidebar({})}` }));
		const container = document.querySelector("[data-slot=sidebar-container]");
		expect(container?.classList.contains("hidden")).toBe(true);
		expect(container?.classList.contains("md:flex")).toBe(true);
	});
});

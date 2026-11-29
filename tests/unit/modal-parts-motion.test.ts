/**
 * The modal surfaces move as shadcn's do: the backdrop and the panel each carry
 * `data-state` and run their own exit.
 *
 * With the state on the portal's root alone, none of shadcn's classes, which
 * sit on the two parts, ever matched: a Sheet never slid, a Dialog never
 * zoomed, the whole surface only faded. And the sheet's slide classes were
 * built at runtime (`slide-in-from-${side}`), so Tailwind never generated
 * them at all.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import { drawerSlide, slideFrom } from "../../src/lib/motion.js";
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
import {
	Sidebar,
	SidebarContent,
	SidebarProvider,
} from "../../src/organisms/Sidebar.js";
import { onExitFinished } from "../../src/primitives/presence.js";
import { computedStyle, mount, portals, press } from "./helpers.js";

afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = "";
	document.head.innerHTML = "";
	document.body.style.cssText = "";
});

const one = (selector: string): HTMLElement | null =>
	document.querySelector<HTMLElement>(selector);

function defineKeyframes(name: string): void {
	const style = document.createElement("style");
	style.textContent = `@keyframes ${name} { to { opacity: 0 } }`;
	document.head.appendChild(style);
}

/** Every element animates `exit` for 300ms, next to a declared transition. */
function animateEverything(): void {
	defineKeyframes("exit");
	vi.spyOn(window, "getComputedStyle").mockReturnValue(
		computedStyle({
			animationName: "exit",
			animationDuration: "300ms",
			animationDelay: "0s",
			animationIterationCount: "1",
			transitionProperty: "transform",
			transitionDuration: "500ms",
			transitionDelay: "0s",
		}),
	);
}

function ended(element: HTMLElement | null, name = "exit"): void {
	const event = new Event("animationend");
	Object.defineProperty(event, "animationName", { value: name });
	element?.dispatchEvent(event);
}

function sheet() {
	return Sheet({
		children: () => html`
			${SheetTrigger({ children: "Open" })}
			${SheetContent({ side: "left", children: () => SheetTitle({ children: "Filters" }) })}
		`,
	});
}

describe("nebula > modal surfaces animate their parts", () => {
	it("puts the state on the backdrop and on the panel", () => {
		mount(sheet());
		one("[data-slot='sheet-trigger']")?.click();
		expect(one("[data-slot='sheet-overlay']")?.dataset.state).toBe("open");
		expect(one("[data-slot='sheet-content']")?.dataset.state).toBe("open");
	});

	it("hides each part as its own exit ends, and closes once both have", () => {
		mount(sheet());
		one("[data-slot='sheet-trigger']")?.click();
		animateEverything();
		document.dispatchEvent(press("Escape"));

		const overlay = one("[data-slot='sheet-overlay']");
		const panel = one("[data-slot='sheet-content']");
		expect(overlay?.dataset.state).toBe("closed");
		expect(panel?.dataset.state).toBe("closed");

		// The backdrop's fade is over; the panel still slides.
		ended(overlay);
		expect(overlay?.style.visibility).toBe("hidden");
		expect(panel?.style.visibility).toBe("");
		expect(portals()).toHaveLength(1);

		ended(panel);
		expect(portals()).toHaveLength(0);
	});

	it("shows the parts again when reopened during the exit", () => {
		mount(sheet());
		one("[data-slot='sheet-trigger']")?.click();
		animateEverything();
		document.dispatchEvent(press("Escape"));
		const overlay = one("[data-slot='sheet-overlay']");
		ended(overlay);

		one("[data-slot='sheet-trigger']")?.click();
		expect(overlay?.dataset.state).toBe("open");
		expect(overlay?.style.visibility).toBe("");
	});
});

describe("nebula > an exit animation is not held up by a transition", () => {
	it("ends on the animation, as Radix's Presence does", () => {
		// shadcn's sheet declares `transition` beside its exit animation. Closing
		// starts no transition, so waiting on one ran to the deadline while the
		// finished animation, which does not fill forwards, showed the panel
		// again at full strength.
		animateEverything();
		const element = document.createElement("div");
		document.body.append(element);
		const done = vi.fn();
		onExitFinished(element, done);
		ended(element);
		expect(done).toHaveBeenCalledOnce();
	});
});

describe("nebula > the slides are in the stylesheet", () => {
	const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
	const stylesheet = readFileSync(join(root, "nebula.css"), "utf8");
	const sides = ["top", "right", "bottom", "left"] as const;

	it.each(sides)("generates every class of the %s slide", (side) => {
		const tokens = `${slideFrom(side)} ${drawerSlide(side)}`.split(" ");
		const missing = tokens.filter(
			(token) => !stylesheet.includes(`.${CSS.escape(token)}`),
		);
		expect(missing).toEqual([]);
	});
});

describe("nebula > Drawer from another edge", () => {
	it("pins the panel to that edge, slides from it, and has no handle", () => {
		mount(
			Drawer({
				direction: "right",
				children: () => html`
					${DrawerTrigger({ children: "Open" })}
					${DrawerContent({ children: () => DrawerTitle({ children: "Details" }) })}
				`,
			}),
		);
		one("[data-slot='drawer-trigger']")?.click();
		const panel = one("[data-slot='drawer-content']");
		expect(panel?.dataset.direction).toBe("right");
		expect(panel?.className).toContain("right-0");
		expect(panel?.dataset.vaulDrawerDirection).toBe("right");
		expect(panel?.className).toContain("data-open:slide-in-from-right");
		expect(one("[data-slot='drawer-handle']")).toBeNull();
	});
});

describe("nebula > Sidebar on a wide screen", () => {
	it("is a gap in the layout and a fixed column, as shadcn's", () => {
		const view = mount(
			SidebarProvider({
				children: () =>
					Sidebar({
						variant: "floating",
						collapsible: "offcanvas",
						children: () => SidebarContent({ children: "Menu" }),
					}),
			}),
		);
		const nav = view.host.querySelector<HTMLElement>("nav[data-slot=sidebar]");
		expect(nav?.dataset.variant).toBe("floating");
		expect(nav?.querySelector("[data-slot=sidebar-gap]")).not.toBeNull();
		const container = nav?.querySelector<HTMLElement>(
			"[data-slot=sidebar-container]",
		);
		expect(container?.className).toContain("fixed");
		expect(container?.textContent).toContain("Menu");
	});
});

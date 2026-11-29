/**
 * Behaviours the overlays take from Radix, checked one by one: where a
 * select's list opens, when a tooltip gives way to a click, how the menubar
 * is one tab stop, the navigation menu's timings and its panel's place, a
 * date picker that is not modal, the hover card's gap and the command
 * palette's description.
 */

import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommandDialog } from "../../src/organisms/CommandDialog.js";
import { DatePicker } from "../../src/organisms/DatePicker.js";
import {
	HoverCard,
	HoverCardContent,
	HoverCardTrigger,
} from "../../src/organisms/HoverCard.js";
import {
	Menubar,
	MenubarContent,
	MenubarItem,
	MenubarMenu,
	MenubarTrigger,
} from "../../src/organisms/Menubar.js";
import {
	NavigationMenu,
	NavigationMenuContent,
	NavigationMenuItem,
	NavigationMenuList,
	NavigationMenuTrigger,
} from "../../src/organisms/NavigationMenu.js";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "../../src/organisms/Select.js";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "../../src/organisms/Tooltip.js";
import { mount, portalContent, portals } from "./helpers.js";

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	document.body.innerHTML = "";
});

const one = (selector: string): HTMLElement => {
	const found = document.querySelector<HTMLElement>(selector);
	if (found === null) throw new Error(`nothing matches ${selector}`);
	return found;
};

function rect(x: number, y: number, width: number, height: number): DOMRect {
	return DOMRect.fromRect({ x, y, width, height });
}

describe("Select > position", () => {
	function fruits(position?: "item-aligned" | "popper") {
		return mount(
			Select({
				children: () => html`
					${SelectTrigger({ children: SelectValue({ placeholder: "Pick" }) })}
					${SelectContent({
						position,
						children: () => html`
							${SelectItem({ value: "apple", children: "Apple" })}
							${SelectItem({ value: "banana", children: "Banana" })}
						`,
					})}
				`,
			}),
		);
	}

	it("lays the list over its trigger by default, with no open animation", () => {
		const view = fruits();
		one("[data-slot=select-trigger]").click();
		const list = portalContent();
		const wrapper = portals()[0];
		expect(list?.getAttribute("data-align-trigger")).toBe("true");
		// Radix's item-aligned wrapper: a fixed column the list fills, held a
		// margin off the viewport's edges, and no side to slide in from.
		expect(wrapper?.style.position).toBe("fixed");
		expect(wrapper?.style.flexDirection).toBe("column");
		expect(wrapper?.style.margin).toBe("10px 0px");
		expect(wrapper?.style.height).not.toBe("");
		expect(list?.getAttribute("data-side")).toBeNull();
		view.dispose();
	});

	it("puts the option's text where the value's text is", () => {
		const view = fruits();
		const trigger = one("[data-slot=select-trigger]");
		trigger.getBoundingClientRect = () => rect(200, 300, 160, 32);
		one("[data-slot=select-value]").getBoundingClientRect = () =>
			rect(210, 308, 80, 16);
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
			function (this: HTMLElement) {
				if (this.matches("[data-slot=select-content]"))
					return rect(0, 0, 150, 64);
				// The option's text starts 6px into the list.
				if (this.parentElement?.matches("[data-slot=select-item]") === true)
					return rect(6, 4, 60, 16);
				return rect(0, 0, 0, 0);
			},
		);
		trigger.click();
		// 210 (the value's text) - 6 (the text's offset in the list).
		expect(portals()[0]?.style.left).toBe("204px");
		view.dispose();
	});

	it("opens below the trigger as a popover with `position: 'popper'`", () => {
		const view = fruits("popper");
		one("[data-slot=select-trigger]").click();
		const list = portalContent();
		expect(list?.getAttribute("data-align-trigger")).toBe("false");
		expect(list?.getAttribute("data-side")).toBe("bottom");
		expect(portals()[0]?.style.minWidth).toBe("max-content");
		view.dispose();
	});
});

describe("Tooltip > a press on its trigger", () => {
	function tip() {
		return mount(
			Tooltip({
				children: () => html`
					${TooltipTrigger({ children: html`<button id="tip">Hover</button>` })}
					${TooltipContent({ children: "Add to library" })}
				`,
			}),
		);
	}

	it("closes it, and the focus the press gives does not reopen it", () => {
		const view = tip();
		const button = one("#tip");
		button.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
		expect(one("[data-slot=tooltip-trigger]").getAttribute("data-state")).toBe(
			"open",
		);
		button.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
		button.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
		expect(one("[data-slot=tooltip-trigger]").getAttribute("data-state")).toBe(
			"closed",
		);
		document.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
		view.dispose();
	});

	it("closes it on a click, as Enter on the control does", () => {
		const view = tip();
		const button = one("#tip");
		button.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
		button.click();
		expect(one("[data-slot=tooltip-trigger]").getAttribute("data-state")).toBe(
			"closed",
		);
		view.dispose();
	});
});

describe("Menubar > the bar is one tab stop", () => {
	it("leaves only the focused trigger in the tab order", () => {
		const menu = (label: string) =>
			MenubarMenu({
				children: () => html`
					${MenubarTrigger({ children: label })}
					${MenubarContent({ children: () => MenubarItem({ children: "New" }) })}
				`,
			});
		const view = mount(
			Menubar({ children: () => html`${menu("File")}${menu("Edit")}` }),
		);
		const [file, edit] = [
			...document.querySelectorAll<HTMLElement>("[data-slot=menubar-trigger]"),
		];
		expect(file?.getAttribute("tabindex")).toBe("0");
		expect(edit?.getAttribute("tabindex")).toBe("-1");
		edit?.focus();
		expect(file?.getAttribute("tabindex")).toBe("-1");
		expect(edit?.getAttribute("tabindex")).toBe("0");
		view.dispose();
	});
});

describe("NavigationMenu > Radix's timings and viewport", () => {
	function nav() {
		const item = (label: string) =>
			NavigationMenuItem({
				children: () => html`
					${NavigationMenuTrigger({ children: label })}
					${NavigationMenuContent({ children: () => html`<p>${label}</p>` })}
				`,
			});
		return mount(
			NavigationMenu({
				children: () =>
					NavigationMenuList({ children: html`${item("One")}${item("Two")}` }),
			}),
		);
	}

	const triggers = (): HTMLElement[] => [
		...document.querySelectorAll<HTMLElement>(
			"[data-slot=navigation-menu-trigger]",
		),
	];

	it("opens after 200ms of hover, and the next one at once while one is open", () => {
		vi.useFakeTimers();
		const view = nav();
		const [first, second] = triggers();
		first?.dispatchEvent(new MouseEvent("pointerenter"));
		vi.advanceTimersByTime(199);
		expect(first?.getAttribute("data-state")).toBe("closed");
		vi.advanceTimersByTime(1);
		expect(first?.getAttribute("data-state")).toBe("open");
		first?.dispatchEvent(new MouseEvent("pointerleave"));
		second?.dispatchEvent(new MouseEvent("pointerenter"));
		expect(second?.getAttribute("data-state")).toBe("open");
		view.dispose();
	});

	it("closes 150ms after the pointer leaves", () => {
		vi.useFakeTimers();
		const view = nav();
		const [first] = triggers();
		first?.click();
		first?.dispatchEvent(new MouseEvent("pointerleave"));
		vi.advanceTimersByTime(149);
		expect(first?.getAttribute("data-state")).toBe("open");
		vi.advanceTimersByTime(1);
		expect(first?.getAttribute("data-state")).toBe("closed");
		view.dispose();
	});

	it("draws the panel under the bar's start edge, not under its trigger", () => {
		const view = nav();
		one("[data-slot=navigation-menu]").getBoundingClientRect = () =>
			rect(40, 10, 300, 36);
		const [, second] = triggers();
		if (second === undefined) throw new Error("no trigger");
		second.getBoundingClientRect = () => rect(160, 10, 80, 36);
		second.click();
		expect(portals()[0]?.style.left).toBe("40px");
		view.dispose();
	});
});

describe("DatePicker > not modal", () => {
	it("closes when focus leaves it, rather than holding it", () => {
		const view = mount(
			html`${DatePicker({})}<button id="after">After</button>`,
		);
		one("[data-slot=date-picker-trigger]").click();
		expect(portals()).toHaveLength(1);
		const after = one("#after");
		after.focus();
		after.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
		expect(
			one("[data-slot=date-picker-trigger]").getAttribute("aria-expanded"),
		).toBe("false");
		view.dispose();
	});

	it("says the date in full, with the placeholder muted through data-empty", () => {
		const view = mount(
			DatePicker({ locale: "en-US", defaultValue: new Date(2026, 10, 29) }),
		);
		const trigger = one("[data-slot=date-picker-trigger]");
		expect(trigger.textContent).toContain("November 29, 2026");
		expect(trigger.getAttribute("data-empty")).toBe("false");
		view.dispose();
	});
});

describe("HoverCard > nova's gap", () => {
	it("sits 4px off its trigger", () => {
		const view = mount(
			HoverCard({
				open: () => true,
				children: () => html`
					${HoverCardTrigger({ children: "@nextjs" })}
					${HoverCardContent({ children: "The React Framework" })}
				`,
			}),
		);
		// jsdom lays the trigger out as an empty box at the origin, so the card's
		// top is the gap alone.
		expect(portals()[0]?.style.top).toBe("4px");
		view.dispose();
	});
});

describe("CommandDialog > described as nova's", () => {
	it("describes the palette even when no description is given", () => {
		const view = mount(CommandDialog({ defaultOpen: true }));
		const dialog = one("[data-slot=command-dialog]");
		const described = dialog.getAttribute("aria-describedby");
		expect(described).not.toBeNull();
		expect(document.getElementById(described ?? "")?.textContent).toBe(
			"Search for a command to run...",
		);
		view.dispose();
	});
});

/**
 * The anchored surfaces on a page the server rendered with other ids than the
 * browser mints, in Chromium: each opens, sits on its anchor and gives the focus
 * back, because it reaches its elements through refs.
 */

import "../../nebula.css";
import { component, html, hydrate, renderToString } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { uid } from "../../src/lib/id.js";
import { ColorPicker } from "../../src/organisms/ColorPicker.js";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuSub,
	ContextMenuSubContent,
	ContextMenuSubTrigger,
	ContextMenuTrigger,
} from "../../src/organisms/ContextMenu.js";
import { DatePicker } from "../../src/organisms/DatePicker.js";
import { DateRangePicker } from "../../src/organisms/DateRangePicker.js";
import { DateTimePicker } from "../../src/organisms/DateTimePicker.js";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from "../../src/organisms/DropdownMenu.js";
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
	NavigationMenuLink,
	NavigationMenuList,
	NavigationMenuTrigger,
} from "../../src/organisms/NavigationMenu.js";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "../../src/organisms/Popover.js";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "../../src/organisms/Tooltip.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
	host = document.createElement("div");
	// Room on every side, so no surface has to flip or shift.
	host.style.padding = "100px 0 0 40px";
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

const gone = (slot: string) =>
	vi.waitFor(() =>
		expect(document.querySelector(`[data-slot=${slot}]`)).toBeNull(),
	);

/** Render on the server with ids the browser will not mint, then hydrate. */
function hydrated(view: () => unknown, before?: () => void): void {
	let server = true;
	const Page = component(() => {
		if (server) for (let spent = 0; spent < 7; spent++) uid("spent");
		return html`<div>${view()}</div>`;
	});
	host.innerHTML = renderToString(Page());
	server = false;
	before?.();
	dispose = hydrate(host, Page);
}

/** The panel starts under its anchor, lined up with its start edge. */
async function under(slot: string, anchor: Element, shift = 0): Promise<void> {
	await vi.waitFor(() => {
		const panel = find(`[data-slot=${slot}]`);
		// The host carries the position; the panel itself zooms in.
		const box = panel.parentElement?.firstElementChild?.parentElement;
		const at = box?.getBoundingClientRect();
		const from = anchor.getBoundingClientRect();
		expect(at?.top).toBeGreaterThanOrEqual(from.bottom - 1);
		expect(at?.top).toBeLessThan(from.bottom + 20);
		expect(Math.abs((at?.left ?? 0) - from.left - shift)).toBeLessThan(2);
	});
}

describe("hydrated anchored surfaces", () => {
	it("Popover", async () => {
		hydrated(() =>
			Popover({
				children: () =>
					html`${PopoverTrigger({ children: "Open" })}${PopoverContent({
						align: "start",
						modal: true,
						children: () => html`<input>`,
					})}`,
			}),
		);
		const trigger = find("[data-slot=popover-trigger]");
		await userEvent.click(trigger);
		await under("popover-content", trigger);
		await userEvent.keyboard("{Escape}");
		expect(document.activeElement).toBe(trigger);
		await gone("popover-content");
	});

	it("Tooltip", async () => {
		hydrated(() =>
			Tooltip({
				children: () =>
					html`${TooltipTrigger({ children: html`<button>Save</button>` })}${TooltipContent({ children: "Saves" })}`,
			}),
		);
		const button = find("[data-slot=tooltip-trigger] button");
		await userEvent.tab();
		expect(document.activeElement).toBe(button);
		await vi.waitFor(() => {
			const panel = find("[data-slot=tooltip-content]");
			const from = button.getBoundingClientRect();
			expect(panel.getBoundingClientRect().bottom).toBeLessThan(from.top + 4);
			expect(button.getAttribute("aria-describedby")).toBe(panel.id);
			// The arrow was found and placed along the edge.
			expect(find("[data-slot=tooltip-arrow]").style.left).not.toBe("");
		});
		await userEvent.keyboard("{Escape}");
		expect(document.activeElement).toBe(button);
		await gone("tooltip-content");
		expect(button.hasAttribute("aria-describedby")).toBe(false);
	});

	it("HoverCard", async () => {
		hydrated(() =>
			HoverCard({
				openDelay: 0,
				children: () =>
					html`${HoverCardTrigger({ href: "#card", children: "@nebula" })}${HoverCardContent({ align: "start", children: html`<a href="#in">In</a>` })}`,
			}),
		);
		const link = find("[data-slot=hover-card-trigger]");
		await userEvent.tab();
		expect(document.activeElement).toBe(link);
		await vi.waitFor(() => find("[data-slot=hover-card-content]"));
		await under("hover-card-content", link);
		await userEvent.keyboard("{Tab}");
		expect(document.activeElement).toBe(
			find("[data-slot=hover-card-content] a"),
		);
		await userEvent.keyboard("{Escape}");
		expect(document.activeElement).toBe(link);
		await gone("hover-card-content");
	});

	it("DropdownMenu", async () => {
		hydrated(() =>
			DropdownMenu({
				children: () =>
					html`${DropdownMenuTrigger({ children: "Open" })}${DropdownMenuContent(
						{ children: () => DropdownMenuItem({ children: "Profile" }) },
					)}`,
			}),
		);
		const trigger = find("[data-slot=dropdown-menu-trigger]");
		trigger.focus();
		await userEvent.keyboard("{ArrowDown}");
		expect(document.activeElement).toBe(find("[data-slot=dropdown-menu-item]"));
		await under("dropdown-menu-content", trigger);
		await userEvent.keyboard("{Escape}");
		expect(document.activeElement).toBe(trigger);
		await gone("dropdown-menu-content");
	});

	it("DropdownMenu, after an item of a submenu is chosen", async () => {
		hydrated(() =>
			DropdownMenu({
				children: () =>
					html`${DropdownMenuTrigger({ children: "Open" })}${DropdownMenuContent(
						{
							children: () =>
								DropdownMenuSub({
									children: () =>
										html`${DropdownMenuSubTrigger({ children: "More" })}${DropdownMenuSubContent(
											{
												children: () => DropdownMenuItem({ children: "Print" }),
											},
										)}`,
								}),
						},
					)}`,
			}),
		);
		const trigger = find("[data-slot=dropdown-menu-trigger]");
		trigger.focus();
		await userEvent.keyboard("{ArrowDown}{ArrowRight}");
		expect(document.activeElement?.textContent?.trim()).toBe("Print");
		await userEvent.keyboard("{Enter}");
		expect(document.activeElement).toBe(trigger);
		await gone("dropdown-menu-content");
	});

	it("ContextMenu", async () => {
		hydrated(() =>
			ContextMenu({
				children: () =>
					html`${ContextMenuTrigger({ children: html`<div style="width:300px;height:100px"><button id="in">In</button></div>` })}${ContextMenuContent(
						{ children: () => ContextMenuItem({ children: "Cut" }) },
					)}`,
			}),
		);
		const region = find("[data-slot=context-menu-trigger]");
		const inside = find("#in");
		inside.focus();
		await userEvent.click(region, {
			button: "right",
			position: { x: 40, y: 30 },
		});
		await vi.waitFor(() => {
			const box = find("[data-slot=context-menu-content]").parentElement;
			const at = region.getBoundingClientRect();
			const panel = box?.getBoundingClientRect();
			expect(Math.abs((panel?.left ?? 0) - at.left - 40)).toBeLessThan(2);
			expect(Math.abs((panel?.top ?? 0) - at.top - 32)).toBeLessThan(2);
		});
		await userEvent.keyboard("{Escape}");
		expect(document.activeElement).toBe(inside);
		await gone("context-menu-content");
	});

	describe("ContextMenu gives the focus back", () => {
		const page = () =>
			html`<button id="before">Before</button>${ContextMenu({
				children: () =>
					html`${ContextMenuTrigger({ children: html`<div style="width:300px;height:100px">Here</div>` })}${ContextMenuContent(
						{
							children: () =>
								html`${ContextMenuItem({ children: "Cut" })}${ContextMenuSub({
									children: () =>
										html`${ContextMenuSubTrigger({ children: "More" })}${ContextMenuSubContent(
											{
												children: () => ContextMenuItem({ children: "Print" }),
											},
										)}`,
								})}`,
						},
					)}`,
			})}<button id="after" style="position:fixed;right:8px;bottom:8px">After</button>`;

		async function opened(): Promise<HTMLElement> {
			hydrated(page);
			const before = find("#before");
			before.focus();
			await userEvent.click(find("[data-slot=context-menu-trigger]"), {
				button: "right",
				position: { x: 40, y: 30 },
			});
			await vi.waitFor(() =>
				expect(document.activeElement).toBe(
					find("[data-slot=context-menu-content]"),
				),
			);
			return before;
		}

		it("to an element outside the region, after Escape", async () => {
			const before = await opened();
			await userEvent.keyboard("{Escape}");
			expect(document.activeElement).toBe(before);
		});

		it("after an item is chosen", async () => {
			const before = await opened();
			await userEvent.keyboard("{ArrowDown}{Enter}");
			expect(document.activeElement).toBe(before);
			await gone("context-menu-content");
		});

		it("after an item of a submenu is chosen", async () => {
			const before = await opened();
			await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowRight}");
			expect(document.activeElement?.textContent?.trim()).toBe("Print");
			await userEvent.keyboard("{Enter}");
			expect(document.activeElement).toBe(before);
			await gone("context-menu-content");
		});

		it("after Escape in a submenu", async () => {
			const before = await opened();
			await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowRight}{Escape}");
			expect(document.activeElement).toBe(before);
			await gone("context-menu-content");
		});

		it("but not over an element clicked outside", async () => {
			await opened();
			const after = find("#after");
			await userEvent.click(after);
			await gone("context-menu-content");
			expect(document.activeElement).toBe(after);
		});
	});

	it("Menubar", async () => {
		hydrated(() =>
			Menubar({
				children: () =>
					["File", "Edit"].map((name) =>
						MenubarMenu({
							children: () =>
								html`${MenubarTrigger({ children: name })}${MenubarContent({
									children: () => MenubarItem({ children: `${name} item` }),
								})}`,
						}),
					),
			}),
		);
		const [file, edit] = [
			...host.querySelectorAll<HTMLElement>("[data-slot=menubar-trigger]"),
		];
		if (file === undefined || edit === undefined) throw new Error("no bar");
		file.focus();
		await userEvent.keyboard("{ArrowRight}");
		expect(document.activeElement).toBe(edit);
		await userEvent.keyboard("{ArrowDown}");
		await under("menubar-content", edit, -4);
		await userEvent.keyboard("{ArrowLeft}");
		await under("menubar-content", file, -4);
		await userEvent.keyboard("{Escape}");
		expect(document.activeElement).toBe(file);
		await gone("menubar-content");
	});

	it("NavigationMenu", async () => {
		hydrated(() =>
			NavigationMenu({
				children: () =>
					NavigationMenuList({
						children: () =>
							html`${NavigationMenuItem({
								children: () =>
									NavigationMenuLink({ href: "#a", children: "Home" }),
							})}${NavigationMenuItem({
								children: () =>
									html`${NavigationMenuTrigger({ children: "Products" })}${NavigationMenuContent(
										{
											children: () =>
												NavigationMenuLink({ href: "#b", children: "One" }),
										},
									)}`,
							})}`,
					}),
			}),
		);
		const trigger = find("[data-slot=navigation-menu-trigger]");
		trigger.focus();
		await userEvent.keyboard("{Enter}");
		await under("navigation-menu-content", find("[data-slot=navigation-menu]"));
		await userEvent.keyboard("{Escape}");
		expect(document.activeElement).toBe(trigger);
		await gone("navigation-menu-content");
	});

	for (const [name, slot, view] of [
		["DatePicker", "date-picker", () => DatePicker({})],
		["DateRangePicker", "date-range-picker", () => DateRangePicker({})],
		["DateTimePicker", "date-time-picker", () => DateTimePicker({})],
		["ColorPicker", "color-picker", () => ColorPicker({})],
	] as const) {
		it(name, async () => {
			hydrated(view);
			const trigger = find(`[data-slot=${slot}-trigger]`);
			await userEvent.click(trigger);
			await under(`${slot}-content`, trigger);
			expect(
				find(`[data-slot=${slot}-content]`).contains(document.activeElement),
			).toBe(true);
			await userEvent.keyboard("{Escape}");
			expect(document.activeElement).toBe(trigger);
			await gone(`${slot}-content`);
		});
	}

	it("DatePicker gives the focus back once a day is chosen", async () => {
		hydrated(() => DatePicker({}));
		const trigger = find("[data-slot=date-picker-trigger]");
		await userEvent.click(trigger);
		await userEvent.keyboard("{Enter}");
		expect(document.activeElement).toBe(trigger);
		await gone("date-picker-content");
	});

	it("DateTimePicker goes to the hours, and is named by its label", async () => {
		hydrated(
			() =>
				html`<label for="when" id="when-label">When</label>${DateTimePicker({ id: "when" })}`,
		);
		const trigger = find("[data-slot=date-time-picker-trigger]");
		expect(trigger.getAttribute("aria-labelledby")).toBe(
			"when-label when-value",
		);
		await userEvent.click(trigger);
		await userEvent.keyboard("{Enter}");
		expect(document.activeElement).toBe(find("[data-slot=time-field-segment]"));
	});

	it("ColorPicker keeps a colour chosen before hydration", () => {
		const changed = vi.fn();
		hydrated(
			() => ColorPicker({ name: "brand", onValueChange: changed }),
			() => {
				const native = find("[data-slot=color-picker-native]");
				if (!(native instanceof HTMLInputElement)) throw new Error("no input");
				native.value = "#3b82f6";
				native.dispatchEvent(new Event("input", { bubbles: true }));
			},
		);
		const posted = find("input[name=brand]");
		expect(posted instanceof HTMLInputElement && posted.value).toBe("#3b82f6");
		expect(find("[data-slot=color-picker-value]").textContent).toBe("#3b82f6");
		expect(changed).toHaveBeenCalledWith("#3b82f6");
	});

	it("ColorPicker takes the colour under a press that does not move", async () => {
		const changed = vi.fn();
		hydrated(() => ColorPicker({ onValueChange: changed }));
		await userEvent.click(find("[data-slot=color-picker-trigger]"));
		const area = find("[data-slot=color-picker-area]");
		await userEvent.click(area, { position: { x: 100, y: 40 } });
		expect(changed).toHaveBeenCalled();
		expect(document.activeElement).toBe(find("[data-slot=color-picker-thumb]"));
	});
});

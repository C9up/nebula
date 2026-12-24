/// <reference lib="dom" />
/** DropdownMenu where there is no DOM to ask: an app drawn by orbit. */
import { html } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from "../../src/organisms/DropdownMenu.js";
import { orbitPlatform, usePlatform } from "../../src/primitives/platform.js";
import {
	press as keydown,
	type Mounted,
	mount,
	portals,
	tick,
} from "./helpers.js";
import { type PlayedOrbit, playOrbit } from "./orbit-parts.js";

let orbit: PlayedOrbit;
let view: Mounted;
const chosen = vi.fn<(name: string) => void>();

const item = (name: string, disabled = false) =>
	DropdownMenuItem({ children: name, disabled, onSelect: () => chosen(name) });

beforeEach(() => {
	chosen.mockClear();
	orbit = playOrbit();
	usePlatform(orbitPlatform(orbit));
	view = mount(
		DropdownMenu({
			children: () => html`${DropdownMenuTrigger({ children: "Open" })}
				${DropdownMenuContent({
					children: () => html`${item("Edit")}${item("Locked", true)}
						${DropdownMenuSub({
							children:
								() => html`${DropdownMenuSubTrigger({ children: "Share" })}
								${DropdownMenuSubContent({
									children: () => html`${item("Mail")}${item("Link")}`,
								})}`,
						})}${item("Delete")}`,
				})}`,
		}),
	);
});

afterEach(() => {
	view.dispose();
	usePlatform(null);
});

function find(text: string): HTMLElement {
	const all = document.querySelectorAll<HTMLElement>(
		"button, [role^=menuitem]",
	);
	const found = [...all].find(
		(element) => element.textContent?.trim() === text,
	);
	if (found === undefined) throw new Error(`no "${text}"`);
	return found;
}

const focused = () => document.activeElement?.textContent?.trim();
const type = (...keys: string[]) => {
	for (const key of keys) document.activeElement?.dispatchEvent(keydown(key));
};
const enter = (text: string) => {
	find(text).dispatchEvent(new MouseEvent("mouseenter"));
};

describe("DropdownMenu without a DOM", () => {
	it("opens from the keyboard on its first row, under its trigger", () => {
		find("Open").focus();
		type("ArrowDown");
		expect(focused()).toBe("Edit");
		expect(orbit.places()).toMatchObject([{ x: 10, width: 100 }]);
		expect(orbit.places()[0]?.maxHeight).toBeGreaterThan(0);
		expect(orbit.places()[0]?.vars).toEqual({
			"--nebula-available-height": `${orbit.places()[0]?.maxHeight}px`,
		});
		type("ArrowDown");
		expect(focused()).toBe("Share");
		type("End", "ArrowDown");
		expect(focused()).toBe("Edit");
		type("d");
		expect(focused()).toBe("Delete");
		type("Enter");
		expect(chosen.mock.calls).toEqual([["Delete"]]);
		expect([portals().length, focused()]).toEqual([0, "Open"]);
	});

	it("goes in and out of a submenu, and Escape closes it all", () => {
		find("Open").focus();
		type("Enter", "ArrowDown", "ArrowRight");
		expect([portals().length, focused()]).toEqual([2, "Mail"]);
		expect(find("Share").getAttribute("aria-expanded")).toBe("true");
		type("ArrowLeft");
		expect([portals().length, focused()]).toEqual([1, "Share"]);
		expect(find("Share").getAttribute("aria-expanded")).toBe("false");
		type("ArrowRight", "ArrowDown", "Escape");
		expect([portals().length, focused()]).toEqual([0, "Open"]);
	});

	it("follows the mouse, and stays on a disabled row", () => {
		find("Open").click();
		expect(document.activeElement?.getAttribute("role")).toBe("menu");
		enter("Edit");
		expect(focused()).toBe("Edit");
		enter("Locked");
		expect(document.activeElement?.getAttribute("role")).toBe("menu");
		find("Locked").click();
		enter("Share");
		expect(portals()).toHaveLength(2);
		enter("Delete");
		expect(portals()).toHaveLength(1);
		enter("Share");
		find("Link").click();
		expect(chosen.mock.calls).toEqual([["Link"]]);
		expect(portals()).toHaveLength(0);
	});

	it("closes on a press elsewhere, which keeps the focus, not on its own", () => {
		find("Open").click();
		enter("Share");
		orbit.pressOn(find("Mail"));
		orbit.pressOn(find("Open"));
		expect(portals()).toHaveLength(2);
		const field = document.body.appendChild(document.createElement("input"));
		field.focus();
		orbit.pressOn(field);
		expect(portals()).toHaveLength(0);
		expect(document.activeElement).toBe(field);
		field.remove();
	});

	it("takes its panels away with it", async () => {
		find("Open").click();
		enter("Share");
		view.dispose();
		await tick();
		expect(portals()).toHaveLength(0);
		expect(orbit.places()).toEqual([]);
	});
});

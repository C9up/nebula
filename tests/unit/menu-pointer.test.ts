/**
 * The pointer on a menu, as Radix's: a row lights while the mouse is on it
 * and goes dark when the mouse leaves it or rests on a disabled row; a click
 * on a submenu's row opens it, which is the only way a tap reaches one.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type MenuEntry,
	menuPanel,
	wireMenu,
} from "../../src/primitives/menu.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

function openMenu(entries: readonly MenuEntry[]) {
	const onCloseAll = vi.fn();
	const view = mount(menuPanel({ id: "menu", entries, onCloseAll }));
	const panel = document.getElementById("menu");
	if (panel === null) throw new Error("panel did not mount");
	const unwire = wireMenu(panel, { onCloseAll });
	const rows = [...panel.querySelectorAll<HTMLElement>("[data-nebula-item]")];
	return { panel, rows, unwire, view };
}

function over(target: Element): void {
	target.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
}

function out(target: Element, to: Element | null): void {
	target.dispatchEvent(
		new MouseEvent("pointerout", { bubbles: true, relatedTarget: to }),
	);
}

describe("wireMenu > pointer", () => {
	it("hands focus back to the panel when the mouse leaves a row", () => {
		const { panel, rows, unwire, view } = openMenu([
			{ label: "Back" },
			{ label: "Reload" },
		]);
		const [back] = rows;
		if (back === undefined) throw new Error("no rows");
		over(back);
		expect(document.activeElement).toBe(back);
		out(back, document.body);
		expect(document.activeElement).toBe(panel);
		unwire();
		view.dispose();
	});

	it("keeps focus moving from one row to the next", () => {
		const { rows, unwire, view } = openMenu([
			{ label: "Back" },
			{ label: "Reload" },
		]);
		const [back, reload] = rows;
		if (back === undefined || reload === undefined) throw new Error("no rows");
		over(back);
		out(back, reload);
		over(reload);
		expect(document.activeElement).toBe(reload);
		unwire();
		view.dispose();
	});

	it("lights no row while the mouse rests on a disabled one", () => {
		const { panel, rows, unwire, view } = openMenu([
			{ label: "Back" },
			{ label: "Forward", disabled: true },
		]);
		const [back, forward] = rows;
		if (back === undefined || forward === undefined) throw new Error("no rows");
		over(back);
		out(back, forward);
		over(forward);
		expect(document.activeElement).toBe(panel);
		unwire();
		view.dispose();
	});

	it("opens a submenu on a click, for a tap that never hovered", () => {
		const { rows, unwire, view } = openMenu([
			{
				type: "submenu",
				label: "More tools",
				entries: [{ label: "Developer tools" }],
			},
		]);
		const [more] = rows;
		if (more === undefined) throw new Error("no rows");
		more.click();
		expect(more.getAttribute("aria-expanded")).toBe("true");
		// A second click leaves it open rather than rebuilding it.
		const submenu = more.getAttribute("aria-controls");
		more.click();
		expect(more.getAttribute("aria-expanded")).toBe("true");
		expect(more.getAttribute("aria-controls")).toBe(submenu);
		expect(document.querySelectorAll("[role='menu']")).toHaveLength(2);
		unwire();
		view.dispose();
	});
});

/// <reference lib="dom" />
/** The modals and ContextMenu without a DOM to ask: an app drawn by orbit. */
import { html, type TemplateResult } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "../../src/organisms/AlertDialog.js";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuTrigger,
} from "../../src/organisms/ContextMenu.js";
import {
	Dialog,
	DialogContent,
	DialogTitle,
	DialogTrigger,
} from "../../src/organisms/Dialog.js";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "../../src/organisms/Popover.js";
import { layerState, openLayer } from "../../src/primitives/layerSurface.js";
import {
	orbitPlatform,
	platform,
	usePlatform,
} from "../../src/primitives/platform.js";
import { press as keydown, type Mounted, mount } from "./helpers.js";
import { type PlayedOrbit, playOrbit } from "./orbit-parts.js";

let orbit: PlayedOrbit;
let view: Mounted;
const told = vi.fn<(what: unknown) => void>();

beforeEach(() => {
	told.mockClear();
	orbit = playOrbit();
	usePlatform(orbitPlatform(orbit));
});

afterEach(() => {
	view.dispose();
	usePlatform(null);
});

function get(selector: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

const focused = () => document.activeElement;
const type = (key: string) => focused()?.dispatchEvent(keydown(key));
const has = (slot: string) =>
	document.querySelector(`[data-slot=${slot}]`) !== null;

const popover = () =>
	Popover({
		children: () =>
			html`${PopoverTrigger({ children: "Open" })}${PopoverContent({ children: () => html`<p>Help</p>` })}`,
	});

const dialog = (body: () => TemplateResult, dismissable = true) =>
	Dialog({
		onOpenChange: told,
		children: () => html`${DialogTrigger({ children: "Edit" })}
			${DialogContent({
				dismissOnEscape: dismissable,
				dismissOnOutside: dismissable,
				children: () => html`${DialogTitle({ children: "Edit" })}${body()}`,
			})}`,
	});

describe("a modal without a DOM", () => {
	it("covers the window, takes the focus and gives it back", () => {
		view = mount(dialog(() => html`<input />`));
		get("[data-slot=dialog-trigger]").click();
		expect(orbit.places()).toEqual([null]);
		expect(focused()).toBe(get("[data-slot=dialog-content] input"));
		expect(get("[data-slot=dialog-content]").dataset.state).toBe("open");
		type("Escape");
		expect(has("dialog-content")).toBe(false);
		expect(focused()).toBe(get("[data-slot=dialog-trigger]"));
	});

	it("says it closed before it goes, for its exit to play", () => {
		const { layers } = platform();
		if (layers === null) throw new Error("no layers");
		const close = openLayer(
			layers,
			"panel",
			() => html`<i id="panel" data-state="${layerState()}"></i>`,
		);
		const panel = get("#panel");
		expect(panel.dataset.state).toBe("open");
		close();
		expect(panel.dataset.state).toBe("closed");
		expect(panel.isConnected).toBe(false);
	});

	it("closes on its backdrop, not on its panel or what opens from it", () => {
		view = mount(dialog(popover));
		get("[data-slot=dialog-trigger]").click();
		get("[data-slot=popover-trigger]").click();
		orbit.pressOn(get("[data-slot=popover-content]"));
		expect(has("popover-content")).toBe(true);
		orbit.pressOn(get("[data-slot=dialog-title]"));
		expect(has("popover-content")).toBe(false);
		expect(has("dialog-content")).toBe(true);
		orbit.pressOn(get("[data-slot=dialog-overlay]"));
		expect(has("dialog-content")).toBe(false);
	});

	it("stays when it must be answered", () => {
		view = mount(dialog(() => html`<input />`, false));
		get("[data-slot=dialog-trigger]").click();
		type("Escape");
		orbit.pressOn(get("[data-slot=dialog-overlay]"));
		expect(has("dialog-content")).toBe(true);
		view.dispose();
		expect(has("dialog-content")).toBe(false);
	});

	it("holds what lies below while an alert is asked", () => {
		const alert = AlertDialog({
			onCancel: () => told("cancel"),
			children: () => html`${AlertDialogTrigger({ children: "Delete" })}
				${AlertDialogContent({
					children: () =>
						html`${AlertDialogTitle({ children: "Sure?" })}${AlertDialogAction({ children: "Yes" })}${AlertDialogCancel({ children: "No" })}`,
				})}`,
		});
		view = mount(dialog(() => html`${alert}`));
		get("[data-slot=dialog-trigger]").click();
		get("[data-slot=alert-dialog-trigger]").click();
		expect(focused()).toBe(get("[data-slot=alert-dialog-cancel]"));
		orbit.pressOn(get("[data-slot=alert-dialog-overlay]"));
		expect(has("alert-dialog-content")).toBe(true);
		expect(has("dialog-content")).toBe(true);
		type("Escape");
		expect(told).toHaveBeenLastCalledWith("cancel");
		expect(has("alert-dialog-content")).toBe(false);
		expect(has("dialog-content")).toBe(true);
	});
});

describe("ContextMenu without a DOM", () => {
	const ask = (x: number, y: number) =>
		get("[data-slot=context-menu-trigger]").dispatchEvent(
			new MouseEvent("contextmenu", { clientX: x, clientY: y }),
		);

	it("opens where it was asked for, and again elsewhere", () => {
		view = mount(
			ContextMenu({
				onOpenChange: told,
				children: () => html`${ContextMenuTrigger({ children: "Here" })}
					${ContextMenuContent({
						children: () =>
							ContextMenuItem({
								children: "Cut",
								onSelect: () => told("cut"),
							}),
					})}`,
			}),
		);
		ask(40, 50);
		expect(orbit.places()).toMatchObject([{ x: 40, y: 52 }]);
		expect(orbit.places()[0]).not.toHaveProperty("width");
		orbit.pressOn(get("[data-slot=context-menu-trigger]"));
		expect(orbit.places()).toEqual([]);
		ask(90, 100);
		expect(orbit.places()).toMatchObject([{ x: 90, y: 102 }]);
		expect(focused()).toBe(get("[role=menu]"));
		type("ArrowDown");
		type("Enter");
		expect(told.mock.calls.flat()).toEqual([true, false, true, "cut", false]);
		expect(has("context-menu-content")).toBe(false);
	});
});

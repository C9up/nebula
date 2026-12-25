/// <reference lib="dom" />
/** Sidebars, trees, ratings, steps, panes and Sonner with no DOM to ask. */
import { html, type TemplateResult } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PasswordInput } from "../../src/molecules/PasswordInput.js";
import { Rating } from "../../src/molecules/Rating.js";
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from "../../src/molecules/Resizable.js";
import { DataTable } from "../../src/organisms/DataTable.js";
import {
	Sidebar,
	SidebarProvider,
	SidebarTrigger,
} from "../../src/organisms/Sidebar.js";
import { Toaster, toast } from "../../src/organisms/Sonner.js";
import { Tree } from "../../src/organisms/Tree.js";
import { orbitPlatform, usePlatform } from "../../src/primitives/platform.js";
import { press as keydown, type Mounted, mount } from "./helpers.js";
import { type PlayedOrbit, playOrbit } from "./orbit-parts.js";

let orbit: PlayedOrbit;
let view: Mounted;
let shortcuts: Map<string, () => void>;

beforeEach(() => {
	orbit = playOrbit();
	shortcuts = new Map();
	usePlatform(
		orbitPlatform({
			...orbit,
			shortcut(keys, run) {
				shortcuts.set(keys, run);
				return () => shortcuts.delete(keys);
			},
		}),
	);
});

afterEach(() => {
	view.dispose();
	usePlatform(null);
	vi.useRealTimers();
});

const show = (template: TemplateResult) => {
	view = mount(template);
};
function get(selector: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

describe("without a DOM", () => {
	it("a sidebar folds by its button and by the keys", () => {
		show(
			SidebarProvider({
				cookie: "orbit-test",
				children: () =>
					html`${Sidebar({ children: () => html`<p>Home</p>` })}${SidebarTrigger({})}`,
			}),
		);
		const state = () => get("[data-slot=sidebar]").dataset.state;
		expect(state()).toBe("expanded");
		get("[data-slot=sidebar-trigger]").click();
		expect(state()).toBe("collapsed");
		shortcuts.get("Mod+B")?.();
		expect(state()).toBe("expanded");
	});

	it("a narrow window turns the sidebar into a sheet", () => {
		show(
			SidebarProvider({
				cookie: "orbit-test-narrow",
				mobileBreakpoint: 900,
				children: () =>
					html`${Sidebar({ children: () => html`<p id="home">Home</p>` })}${SidebarTrigger({})}`,
			}),
		);
		expect(document.querySelector("#home")).toBeNull();
		get("[data-slot=sidebar-trigger]").click();
		expect(get("#home").closest("[role=dialog]")).not.toBeNull();
	});

	it("a tree opens, walks and scrolls to its rows", () => {
		const acted = vi.fn();
		const inside: Record<string, string[]> = {
			src: Array.from({ length: 300 }, (_, n) => `file ${n}`),
		};
		show(
			Tree({
				items: ["src", "readme"],
				itemId: (item: string) => item,
				childrenOf: (item: string) => inside[item] ?? [],
				onAction: acted,
			}),
		);
		const tree = get("[data-slot=tree]");
		tree.focus();
		const press = (key: string) => tree.dispatchEvent(keydown(key));
		press("ArrowRight");
		press("ArrowDown");
		press("Enter");
		expect(acted).toHaveBeenLastCalledWith("file 0");
		press("End");
		expect(orbit.revealed.at(-1)).toBe("readme");
		press("ArrowUp");
		press("Enter");
		expect(acted).toHaveBeenLastCalledWith("file 299");
		expect(tree.getAttribute("aria-activedescendant")).toMatch(/-300$/);
		press("ArrowLeft");
		press("ArrowLeft");
		expect(document.querySelectorAll("[role=treeitem]").length).toBe(2);
	});

	it("a rating is chosen, and cleared by the same star", () => {
		const heard = vi.fn();
		show(Rating({ clearable: true, onValueChange: heard }));
		const stars = document.querySelectorAll<HTMLInputElement>("input");
		// orbit's order: what the press turned, then the press.
		stars[2]?.dispatchEvent(new Event("change"));
		stars[2]?.dispatchEvent(new MouseEvent("click"));
		expect(heard.mock.calls).toEqual([[3]]);
		stars[2]?.dispatchEvent(new MouseEvent("click"));
		expect(heard).toHaveBeenLastCalledWith(0);
	});

	it("a password shows and hides", () => {
		show(PasswordInput({ id: "p" }));
		get("[data-slot=password-input-toggle]").click();
		expect(get("#p").getAttribute("type")).toBe("text");
	});

	it("panes follow the handle as it is dragged", () => {
		const heard = vi.fn();
		show(
			ResizablePanelGroup({
				onResize: heard,
				children: () =>
					html`${ResizablePanel({ children: "A" })}${ResizableHandle({})}${ResizablePanel({ children: "B" })}`,
			}),
		);
		const at = (type: string, clientX: number) =>
			get("[data-slot=resizable-handle]").dispatchEvent(
				new PointerEvent(type, {
					bubbles: true,
					clientX,
					pointerId: 1,
					isPrimary: true,
				}),
			);
		at("pointerdown", 50);
		at("pointermove", 70);
		expect(heard).toHaveBeenLastCalledWith(70);
		at("pointermove", 40);
		expect(heard).toHaveBeenLastCalledWith(40);
	});

	it("Sonner's toasts are columns that leave on time", () => {
		vi.useFakeTimers();
		show(Toaster({ duration: 1000, closeButton: true }));
		const undo = vi.fn();
		toast.success("Saved", { action: { label: "Undo", onClick: undo } });
		toast("Up there", { position: "top-left" });
		vi.advanceTimersByTime(10);
		expect(orbit.places()).toEqual([
			expect.objectContaining({ x: 800 - 356 - 24 }),
			expect.objectContaining({ x: 24, y: 24 }),
		]);
		get("[data-action]").click();
		expect(undo).toHaveBeenCalledTimes(1);
		// Its row is still there while it leaves.
		expect(get("[data-removed=true]").className).toContain("animate-out");
		vi.advanceTimersByTime(300);
		get("[data-slot=sonner]").dispatchEvent(new Event("mouseenter"));
		vi.advanceTimersByTime(3000);
		expect(orbit.places().length).toBe(1);
		get("[data-slot=sonner]").dispatchEvent(new Event("mouseleave"));
		vi.advanceTimersByTime(3000);
		expect(orbit.places().length).toBe(0);
	});

	it("a data table's rows scroll under a header left in place", () => {
		const rows = Array.from({ length: 30 }, (_, n) => ({ n }));
		show(
			DataTable({
				rows,
				rowKey: (row: { n: number }) => String(row.n),
				columns: [{ key: "n", header: "Number" }],
				scrollClass: "h-40",
			}),
		);
		expect(get("tbody").className).toContain("overflow-y-auto");
		expect(get("tbody").className).toContain("h-40");
		expect(get("thead").className).not.toContain("sticky");
		const first = () => get("tbody tr").textContent?.trim();
		expect(first()).toBe("0");
		get("[data-slot=data-table-sort]").click();
		get("[data-slot=data-table-sort]").click();
		expect(first()).toBe("29");
	});
});

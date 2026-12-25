/// <reference lib="dom" />
/** Sidebars, trees, ratings, steps, panes and Sonner with no DOM to ask. */
import { component, html, signal, type TemplateResult } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PasswordInput } from "../../src/molecules/PasswordInput.js";
import { Rating } from "../../src/molecules/Rating.js";
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from "../../src/molecules/Resizable.js";
import { Agenda, type AgendaChange } from "../../src/organisms/Agenda.js";
import { Canvas, Controls } from "../../src/organisms/Canvas.js";
import {
	Carousel,
	type CarouselApi,
	CarouselContent,
	CarouselItem,
	CarouselNext,
	CarouselPrevious,
} from "../../src/organisms/Carousel.js";
import { Chart } from "../../src/organisms/Chart.js";
import { ColorPicker } from "../../src/organisms/ColorPicker.js";
import { CommitGraph } from "../../src/organisms/CommitGraph.js";
import { DataTable } from "../../src/organisms/DataTable.js";
import { DiffView } from "../../src/organisms/DiffView.js";
import { FileDropzone } from "../../src/organisms/FileDropzone.js";
import {
	FileTree,
	FileTreeFile,
	FileTreeFolder,
} from "../../src/organisms/FileTree.js";
import { LogView } from "../../src/organisms/LogView.js";
import {
	MessageScroller,
	MessageScrollerButton,
	MessageScrollerContent,
	MessageScrollerItems,
	MessageScrollerProvider,
	MessageScrollerViewport,
} from "../../src/organisms/MessageScroller.js";
import {
	PromptInput,
	PromptInputAttachments,
	type PromptInputStatus,
	PromptInputSubmit,
	PromptInputTextarea,
	usePromptInputAttachments,
} from "../../src/organisms/PromptInput.js";
import {
	Sidebar,
	SidebarProvider,
	SidebarTrigger,
} from "../../src/organisms/Sidebar.js";
import { Toaster, toast } from "../../src/organisms/Sonner.js";
import { Terminal } from "../../src/organisms/Terminal.js";
import { Tree } from "../../src/organisms/Tree.js";
import { VirtualGrid } from "../../src/organisms/VirtualGrid.js";
import type { Rect } from "../../src/primitives/floating.js";
import {
	type LayerScroll,
	orbitPlatform,
	shownBox,
	usePlatform,
} from "../../src/primitives/platform.js";
import { press as keydown, type Mounted, mount } from "./helpers.js";
import { type PlayedOrbit, playOrbit } from "./orbit-parts.js";

let orbit: PlayedOrbit;
let view: Mounted;
let shortcuts: Map<string, () => void>;

beforeEach(() => {
	// jsdom lays nothing out; a lazy list asks a range where its rows are.
	Range.prototype.getBoundingClientRect = () => new DOMRect();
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
	Reflect.deleteProperty(Range.prototype, "getBoundingClientRect");
	view.dispose();
	usePlatform(null);
	vi.useRealTimers();
});

const show = (template: TemplateResult) => {
	view = mount(template);
};
/** The commit, then the look that follows it. */
const later = () => new Promise((done) => setTimeout(done, 30));
const tick = () => new Promise((done) => setTimeout(done, 0));

function get(selector: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

const PromptInputActionButton = component(() => {
	const { openFileDialog } = usePromptInputAttachments();
	return html`<button type="button" data-test="attach" @click="${openFileDialog}">Attach</button>`;
});

function pointer(
	target: HTMLElement | null | undefined,
	type: string,
	x: number,
	y = 0,
): void {
	target?.dispatchEvent(
		new PointerEvent(type, {
			bubbles: true,
			isPrimary: true,
			pointerId: 1,
			clientX: x,
			clientY: y,
		}),
	);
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

	it("Sonner's toasts are stacked, leave on time or by a drag", () => {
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

		for (const text of ["one", "two", "three", "four"]) toast(text);
		vi.advanceTimersByTime(10);
		const boxes = () =>
			[...document.querySelectorAll<HTMLElement>("[data-sonner-toast]")].map(
				(row) => row.parentElement,
			);
		// The newest in front, the others smaller above it, the fourth unseen.
		expect(boxes().map((box) => box?.style.transform)).toEqual([
			"translate(0px,0px) scale(1)",
			"translate(0px,-14px) scale(0.95)",
			"translate(0px,-28px) scale(0.9)",
			expect.stringContaining("-42px"),
		]);
		expect(boxes().map((box) => box?.style.opacity)).toEqual([
			"1",
			"1",
			"1",
			"0",
		]);
		const front = boxes()[0];
		pointer(front, "pointerdown", 0);
		pointer(front, "pointermove", 20);
		pointer(front, "pointermove", 30);
		expect(front?.style.transform).toContain("translate(30px");
		pointer(front, "pointerup", 30);
		expect(front?.style.transform).toContain("translate(0px");
		pointer(front, "pointerdown", 0);
		pointer(front, "pointermove", -60);
		pointer(front, "pointerup", -60);
		vi.advanceTimersByTime(300);
		expect(boxes().length).toBe(3);
	});

	it("a commit graph is walked by the keys, a colour to each svg", () => {
		const revealed: unknown[] = [];
		usePlatform(
			orbitPlatform({
				...orbit,
				reveal: (_id: string, key?: string | number) => {
					revealed.push(key);
				},
			}),
		);
		const chosen = vi.fn();
		const filter = signal("");
		const rows = [
			{ id: "m", parents: ["a", "f"] },
			{ id: "f", parents: ["a"] },
			{ id: "a", parents: [] },
		];
		show(
			CommitGraph<(typeof rows)[number]>({
				rows,
				commit: (row) => row,
				columns: [{ key: "id", header: null }],
				onSelect: (row) => chosen(row.id),
				filter,
				filterMatch: (row, query) => row.id === query,
			}),
		);
		const cells = document.querySelectorAll("[data-slot=commit-graph-cell]");
		expect(cells.length).toBe(3);
		// Lanes 0 and 1, then the merge's hollow dot over them.
		const inks = [...(cells[0]?.querySelectorAll("svg") ?? [])];
		expect(inks.map((svg) => svg.getAttribute("class"))).toEqual([
			expect.stringContaining("lane-0"),
			expect.stringContaining("lane-1"),
			expect.stringMatching(/lane-0.*fill-background/),
		]);
		expect(cells[0]?.innerHTML).not.toContain("var(");

		const list = get("[role=listbox]");
		for (const key of ["End", "ArrowUp", "Enter"])
			list.dispatchEvent(keydown(key));
		expect(revealed).toEqual(["a", "f"]);
		expect(chosen).toHaveBeenCalledWith("f");
		const active = list.getAttribute("aria-activedescendant") ?? "";
		expect(document.getElementById(active)?.textContent).toContain("f");
		filter("a");
		expect(document.querySelectorAll("[role=option]").length).toBe(1);
		expect(document.querySelector("[data-slot=commit-graph-cell]")).toBeNull();
	});

	it("a menu lies beside a trigger drawn smaller", () => {
		expect(
			shownBox({ x: 5, y: 6, width: 100, height: 40, scale: 0.5 }),
		).toEqual({ x: 5, y: 6, width: 50, height: 20 });
	});

	it("a canvas is panned, zoomed and walked without a DOM", () => {
		const boxes: Array<(box: Rect | null) => void> = [];
		usePlatform(
			orbitPlatform({
				...orbit,
				watchBox: (id: string, listener: (box: Rect | null) => void) => {
					if (id.includes("canvas-node"))
						listener({ x: 0, y: 0, width: 100, height: 50 });
					else boxes.push(listener);
					return () => {};
				},
			}),
		);
		show(
			Canvas({
				fitView: false,
				nodes: [
					{ id: "a", label: "A", position: { x: 0, y: 0 } },
					{ id: "b", label: "B", position: { x: 300, y: 100 } },
				],
				edges: [
					{
						id: "e",
						source: "a",
						target: "b",
						type: "temporary",
						label: "maybe",
					},
				],
				children: () => Controls(),
			}),
		);
		boxes[0]?.({ x: 10, y: 20, width: 402, height: 302 });
		const root = get("[data-slot=canvas]");
		const view = () => get("[data-slot=canvas-viewport]").style.transform;
		const tell = (type: string, data: object, on: HTMLElement = root) =>
			on.dispatchEvent(Object.assign(new Event(type), data));
		// Nothing orbit's svg does not draw.
		expect(root.querySelector("marker, pattern, text")).toBeNull();
		expect(get("[data-slot=edge]").textContent).toContain("maybe");
		expect(get("[data-slot=edge] path").getAttribute("stroke-dasharray")).toBe(
			"5 5",
		);

		pointer(root, "pointerdown", 0);
		pointer(root, "pointermove", 15, 0);
		pointer(root, "pointermove", 20, -10);
		pointer(root, "pointerup", 20, -10);
		expect(view()).toBe("translate(20px,-10px) scale(1)");
		// Zoomed around the pointer, which stays on the same point.
		tell("wheel", { ctrlKey: true, deltaY: -50, pageX: 31, pageY: 11 });
		expect(view()).toBe("translate(20px,-10px) scale(2)");

		const node = get("[data-slot=canvas-node]");
		const press = (key: string) => {
			node.dispatchEvent(keydown(key));
		};
		press("ArrowRight");
		expect(view()).toBe("translate(20px,-10px) scale(2)");
		tell("focus", {}, node);
		const from = view();
		press("ArrowRight");
		expect(view()).not.toBe(from);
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

	it("a file tree is walked by the keys, its shown rows alone", () => {
		const picked = vi.fn();
		show(
			FileTree({
				defaultExpanded: new Set(["app"]),
				onSelect: picked,
				children: () => [
					FileTreeFolder({
						path: "app",
						name: "app",
						children: () =>
							FileTreeFolder({
								path: "app/ui",
								name: "ui",
								children: () =>
									FileTreeFile({ path: "app/ui/b", name: "b.ts" }),
							}),
					}),
					FileTreeFile({ path: "pkg", name: "package.json" }),
				],
			}),
		);
		const at = () => document.activeElement?.textContent?.trim();
		const go = (key: string) => {
			document.activeElement?.dispatchEvent(keydown(key));
		};
		get("[role=treeitem][tabindex='0']").focus();
		go("ArrowDown");
		expect(at()).toBe("ui");
		go("ArrowDown");
		expect(at()).toBe("package.json");
		go("ArrowUp");
		go("ArrowRight");
		go("ArrowRight");
		expect(at()).toBe("b.ts");
		document.activeElement?.dispatchEvent(
			new MouseEvent("click", { bubbles: true }),
		);
		expect(picked).toHaveBeenCalledWith("app/ui/b");
		go("ArrowLeft");
		expect(at()).toBe("ui");
		go("ArrowLeft");
		expect(document.activeElement?.getAttribute("aria-expanded")).toBe("false");
		go("Home");
		expect(at()).toBe("app");
		go("End");
		expect(at()).toBe("package.json");
	});

	it("a colour is picked by a drag, by its text and by a swatch", () => {
		const heard = vi.fn();
		show(
			ColorPicker({
				defaultValue: "#ff0000",
				swatches: ["#22c55e"],
				onValueChange: heard,
			}),
		);
		get("[data-slot=color-picker-trigger]").click();
		const thumb = get("[data-slot=color-picker-thumb]");
		expect(document.activeElement).toBe(thumb);
		const area = get("[data-slot=color-picker-area]");
		const box = orbit.boxOf(area.id);
		const at = (type: string, dx: number) =>
			area.dispatchEvent(
				new PointerEvent(type, {
					bubbles: true,
					clientX: (box?.x ?? 0) + dx,
					clientY: box?.y,
					pointerId: 1,
					isPrimary: true,
				}),
			);
		at("pointerdown", 0);
		at("pointermove", 25);
		at("pointermove", 50);
		expect(heard).toHaveBeenLastCalledWith("#ff8080");
		const field = get("[data-slot=color-picker-text]");
		if (!(field instanceof HTMLInputElement)) throw new Error("no field");
		field.value = "#0F0";
		field.dispatchEvent(new Event("input", { bubbles: true }));
		field.focus();
		document.activeElement?.dispatchEvent(keydown("Enter"));
		expect(heard).toHaveBeenLastCalledWith("#00ff00");
		expect(field.value).toBe("#00ff00");
		get("[data-slot=color-picker-swatch]").click();
		expect(heard).toHaveBeenLastCalledWith("#22c55e");
		expect(field.value).toBe("#22c55e");
		thumb.focus();
		document.activeElement?.dispatchEvent(keydown("Escape"));
		expect(document.querySelector("[data-slot=color-picker-area]")).toBeNull();
	});

	it("a carousel slides by its arrows, its keys and a drag", () => {
		let api: CarouselApi | undefined;
		show(
			Carousel({
				orientation: "vertical",
				setApi: (given) => {
					api = given;
				},
				children: () =>
					html`${CarouselContent({
						children: [1, 2, 3, 4].map((n) =>
							CarouselItem({ children: String(n) }),
						),
					})}${CarouselPrevious({})}${CarouselNext({})}`,
			}),
		);
		const track = get("[data-slot=carousel-content] > div");
		const next = get("[data-slot=carousel-next]");
		const previous = get("[data-slot=carousel-previous]");
		if (!(next instanceof HTMLButtonElement)) throw new Error("no button");
		const at = () => [api?.selectedIndex(), track.style.translate];
		expect(at()).toEqual([0, "0px 0px"]);
		next.click();
		expect(at()).toEqual([1, "0px -2px"]);
		expect(get("[data-slot=carousel-status]").textContent).toBe("Slide 2 of 4");
		for (let i = 0; i < 4; i++) track.dispatchEvent(keydown("ArrowDown"));
		expect(at()).toEqual([3, "0px -6px"]);
		expect(next.disabled).toBe(true);
		previous.click();
		expect(at()).toEqual([2, "0px -4px"]);
		api?.scrollTo(0);
		const drag = (type: string, y: number) =>
			track.dispatchEvent(
				new PointerEvent(type, {
					bubbles: true,
					clientY: y,
					pointerId: 1,
					isPrimary: true,
				}),
			);
		drag("pointerdown", 100);
		drag("pointermove", 60);
		expect(track.className).not.toContain("transition");
		drag("pointerup", 60);
		expect(at()).toEqual([3, "0px -6px"]);
		expect(track.className).toContain("transition-transform");
	});

	it("a chart is drawn in px, and read by mouse and by keys", () => {
		show(
			Chart({
				label: "Visitors",
				categoryKey: "month",
				data: [
					{ month: "Jan", desktop: 10, mobile: 5 },
					{ month: "Feb", desktop: null, mobile: 7 },
					{ month: "Mar", desktop: 30, mobile: 9 },
				],
				series: [
					{ key: "desktop", label: "Desktop" },
					{ key: "mobile", label: "Mobile", color: "#e11d48" },
				],
			}),
		);
		expect(document.querySelector("svg text")).toBeNull();
		expect(get("[data-series=desktop]").getAttribute("class")).toContain(
			"text-chart-1",
		);
		expect(get("[data-series=mobile]").style.color).not.toBe("");
		// The gap leaves two points alone; the plot is 100 px wide.
		const dots = document.querySelectorAll("[data-series=desktop] circle");
		expect([...dots].map((dot) => dot.getAttribute("cx"))).toEqual([
			"16.6666666667",
			"83.3333333333",
		]);
		const plot = get("[data-slot=chart-plot]");
		const says = () => get("[role=status]").textContent;
		document
			.querySelectorAll("[data-slot=chart-strip]")[1]
			?.dispatchEvent(new MouseEvent("mouseenter"));
		expect(says()).toBe("Feb — Desktop: —, Mobile: 7");
		plot.dispatchEvent(keydown("End"));
		expect(says()).toBe("Mar — Desktop: 30, Mobile: 9");
		plot.dispatchEvent(new MouseEvent("mouseleave"));
		expect(document.querySelector("[data-slot=chart-tooltip]")).toBeNull();
	});

	it("files are asked of the place, and taken from a drop", async () => {
		const asked: unknown[] = [];
		const file = (name: string) => new File(["x"], name);
		usePlatform(
			orbitPlatform({
				...orbit,
				async pickFiles(options) {
					asked.push(options);
					return [file("a.txt")];
				},
			}),
		);
		const got: string[][] = [];
		show(
			FileDropzone({
				accept: ".txt",
				multiple: true,
				onValueChange: (files) => got.push(files.map(({ name }) => name)),
			}),
		);
		expect(document.querySelector("input")).toBeNull();
		get("button[data-slot=file-dropzone-input]").click();
		await vi.waitFor(() => expect(got).toEqual([["a.txt"]]));
		expect(asked).toEqual([{ accept: ".txt", multiple: true }]);
		const drop = Object.assign(new Event("drop", { bubbles: true }), {
			dataTransfer: { types: ["Files"], files: [file("b.txt"), file("c.png")] },
		});
		get("[data-slot=file-dropzone-input]").dispatchEvent(drop);
		expect(got[1]).toEqual(["a.txt", "b.txt"]);
		expect(get("[role=alert]").className).not.toMatch(/(^| )hidden( |$)/);
	});

	it("a terminal follows its output to the end", async () => {
		const ends: string[] = [];
		usePlatform(
			orbitPlatform({ ...orbit, revealEnd: (id) => void ends.push(id) }),
		);
		const output = signal("a");
		show(Terminal({ output: () => output(), defaultOpen: true }));
		await vi.waitFor(() => expect(ends.length).toBeGreaterThan(0));
		const before = ends.length;
		output("a\nb");
		await vi.waitFor(() => expect(ends.length).toBeGreaterThan(before));
		expect(document.getElementById(ends[0] ?? "")).not.toBeNull();
	});

	it("a diff's long lines are moved by keys and by a sideways wheel", () => {
		show(
			DiffView({ before: "a", after: `a\n${"b".repeat(100)}`, path: "a.ts" }),
		);
		expect(document.querySelectorAll("[data-slot=diff-row]")).toHaveLength(3);
		const table = get("[role=table]");
		const rows = () =>
			get("[data-slot=diff-row]").parentElement?.style.translate;
		const start = rows();
		table.dispatchEvent(keydown("ArrowRight"));
		expect(rows()).toBe("-37px 0px");
		table.dispatchEvent(new WheelEvent("wheel", { deltaX: 20 }));
		expect(rows()).toBe("-57px 0px");
		table.dispatchEvent(new WheelEvent("wheel", { deltaX: -900 }));
		expect(rows()).toBe(start);
	});

	it("a carousel follows a sideways wheel, then rests on a slide", () => {
		vi.useFakeTimers();
		// Three slides of 100 px, side by side in a view of 100.
		usePlatform(
			orbitPlatform({
				...orbit,
				watchBox(id, listener) {
					const items = [
						...document.querySelectorAll("[data-slot=carousel-item]"),
					];
					const slide = items.findIndex((item) => item.id === id);
					listener({
						x: Math.max(slide, 0) * 100,
						y: 0,
						width: 100,
						height: 9,
					});
					return () => {};
				},
			}),
		);
		let api: CarouselApi | undefined;
		show(
			Carousel({
				setApi: (given: CarouselApi) => {
					api = given;
				},
				children: () =>
					CarouselContent({
						children: () =>
							html`${[1, 2, 3].map((n) => CarouselItem({ children: `${n}` }))}`,
					}),
			}),
		);
		vi.runAllTimers();
		const wheel = (deltaX: number) => {
			get("[data-slot=carousel-item]").dispatchEvent(
				new WheelEvent("wheel", { bubbles: true, deltaX }),
			);
		};
		wheel(20);
		wheel(20);
		expect(api?.selectedIndex()).toBe(0);
		vi.runAllTimers();
		expect(api?.selectedIndex()).toBe(1);
		wheel(-10);
		vi.runAllTimers();
		expect(api?.selectedIndex()).toBe(0);
	});

	it("a log follows its end until the reader leaves it, and jumps back", async () => {
		const told: ((scroll: LayerScroll, byUser: boolean) => void)[] = [];
		const ends: string[] = [];
		Object.assign(orbit, {
			watchScroll: (_: string, on: (typeof told)[number]) => {
				told.push(on);
				return () => {};
			},
			revealEnd: (id: string) => void ends.push(id),
		});
		usePlatform(orbitPlatform(orbit));
		const lines = signal(["one", "two", "three"]);
		show(LogView({ lines }));
		await tick();
		const at = (top: number) => ({ top, height: 100, content: 400 });
		const jump = () => document.querySelector("[data-slot=log-jump]");
		ends.length = 0;
		lines([...lines(), "four"]);
		await tick();
		expect(ends).toHaveLength(1);

		// The list corrects its place: the reader did nothing.
		told[0]?.(at(300), false);
		told[0]?.(at(250), false);
		expect(jump()).toBeNull();
		told[0]?.(at(200), true);
		await tick();
		expect(jump()).not.toBeNull();
		lines([...lines(), "five"]);
		await tick();
		expect(ends).toHaveLength(1);
		get("[data-slot=log-jump]").click();
		await tick();
		expect(ends).toHaveLength(2);
		expect(jump()).toBeNull();
	});

	it("a conversation is drawn by its parts, its button going to the end", async () => {
		const went: number[] = [];
		const port = { top: 0, height: 100, content: 500 };
		Object.assign(orbit, {
			watchScroll: () => () => {},
			scrollOf: () => port,
			scrollTo: (_: string, y: number) => {
				went.push(y);
				port.top = y;
			},
			boxOfEach: (ids: readonly string[]) =>
				ids.map((id) => {
					const part = document.getElementById(id)?.dataset.slot;
					const y = part === "message-scroller-viewport" ? 0 : -port.top;
					if (part === undefined)
						return { x: 0, y: 500 - port.top, width: 50, height: 0 };
					return { x: 0, y, width: 50, height: 500 };
				}),
		});
		usePlatform(orbitPlatform(orbit));
		const messages = signal([{ id: "a" }, { id: "b" }]);
		show(
			MessageScrollerProvider({
				defaultScrollPosition: "start",
				children: () =>
					MessageScroller({
						children: html`${MessageScrollerViewport({
							children: MessageScrollerContent({
								children: MessageScrollerItems({
									items: messages,
									messageId: (message: { id: string }) => message.id,
									render: (message: () => { id: string }) =>
										html`Turn ${() => message().id}`,
								}),
							}),
						})}${MessageScrollerButton({})}`,
					}),
			}),
		);
		await later();
		const rows = document.querySelectorAll("[data-slot=message-scroller-item]");
		expect([...rows].map((row) => row.textContent)).toEqual([
			"Turn a",
			"Turn b",
		]);
		expect(went).toEqual([]);
		get("[data-slot=message-scroller-button]").click();
		await later();
		expect(went[0]).toBeGreaterThan(300);

		// What comes at the end is said to a screen reader.
		messages([...messages(), { id: "c" }]);
		await later();
		expect(get("[data-message-scroller-announcer]").textContent).toBe("Turn c");
	});

	it("a prompt sends without a form, and asks the place for files", async () => {
		const image = new File(["x"], "shot.png", { type: "image/png" });
		const pickFiles = vi.fn(async () => [image]);
		usePlatform(orbitPlatform({ ...orbit, pickFiles }));
		const sent: string[] = [];
		const status = signal<PromptInputStatus>("ready");
		show(
			PromptInput({
				accept: "image/*",
				onSubmit: ({ text, files }) =>
					void sent.push(`${text}+${files.map((file) => file.filename)}`),
				children: () =>
					html`${PromptInputAttachments({})}${PromptInputTextarea({})}${PromptInputActionButton()}${PromptInputSubmit({ status })}`,
			}),
		);
		expect(document.querySelector("input[type=file]")).toBeNull();
		const field = get("textarea");
		if (!(field instanceof HTMLTextAreaElement)) throw new Error("no field");
		const type = (text: string) => {
			field.value = text;
			field.dispatchEvent(new Event("input", { bubbles: true }));
		};
		const key = (name: string, init: KeyboardEventInit = {}) =>
			field.dispatchEvent(
				new KeyboardEvent("keydown", {
					key: name,
					bubbles: true,
					cancelable: true,
					...init,
				}),
			);
		const files = () =>
			document.querySelectorAll("[data-slot=attachment]").length;
		const send = () => get("[data-slot=button][type=submit]");

		// Nothing to send yet.
		key("Enter");
		type("hello");
		key("Enter", { shiftKey: true });
		expect(sent).toEqual([]);
		status("streaming");
		key("Enter");
		expect(sent).toEqual([]);
		status("ready");
		key("Enter");
		await tick();
		expect(sent).toEqual(["hello+"]);
		expect(field.value).toBe("");

		get("[data-test=attach]").click();
		await tick();
		expect(pickFiles).toHaveBeenCalledWith({
			accept: "image/*",
			multiple: false,
		});
		expect(files()).toBe(1);
		key("Backspace");
		expect(files()).toBe(0);
		get("[data-test=attach]").click();
		await tick();
		type("look");
		send().click();
		await tick();
		expect(sent.at(-1)).toBe("look+shot.png");
		expect(files()).toBe(0);
	});

	it("a virtual grid follows its width and moves by the keyboard", async () => {
		const boxes = { width: 400 };
		const reveal = vi.fn();
		usePlatform(
			orbitPlatform({
				...orbit,
				reveal,
				watchBox: (_id: string, listener: (box: Rect | null) => void) => {
					listener({ x: 0, y: 0, width: boxes.width, height: 900 });
					return () => {};
				},
			}),
		);
		const chosen: number[] = [];
		show(
			VirtualGrid<number>({
				items: Array.from({ length: 10 }, (_, index) => index),
				minItemWidth: 120,
				render: (item) => `Item ${item}`,
				onActivate: (item) => void chosen.push(item),
			}),
		);
		await tick();
		const grid = get("[role=grid]");
		// Three cells of 120 and two gaps of 16 hold in 400, four do not.
		expect(grid.getAttribute("aria-colcount")).toBe("3");
		expect(grid.getAttribute("aria-rowcount")).toBe("4");
		expect(document.querySelectorAll("[role=gridcell]")).toHaveLength(10);
		for (const key of ["ArrowRight", "ArrowRight", "ArrowDown", "Enter"])
			grid.dispatchEvent(keydown(key));
		expect(chosen).toEqual([4]);
		expect(reveal).toHaveBeenLastCalledWith(expect.any(String), "3:1");
	});

	it("an agenda's event is dragged by the platform's gesture", () => {
		const scrollTo = vi.fn();
		usePlatform(
			orbitPlatform({
				...orbit,
				scrollTo,
				boxOfEach: (ids: readonly string[]) =>
					ids.map(() => ({ x: 0, y: 0, width: 200, height: 1000 })),
				watchBox: (_id: string, listener: (box: Rect | null) => void) => {
					listener({ x: 0, y: 0, width: 200, height: 1000 });
					return () => {};
				},
			}),
		);
		const moved: string[] = [];
		const said = (change: AgendaChange) =>
			void moved.push(`${change.column} ${change.start}-${change.end}`);
		show(
			Agenda({
				label: "Day",
				hours: [8, 18],
				columns: [
					{ key: "a", label: "A" },
					{ key: "b", label: "B" },
				],
				events: [
					{
						key: "one",
						column: "a",
						start: "10:00",
						end: "11:00",
						title: "One",
						movable: true,
						resizable: true,
						accent: "red",
					},
				],
				onMove: said,
				onResize: said,
				onSlotActivate: ({ column, start }) =>
					void moved.push(`${column} ${start}`),
			}),
		);
		// Two hours down of ten, less a margin.
		expect(scrollTo).toHaveBeenCalledWith(expect.any(String), 184);
		const drag = (target: HTMLElement, to: [number, number]) => {
			const at = (type: string, x: number, y: number) =>
				target.dispatchEvent(
					new PointerEvent(type, {
						bubbles: true,
						isPrimary: true,
						pointerId: 1,
						clientX: x,
						clientY: y,
					}),
				);
			at("pointerdown", 50, 250);
			at("pointermove", 60, 270);
			at("pointermove", ...to);
			at("pointerup", ...to);
		};
		drag(get("[data-slot=agenda-event]"), [150, 350]);
		drag(get("[data-slot=agenda-resize]"), [50, 400]);
		expect(moved).toEqual(["b 11:00-12:00", "a 10:00-12:00"]);
	});
});

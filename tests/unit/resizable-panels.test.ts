/**
 * Resizable with any number of panes: cascade, bounds, collapse, nesting,
 * persisted and server-rendered layouts, the window splitter pattern.
 */

import { html, renderToString } from "@c9up/aurora";
import { describe, expect, it, vi } from "vitest";
import {
	type ResizableGroupHandle,
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
	type ResizablePanelGroupProps,
	type ResizablePanelHandle,
	type ResizablePanelProps,
	type ResizableStorage,
} from "../../src/molecules/Resizable.js";
import { mount, press } from "./helpers.js";

interface Spec extends ResizablePanelProps {
	label?: string;
}

function group(
	panels: Spec[],
	options: Omit<ResizablePanelGroupProps, "children"> = {},
) {
	return ResizablePanelGroup({
		...options,
		children: () =>
			panels.map((panel, index) => {
				const { label, ...rest } = panel;
				return html`${index > 0 ? ResizableHandle({ label: `handle ${index}` }) : null}${ResizablePanel({ ...rest, children: label ?? `P${index}` })}`;
			}),
	});
}

const handles = (host: ParentNode): HTMLElement[] => [
	...host.querySelectorAll<HTMLElement>("[data-slot='resizable-handle']"),
];
const panes = (host: ParentNode): HTMLElement[] => [
	...host.querySelectorAll<HTMLElement>("[data-slot='resizable-panel']"),
];
const sizes = (host: ParentNode): number[] =>
	panes(host).map((pane) => Number.parseFloat(pane.style.flex));
const values = (host: ParentNode): string[] =>
	handles(host).map((handle) => handle.getAttribute("aria-valuenow") ?? "");

describe("Resizable, N panes", () => {
	it("makes N panels and N-1 handles, sharing the room not claimed", () => {
		const view = mount(
			group([{ defaultSize: 20 }, {}, {}, { defaultSize: "30%" }]),
		);
		expect(panes(view.host)).toHaveLength(4);
		expect(handles(view.host)).toHaveLength(3);
		expect(sizes(view.host)).toEqual([20, 25, 25, 30]);
		view.dispose();
	});

	it("splits evenly by default", () => {
		const view = mount(group([{}, {}, {}, {}]));
		expect(sizes(view.host)).toEqual([25, 25, 25, 25]);
		view.dispose();
	});

	it("takes room from the neighbours in turn, as each reaches its minimum", () => {
		const view = mount(
			group([
				{ defaultSize: 20, minSize: 10 },
				{ defaultSize: 30, minSize: 10 },
				{ defaultSize: 50, minSize: 10 },
			]),
		);
		const [first] = handles(view.host);
		for (let i = 0; i < 4; i++) first?.dispatchEvent(press("ArrowRight"));
		expect(sizes(view.host)).toEqual([40, 10, 50]);
		first?.dispatchEvent(press("ArrowRight"));
		expect(sizes(view.host)).toEqual([45, 10, 45]);
		first?.dispatchEvent(press("End"));
		expect(sizes(view.host)).toEqual([80, 10, 10]);
		first?.dispatchEvent(press("ArrowRight"));
		expect(sizes(view.host)).toEqual([80, 10, 10]);
		view.dispose();
	});

	it("respects maxSize on the growing side", () => {
		const view = mount(group([{ defaultSize: 40, maxSize: 50 }, {}, {}]));
		const [first] = handles(view.host);
		first?.dispatchEvent(press("ArrowRight"));
		first?.dispatchEvent(press("ArrowRight"));
		expect(sizes(view.host)[0]).toBe(50);
		view.dispose();
	});

	it("keeps the sizes at a sum of 100", () => {
		const view = mount(group([{}, {}, {}]));
		const [a, b] = handles(view.host);
		a?.dispatchEvent(press("ArrowRight"));
		b?.dispatchEvent(press("ArrowLeft"));
		b?.dispatchEvent(press("ArrowLeft"));
		const total = sizes(view.host).reduce((sum, size) => sum + size, 0);
		expect(total).toBeCloseTo(100, 6);
		view.dispose();
	});

	it("moves a middle handle between its two neighbours only", () => {
		const view = mount(group([{}, {}, {}]));
		const second = handles(view.host)[1];
		second?.dispatchEvent(press("ArrowRight"));
		const [a, b, c] = sizes(view.host);
		expect(a).toBeCloseTo(100 / 3, 6);
		expect(b).toBeCloseTo(100 / 3 + 5, 6);
		expect(c).toBeCloseTo(100 / 3 - 5, 6);
		view.dispose();
	});
});

describe("Resizable, window splitter", () => {
	it("names the panel each handle controls and its value and bounds", () => {
		const view = mount(
			group([
				{ id: "nav", defaultSize: 25, minSize: 10, maxSize: 40 },
				{ id: "main", defaultSize: 50, minSize: 20 },
				{ id: "aside", defaultSize: 25, minSize: 10 },
			]),
		);
		const [first, second] = handles(view.host);
		expect(first?.getAttribute("role")).toBe("separator");
		expect(first?.getAttribute("aria-controls")).toBe("nav");
		expect(first?.getAttribute("aria-valuenow")).toBe("25");
		expect(first?.getAttribute("aria-valuemin")).toBe("10");
		expect(first?.getAttribute("aria-valuemax")).toBe("40");
		expect(second?.getAttribute("aria-controls")).toBe("main");
		expect(second?.getAttribute("aria-valuenow")).toBe("50");
		expect(second?.getAttribute("aria-valuemin")).toBe("20");
		expect(second?.getAttribute("aria-valuemax")).toBe("80");
		expect(first?.getAttribute("tabindex")).toBe("0");
		view.dispose();
	});

	it("follows the axis with the arrows, Home and End", () => {
		const view = mount(group([{}, {}, {}], { orientation: "vertical" }));
		const [first] = handles(view.host);
		expect(first?.getAttribute("aria-orientation")).toBe("horizontal");
		first?.dispatchEvent(press("ArrowRight"));
		expect(values(view.host)[0]).toBe("33");
		first?.dispatchEvent(press("ArrowDown"));
		expect(values(view.host)[0]).toBe("38");
		first?.dispatchEvent(press("Home"));
		expect(values(view.host)[0]).toBe("0");
		view.dispose();
	});

	it("announces the bounds Home and End reach", () => {
		const cases: { panels: Spec[]; min: string; max: string }[] = [
			// The neighbour cannot grow past its own maximum.
			{ panels: [{}, { maxSize: 60 }], min: "40", max: "100" },
			// A collapsible neighbour gives all its room.
			{
				panels: [{}, { collapsible: true, minSize: 20 }],
				min: "0",
				max: "100",
			},
			// It only collapses when this panel can take all of it.
			{
				panels: [{ maxSize: 90 }, { collapsible: true, minSize: 20 }],
				min: "0",
				max: "80",
			},
			// A collapsible panel is never left between collapsed and its minimum.
			{
				panels: [{ collapsible: true, minSize: 20 }, { maxSize: 90 }],
				min: "20",
				max: "100",
			},
			{ panels: [{ disabled: true }, {}], min: "50", max: "50" },
			{
				panels: [{}, { disabled: true, defaultSize: 30 }, {}],
				min: "0",
				max: "70",
			},
		];
		for (const { panels, min, max } of cases) {
			const view = mount(group(panels));
			const [handle] = handles(view.host);
			for (const [key, bound] of [
				["Home", min],
				["End", max],
				["Home", min],
			] as const) {
				expect(handle?.getAttribute("aria-valuemin")).toBe(min);
				expect(handle?.getAttribute("aria-valuemax")).toBe(max);
				handle?.dispatchEvent(press(key));
				expect(handle?.getAttribute("aria-valuenow")).toBe(bound);
				expect(sizes(view.host).reduce((sum, size) => sum + size, 0)).toBe(100);
			}
			view.dispose();
		}
	});

	it("does nothing when disabled", () => {
		const view = mount(group([{}, {}], { disabled: true }));
		const [first] = handles(view.host);
		first?.dispatchEvent(press("ArrowRight"));
		expect(values(view.host)).toEqual(["50"]);
		expect(first?.getAttribute("aria-disabled")).toBe("true");
		view.dispose();
	});
});

describe("Resizable, collapse", () => {
	function handleOf(list: ResizablePanelHandle[]): ResizablePanelHandle {
		const api = list[0];
		if (api === undefined) throw new Error("no panel handle");
		return api;
	}

	function collapsing() {
		const calls: string[] = [];
		const refs: ResizablePanelHandle[] = [];
		const view = mount(
			group([
				{
					defaultSize: 25,
					minSize: 15,
					collapsible: true,
					collapsedSize: 4,
					onCollapse: () => calls.push("collapse"),
					onExpand: () => calls.push("expand"),
					panelRef: (api) => refs.push(api),
				},
				{ defaultSize: 75 },
			]),
		);
		return { view, calls, api: refs };
	}

	it("collapses and expands through the imperative API", () => {
		const { view, calls, api: apis } = collapsing();
		const api = handleOf(apis);
		expect(api.isCollapsed()).toBe(false);
		api.collapse();
		expect(sizes(view.host)).toEqual([4, 96]);
		expect(api.isCollapsed()).toBe(true);
		expect(panes(view.host)[0]?.dataset.state).toBe("collapsed");
		api.expand();
		expect(sizes(view.host)).toEqual([25, 75]);
		expect(calls).toEqual(["collapse", "expand"]);
		view.dispose();
	});

	it("resizes through the imperative API, within its bounds", () => {
		const { view, api: apis } = collapsing();
		const api = handleOf(apis);
		api.resize("30%");
		expect(sizes(view.host)[0]).toBe(30);
		api.resize(2);
		expect(sizes(view.host)[0]).toBe(4);
		api.resize(90);
		expect(sizes(view.host)[0]).toBe(90);
		expect(api.getSize().asPercentage).toBe(90);
		view.dispose();
	});

	it("collapses and expands on Enter and on a double-click", () => {
		const { view, calls } = collapsing();
		const [handle] = handles(view.host);
		handle?.dispatchEvent(press("Enter"));
		expect(sizes(view.host)[0]).toBe(4);
		handle?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
		expect(sizes(view.host)[0]).toBe(25);
		expect(calls).toEqual(["collapse", "expand"]);
		view.dispose();
	});

	it("collapses with the keyboard once pushed below its minimum, and expands again", () => {
		const { view } = collapsing();
		const [handle] = handles(view.host);
		handle?.dispatchEvent(press("ArrowLeft"));
		expect(sizes(view.host)[0]).toBe(20);
		handle?.dispatchEvent(press("ArrowLeft"));
		expect(sizes(view.host)[0]).toBe(15);
		handle?.dispatchEvent(press("ArrowLeft"));
		expect(sizes(view.host)[0]).toBe(4);
		expect(handle?.getAttribute("aria-valuemin")).toBe("4");
		handle?.dispatchEvent(press("ArrowRight"));
		expect(sizes(view.host)[0]).toBe(15);
		view.dispose();
	});

	it("opens a panel whose saved layout has it collapsed", () => {
		const reopen: Record<string, (at: ParentNode, api: () => void) => void> = {
			Enter: (host) => handles(host)[0]?.dispatchEvent(press("Enter")),
			"double-click": (host) =>
				handles(host)[0]?.dispatchEvent(
					new MouseEvent("dblclick", { bubbles: true }),
				),
			"expand()": (_host, expand) => expand(),
		};
		const cases: { panel: Spec; size: number }[] = [
			{ panel: { collapsible: true, defaultSize: 30 }, size: 30 },
			{ panel: { collapsible: true }, size: 50 },
			{ panel: { collapsible: true, minSize: 20, defaultSize: 0 }, size: 20 },
			{ panel: { collapsible: true, defaultSize: 0 }, size: 50 },
		];
		for (const { panel, size } of cases) {
			for (const [how, open] of Object.entries(reopen)) {
				const store = new Map<string, string>([
					["nebula:resizable:split", "[0,100]"],
				]);
				const refs: ResizablePanelHandle[] = [];
				const view = mount(
					group([{ ...panel, panelRef: (api) => refs.push(api) }, {}], {
						autoSaveId: "split",
						storage: {
							getItem: (key) => store.get(key) ?? null,
							setItem: (key, value) => void store.set(key, value),
						},
					}),
				);
				expect(sizes(view.host), how).toEqual([0, 100]);
				open(view.host, () => handleOf(refs).expand());
				expect(sizes(view.host), how).toEqual([size, 100 - size]);
				view.dispose();
			}
		}
	});

	it("tells a key or a double-click from a call", () => {
		const done = vi.fn();
		const refs: ResizablePanelHandle[] = [];
		const view = mount(
			group(
				[
					{ collapsible: true, defaultSize: 30, panelRef: (a) => refs.push(a) },
					{},
				],
				{ onLayoutChanged: done },
			),
		);
		const [handle] = handles(view.host);
		const last = () => done.mock.calls.at(-1)?.[1];
		for (const key of ["End", "Home", "Enter"]) {
			handle?.dispatchEvent(press(key));
			expect(last(), key).toEqual({ isUserInteraction: true });
		}
		handleOf(refs).resize(40);
		expect(last()).toEqual({ isUserInteraction: false });
		handle?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
		expect(last()).toEqual({ isUserInteraction: true });
		handleOf(refs).expand();
		expect(last()).toEqual({ isUserInteraction: false });
		view.dispose();
	});

	it("Home collapses a collapsible panel", () => {
		const { view } = collapsing();
		handles(view.host)[0]?.dispatchEvent(press("Home"));
		expect(sizes(view.host)[0]).toBe(4);
		view.dispose();
	});

	it("starts collapsed when its default size is the collapsed size", () => {
		const view = mount(
			group([
				{ defaultSize: 0, collapsible: true, minSize: 15 },
				{ defaultSize: 100 },
			]),
		);
		expect(sizes(view.host)).toEqual([0, 100]);
		expect(panes(view.host)[0]?.dataset.state).toBe("collapsed");
		view.dispose();
	});

	it("resets two panes on a double-click when nothing collapses", () => {
		const view = mount(group([{ defaultSize: 30 }, { defaultSize: 70 }]));
		const [handle] = handles(view.host);
		handle?.dispatchEvent(press("ArrowRight"));
		expect(sizes(view.host)[0]).toBe(35);
		handle?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
		expect(sizes(view.host)[0]).toBe(30);
		view.dispose();
	});
});

describe("Resizable, dragging", () => {
	/** jsdom lays nothing out: give each pane 100px of a 300px row. */
	function laidOut(view: { host: HTMLElement }) {
		for (const pane of panes(view.host)) {
			pane.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
		}
		const [handle] = handles(view.host);
		if (handle === undefined) throw new Error("no handle");
		handle.setPointerCapture = () => {};
		handle.releasePointerCapture = () => {};
		handle.hasPointerCapture = () => true;
		return handle;
	}

	const pointer = (type: string, x: number, pointerType = "mouse") => {
		const event = new MouseEvent(type, {
			bubbles: true,
			cancelable: true,
			clientX: x,
			clientY: 0,
		});
		Object.defineProperty(event, "pointerId", { value: 1 });
		Object.defineProperty(event, "pointerType", { value: pointerType });
		return event;
	};

	it("moves with the pointer, mouse or finger, and reports the end", () => {
		for (const kind of ["mouse", "touch"]) {
			const done = vi.fn();
			const change = vi.fn();
			const view = mount(
				group([{}, {}, {}], {
					onLayoutChange: change,
					onLayoutChanged: done,
				}),
			);
			const handle = laidOut(view);
			handle.dispatchEvent(pointer("pointerdown", 100, kind));
			handle.dispatchEvent(pointer("pointermove", 130, kind));
			expect(sizes(view.host)[0]).toBeCloseTo(33.333 + 10, 2);
			expect(done).not.toHaveBeenCalled();
			handle.dispatchEvent(pointer("pointerup", 130, kind));
			expect(done).toHaveBeenCalledTimes(1);
			expect(done.mock.calls[0]?.[1]).toEqual({ isUserInteraction: true });
			expect(change).toHaveBeenCalled();
			view.dispose();
		}
	});

	it("is not a drag at all for the secondary mouse button", () => {
		const view = mount(group([{}, {}]));
		const handle = laidOut(view);
		const event = pointer("pointerdown", 100);
		Object.defineProperty(event, "button", { value: 2 });
		handle.dispatchEvent(event);
		handle.dispatchEvent(pointer("pointermove", 150));
		expect(sizes(view.host)).toEqual([50, 50]);
		view.dispose();
	});

	it("collapses a collapsible panel dragged far enough, and gives it back when dragged out", () => {
		const view = mount(
			group([
				{ defaultSize: 50, minSize: 20, collapsible: true },
				{ defaultSize: 50 },
			]),
		);
		const handle = laidOut(view);
		handle.dispatchEvent(pointer("pointerdown", 150));
		handle.dispatchEvent(pointer("pointermove", 100));
		expect(sizes(view.host)[0]).toBeCloseTo(25, 2);
		handle.dispatchEvent(pointer("pointermove", 40));
		expect(sizes(view.host)).toEqual([0, 100]);
		handle.dispatchEvent(pointer("pointermove", 100));
		expect(sizes(view.host)[0]).toBeGreaterThanOrEqual(20);
		handle.dispatchEvent(pointer("pointerup", 100));
		view.dispose();
	});

	it("does not start without a layout, and when disabled", () => {
		const view = mount(group([{}, {}], { disabled: true }));
		const handle = laidOut(view);
		handle.dispatchEvent(pointer("pointerdown", 100));
		handle.dispatchEvent(pointer("pointermove", 150));
		expect(sizes(view.host)).toEqual([50, 50]);
		view.dispose();
	});

	it("keeps touch from scrolling the page instead of dragging", () => {
		const view = mount(group([{}, {}]));
		expect(handles(view.host)[0]?.className).toContain("touch-none");
		view.dispose();
	});
});

describe("Resizable, nesting", () => {
	it("moves only the group a handle belongs to", () => {
		const view = mount(
			ResizablePanelGroup({
				direction: "vertical",
				children: () =>
					html`${ResizablePanel({
						children: ResizablePanelGroup({
							children: () =>
								html`${ResizablePanel({ children: "a" })}${ResizableHandle({ label: "inner" })}${ResizablePanel({ children: "b" })}`,
						}),
					})}${ResizableHandle({ label: "outer" })}${ResizablePanel({ children: "c" })}`,
			}),
		);
		const outer = view.host.querySelector<HTMLElement>("[aria-label=outer]");
		const inner = view.host.querySelector<HTMLElement>("[aria-label=inner]");
		inner?.dispatchEvent(press("ArrowRight"));
		expect(inner?.getAttribute("aria-valuenow")).toBe("55");
		expect(outer?.getAttribute("aria-valuenow")).toBe("50");
		outer?.dispatchEvent(press("ArrowDown"));
		expect(outer?.getAttribute("aria-valuenow")).toBe("55");
		expect(inner?.getAttribute("aria-valuenow")).toBe("55");
		view.dispose();
	});
});

describe("Resizable, layouts", () => {
	it("starts from a layout given as an array or by id", () => {
		const byArray = mount(group([{}, {}, {}], { defaultLayout: [10, 20, 70] }));
		expect(sizes(byArray.host)).toEqual([10, 20, 70]);
		byArray.dispose();
		const byId = mount(
			group([{ id: "a" }, { id: "b" }, { id: "c" }], {
				defaultLayout: { a: 60, b: 30, c: 10 },
			}),
		);
		expect(sizes(byId.host)).toEqual([60, 30, 10]);
		byId.dispose();
	});

	it("saves under autoSaveId and restores on the next visit", () => {
		const store = new Map<string, string>();
		const storage: ResizableStorage = {
			getItem: (key) => store.get(key) ?? null,
			setItem: (key, value) => void store.set(key, value),
		};
		const first = mount(group([{}, {}, {}], { autoSaveId: "layout", storage }));
		handles(first.host)[0]?.dispatchEvent(press("ArrowRight"));
		first.dispose();
		expect(
			JSON.parse(store.get("nebula:resizable:layout") ?? "null"),
		).toHaveLength(3);
		const second = mount(
			group([{}, {}, {}], { autoSaveId: "layout", storage }),
		);
		expect(sizes(second.host)[0]).toBeCloseTo(33.333 + 5, 2);
		second.dispose();
	});

	it("ignores a saved layout of another shape or a broken one", () => {
		const storage: ResizableStorage = {
			getItem: () => "not json",
			setItem: () => {},
		};
		const view = mount(group([{}, {}], { autoSaveId: "x", storage }));
		expect(sizes(view.host)).toEqual([50, 50]);
		view.dispose();
		const wrong: ResizableStorage = {
			getItem: () => "[1,2,3]",
			setItem: () => {},
		};
		const other = mount(group([{}, {}], { autoSaveId: "x", storage: wrong }));
		expect(sizes(other.host)).toEqual([50, 50]);
		other.dispose();
	});

	it("reads and sets the layout through groupRef", () => {
		let api: ResizableGroupHandle | undefined;
		const onLayout = vi.fn();
		const view = mount(
			group([{ id: "a" }, { id: "b" }], {
				groupRef: (handle) => {
					api = handle;
				},
				onLayout,
			}),
		);
		expect(api?.getLayout()).toEqual({ a: 50, b: 50 });
		api?.setLayout({ a: 20, b: 80 });
		expect(sizes(view.host)).toEqual([20, 80]);
		expect(onLayout).toHaveBeenLastCalledWith([20, 80]);
		view.dispose();
	});

	it("reports each panel's resize with its size in the v4 shape", () => {
		const onResize = vi.fn();
		const view = mount(group([{ onResize }, {}]));
		handles(view.host)[0]?.dispatchEvent(press("ArrowRight"));
		expect(onResize).toHaveBeenCalledTimes(1);
		const [size, , previous] = onResize.mock.calls[0] ?? [];
		expect(size.asPercentage).toBe(55);
		expect(previous.asPercentage).toBe(50);
		view.dispose();
	});
});

describe("Resizable, server rendering", () => {
	it("renders the layout as classes, with no style attribute", () => {
		const html_ = renderToString(
			group([{}, {}, {}], { defaultLayout: [20, 30, 50] }),
		);
		const host = document.createElement("div");
		host.innerHTML = html_;
		expect(host.querySelector("[style]")).toBeNull();
		expect(
			panes(host).map((pane) =>
				[...pane.classList].find((name) => name.startsWith("grow-")),
			),
		).toEqual(["grow-20", "grow-30", "grow-50"]);
		expect(handles(host)).toHaveLength(2);
		expect(values(host)).toEqual(["20", "30"]);
	});
});

describe("Resizable, the two-pane API", () => {
	it("keeps the group's size and bounds for the first pane", () => {
		const onResize = vi.fn();
		const view = mount(
			group([{}, {}], {
				defaultSize: 40,
				minSize: 20,
				maxSize: 60,
				onResize,
			}),
		);
		const [handle] = handles(view.host);
		expect(handle?.getAttribute("aria-valuenow")).toBe("40");
		expect(handle?.getAttribute("aria-valuemin")).toBe("20");
		expect(handle?.getAttribute("aria-valuemax")).toBe("60");
		handle?.dispatchEvent(press("End"));
		expect(onResize).toHaveBeenLastCalledWith(60);
		expect(sizes(view.host)).toEqual([60, 40]);
		view.dispose();
	});

	it("bounds a group of two to 10 and 90 by default", () => {
		const view = mount(group([{}, {}]));
		const [handle] = handles(view.host);
		handle?.dispatchEvent(press("End"));
		expect(sizes(view.host)).toEqual([90, 10]);
		handle?.dispatchEvent(press("Home"));
		expect(sizes(view.host)).toEqual([10, 90]);
		view.dispose();
	});
});

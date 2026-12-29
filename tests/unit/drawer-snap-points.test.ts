/**
 * Drawer's snap points and nested drawers, as vaul has them: the sizes of the
 * points, where a release lands, the handle that moves between points by key
 * and reads the height, and a drawer opened over another.
 */

import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	overlayAt,
	resolveFadeIndex,
	settle,
	snapGeometry,
	snapSize,
} from "../../src/lib/drawerSnap.js";
import {
	Drawer,
	DrawerClose,
	DrawerContent,
	DrawerNestedRoot,
	type DrawerProps,
	DrawerTitle,
	DrawerTrigger,
	type SnapPointInfo,
} from "../../src/organisms/Drawer.js";
import { mount, press, tick } from "./helpers.js";

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
	document.body.innerHTML = "";
	document.body.style.cssText = "";
});

const one = (selector: string): HTMLElement | null =>
	document.querySelector<HTMLElement>(selector);

describe("snap point arithmetic", () => {
	it("reads a number as a fraction and a string as pixels", () => {
		expect(snapSize(0.5, 800)).toBe(400);
		expect(snapSize("355px", 800)).toBe(355);
		expect(snapSize("nonsense", 800)).toBe(0);
	});

	it("sizes the panel to the largest point and offsets the others", () => {
		const geometry = snapGeometry([0.25, "400px", 1], 800);
		expect(geometry.sizes).toEqual([200, 400, 800]);
		expect(geometry.largest).toBe(800);
		expect(geometry.offsets).toEqual([600, 400, 0]);
	});

	it("falls back to the last point for the fade index", () => {
		expect(resolveFadeIndex(undefined, 3)).toBe(2);
		expect(resolveFadeIndex(0, 3)).toBe(0);
		expect(resolveFadeIndex(9, 3)).toBe(2);
		expect(resolveFadeIndex(Number.NaN, 3)).toBe(2);
	});

	it("shows the backdrop in full from the fade index up, and none below", () => {
		const geometry = snapGeometry([0.25, 0.5, 1], 800);
		// Offsets 600, 400, 0; the panel is 800 tall, closed at 800.
		expect(overlayAt(600, geometry, 2)).toBe(0);
		expect(overlayAt(400, geometry, 2)).toBe(0);
		expect(overlayAt(0, geometry, 2)).toBe(1);
		expect(overlayAt(200, geometry, 2)).toBeCloseTo(0.5);
		expect(overlayAt(400, geometry, 1)).toBe(1);
		expect(overlayAt(500, geometry, 1)).toBeCloseTo(0.5);
		// Pushed past the first point toward the edge, it fades out.
		expect(overlayAt(700, geometry, 0)).toBeCloseTo(0.5);
		expect(overlayAt(800, geometry, 0)).toBe(0);
	});
});

describe("where a release lands", () => {
	const geometry = snapGeometry([0.25, 0.5, 1], 800);
	const base = {
		geometry,
		dimension: 800,
		dismissible: true,
		sequential: false,
		closeThreshold: 0.25,
	};

	it("goes to the nearest point when slow", () => {
		expect(settle({ ...base, active: 0, dragged: 150, velocity: 0.1 })).toEqual(
			{ kind: "snap", index: 1 },
		);
		expect(settle({ ...base, active: 1, dragged: 50, velocity: 0.1 })).toEqual({
			kind: "snap",
			index: 1,
		});
	});

	it("moves one point on a quick short drag", () => {
		expect(settle({ ...base, active: 0, dragged: 40, velocity: 0.6 })).toEqual({
			kind: "snap",
			index: 1,
		});
		expect(settle({ ...base, active: 2, dragged: -40, velocity: 0.6 })).toEqual(
			{ kind: "snap", index: 1 },
		);
	});

	it("closes on a quick drag from the first point", () => {
		expect(settle({ ...base, active: 0, dragged: -40, velocity: 0.6 })).toEqual(
			{ kind: "close" },
		);
		expect(
			settle({
				...base,
				active: 0,
				dragged: -40,
				velocity: 0.6,
				dismissible: false,
			}),
		).toEqual({ kind: "snap", index: 0 });
	});

	it("skips to the end on a fling, unless the points are sequential", () => {
		expect(settle({ ...base, active: 0, dragged: 100, velocity: 3 })).toEqual({
			kind: "snap",
			index: 2,
		});
		expect(settle({ ...base, active: 2, dragged: -100, velocity: 3 })).toEqual({
			kind: "close",
		});
		expect(
			settle({
				...base,
				active: 0,
				dragged: 40,
				velocity: 3,
				sequential: true,
			}),
		).toEqual({ kind: "snap", index: 1 });
	});

	it("closes when dragged a quarter of the first point past it", () => {
		// The first point is 200px; a quarter of it is 50px.
		expect(settle({ ...base, active: 0, dragged: -60, velocity: 0.1 })).toEqual(
			{ kind: "close" },
		);
		expect(settle({ ...base, active: 0, dragged: -30, velocity: 0.1 })).toEqual(
			{ kind: "snap", index: 0 },
		);
	});
});

function snapping(options: Partial<DrawerProps> = {}) {
	return Drawer({
		snapPoints: [0.25, 0.5, 1],
		...options,
		children: () =>
			html`${DrawerTrigger({ children: "Open" })}${DrawerContent({
				children: () => html`${DrawerTitle({ children: "Sheet" })}<p>Body</p>`,
			})}`,
	});
}

const open = (): void => {
	one("[data-slot='drawer-trigger']")?.click();
};
const panel = (): HTMLElement => {
	const found = one("[data-slot='drawer-content']");
	if (found === null) throw new Error("no panel");
	return found;
};
const handle = (): HTMLElement => {
	const found = one("[data-slot='drawer-handle']");
	if (found === null) throw new Error("no handle");
	return found;
};
const key = (name: string): void => {
	handle().dispatchEvent(press(name));
};

describe("a drawer with snap points", () => {
	it("is as large as its largest point and rests on the first", () => {
		mount(snapping());
		open();
		const height = window.innerHeight;
		expect(panel().style.height).toBe(`${height}px`);
		expect(panel().style.transform).toBe(
			`translate3d(0, ${height * 0.75}px, 0)`,
		);
	});

	it("rests on the point a pixel string names, from the other edges too", () => {
		mount(snapping({ snapPoints: ["200px", "500px"], direction: "top" }));
		open();
		expect(panel().style.height).toBe("500px");
		expect(panel().style.transform).toBe("translate3d(0, -300px, 0)");
	});

	it("starts on the active point it is given, and follows it", async () => {
		const active = signal<number | string | null>(0.5);
		mount(snapping({ activeSnapPoint: active }));
		open();
		const height = window.innerHeight;
		expect(panel().style.transform).toBe(
			`translate3d(0, ${height * 0.5}px, 0)`,
		);
		active(1);
		await tick();
		expect(panel().style.transform).toBe("");
	});

	it("puts nothing inline in the server render", () => {
		// The drawer renders no element of its own: its panel exists only once
		// opened, in the browser.
		const view = mount(snapping());
		expect(view.host.innerHTML).not.toContain("style=");
		expect(one("[data-slot='drawer-content']")).toBeNull();
	});

	it("gives the handle a slider's role and the height it stands at", () => {
		mount(snapping());
		open();
		const bar = handle();
		expect(bar.getAttribute("role")).toBe("slider");
		expect(bar.getAttribute("tabindex")).toBe("0");
		expect(bar.hasAttribute("aria-hidden")).toBe(false);
		expect(bar.getAttribute("aria-valuemin")).toBe("0");
		expect(bar.getAttribute("aria-valuemax")).toBe("2");
		expect(bar.getAttribute("aria-valuenow")).toBe("0");
		expect(bar.getAttribute("aria-valuetext")).toBe("25%");
		expect(bar.getAttribute("aria-orientation")).toBe("vertical");
	});

	it("moves between points with the arrows, Home and End, and says so", () => {
		const changes: (number | string | null)[] = [];
		mount(snapping({ setActiveSnapPoint: (point) => changes.push(point) }));
		open();
		const height = window.innerHeight;
		key("ArrowUp");
		expect(handle().getAttribute("aria-valuenow")).toBe("1");
		expect(handle().getAttribute("aria-valuetext")).toBe("50%");
		expect(panel().style.transform).toBe(
			`translate3d(0, ${height * 0.5}px, 0)`,
		);
		key("ArrowUp");
		key("ArrowUp");
		expect(handle().getAttribute("aria-valuenow")).toBe("2");
		key("ArrowDown");
		expect(handle().getAttribute("aria-valuenow")).toBe("1");
		key("Home");
		expect(handle().getAttribute("aria-valuenow")).toBe("0");
		key("End");
		expect(handle().getAttribute("aria-valuenow")).toBe("2");
		expect(changes).toEqual([0.5, 1, 0.5, 0.25, 1]);
	});

	it("never closes by the keyboard handle, and ignores other keys", () => {
		mount(snapping());
		open();
		key("ArrowDown");
		key("a");
		expect(handle().getAttribute("aria-valuenow")).toBe("0");
		expect(one("[data-slot='drawer-content']")).not.toBeNull();
	});

	it("keeps the app's point when it does not write back", () => {
		const active = signal<number | string | null>(0.25);
		mount(snapping({ activeSnapPoint: active, setActiveSnapPoint: () => {} }));
		open();
		const height = window.innerHeight;
		key("ArrowUp");
		expect(panel().style.transform).toBe(
			`translate3d(0, ${height * 0.75}px, 0)`,
		);
		expect(handle().getAttribute("aria-valuenow")).toBe("0");
	});

	it("reads the height the app words", () => {
		const label = (info: SnapPointInfo): string =>
			`${info.index + 1} of ${info.count}`;
		mount(
			Drawer({
				snapPoints: [0.25, 1],
				children: () =>
					html`${DrawerTrigger({ children: "Open" })}${DrawerContent({
						snapPointLabel: label,
						handleLabel: "Resize",
						children: () => DrawerTitle({ children: "Sheet" }),
					})}`,
			}),
		);
		open();
		expect(handle().getAttribute("aria-valuetext")).toBe("1 of 2");
		expect(handle().getAttribute("aria-label")).toBe("Resize");
	});

	it("keeps the slider off a drawer with a single point or none", () => {
		mount(snapping({ snapPoints: [0.5] }));
		open();
		expect(handle().getAttribute("role")).toBeNull();
		document.body.innerHTML = "";
		mount(snapping({ snapPoints: undefined }));
		open();
		expect(handle().getAttribute("aria-hidden")).toBe("true");
		expect(panel().style.transform).toBe("");
	});

	it("focuses the content before the handle", () => {
		mount(
			Drawer({
				snapPoints: [0.5, 1],
				children: () =>
					html`${DrawerTrigger({ children: "Open" })}${DrawerContent({
						children: () =>
							html`${DrawerTitle({ children: "Sheet" })}<button id="inside">Go</button>`,
					})}`,
			}),
		);
		open();
		expect(document.activeElement?.id).toBe("inside");
	});
});

describe("a drag among snap points", () => {
	function pointer(type: string, y: number) {
		return new PointerEvent(type, {
			bubbles: true,
			clientY: y,
			clientX: 10,
			pointerId: 1,
			isPrimary: true,
			button: 0,
		});
	}

	function drag(from: number, to: number): void {
		const target = panel();
		target.setPointerCapture = () => {};
		target.releasePointerCapture = () => {};
		target.hasPointerCapture = () => false;
		target.dispatchEvent(pointer("pointerdown", from));
		target.dispatchEvent(pointer("pointermove", to));
		target.dispatchEvent(pointer("pointerup", to));
	}

	it("lands on the point nearest where the finger let go", async () => {
		mount(snapping());
		open();
		// Past the entrance, where a vertical press belongs to the content.
		vi.spyOn(performance, "now").mockReturnValue(performance.now() + 5000);
		const height = window.innerHeight;
		drag(600, 600 - height * 0.4);
		await tick();
		expect(handle().getAttribute("aria-valuenow")).toBe("2");
	});

	it("closes when pulled well past the first point", async () => {
		mount(snapping());
		open();
		vi.spyOn(performance, "now").mockReturnValue(performance.now() + 5000);
		drag(600, 600 + window.innerHeight * 0.2);
		await tick();
		expect(
			one("[data-slot='drawer-content']")?.getAttribute("data-state") ??
				"closed",
		).toBe("closed");
	});
});

describe("nested drawers", () => {
	function nested() {
		return Drawer({
			children: () =>
				html`${DrawerTrigger({ children: "Open outer" })}${DrawerContent({
					children: () =>
						html`${DrawerTitle({ children: "Outer" })}${DrawerNestedRoot({
							children: () =>
								html`${DrawerTrigger({ children: "Open inner" })}${DrawerContent(
									{
										children: () =>
											html`${DrawerTitle({ children: "Inner" })}<button id="inner-button">In</button>`,
									},
								)}`,
						})}`,
				})}`,
		});
	}

	const panels = (): HTMLElement[] => [
		...document.querySelectorAll<HTMLElement>("[data-slot='drawer-content']"),
	];
	const opened = (): HTMLElement[] =>
		panels().filter(
			(candidate) => candidate.getAttribute("data-state") === "open",
		);
	const openInner = (): void => {
		const triggers = document.querySelectorAll<HTMLElement>(
			"[data-slot='drawer-trigger']",
		);
		triggers[triggers.length - 1]?.click();
	};

	it("must sit inside another drawer", () => {
		expect(() => mount(DrawerNestedRoot({ children: () => html`` }))).toThrow();
	});

	it("recedes and shrinks the outer panel while the inner one is open", () => {
		mount(nested());
		open();
		expect(panels()[0]?.style.transform).toBe("");
		openInner();
		expect(panels()).toHaveLength(2);
		const outer = panels()[0];
		expect(outer?.style.transform).toContain("scale(");
		expect(outer?.style.transform).toContain("translate3d(0, -16px, 0)");
	});

	it("closes the inner drawer first on Escape, then the outer one", async () => {
		mount(nested());
		open();
		openInner();
		expect(document.activeElement?.id).toBe("inner-button");
		document.dispatchEvent(press("Escape"));
		await tick();
		expect(opened()).toHaveLength(1);
		expect(panels()[0]?.style.transform).toBe("");
		document.dispatchEvent(press("Escape"));
		await tick();
		expect(opened()).toHaveLength(0);
	});

	it("closes only the inner drawer on a press outside both", async () => {
		mount(nested());
		open();
		openInner();
		const overlays = document.querySelectorAll<HTMLElement>(
			"[data-slot='drawer-overlay']",
		);
		overlays[overlays.length - 1]?.dispatchEvent(
			new PointerEvent("pointerdown", { bubbles: true, composed: true }),
		);
		await tick();
		expect(opened()).toHaveLength(1);
	});

	it("keeps a close button placed after the nested root on the outer drawer", async () => {
		mount(
			Drawer({
				children: () =>
					html`${DrawerTrigger({ children: "Open outer" })}${DrawerContent({
						children: () =>
							html`${DrawerTitle({ children: "Outer" })}${DrawerNestedRoot({
								children: () =>
									html`${DrawerContent({
										children: () => DrawerTitle({ children: "Inner" }),
									})}`,
							})}${DrawerClose({ children: "Close outer" })}`,
					})}`,
			}),
		);
		open();
		one("[data-slot='drawer-close']")?.click();
		await tick();
		expect(opened()).toHaveLength(0);
	});
});

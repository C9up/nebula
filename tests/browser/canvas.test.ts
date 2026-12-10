/**
 * Canvas in Chromium: the view fits the measured cards, the edges meet their
 * sides, the pointer pans and zooms, Tab walks the graph in order and brings
 * each node into view, and the server's list reads before the script.
 *
 * `nebula.css` is the stylesheet the `css` adapter ships: the canvas's own
 * classes (`absolute`, `overflow-clip`, `w-max`) are what lay the graph out.
 */

import "../../nebula.css";
import { html, render, renderToString, resetIds } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	Canvas,
	type CanvasEdge,
	type CanvasNode,
	Controls,
} from "../../src/organisms/Canvas.js";
import {
	Node,
	NodeContent,
	NodeHeader,
	NodeTitle,
} from "../../src/organisms/Node.js";

const NODES: readonly CanvasNode[] = [
	{ id: "plan", label: "Plan", position: { x: 0, y: 0 } },
	{ id: "search", label: "Search", position: { x: 500, y: -160 } },
	{ id: "read", label: "Read files", position: { x: 500, y: 160 } },
	{ id: "write", label: "Write", position: { x: 1000, y: 0 } },
	{ id: "review", label: "Review", position: { x: 1500, y: 0 } },
];

const EDGES: readonly CanvasEdge[] = [
	{ id: "a", source: "plan", target: "search", type: "animated" },
	{ id: "b", source: "plan", target: "read" },
	{ id: "c", source: "search", target: "write", type: "straight" },
	{ id: "d", source: "read", target: "write", type: "temporary" },
	{ id: "e", source: "write", target: "review" },
];

let host: HTMLElement;
const cleanups: (() => void)[] = [];

beforeEach(() => {
	host = document.createElement("div");
	host.className = "w-[600px] p-0";
	document.body.appendChild(host);
});

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
});

const frame = () =>
	new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function settle(frames = 3): Promise<void> {
	for (let i = 0; i < frames; i++) await frame();
}

function workflow(fitView = true) {
	return Canvas({
		label: "Agent workflow",
		nodes: NODES,
		edges: EDGES,
		fitView,
		renderNode: (node) =>
			Node({
				children: html`${NodeHeader({ children: NodeTitle({ children: node.label }) })}${NodeContent(
					{ children: "One step of the agent." },
				)}`,
			}),
		children: () => html`${Controls()}`,
	});
}

function root(): HTMLElement {
	const element = host.querySelector<HTMLElement>("[data-slot='canvas']");
	if (element === null) throw new Error("no canvas");
	return element;
}

function card(id: string): HTMLElement {
	const element = host.querySelector<HTMLElement>(
		`[data-slot='canvas-node'][data-id='${id}']`,
	);
	if (element === null) throw new Error(`no node ${id}`);
	return element;
}

function inside(inner: DOMRect, outer: DOMRect, slack = 1): boolean {
	return (
		inner.left >= outer.left - slack &&
		inner.right <= outer.right + slack &&
		inner.top >= outer.top - slack &&
		inner.bottom <= outer.bottom + slack
	);
}

function viewportTransform(): string {
	return (
		host.querySelector<HTMLElement>("[data-slot='canvas-viewport']")?.style
			.transform ?? ""
	);
}

function pointer(
	type: string,
	at: { x: number; y: number },
	pointerId = 1,
	target: Element = root(),
): void {
	target.dispatchEvent(
		new PointerEvent(type, {
			pointerId,
			pointerType: pointerId === 1 ? "mouse" : "touch",
			clientX: at.x,
			clientY: at.y,
			button: 0,
			buttons: 1,
			bubbles: true,
			cancelable: true,
		}),
	);
}

describe("Canvas in a browser", () => {
	it("fits every card in the view once measured", async () => {
		cleanups.push(render(workflow(), host));
		await settle();
		const pane = root().getBoundingClientRect();
		expect(pane.height).toBeGreaterThan(300);
		for (const node of NODES) {
			expect(
				inside(card(node.id).getBoundingClientRect(), pane),
				`${node.id} is in view`,
			).toBe(true);
		}
		// The graph is 1884px wide; the pane, 600: the view zoomed out.
		const zoom = Number(/scale\(([\d.]+)\)/.exec(viewportTransform())?.[1]);
		expect(zoom).toBeLessThan(0.35);
		expect(zoom).toBeGreaterThanOrEqual(0.25);
	});

	it("starts each edge on its source's side and ends it on its target's", async () => {
		cleanups.push(render(workflow(), host));
		await settle();
		const path = host.querySelector<SVGPathElement>("[data-slot='edge'] path");
		if (path === null) throw new Error("no edge");
		const matrix = path.getScreenCTM();
		if (matrix === null) throw new Error("no matrix");
		const start = new DOMPoint(
			path.getPointAtLength(0).x,
			path.getPointAtLength(0).y,
		).matrixTransform(matrix);
		const end = path.getPointAtLength(path.getTotalLength());
		const endOnScreen = new DOMPoint(end.x, end.y).matrixTransform(matrix);
		const plan = card("plan").getBoundingClientRect();
		const search = card("search").getBoundingClientRect();
		expect(start.x).toBeCloseTo(plan.right, 0);
		expect(start.y).toBeCloseTo(plan.top + plan.height / 2, 0);
		expect(endOnScreen.x).toBeCloseTo(search.left, 0);
		expect(endOnScreen.y).toBeCloseTo(search.top + search.height / 2, 0);
		// An animated edge runs a dot, shown when motion is allowed.
		const dot = host.querySelector("[data-slot='edge-dot']");
		expect(dot === null ? "none" : getComputedStyle(dot).display).not.toBe(
			"none",
		);
	});

	it("pans with a drag and zooms with Ctrl and the wheel", async () => {
		cleanups.push(render(workflow(false), host));
		await settle();
		const pane = root().getBoundingClientRect();
		const before = card("plan").getBoundingClientRect();
		const from = { x: pane.left + 300, y: pane.top + 40 };
		pointer("pointerdown", from);
		pointer("pointermove", { x: from.x + 1, y: from.y });
		// Under the threshold, a press is still a click.
		expect(viewportTransform()).toBe("translate(0px, 0px) scale(1)");
		pointer("pointermove", { x: from.x + 40, y: from.y + 30 });
		pointer("pointerup", { x: from.x + 40, y: from.y + 30 });
		await settle(1);
		const after = card("plan").getBoundingClientRect();
		expect(after.left - before.left).toBeCloseTo(40, 0);
		expect(after.top - before.top).toBeCloseTo(30, 0);

		// The point under the cursor stays put while zooming.
		const at = { x: after.left + 10, y: after.top + 10 };
		root().dispatchEvent(
			new WheelEvent("wheel", {
				deltaY: -20,
				ctrlKey: true,
				clientX: at.x,
				clientY: at.y,
				bubbles: true,
				cancelable: true,
			}),
		);
		await settle(1);
		const zoomed = card("plan").getBoundingClientRect();
		expect(zoomed.width).toBeGreaterThan(after.width);
		expect(zoomed.left + (10 * zoomed.width) / after.width).toBeCloseTo(
			at.x,
			0,
		);
		// A plain wheel is the page's.
		const plain = new WheelEvent("wheel", {
			deltaY: 50,
			bubbles: true,
			cancelable: true,
		});
		root().dispatchEvent(plain);
		expect(plain.defaultPrevented).toBe(false);
	});

	it("pinches with two fingers", async () => {
		cleanups.push(render(workflow(false), host));
		await settle();
		const pane = root().getBoundingClientRect();
		const a = { x: pane.left + 200, y: pane.top + 200 };
		const b = { x: pane.left + 300, y: pane.top + 200 };
		pointer("pointerdown", a, 2);
		pointer("pointerdown", b, 3);
		pointer("pointermove", { x: b.x + 100, y: b.y }, 3);
		pointer("pointerup", a, 2);
		pointer("pointerup", b, 3);
		const zoom = Number(/scale\(([\d.]+)\)/.exec(viewportTransform())?.[1]);
		expect(zoom).toBeCloseTo(2, 1);
	});

	it("walks the nodes with Tab in graph order, each brought into view", async () => {
		cleanups.push(render(workflow(false), host));
		await settle();
		const pane = root().getBoundingClientRect();
		const order = [
			...host.querySelectorAll<HTMLElement>("[data-slot='canvas-node']"),
		].map((item) => item.dataset.id);
		expect(order).toEqual(["plan", "search", "read", "write", "review"]);
		// At zoom 1 in a 600px pane, "review" starts 1500px to the right.
		expect(inside(card("review").getBoundingClientRect(), pane)).toBe(false);
		card("review").focus();
		await settle(1);
		expect(
			inside(
				card("review").getBoundingClientRect(),
				root().getBoundingClientRect(),
			),
		).toBe(true);
		// The canvas clips rather than scrolls: focus moved the view, not a scrollbar.
		expect(root().scrollLeft).toBe(0);
		expect(root().scrollTop).toBe(0);
	});

	it("reads before its script runs: the server's list, one card under the other", () => {
		resetIds();
		host.innerHTML = renderToString(workflow());
		const items = [
			...host.querySelectorAll<HTMLElement>("[data-slot='canvas-node']"),
		];
		expect(items).toHaveLength(5);
		const rects = items.map((item) => item.getBoundingClientRect());
		for (let index = 1; index < rects.length; index++) {
			const above = rects[index - 1];
			const rect = rects[index];
			if (above === undefined || rect === undefined) continue;
			expect(
				rect.top,
				`node ${index} under the one before`,
			).toBeGreaterThanOrEqual(above.bottom);
		}
		const links = items[1]?.querySelector<HTMLElement>(
			"[data-slot='canvas-node-links']",
		);
		expect(links?.textContent).toBe("From Plan. To Write.");
		expect(links?.getBoundingClientRect().height).toBeGreaterThan(0);
		// The list scrolls inside the canvas's height.
		expect(root().scrollHeight).toBeGreaterThan(root().clientHeight);
		expect(getComputedStyle(root()).overflowY).toBe("auto");
	});
});

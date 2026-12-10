import { html, hydrate, renderToString, resetIds } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	edgeGeometry,
	edgeSides,
	fitViewport,
	graphOrder,
	revealBox,
	zoomAround,
} from "../../src/lib/canvasGeometry.js";
import {
	Canvas,
	type CanvasEdge,
	type CanvasNode,
	Controls,
	Edge,
	Panel,
} from "../../src/organisms/Canvas.js";
import { Node, NodeHeader, NodeTitle } from "../../src/organisms/Node.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const NODES: readonly CanvasNode[] = [
	// Given out of graph order: the canvas sorts them.
	{ id: "answer", label: "Answer", position: { x: 900, y: 0 } },
	{ id: "plan", label: "Plan", position: { x: 0, y: 0 } },
	{ id: "search", label: "Search", position: { x: 450, y: -120 } },
	{ id: "read", label: "Read files", position: { x: 450, y: 120 } },
];

const EDGES: readonly CanvasEdge[] = [
	{ id: "e1", source: "plan", target: "search", type: "animated" },
	{
		id: "e2",
		source: "plan",
		target: "read",
		type: "temporary",
		label: "if needed",
	},
	{ id: "e3", source: "search", target: "answer", type: "straight" },
	{ id: "e4", source: "read", target: "answer" },
];

function canvas(extra?: { children?: () => unknown }) {
	return Canvas({
		label: "Agent workflow",
		nodes: NODES,
		edges: EDGES,
		children: () =>
			html`${Controls()}${Panel({ position: "top-right", children: "Run 12" })}${extra?.children?.()}`,
	});
}

function nodeItems(): HTMLElement[] {
	return [
		...document.querySelectorAll<HTMLElement>("[data-slot='canvas-node']"),
	];
}

describe("canvas geometry", () => {
	const box = (x: number, y: number) => ({ x, y, width: 100, height: 40 });

	it("leaves by the side facing the target", () => {
		expect(edgeSides(box(0, 0), box(300, 20))).toEqual({
			from: "right",
			to: "left",
		});
		expect(edgeSides(box(300, 0), box(0, 20))).toEqual({
			from: "left",
			to: "right",
		});
		expect(edgeSides(box(0, 0), box(10, 200))).toEqual({
			from: "bottom",
			to: "top",
		});
		expect(edgeSides(box(0, 200), box(10, 0))).toEqual({
			from: "top",
			to: "bottom",
		});
	});

	it("draws a bezier, a line, and their middle", () => {
		const curve = edgeGeometry(box(0, 0), box(300, 0));
		expect(curve.d).toBe("M100,20 C200,20 200,20 300,20");
		expect(curve.mid).toEqual({ x: 200, y: 20 });
		const line = edgeGeometry(box(0, 0), box(300, 100), "straight");
		expect(line.d).toBe("M100,20 L300,120");
		expect(line.mid).toEqual({ x: 200, y: 70 });
		// Overlapping ends curl out instead of folding back.
		const back = edgeGeometry(box(0, 0), box(50, 300));
		expect(back.fromSide).toBe("bottom");
		expect(back.d.startsWith("M50,40 C50,")).toBe(true);
	});

	it("orders the graph from its sources, ties in the given order", () => {
		expect(
			graphOrder(
				["d", "a", "b", "c"],
				[
					{ source: "a", target: "b" },
					{ source: "a", target: "c" },
					{ source: "b", target: "d" },
					{ source: "c", target: "d" },
				],
			),
		).toEqual(["a", "b", "c", "d"]);
		// A cycle keeps every node, in the given order.
		expect(
			graphOrder(
				["x", "y", "z"],
				[
					{ source: "x", target: "y" },
					{ source: "y", target: "x" },
					{ source: "y", target: "z" },
				],
			),
		).toEqual(["x", "y", "z"]);
		// An edge to an unknown node is ignored.
		expect(graphOrder(["a"], [{ source: "a", target: "ghost" }])).toEqual([
			"a",
		]);
	});

	it("fits every box in the pane, never zooming in past the cap", () => {
		const view = fitViewport(
			[box(0, 0), box(900, 160)],
			{ width: 500, height: 300 },
			{ x: 0, y: 0, zoom: 1 },
			{ minZoom: 0.25, maxZoom: 1 },
		);
		expect(view.zoom).toBeCloseTo(0.4);
		expect(view.x).toBeCloseTo(250 - 500 * 0.4);
		expect(view.y).toBeCloseTo(150 - 100 * 0.4);
		const small = fitViewport(
			[box(0, 0)],
			{ width: 500, height: 300 },
			{ x: 0, y: 0, zoom: 1 },
			{ minZoom: 0.25, maxZoom: 1 },
		);
		expect(small.zoom).toBe(1);
		// No pane, no change.
		const same = { x: 3, y: 4, zoom: 1 };
		expect(
			fitViewport([box(0, 0)], { width: 0, height: 0 }, same, {
				minZoom: 0.25,
				maxZoom: 1,
			}),
		).toBe(same);
	});

	it("zooms around a point that stays put, within the bounds", () => {
		const view = zoomAround(
			{ x: 0, y: 0, zoom: 1 },
			2,
			{ x: 100, y: 50 },
			0.25,
			2,
		);
		expect(view).toEqual({ x: -100, y: -50, zoom: 2 });
		expect(zoomAround(view, 4, { x: 0, y: 0 }, 0.25, 2).zoom).toBe(2);
	});

	it("moves the view as little as it takes to show a box", () => {
		const pane = { width: 400, height: 300 };
		const view = { x: 0, y: 0, zoom: 1 };
		expect(revealBox(view, box(50, 50), pane)).toBe(view);
		expect(revealBox(view, box(500, 50), pane)).toEqual({
			x: -216,
			y: 0,
			zoom: 1,
		});
		expect(revealBox(view, box(-80, 50), pane)).toEqual({
			x: 96,
			y: 0,
			zoom: 1,
		});
	});
});

describe("Canvas before its script", () => {
	it("renders an ordered list in graph order, each node with its links, and no style", () => {
		resetIds();
		const page = renderToString(canvas());
		expect(page).not.toMatch(/\sstyle=/);
		const host = document.createElement("div");
		host.innerHTML = page;
		const items = [
			...host.querySelectorAll<HTMLElement>("ol > [data-slot='canvas-node']"),
		];
		expect(items.map((item) => item.getAttribute("aria-label"))).toEqual([
			"Plan",
			"Search",
			"Read files",
			"Answer",
		]);
		expect(items.every((item) => item.getAttribute("tabindex") === "0")).toBe(
			true,
		);
		const links = items.map(
			(item) =>
				item.querySelector("[data-slot='canvas-node-links']")?.textContent,
		);
		expect(links).toEqual([
			"To Search, Read files (if needed).",
			"From Plan. To Answer.",
			"From Plan (if needed). To Answer.",
			"From Search, Read files.",
		]);
		// The links are visible: the list is the page until the script runs.
		expect(
			items[0]?.querySelector("[data-slot='canvas-node-links']")?.className,
		).not.toContain("sr-only");
		// No edge can be drawn before the nodes are measured, and no dead button.
		expect(host.querySelector("[data-slot='edge']")).toBeNull();
		expect(host.querySelector("[data-slot='controls']")).toBeNull();
		expect(host.querySelector("[data-slot='panel']")?.className).toContain(
			"relative",
		);
		expect(
			host.querySelector("[data-slot='canvas']")?.getAttribute("aria-label"),
		).toBe("Agent workflow");
	});

	it("hydrates the server's list into the drawn graph", () => {
		resetIds();
		const page = renderToString(canvas());
		const host = document.createElement("div");
		document.body.appendChild(host);
		host.innerHTML = page;
		const first = host.querySelector("[data-slot='canvas-node']");
		resetIds();
		const stop = hydrate(host, () => canvas());
		// The server's elements are kept, not rebuilt.
		expect(host.querySelector("[data-slot='canvas-node']")).toBe(first);
		expect(host.querySelectorAll("[data-slot='edge']")).toHaveLength(4);
		expect(host.querySelector("[data-slot='controls']")).not.toBeNull();
		stop();
	});
});

describe("Canvas", () => {
	it("places each node by script and draws every edge once mounted", () => {
		const view = mount(canvas());
		const items = nodeItems();
		expect(items).toHaveLength(4);
		const plan = items[0];
		expect(plan?.className).toContain("absolute");
		expect(plan?.style.transform).toBe("translate(0px,0px)");
		expect(items[2]?.style.transform).toBe("translate(450px,120px)");
		expect(
			plan?.querySelector("[data-slot='canvas-node-links']")?.className,
		).toBe("sr-only");
		const viewport = document.querySelector<HTMLElement>(
			"[data-slot='canvas-viewport']",
		);
		expect(viewport?.style.transform).toBe("translate(0px,0px) scale(1)");

		const edges = [
			...document.querySelectorAll<SVGGElement>("[data-slot='edge']"),
		];
		expect(edges.map((edge) => edge.dataset.type)).toEqual([
			"animated",
			"temporary",
			"straight",
			"bezier",
		]);
		const animated = edges[0]?.querySelector("[data-slot='edge-dot']");
		expect(animated?.getAttribute("class")).toContain("motion-reduce:hidden");
		expect(animated?.querySelector("animateMotion")?.getAttribute("path")).toBe(
			edges[0]?.querySelector("path")?.getAttribute("d"),
		);
		expect(
			edges[1]?.querySelector("path")?.getAttribute("stroke-dasharray"),
		).toBe("5 5");
		expect(edges[1]?.querySelector("text")?.textContent).toBe("if needed");
		expect(edges[2]?.querySelector("path")?.getAttribute("d")).toMatch(
			/^M\S+ L\S+$/,
		);
		expect(edges[0]?.querySelector("path")?.namespaceURI).toBe(
			"http://www.w3.org/2000/svg",
		);
		// The edges are read through the nodes' links, not drawn twice.
		expect(
			document
				.querySelector("[data-slot='canvas-edges']")
				?.getAttribute("aria-hidden"),
		).toBe("true");
		view.dispose();
	});

	it("zooms and fits through named controls", () => {
		const view = mount(canvas());
		const toolbar = document.querySelector(
			"[data-slot='controls'] [role='toolbar']",
		);
		expect(toolbar?.getAttribute("aria-label")).toBe("Canvas controls");
		const buttons = [
			...document.querySelectorAll<HTMLButtonElement>(
				"[data-slot='controls'] button",
			),
		];
		expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
			"Zoom in",
			"Zoom out",
			"Fit view",
		]);
		const viewport = document.querySelector<HTMLElement>(
			"[data-slot='canvas-viewport']",
		);
		buttons[0]?.click();
		expect(viewport?.style.transform).toContain("scale(1.2)");
		buttons[1]?.click();
		expect(viewport?.style.transform).toContain("scale(1)");
		view.dispose();
	});

	it("pans with the arrows and zooms with the keys on a focused node", () => {
		const view = mount(canvas());
		const node = nodeItems()[0];
		const viewport = document.querySelector<HTMLElement>(
			"[data-slot='canvas-viewport']",
		);
		const press = (key: string, shiftKey = false) => {
			const event = new KeyboardEvent("keydown", {
				key,
				shiftKey,
				bubbles: true,
				cancelable: true,
			});
			node?.dispatchEvent(event);
			return event.defaultPrevented;
		};
		expect(press("ArrowRight")).toBe(true);
		expect(viewport?.style.transform).toBe("translate(-50px,0px) scale(1)");
		press("ArrowDown", true);
		expect(viewport?.style.transform).toBe("translate(-50px,-200px) scale(1)");
		press("+");
		expect(viewport?.style.transform).toContain("scale(1.2)");
		expect(press("a")).toBe(false);
		view.dispose();
	});

	it("leaves keys typed inside a node's content alone", () => {
		const view = mount(
			Canvas({
				nodes: [{ id: "a", label: "A", position: { x: 0, y: 0 } }],
				renderNode: () => html`<input data-testid="field" />`,
			}),
		);
		const field = document.querySelector<HTMLInputElement>(
			"[data-testid='field']",
		);
		const event = new KeyboardEvent("keydown", {
			key: "ArrowLeft",
			bubbles: true,
			cancelable: true,
		});
		field?.dispatchEvent(event);
		expect(event.defaultPrevented).toBe(false);
		view.dispose();
	});

	it("renders a Node titled with the label by default, and follows new nodes", async () => {
		const { signal } = await import("@c9up/aurora");
		const nodes = signal<readonly CanvasNode[]>([
			{ id: "a", label: "Alpha", position: { x: 0, y: 0 } },
		]);
		const view = mount(Canvas({ nodes }));
		expect(
			document.querySelector("[data-slot='node-title']")?.textContent,
		).toBe("Alpha");
		nodes([...nodes(), { id: "b", label: "Beta", position: { x: 10, y: 20 } }]);
		const items = nodeItems();
		expect(items.map((item) => item.getAttribute("aria-label"))).toEqual([
			"Alpha",
			"Beta",
		]);
		expect(items[1]?.style.transform).toBe("translate(10px,20px)");
		nodes([{ id: "b", label: "Beta", position: { x: 30, y: 20 } }]);
		expect(nodeItems()).toHaveLength(1);
		expect(nodeItems()[0]?.style.transform).toBe("translate(30px,20px)");
		view.dispose();
	});

	it("uses the given texts", () => {
		const view = mount(
			Canvas({
				label: "Flux",
				instructions: "Glisser pour déplacer.",
				incomingLabel: "Depuis",
				outgoingLabel: "Vers",
				nodes: NODES,
				edges: EDGES,
				children: () =>
					html`${Controls({ label: "Commandes", zoomInLabel: "Zoomer", zoomOutLabel: "Dézoomer", fitViewLabel: "Tout voir", showZoom: true })}`,
			}),
		);
		const root = document.querySelector("[data-slot='canvas']");
		expect(root?.getAttribute("aria-label")).toBe("Flux");
		const instructions = document.getElementById(
			root?.getAttribute("aria-describedby") ?? "",
		);
		expect(instructions?.textContent).toBe("Glisser pour déplacer.");
		expect(
			nodeItems()[1]?.querySelector("[data-slot='canvas-node-links']")
				?.textContent,
		).toBe("Depuis Plan. Vers Answer.");
		expect(
			[...document.querySelectorAll("[data-slot='controls'] button")].map(
				(button) => button.getAttribute("aria-label"),
			),
		).toEqual(["Zoomer", "Dézoomer", "Tout voir"]);
		view.dispose();
	});

	it("places a panel in its corner once mounted", () => {
		const view = mount(canvas());
		const panel = document.querySelector<HTMLElement>("[data-slot='panel']");
		expect(panel?.dataset.position).toBe("top-right");
		expect(panel?.className).toContain("absolute");
		expect(panel?.className).toContain("right-0");
		const controls = document.querySelector<HTMLElement>(
			"[data-slot='controls']",
		);
		expect(controls?.dataset.position).toBe("bottom-left");
		view.dispose();
	});
});

describe("Edge", () => {
	it("draws a path, a handle at its source and an arrow at its target", () => {
		const geometry = edgeGeometry(
			{ x: 0, y: 0, width: 100, height: 40 },
			{ x: 300, y: 0, width: 100, height: 40 },
		);
		const view = mount(
			html`<svg>${Edge({ geometry, markerEnd: "arrow", class: "text-primary" })}</svg>`,
		);
		const edge = document.querySelector("[data-slot='edge']");
		expect(edge?.getAttribute("class")).toContain("text-primary");
		expect(edge?.querySelector("path")?.getAttribute("marker-end")).toBe(
			"url(#arrow)",
		);
		const handle = edge?.querySelector("[data-slot='edge-handle']");
		expect(handle?.getAttribute("cx")).toBe("100");
		expect(edge?.querySelector("[data-slot='edge-dot']")).toBeNull();
		expect(edge?.querySelector("[data-slot='edge-label']")).toBeNull();
		view.dispose();
	});
});

describe("Node inside a Canvas", () => {
	it("is the card a renderNode returns", () => {
		const view = mount(
			Canvas({
				nodes: [{ id: "a", label: "A", position: { x: 0, y: 0 } }],
				renderNode: (node) =>
					Node({
						children: NodeHeader({
							children: NodeTitle({ children: `Step ${node.label}` }),
						}),
					}),
			}),
		);
		const item = nodeItems()[0];
		expect(item?.querySelector("[data-slot='node']")).not.toBeNull();
		expect(item?.querySelector("[data-slot='node-title']")?.textContent).toBe(
			"Step A",
		);
		view.dispose();
	});
});

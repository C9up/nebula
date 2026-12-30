/**
 * Canvas — a workflow drawn as cards joined by arrows, in a view that pans and
 * zooms.
 *
 *   Canvas({
 *     label: "Agent workflow",
 *     nodes: [
 *       { id: "plan", label: "Plan", position: { x: 0, y: 0 } },
 *       { id: "search", label: "Search", position: { x: 480, y: 0 } },
 *     ],
 *     edges: [{ id: "plan-search", source: "plan", target: "search", type: "animated" }],
 *     renderNode: (node) => Node({ children: NodeHeader({ children: NodeTitle({ children: node.label }) }) }),
 *     children: () => html`${Controls()}${Panel({ position: "top-right", children: "Run 12" })}`,
 *   })
 *
 * The caller places the nodes (`position`, in pixels): there is no automatic
 * layout. The nodes are HTML, laid out by the script; the edges are SVG paths
 * between the sides of the measured cards, a curve, a line, a dashed curve or
 * a curve with a dot running along it.
 *
 * BEFORE THE SCRIPT the canvas is a list. The server cannot place a node: a
 * position is a `style`, which a Content-Security-Policy blocks in the markup.
 * So the server renders the nodes as an ordered list, in the order the graph
 * runs, each with a line naming where it comes from and where it leads ("From
 * Plan. To Search."). That list is also what a screen reader walks once the
 * script has drawn the graph: the line moves off screen, the order stays.
 *
 * Panning: drag the background or a node, with a mouse or one finger. Zooming:
 * pinch, Ctrl + wheel (a trackpad's pinch), the `Controls`, or the keys. Each
 * node is a Tab stop, in graph order; on a node, the arrows pan, `+` and `-`
 * zoom, `0` fits the view; focusing a node out of view brings it into view.
 *
 * The part names and props follow Vercel's AI Elements (`canvas.tsx`,
 * `edge.tsx`, `controls.tsx`, `panel.tsx`, https://github.com/vercel/ai-elements,
 * Copyright 2023 Vercel, Inc., Apache License 2.0), which wrap React Flow.
 * Changed: no React Flow, so `nodes` and `edges` are nebula's own shapes, and
 * a node's content comes from `renderNode`, not from a map of node types.
 *
 * NAMED DEVIATION — a plain wheel scrolls the page. Vercel's canvas pans on
 * scroll; a canvas inside a page of text would then trap the reader's wheel
 * whenever the pointer crosses it. `panOnScroll` turns Vercel's behaviour on.
 *
 * The pan keeps its own pointer handlers and does not use aurora's `@pan`: it
 * starts after 3 px where `@pan` waits for 10, it pinches with two pointers
 * where `@pan` follows one, and a press on a control inside the canvas must
 * not start it.
 *
 * NAMED DEVIATION — dragging pans. Vercel's draws a selection box instead;
 * there is nothing to select here, as nodes are not edited.
 *
 * NAMED DEVIATION — `Edge` is one component with a `type`, where Vercel's is
 * an object of React Flow edge renderers (`Edge.Animated`, `Edge.Temporary`).
 *
 * Not built: editing (dragging a node, drawing an edge), so neither Vercel's
 * `Connection` (the line drawn while connecting) nor its `Toolbar` (a bar
 * shown under the selected node) has a use. A minimap neither.
 */

import {
	component,
	createContext,
	each,
	html,
	inject,
	memo,
	on,
	onMount,
	onUnmount,
	provide,
	type ReadSignal,
	ref,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import { Button } from "../atoms/Button.js";
import {
	type Box,
	clamp,
	type EdgeGeometry,
	type EdgeType,
	edgeGeometry,
	fitViewport,
	graphOrder,
	type Point,
	revealBox,
	type Size,
	type Viewport,
	zoomAround,
} from "../lib/canvasGeometry.js";
import type { Child, Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { MinusIcon, PlusIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { Toolbar } from "../molecules/Toolbar.js";
import { Node, NodeHeader, NodeTitle } from "./Node.js";

/** One node of the graph. */
export interface CanvasNode<Data = unknown> {
	/** Unique in the canvas. Edges name their ends by it. */
	readonly id: string;
	/** The top-left corner of the card, in pixels. */
	readonly position: Point;
	/**
	 * The node's accessible name, and how the other nodes name it in their
	 * links ("From Plan").
	 */
	readonly label: string;
	/** Anything `renderNode` needs. */
	readonly data?: Data;
}

/** One arrow, from `source` to `target`. */
export interface CanvasEdge {
	readonly id: string;
	readonly source: string;
	readonly target: string;
	/** Default `"bezier"`. */
	readonly type?: EdgeType;
	/** Written at the middle of the edge, and read after the node it names. */
	readonly label?: string;
}

/** Where a `Panel` sits in the canvas. */
export type PanelPosition =
	| "top-left"
	| "top-center"
	| "top-right"
	| "bottom-left"
	| "bottom-center"
	| "bottom-right";

interface CanvasApi {
	/** False on the server and through hydration: the canvas is a list. */
	readonly mounted: () => boolean;
	readonly zoom: () => number;
	readonly minZoom: number;
	readonly maxZoom: number;
	zoomIn(): void;
	zoomOut(): void;
	fitView(): void;
}

const CanvasContext = createContext<CanvasApi>("Canvas");

/** Each zoom step of the keys and the controls. */
const ZOOM_STEP = 1.2;
/** How far the arrows pan, in screen pixels; four times that with Shift. */
const PAN_STEP = 50;
/** How far a pointer moves before a press becomes a pan. */
const DRAG_THRESHOLD = 3;
/** A press on one of these is the control's, not the canvas's. */
const INTERACTIVE =
	"a,button,input,select,textarea,label,summary,[contenteditable],[role=button],[data-slot=panel],[data-slot=controls]";

export interface CanvasProps<Data> {
	/** The nodes, each with its position. */
	nodes: Reactive<readonly CanvasNode<Data>[]>;
	edges?: Reactive<readonly CanvasEdge[]>;
	/**
	 * A node's card, usually a `Node`. Called again when the node's object
	 * changes: keep the same object for a node that did not. Default: a `Node`
	 * with the label as its title.
	 */
	renderNode?: (node: CanvasNode<Data>) => Child;
	/** Show every node once they are measured. Default `true`. */
	fitView?: boolean;
	/** The view when `fitView` is false. Default `{ x: 0, y: 0, zoom: 1 }`. */
	defaultViewport?: Viewport;
	/** Default `0.25`. */
	minZoom?: number;
	/** Default `2`. Fitting the view never zooms in past `1`. */
	maxZoom?: number;
	/** A plain wheel pans the canvas instead of scrolling the page. */
	panOnScroll?: boolean;
	/** The canvas's accessible name. Default `"Workflow"`. */
	label?: string;
	/** Read when the canvas is entered, once the script runs. */
	instructions?: string;
	/** Before the nodes a node comes from. Default `"From"`. */
	incomingLabel?: string;
	/** Before the nodes a node leads to. Default `"To"`. */
	outgoingLabel?: string;
	/** On the root. Its height is the canvas's: `h-96` by default. */
	class?: Reactive<string>;
	/** `Controls` and `Panel`s, built in `() =>`. */
	children?: Parts;
}

export function Canvas<Data = unknown>(
	props: CanvasProps<Data>,
): TemplateResult {
	// A component around the body: the canvas provides its context and hooks
	// mount and unmount, which only run inside one. `component` needs a
	// concrete prop type, which a generic `Data` is not, so the props are
	// closed over rather than passed.
	return component(() => body(props))();
}

/** The names of the nodes a node comes from and leads to. */
interface Links {
	readonly incoming: readonly string[];
	readonly outgoing: readonly string[];
}

interface DrawnEdge {
	readonly edge: CanvasEdge;
	readonly geometry: EdgeGeometry;
}

function body<Data>(props: CanvasProps<Data>): TemplateResult {
	const markerId = uid("canvas-arrow");
	const patternId = uid("canvas-dots");
	const instructionsId = uid("canvas-instructions");
	const minZoom = props.minZoom ?? 0.25;
	const maxZoom = props.maxZoom ?? 2;
	const fitOptions = { minZoom, maxZoom: Math.min(1, maxZoom) };

	const mounted = signal(false);
	const panning = signal(false);
	const viewport = signal<Viewport>(
		props.defaultViewport ?? { x: 0, y: 0, zoom: 1 },
	);
	/** Each node's card, measured once mounted. */
	const sizes = signal<ReadonlyMap<string, Size>>(new Map());
	const pane = signal<Size>({ width: 0, height: 0 });
	const rootRef = ref<HTMLDivElement>();
	let observer: ResizeObserver | undefined;
	/** The node elements, by node id, so the observer can measure them. */
	const elements = new Map<string, HTMLElement>();
	let pendingFit = props.fitView !== false;

	const nodes = (): readonly CanvasNode<Data>[] => read(props.nodes);
	const edges = (): readonly CanvasEdge[] => readOr(props.edges, []);

	/** The nodes in graph order: the list's order and the Tab key's. */
	const ordered = memo((): readonly CanvasNode<Data>[] => {
		const all = nodes();
		const byId = new Map(all.map((node) => [node.id, node]));
		return graphOrder(
			all.map((node) => node.id),
			edges(),
		).flatMap((id) => {
			const node = byId.get(id);
			return node === undefined ? [] : [node];
		});
	});

	/** Every node's links, named by the label of the node at the other end. */
	const links = memo((): ReadonlyMap<string, Links> => {
		const labels = new Map(nodes().map((node) => [node.id, node.label]));
		const incoming = new Map<string, string[]>();
		const outgoing = new Map<string, string[]>();
		const named = (id: string, edge: CanvasEdge): string | undefined => {
			const label = labels.get(id);
			if (label === undefined) return undefined;
			return edge.label === undefined ? label : `${label} (${edge.label})`;
		};
		for (const edge of edges()) {
			const from = named(edge.source, edge);
			const to = named(edge.target, edge);
			if (from === undefined || to === undefined) continue;
			incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), from]);
			outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), to]);
		}
		const out = new Map<string, Links>();
		for (const node of nodes()) {
			out.set(node.id, {
				incoming: incoming.get(node.id) ?? [],
				outgoing: outgoing.get(node.id) ?? [],
			});
		}
		return out;
	});

	function linksText(id: string): string {
		const node = links().get(id);
		if (node === undefined) return "";
		const parts: string[] = [];
		if (node.incoming.length > 0)
			parts.push(
				`${props.incomingLabel ?? "From"} ${node.incoming.join(", ")}.`,
			);
		if (node.outgoing.length > 0)
			parts.push(`${props.outgoingLabel ?? "To"} ${node.outgoing.join(", ")}.`);
		return parts.join(" ");
	}

	/** The measured boxes, by node id. */
	const boxes = memo((): ReadonlyMap<string, Box> => {
		const measured = sizes();
		const out = new Map<string, Box>();
		for (const node of nodes()) {
			const size = measured.get(node.id);
			if (size !== undefined) out.set(node.id, { ...node.position, ...size });
		}
		return out;
	});

	/** The edges whose two ends are measured. */
	const drawn = memo((): readonly DrawnEdge[] => {
		const placed = boxes();
		return edges().flatMap((edge) => {
			const source = placed.get(edge.source);
			const target = placed.get(edge.target);
			if (source === undefined || target === undefined) return [];
			return [{ edge, geometry: edgeGeometry(source, target, edge.type) }];
		});
	});

	function center(): Point {
		const size = untrack(() => pane());
		return { x: size.width / 2, y: size.height / 2 };
	}

	function zoomBy(factor: number, at: Point = center()): void {
		viewport(
			zoomAround(
				untrack(() => viewport()),
				factor,
				at,
				minZoom,
				maxZoom,
			),
		);
	}

	function panBy(dx: number, dy: number): void {
		const current = untrack(() => viewport());
		viewport({ x: current.x + dx, y: current.y + dy, zoom: current.zoom });
	}

	function fitToView(): void {
		viewport(
			fitViewport(
				[...untrack(() => boxes()).values()],
				untrack(() => pane()),
				untrack(() => viewport()),
				fitOptions,
			),
		);
	}

	/** The first fit, once the pane has a size and every node is measured. */
	function tryFit(): void {
		if (!pendingFit) return;
		const size = untrack(() => pane());
		if (size.width <= 0 || size.height <= 0) return;
		if (untrack(() => boxes()).size < untrack(() => nodes()).length) return;
		pendingFit = false;
		fitToView();
	}

	function measure(id: string, element: HTMLElement): void {
		const width = element.offsetWidth;
		const height = element.offsetHeight;
		const current = untrack(() => sizes());
		const known = current.get(id);
		if (known?.width === width && known.height === height) return;
		const next = new Map(current);
		next.set(id, { width, height });
		sizes(next);
	}

	function measurePane(): void {
		const root = untrack(() => rootRef());
		if (root === null) return;
		const width = root.clientWidth;
		const height = root.clientHeight;
		const current = untrack(() => pane());
		if (current.width !== width || current.height !== height)
			pane({ width, height });
	}

	/** A node element arrived: measure it, and again whenever it resizes. */
	function track(id: string, element: HTMLElement): void {
		elements.set(id, element);
		if (!untrack(() => mounted())) return;
		measure(id, element);
		observer?.observe(element);
		tryFit();
	}

	function untrackNode(id: string): void {
		const element = elements.get(id);
		if (element !== undefined) observer?.unobserve(element);
		elements.delete(id);
		const current = untrack(() => sizes());
		if (!current.has(id)) return;
		const next = new Map(current);
		next.delete(id);
		sizes(next);
	}

	/** A point of the pane, from a pointer or wheel event. */
	function panePoint(event: { clientX: number; clientY: number }): Point {
		const root = untrack(() => rootRef());
		if (root === null) return { x: 0, y: 0 };
		const rect = root.getBoundingClientRect();
		return {
			x: event.clientX - rect.left - root.clientLeft,
			y: event.clientY - rect.top - root.clientTop,
		};
	}

	// ─── pointer: drag to pan, pinch to zoom ─────────────────────────────

	/** The pointers down on the canvas, at their last position. */
	const pointers = new Map<number, Point>();
	/** Where the one pointer went down, until it moves far enough to pan. */
	let pressedAt: Point | undefined;

	function onPointerDown(event: PointerEvent): void {
		if (!untrack(() => mounted())) return;
		if (event.pointerType === "mouse" && event.button !== 0) return;
		const target = event.target;
		if (target instanceof Element && target.closest(INTERACTIVE) !== null)
			return;
		const point = panePoint(event);
		pointers.set(event.pointerId, point);
		pressedAt = pointers.size === 1 ? point : undefined;
		if (pointers.size === 2) startPan();
	}

	function startPan(): void {
		panning(true);
		const root = untrack(() => rootRef());
		for (const id of pointers.keys()) {
			try {
				root?.setPointerCapture(id);
			} catch {
				// A pointer already released cannot be captured; it ends soon.
			}
		}
	}

	function onPointerMove(event: PointerEvent): void {
		const last = pointers.get(event.pointerId);
		if (last === undefined) return;
		const point = panePoint(event);
		if (pointers.size >= 2) {
			const others = [...pointers.entries()].filter(
				([id]) => id !== event.pointerId,
			);
			const other = others[0]?.[1];
			pointers.set(event.pointerId, point);
			if (other === undefined) return;
			const before = Math.hypot(last.x - other.x, last.y - other.y);
			const after = Math.hypot(point.x - other.x, point.y - other.y);
			const midBefore = {
				x: (last.x + other.x) / 2,
				y: (last.y + other.y) / 2,
			};
			const midAfter = {
				x: (point.x + other.x) / 2,
				y: (point.y + other.y) / 2,
			};
			if (before > 0) zoomBy(after / before, midAfter);
			panBy(midAfter.x - midBefore.x, midAfter.y - midBefore.y);
			return;
		}
		if (!untrack(() => panning())) {
			const start = pressedAt ?? last;
			if (Math.hypot(point.x - start.x, point.y - start.y) < DRAG_THRESHOLD)
				return;
			startPan();
		}
		pointers.set(event.pointerId, point);
		panBy(point.x - last.x, point.y - last.y);
	}

	function onPointerUp(event: PointerEvent): void {
		if (!pointers.delete(event.pointerId)) return;
		if (pointers.size === 0) {
			panning(false);
			pressedAt = undefined;
		}
	}

	function onWheel(event: WheelEvent): void {
		const unit =
			event.deltaMode === 1 ? 0.05 : event.deltaMode === 2 ? 1 : 0.002;
		if (event.ctrlKey || event.metaKey) {
			// Ctrl + wheel, which is also what a trackpad's pinch sends.
			event.preventDefault();
			const factor = clamp(
				2 ** (-event.deltaY * unit * (event.ctrlKey ? 10 : 1)),
				0.5,
				2,
			);
			zoomBy(factor, panePoint(event));
			return;
		}
		if (props.panOnScroll !== true) return;
		event.preventDefault();
		const lines = event.deltaMode === 1 ? 16 : 1;
		panBy(-event.deltaX * lines, -event.deltaY * lines);
	}

	// ─── keyboard, on a focused node ─────────────────────────────────────

	function onKeyDown(event: KeyboardEvent): void {
		if (!untrack(() => mounted())) return;
		const target = event.target;
		if (
			!(target instanceof HTMLElement) ||
			target.dataset.slot !== "canvas-node"
		)
			return;
		if (event.altKey || event.ctrlKey || event.metaKey) return;
		const step = event.shiftKey ? PAN_STEP * 4 : PAN_STEP;
		// The arrows move the view the way they point: → shows what is right.
		const actions: Record<string, () => void> = {
			ArrowLeft: () => panBy(step, 0),
			ArrowRight: () => panBy(-step, 0),
			ArrowUp: () => panBy(0, step),
			ArrowDown: () => panBy(0, -step),
			"+": () => zoomBy(ZOOM_STEP),
			"=": () => zoomBy(ZOOM_STEP),
			"-": () => zoomBy(1 / ZOOM_STEP),
			_: () => zoomBy(1 / ZOOM_STEP),
			"0": fitToView,
		};
		const action = actions[event.key];
		if (action === undefined) return;
		event.preventDefault();
		action();
	}

	/** A node focused out of view comes into view. */
	function onFocusIn(event: FocusEvent): void {
		if (!untrack(() => mounted())) return;
		const target = event.target;
		if (!(target instanceof HTMLElement)) return;
		const id =
			target.dataset.slot === "canvas-node" ? target.dataset.id : undefined;
		if (id === undefined) return;
		const box = untrack(() => boxes()).get(id);
		if (box === undefined) return;
		viewport(
			revealBox(
				untrack(() => viewport()),
				box,
				untrack(() => pane()),
			),
		);
	}

	provide<CanvasApi>(CanvasContext, {
		mounted,
		zoom: () => viewport().zoom,
		minZoom,
		maxZoom,
		zoomIn: () => zoomBy(ZOOM_STEP),
		zoomOut: () => zoomBy(1 / ZOOM_STEP),
		fitView: fitToView,
	});

	// Not passive: Ctrl and the wheel zoom instead of zooming the page.
	on(rootRef, "wheel", onWheel, { passive: false });

	onMount(() => {
		const root = rootRef();
		if (root === null) return;
		mounted(true);
		// A guard for hosts without the observer, jsdom among them.
		if (typeof ResizeObserver === "function") {
			observer = new ResizeObserver((entries) => {
				for (const entry of entries) {
					const element = entry.target;
					if (element === root) measurePane();
					else if (element instanceof HTMLElement) {
						const id = element.dataset.id;
						if (id !== undefined) measure(id, element);
					}
				}
				tryFit();
			});
			observer.observe(root);
		}
		measurePane();
		for (const [id, element] of elements) {
			measure(id, element);
			observer?.observe(element);
		}
		tryFit();
	});
	onUnmount(() => observer?.disconnect());

	const content = props.children?.();

	const renderNode = (node: CanvasNode<Data>): Child =>
		props.renderNode === undefined
			? Node({
					children: NodeHeader({
						children: NodeTitle({ children: node.label }),
					}),
				})
			: props.renderNode(node);

	/** One node: the list item, the Tab stop, placed once mounted. */
	const NodeItem = component<{ node: ReadSignal<CanvasNode<Data>> }>(
		({ node }) => {
			const itemId = uid("canvas-node");
			const linksId = `${itemId}-links`;
			const item = ref<HTMLLIElement>();
			const nodeId = untrack(() => node().id);
			onMount(() => {
				const element = item();
				if (element !== null) track(nodeId, element);
			});
			onUnmount(() => untrackNode(nodeId));
			return html`<li
				ref=${item}
				id="${itemId}"
				data-slot="canvas-node"
				data-id="${() => node().id}"
				tabindex="0"
				aria-label="${() => node().label}"
				aria-describedby="${linksId}"
				class="${() =>
					cn(
						"rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
						mounted() ? "absolute top-0 left-0 w-max" : "max-w-full",
					)}"
				.style="${() => {
					if (!mounted()) return "";
					const { x, y } = node().position;
					return `transform:translate(${x}px,${y}px)`;
				}}"
			>${() => renderNode(node())}<p
					id="${linksId}"
					data-slot="canvas-node-links"
					class="${() => (mounted() ? "sr-only" : "mt-1 text-xs text-muted-foreground")}"
				>${() => linksText(node().id)}</p></li> `;
		},
	);

	return html`<div
		ref=${rootRef}
		data-slot="canvas"
		role="group"
		aria-label="${props.label ?? "Workflow"}"
		aria-describedby="${instructionsId}"
		data-panning="${() => (panning() ? "true" : undefined)}"
		class="${() =>
			cn(
				"relative h-96 w-full rounded-xl border bg-sidebar text-sm",
				mounted()
					? "cursor-grab touch-none overflow-clip select-none data-[panning=true]:cursor-grabbing"
					: "overflow-auto",
				read(props.class),
			)}"
		@pointerdown="${onPointerDown}"
		@pointermove="${onPointerMove}"
		@pointerup="${onPointerUp}"
		@pointercancel="${onPointerUp}"
		@keydown="${onKeyDown}"
		@focusin="${onFocusIn}"
	>
		${() =>
			mounted()
				? html`<svg
						data-slot="canvas-background"
						aria-hidden="true"
						class="pointer-events-none absolute inset-0 size-full text-muted-foreground/25"
					>
						<defs>
							<pattern
								id="${patternId}"
								patternUnits="userSpaceOnUse"
								width="20"
								height="20"
								patternTransform="${() => {
									const { x, y, zoom } = viewport();
									return `translate(${x} ${y}) scale(${zoom})`;
								}}"
							><circle cx="1" cy="1" r="1" fill="currentColor" /></pattern>
						</defs>
						<rect width="100%" height="100%" fill="url(#${patternId})" />
					</svg>`
				: null}
		<div
			data-slot="canvas-viewport"
			class="${() => (mounted() ? "absolute top-0 left-0 size-0 origin-top-left" : "relative p-4")}"
			.style="${() => {
				if (!mounted()) return "";
				const { x, y, zoom } = viewport();
				return `transform:translate(${x}px,${y}px) scale(${zoom})`;
			}}"
		>
			<svg
				data-slot="canvas-edges"
				aria-hidden="true"
				width="1"
				height="1"
				class="pointer-events-none absolute top-0 left-0 overflow-visible"
			>
				<defs>
					<marker
						id="${markerId}"
						viewBox="0 0 10 10"
						refX="9"
						refY="5"
						markerWidth="8"
						markerHeight="8"
						orient="auto-start-reverse"
						class="text-muted-foreground"
					><path d="M0,1 L9,5 L0,9 z" fill="currentColor" /></marker>
				</defs>
				${each(
					drawn,
					(item) => item.edge.id,
					(item) =>
						Edge({
							geometry: () => item().geometry,
							type: () => item().edge.type ?? "bezier",
							label: () => item().edge.label,
							markerEnd: markerId,
						}),
				)}
			</svg>
			<ol
				data-slot="canvas-nodes"
				class="${() => (mounted() ? "" : "flex flex-col items-start gap-3")}"
			>${each(
				ordered,
				(node) => node.id,
				(node) => NodeItem({ node }),
			)}</ol>
		</div>
		<p id="${instructionsId}" class="sr-only">${() =>
			mounted()
				? (
						props.instructions ??
							"Drag to pan, pinch or Ctrl and the wheel to zoom. On a node, the arrow keys pan, plus and minus zoom, 0 fits the view."
					)
				: ""}</p>
		${content}
	</div>`;
}

export interface EdgeProps {
	/** Where the edge runs: `edgeGeometry(source, target, type)`. */
	geometry: Reactive<EdgeGeometry>;
	/** Default `"bezier"`. `straight` draws the line `geometry` describes. */
	type?: Reactive<EdgeType>;
	/** Written at the middle of the edge. */
	label?: Reactive<string | undefined>;
	/** The id of an arrow `<marker>` for the target end. */
	markerEnd?: string;
	class?: Reactive<string>;
}

/**
 * One edge, as SVG: a path, a dot on its source end, an arrow on its target
 * end, a label at its middle. `animated` runs a dot along it, which a reader
 * who asked for reduced motion does not see; `temporary` dashes it.
 */
export const Edge = component<EdgeProps>((props) => {
	const geometry = (): EdgeGeometry => read(props.geometry);
	const type = (): EdgeType => readOr(props.type, "bezier");
	return html`<g
		data-slot="edge"
		data-type="${type}"
		class="${() =>
			cn(
				type() === "temporary" ? "text-ring" : "text-muted-foreground",
				read(props.class),
			)}"
	>
		<path
			d="${() => geometry().d}"
			fill="none"
			stroke="currentColor"
			stroke-width="1.5"
			stroke-dasharray="${() => (type() === "temporary" ? "5 5" : undefined)}"
			marker-end="${props.markerEnd === undefined ? undefined : `url(#${props.markerEnd})`}"
		/>
		<circle
			data-slot="edge-handle"
			cx="${() => geometry().from.x}"
			cy="${() => geometry().from.y}"
			r="3"
			stroke="currentColor"
			stroke-width="1.5"
			class="fill-background"
		/>
		${() =>
			type() === "animated"
				? html`<circle
						data-slot="edge-dot"
						r="4"
						class="fill-primary motion-reduce:hidden"
					><animateMotion
						dur="2s"
						repeatCount="indefinite"
						path="${() => geometry().d}"
					/></circle>`
				: null}
		${() => {
			const label = read(props.label);
			if (label === undefined || label === "") return null;
			return html`<g data-slot="edge-label"><text
				x="${() => geometry().mid.x}"
				y="${() => geometry().mid.y}"
				text-anchor="middle"
				dominant-baseline="central"
				stroke-width="4"
				paint-order="stroke"
				class="fill-foreground stroke-sidebar text-xs"
			>${label}</text></g>`;
		}}
	</g>`;
});

export interface ControlsProps {
	/** The zoom in and zoom out buttons. Default `true`. */
	showZoom?: boolean;
	/** The fit view button. Default `true`. */
	showFitView?: boolean;
	/** Default `"bottom-left"`, as React Flow's. */
	position?: PanelPosition;
	/** The bar's accessible name. Default `"Canvas controls"`. */
	label?: string;
	/** Default `"Zoom in"`. */
	zoomInLabel?: string;
	/** Default `"Zoom out"`. */
	zoomOutLabel?: string;
	/** Default `"Fit view"`. */
	fitViewLabel?: string;
	/** More buttons, after the canvas's own. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The frame of the fit view button: four corners. */
function FitIcon(): TemplateResult {
	return html`<svg
		xmlns="http://www.w3.org/2000/svg"
		width="24"
		height="24"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
	><path d="M8 3H5a2 2 0 0 0-2 2v3" /><path d="M21 8V5a2 2 0 0 0-2-2h-3" /><path d="M3 16v3a2 2 0 0 0 2 2h3" /><path d="M16 21h3a2 2 0 0 0 2-2v-3" /></svg>`;
}

/**
 * The zoom and fit view buttons, in a vertical toolbar over the canvas. They
 * appear with the script: before it, there is no view to zoom.
 */
export const Controls = component<ControlsProps>((props) => {
	const canvas = inject(CanvasContext);
	const button = (
		label: string,
		icon: TemplateResult,
		onClick: () => void,
	): TemplateResult =>
		Button({
			variant: "ghost",
			size: "icon-sm",
			label,
			onClick,
			class: "hover:bg-secondary",
			children: icon,
		});
	return html`${() =>
		canvas.mounted()
			? Panel({
					dataSlot: "controls",
					position: props.position ?? "bottom-left",
					class: props.class,
					children: Toolbar({
						orientation: "vertical",
						label: props.label ?? "Canvas controls",
						class: "gap-px",
						children: html`${
							props.showZoom === false
								? null
								: html`${button(props.zoomInLabel ?? "Zoom in", PlusIcon(), canvas.zoomIn)}${button(
										props.zoomOutLabel ?? "Zoom out",
										MinusIcon(),
										canvas.zoomOut,
									)}`
						}${
							props.showFitView === false
								? null
								: button(
										props.fitViewLabel ?? "Fit view",
										FitIcon(),
										canvas.fitView,
									)
						}${slot(props.children)}`,
					}),
				})
			: null}`;
});

const PANEL_POSITIONS: Record<PanelPosition, string> = {
	"top-left": "top-0 left-0",
	"top-center": "top-0 left-1/2 -translate-x-1/2",
	"top-right": "top-0 right-0",
	"bottom-left": "bottom-0 left-0",
	"bottom-center": "bottom-0 left-1/2 -translate-x-1/2",
	"bottom-right": "bottom-0 right-0",
};

export interface PanelProps {
	/** Default `"top-left"`, as React Flow's. */
	position?: PanelPosition;
	children?: Slot;
	class?: Reactive<string>;
	/** `data-slot`, `panel` by default. A part built on it renames it. */
	dataSlot?: string;
}

/**
 * A box over the canvas, in one of its corners or edges: a title, a legend, a
 * button. Before the script, it sits in the flow after the list.
 */
export const Panel = component<PanelProps>((props) => {
	const canvas = inject(CanvasContext);
	return html`<div
		data-slot="${props.dataSlot ?? "panel"}"
		data-position="${props.position ?? "top-left"}"
		class="${() =>
			cn(
				"z-10 m-4 w-fit overflow-hidden rounded-md border bg-card p-1 cursor-auto select-text",
				canvas.mounted()
					? cn("absolute", PANEL_POSITIONS[props.position ?? "top-left"])
					: "relative",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`;
});

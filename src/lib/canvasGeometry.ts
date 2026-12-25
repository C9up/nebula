/**
 * The geometry of a workflow canvas: where an edge leaves and enters its
 * nodes, the path it draws, the order a keyboard walks the graph in, and the
 * transform that pans and zooms the view.
 *
 * Pure functions, no DOM: the canvas measures its nodes and hands the boxes
 * here. Coordinates are the graph's own ("world") pixels; a `Viewport` maps
 * them to the screen as `screen = world * zoom + (x, y)`.
 *
 * The bezier follows React Flow's `getBezierPath` (MIT, Copyright 2019-2025
 * webkid GmbH), which Vercel's AI Elements draw their edges with: the control
 * points stand out from each end along the side it leaves, by half the
 * distance between the ends, or by a short curl when the ends overlap.
 */

export interface Point {
	readonly x: number;
	readonly y: number;
}

export interface Size {
	readonly width: number;
	readonly height: number;
}

/** A node's box, in world pixels: its position and its measured size. */
export interface Box extends Point, Size {}

/** The view's pan, in screen pixels, and its zoom. */
export interface Viewport {
	readonly x: number;
	readonly y: number;
	readonly zoom: number;
}

/** The side of a node an edge leaves or enters by. */
export type Side = "left" | "right" | "top" | "bottom";

/**
 * How an edge is drawn. `bezier` is a curve, `straight` a line, `animated` a
 * curve with a dot running along it (Vercel's `Edge.Animated`), `temporary` a
 * dashed curve (Vercel's `Edge.Temporary`).
 */
export type EdgeType = "bezier" | "straight" | "animated" | "temporary";

/** What draws an edge. */
export interface EdgeGeometry {
	/** The SVG path data. */
	readonly d: string;
	readonly from: Point;
	readonly to: Point;
	readonly fromSide: Side;
	readonly toSide: Side;
	/** The middle of the path, where a label sits. */
	readonly mid: Point;
}

/** A link between two nodes, as the order reads it. */
export interface Link {
	readonly source: string;
	readonly target: string;
}

export function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

/** Two decimals: enough for a pixel, and short in the markup. */
function round(value: number): number {
	return Math.round(value * 100) / 100;
}

/**
 * The sides an edge leaves its source and enters its target by.
 *
 * Whichever gap between the two boxes is wider decides: side by side, the
 * edge runs from the right of the source to the left of the target (Vercel's
 * handles); one above the other, from the bottom to the top. A target behind
 * or above its source flips the sides, so the edge never crosses a node.
 */
export function edgeSides(source: Box, target: Box): { from: Side; to: Side } {
	const gapX = Math.max(
		target.x - (source.x + source.width),
		source.x - (target.x + target.width),
	);
	const gapY = Math.max(
		target.y - (source.y + source.height),
		source.y - (target.y + target.height),
	);
	const dx = target.x + target.width / 2 - (source.x + source.width / 2);
	const dy = target.y + target.height / 2 - (source.y + source.height / 2);
	if (gapX >= gapY) {
		return dx >= 0
			? { from: "right", to: "left" }
			: { from: "left", to: "right" };
	}
	return dy >= 0
		? { from: "bottom", to: "top" }
		: { from: "top", to: "bottom" };
}

/** The middle of a box's side. */
export function anchor(box: Box, side: Side): Point {
	switch (side) {
		case "left":
			return { x: box.x, y: box.y + box.height / 2 };
		case "right":
			return { x: box.x + box.width, y: box.y + box.height / 2 };
		case "top":
			return { x: box.x + box.width / 2, y: box.y };
		case "bottom":
			return { x: box.x + box.width / 2, y: box.y + box.height };
	}
}

/** The unit step outwards from a side. */
function outward(side: Side): Point {
	switch (side) {
		case "left":
			return { x: -1, y: 0 };
		case "right":
			return { x: 1, y: 0 };
		case "top":
			return { x: 0, y: -1 };
		case "bottom":
			return { x: 0, y: 1 };
	}
}

/** React Flow's control offset, with its default curvature. */
function controlOffset(distance: number): number {
	return distance >= 0 ? 0.5 * distance : 0.25 * 25 * Math.sqrt(-distance);
}

/** A control point: `point` moved outwards from `side`, towards `other`. */
function control(point: Point, side: Side, other: Point): Point {
	const step = outward(side);
	const along =
		step.x !== 0 ? (other.x - point.x) * step.x : (other.y - point.y) * step.y;
	const offset = controlOffset(along);
	return { x: point.x + step.x * offset, y: point.y + step.y * offset };
}

/** The path of an edge between two boxes, and its ends. */
export function edgeGeometry(
	source: Box,
	target: Box,
	type: EdgeType = "bezier",
): EdgeGeometry {
	const { from: fromSide, to: toSide } = edgeSides(source, target);
	const from = anchor(source, fromSide);
	const to = anchor(target, toSide);
	if (type === "straight") {
		return {
			d: `M${round(from.x)},${round(from.y)} L${round(to.x)},${round(to.y)}`,
			from,
			to,
			fromSide,
			toSide,
			mid: { x: round((from.x + to.x) / 2), y: round((from.y + to.y) / 2) },
		};
	}
	const c1 = control(from, fromSide, to);
	const c2 = control(to, toSide, from);
	// The curve at t = 0.5.
	const mid = {
		x: round((from.x + 3 * c1.x + 3 * c2.x + to.x) / 8),
		y: round((from.y + 3 * c1.y + 3 * c2.y + to.y) / 8),
	};
	return {
		d: `M${round(from.x)},${round(from.y)} C${round(c1.x)},${round(c1.y)} ${round(c2.x)},${round(c2.y)} ${round(to.x)},${round(to.y)}`,
		from,
		to,
		fromSide,
		toSide,
		mid,
	};
}

/** The points an edge's path is written with: its ends, a curve's handles between. */
export function pathPoints(d: string): Point[] {
	const numbers = (d.match(/-?[\d.]+/g) ?? []).map(Number);
	const out: Point[] = [];
	for (let i = 0; i + 1 < numbers.length; i += 2)
		out.push({ x: numbers[i] ?? 0, y: numbers[i + 1] ?? 0 });
	return out;
}

/** Where `t`, from 0 to 1, is on the line or curve with these points. */
export function pointAlong(points: readonly Point[], t: number): Point {
	const mix = (a: Point, b: Point): Point => ({
		x: a.x + (b.x - a.x) * t,
		y: a.y + (b.y - a.y) * t,
	});
	let left = [...points];
	while (left.length > 1)
		left = left.slice(1).map((point, i) => mix(left[i] ?? point, point));
	return left[0] ?? { x: 0, y: 0 };
}

/**
 * The nodes in the order the graph runs: every node after the nodes it comes
 * from, ties kept in the order given. Nodes on a cycle, which have no such
 * order, follow in the order given once nothing else is ready.
 *
 * This is the order of the Tab key and of the list read before the script.
 */
export function graphOrder(
	ids: readonly string[],
	links: readonly Link[],
): string[] {
	const known = new Set(ids);
	const incoming = new Map<string, number>();
	const outgoing = new Map<string, string[]>();
	for (const id of ids) incoming.set(id, 0);
	for (const link of links) {
		if (!known.has(link.source) || !known.has(link.target)) continue;
		if (link.source === link.target) continue;
		incoming.set(link.target, (incoming.get(link.target) ?? 0) + 1);
		const next = outgoing.get(link.source) ?? [];
		next.push(link.target);
		outgoing.set(link.source, next);
	}
	const order: string[] = [];
	const placed = new Set<string>();
	while (order.length < ids.length) {
		// The first node in the given order with nothing left before it; on a
		// cycle, the first one not placed yet.
		const ready =
			ids.find((id) => !placed.has(id) && (incoming.get(id) ?? 0) === 0) ??
			ids.find((id) => !placed.has(id));
		if (ready === undefined) break;
		order.push(ready);
		placed.add(ready);
		for (const target of outgoing.get(ready) ?? []) {
			incoming.set(target, (incoming.get(target) ?? 0) - 1);
		}
	}
	return order;
}

/** The box around every box, or `undefined` for none. */
export function bounds(boxes: readonly Box[]): Box | undefined {
	if (boxes.length === 0) return undefined;
	let left = Number.POSITIVE_INFINITY;
	let top = Number.POSITIVE_INFINITY;
	let right = Number.NEGATIVE_INFINITY;
	let bottom = Number.NEGATIVE_INFINITY;
	for (const box of boxes) {
		left = Math.min(left, box.x);
		top = Math.min(top, box.y);
		right = Math.max(right, box.x + box.width);
		bottom = Math.max(bottom, box.y + box.height);
	}
	return { x: left, y: top, width: right - left, height: bottom - top };
}

export interface FitOptions {
	/** The share of the pane left empty on each side. Default `0.1`. */
	padding?: number;
	minZoom: number;
	/** Fitting never zooms in further than this. */
	maxZoom: number;
}

/**
 * The viewport that shows every box, centred in a pane of `pane` size. A pane
 * with no size, or no box, keeps the current viewport.
 */
export function fitViewport(
	boxes: readonly Box[],
	pane: Size,
	current: Viewport,
	options: FitOptions,
): Viewport {
	const box = bounds(boxes);
	if (box === undefined || pane.width <= 0 || pane.height <= 0) return current;
	const padding = options.padding ?? 0.1;
	const room = 1 - 2 * padding;
	const zoom = clamp(
		Math.min(
			box.width > 0 ? (pane.width * room) / box.width : options.maxZoom,
			box.height > 0 ? (pane.height * room) / box.height : options.maxZoom,
		),
		options.minZoom,
		options.maxZoom,
	);
	return {
		x: pane.width / 2 - (box.x + box.width / 2) * zoom,
		y: pane.height / 2 - (box.y + box.height / 2) * zoom,
		zoom,
	};
}

/**
 * Zoom by `factor` around a point of the pane, which stays where it is on the
 * screen: the cursor, the pinch's centre, or the pane's middle.
 */
export function zoomAround(
	viewport: Viewport,
	factor: number,
	point: Point,
	minZoom: number,
	maxZoom: number,
): Viewport {
	const zoom = clamp(viewport.zoom * factor, minZoom, maxZoom);
	const worldX = (point.x - viewport.x) / viewport.zoom;
	const worldY = (point.y - viewport.y) / viewport.zoom;
	return { x: point.x - worldX * zoom, y: point.y - worldY * zoom, zoom };
}

/**
 * The viewport moved as little as it takes to show `box` whole, `margin`
 * pixels in from the pane's edges. A box larger than the pane shows its
 * top-left corner.
 */
export function revealBox(
	viewport: Viewport,
	box: Box,
	pane: Size,
	margin = 16,
): Viewport {
	const shift = (start: number, length: number, available: number): number => {
		if (length + 2 * margin > available) return margin - start;
		if (start < margin) return margin - start;
		if (start + length > available - margin)
			return available - margin - (start + length);
		return 0;
	};
	const dx = shift(
		box.x * viewport.zoom + viewport.x,
		box.width * viewport.zoom,
		pane.width,
	);
	const dy = shift(
		box.y * viewport.zoom + viewport.y,
		box.height * viewport.zoom,
		pane.height,
	);
	if (dx === 0 && dy === 0) return viewport;
	return { x: viewport.x + dx, y: viewport.y + dy, zoom: viewport.zoom };
}

/**
 * The arithmetic of a map made of tiles: Web Mercator, the projection every
 * `{z}/{x}/{y}` tile server uses.
 *
 * Pure functions, no DOM. The world is a square from 0 to 1 on each axis, from
 * its north-west corner. At zoom `z` it is drawn `256 * 2^z` pixels wide. A
 * `Camera` is the point at the middle of the frame, and the zoom.
 *
 * The world repeats sideways, so a camera's `x` may leave 0..1: it is kept as
 * it is while the map moves, or crossing the 180th meridian would rename every
 * tile on screen and load it again.
 */

import { clamp, type Point, type Size } from "./canvasGeometry.js";

export interface LatLng {
	/** Degrees, north positive. */
	readonly lat: number;
	/** Degrees, east positive. */
	readonly lng: number;
}

/** The middle of the frame, on the unit square, and the zoom. */
export interface Camera extends Point {
	readonly zoom: number;
}

export interface ZoomRange {
	readonly min: number;
	readonly max: number;
}

/** The room to leave free on each side of the frame, in pixels. */
export interface Insets {
	readonly top: number;
	readonly right: number;
	readonly bottom: number;
	readonly left: number;
}

/** A tile and where it is drawn in the frame, in whole pixels. */
export interface PlacedTile {
	readonly z: number;
	/** The column as drawn: out of 0..2^z in a repeated world. */
	readonly column: number;
	/** The column to ask for. */
	readonly x: number;
	readonly y: number;
	readonly left: number;
	readonly top: number;
	readonly width: number;
	readonly height: number;
}

const BASE = 256;
/** Where Web Mercator makes the world a square. */
export const MAX_LATITUDE = 85.0511287798066;

const wrap = (value: number): number => value - Math.floor(value);

/** The world's width at a zoom, in pixels. */
export const worldSize = (zoom: number): number => BASE * 2 ** zoom;

export function project({ lat, lng }: LatLng): Point {
	const sin = Math.sin(
		(clamp(lat, -MAX_LATITUDE, MAX_LATITUDE) * Math.PI) / 180,
	);
	return {
		x: wrap(lng / 360 + 0.5),
		y: 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI),
	};
}

export function unproject({ x, y }: Point): LatLng {
	return {
		lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI,
		lng: wrap(x) * 360 - 180,
	};
}

/**
 * The nearest camera the frame accepts: the world always covers the frame, so
 * there is no edge to see, and no place shows twice.
 */
export function boundCamera(
	camera: Camera,
	frame: Size,
	range: ZoomRange,
): Camera {
	const cover = Math.log2(Math.max(frame.width, frame.height, 1) / BASE);
	const zoom = clamp(camera.zoom, Math.max(range.min, cover), range.max);
	const half = Math.min(0.5, frame.height / 2 / worldSize(zoom));
	return { x: camera.x, y: clamp(camera.y, half, 1 - half), zoom };
}

/** Move what the frame shows by `dx`, `dy` pixels. */
export function panCamera(
	camera: Camera,
	dx: number,
	dy: number,
	frame: Size,
	range: ZoomRange,
): Camera {
	const size = worldSize(camera.zoom);
	return boundCamera(
		{ x: camera.x - dx / size, y: camera.y - dy / size, zoom: camera.zoom },
		frame,
		range,
	);
}

/** Go to `zoom` with the ground under `at`, a point of the frame, held still. */
export function zoomCamera(
	camera: Camera,
	zoom: number,
	at: Point,
	frame: Size,
	range: ZoomRange,
): Camera {
	// The zoom it will really have, or the ground would slide at a bound.
	const next = boundCamera({ ...camera, zoom }, frame, range).zoom;
	const shift = 1 / worldSize(camera.zoom) - 1 / worldSize(next);
	return boundCamera(
		{
			x: camera.x + (at.x - frame.width / 2) * shift,
			y: camera.y + (at.y - frame.height / 2) * shift,
			zoom: next,
		},
		frame,
		range,
	);
}

/** Where a point of the world is drawn: its copy nearest to the middle. */
export function toFrame(point: Point, camera: Camera, frame: Size): Point {
	const size = worldSize(camera.zoom);
	const dx = wrap(point.x - camera.x + 0.5) - 0.5;
	return {
		x: frame.width / 2 + dx * size,
		y: frame.height / 2 + (point.y - camera.y) * size,
	};
}

/**
 * The shortest stretch of a circle that holds every value: it starts after the
 * widest gap, so places on both sides of the 180th meridian stay together.
 */
function shortestSpan(values: readonly number[]): {
	start: number;
	length: number;
} {
	const sorted = [...values].sort((a, b) => a - b);
	const first = sorted[0] ?? 0;
	let start = first;
	let gap = first + 1 - (sorted[sorted.length - 1] ?? first);
	for (let i = 1; i < sorted.length; i++) {
		const value = sorted[i] ?? 0;
		const before = value - (sorted[i - 1] ?? 0);
		if (before > gap) {
			gap = before;
			start = value;
		}
	}
	return { start, length: 1 - gap };
}

/** The camera that shows every point inside `insets`, at a whole zoom. */
export function fitCamera(
	points: readonly Point[],
	frame: Size,
	insets: Insets,
	range: ZoomRange,
): Camera {
	const across = shortestSpan(points.map(({ x }) => x));
	let north = 1;
	let south = 0;
	for (const { y } of points) {
		north = Math.min(north, y);
		south = Math.max(south, y);
	}
	const width = Math.max(1, frame.width - insets.left - insets.right);
	const height = Math.max(1, frame.height - insets.top - insets.bottom);
	const zoom = boundCamera(
		{
			x: 0,
			y: 0,
			// Whole, where the tiles are sharp. One point gives Infinity, bounded.
			zoom: Math.floor(
				Math.log2(
					Math.min(width / across.length, height / (south - north)) / BASE,
				),
			),
		},
		frame,
		range,
	).zoom;
	const size = worldSize(zoom);
	return boundCamera(
		{
			x:
				across.start +
				across.length / 2 +
				(insets.right - insets.left) / 2 / size,
			y: (north + south) / 2 + (insets.bottom - insets.top) / 2 / size,
			zoom,
		},
		frame,
		range,
	);
}

/** The camera moved as little as it takes to show `point` inside `insets`. */
export function revealPoint(
	point: Point,
	camera: Camera,
	frame: Size,
	insets: Insets,
	range: ZoomRange,
): Camera {
	const at = toFrame(point, camera, frame);
	const dx =
		clamp(
			at.x,
			insets.left,
			Math.max(insets.left, frame.width - insets.right),
		) - at.x;
	const dy =
		clamp(
			at.y,
			insets.top,
			Math.max(insets.top, frame.height - insets.bottom),
		) - at.y;
	return dx === 0 && dy === 0
		? camera
		: panCamera(camera, dx, dy, frame, range);
}

/** Where a tile is drawn, or `undefined` when none of it shows. */
export function placeTile(
	z: number,
	column: number,
	y: number,
	camera: Camera,
	frame: Size,
): PlacedTile | undefined {
	const count = 2 ** z;
	const size = worldSize(camera.zoom);
	// Each edge is rounded, not the size: neighbours share an edge, so no line
	// of background shows between them at a zoom that is not whole.
	const edgeX = (at: number): number =>
		Math.round(frame.width / 2 + (at / count - camera.x) * size);
	const edgeY = (at: number): number =>
		Math.round(frame.height / 2 + (at / count - camera.y) * size);
	const left = edgeX(column);
	const top = edgeY(y);
	const width = edgeX(column + 1) - left;
	const height = edgeY(y + 1) - top;
	if (left >= frame.width || top >= frame.height) return undefined;
	if (left + width <= 0 || top + height <= 0) return undefined;
	const x = ((column % count) + count) % count;
	return { z, column, x, y, left, top, width, height };
}

/** The tiles of level `z` that show in the frame, and no other. */
export function visibleTiles(
	z: number,
	camera: Camera,
	frame: Size,
): PlacedTile[] {
	if (frame.width <= 0 || frame.height <= 0) return [];
	const count = 2 ** z;
	const half = count / worldSize(camera.zoom) / 2;
	const tiles: PlacedTile[] = [];
	const first = Math.floor(camera.x * count - frame.width * half);
	const last = Math.floor(camera.x * count + frame.width * half);
	const top = Math.max(0, Math.floor(camera.y * count - frame.height * half));
	const bottom = Math.min(
		count - 1,
		Math.floor(camera.y * count + frame.height * half),
	);
	for (let y = top; y <= bottom; y++)
		for (let column = first; column <= last; column++) {
			const tile = placeTile(z, column, y, camera, frame);
			if (tile !== undefined) tiles.push(tile);
		}
	return tiles;
}

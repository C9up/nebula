/**
 * Drawer snap points, as vaul's `use-snap-points` works them out (1.1.2).
 *
 * Pure arithmetic, so the rules are testable without a layout engine: the
 * sizes of the points, where each one parks the panel, how a release picks
 * one, and how strong the backdrop is on the way.
 *
 * A snap point is a fraction of the viewport (`0.5`) or a size in pixels as a
 * string (`"355px"`), the way vaul reads them. They are listed from the
 * smallest to the largest, and the panel itself is as large as the largest:
 * a point parks it by moving it toward its edge, by its `offset`.
 */

export type SnapPoint = number | string;

/** vaul's: a release this fast skips the points between. */
export const FLING_VELOCITY = 2;
/** vaul's: a release this fast moves one point, if the drag stayed short. */
export const STEP_VELOCITY = 0.4;
/** vaul's: a drag longer than this share of the viewport never steps. */
export const STEP_MAX_SHARE = 0.4;

/** The size of a point, in pixels, along the axis of `dimension`. */
export function snapSize(point: SnapPoint, dimension: number): number {
	if (typeof point === "string") {
		const pixels = Number.parseInt(point, 10);
		return Number.isNaN(pixels) ? 0 : Math.max(0, pixels);
	}
	return Math.max(0, point * dimension);
}

export interface SnapGeometry {
	/** The size of each point, in pixels. */
	readonly sizes: readonly number[];
	/** The size of the panel: the largest point. */
	readonly largest: number;
	/** How far each point parks the panel toward its edge, in pixels. */
	readonly offsets: readonly number[];
}

export function snapGeometry(
	points: readonly SnapPoint[],
	dimension: number,
): SnapGeometry {
	const sizes = points.map((point) => snapSize(point, dimension));
	const largest = sizes.reduce((best, size) => Math.max(best, size), 0);
	return { sizes, largest, offsets: sizes.map((size) => largest - size) };
}

/** The fade index vaul falls back to: the last point. */
export function resolveFadeIndex(
	fadeFromIndex: number | undefined,
	count: number,
): number {
	const last = Math.max(0, count - 1);
	if (fadeFromIndex === undefined || Number.isNaN(fadeFromIndex)) return last;
	return Math.min(last, Math.max(0, Math.trunc(fadeFromIndex)));
}

/**
 * How strong the backdrop is with the panel at `position`, which counts
 * pixels toward its edge, as `offsets` do.
 *
 * The points from `fadeFrom` up show it in full, the smaller ones not at all,
 * and a panel pushed off its edge shows none: between two of them it follows
 * the panel linearly, which is what vaul does in pieces (`shouldFade`,
 * `getPercentageDragged`).
 */
export function overlayAt(
	position: number,
	geometry: SnapGeometry,
	fadeFrom: number,
): number {
	const stops: [number, number][] = geometry.offsets.map((offset, index) => [
		offset,
		index >= fadeFrom ? 1 : 0,
	]);
	stops.push([geometry.largest, 0]);
	stops.sort((a, b) => a[0] - b[0]);
	const first = stops[0];
	const last = stops[stops.length - 1];
	if (first === undefined || last === undefined) return 1;
	if (position <= first[0]) return first[1];
	if (position >= last[0]) return last[1];
	for (let i = 1; i < stops.length; i += 1) {
		const from = stops[i - 1];
		const to = stops[i];
		if (from === undefined || to === undefined) continue;
		if (position > to[0]) continue;
		const span = to[0] - from[0];
		if (span <= 0) return to[1];
		return from[1] + ((position - from[0]) / span) * (to[1] - from[1]);
	}
	return last[1];
}

export type Settled =
	| { readonly kind: "snap"; readonly index: number }
	| { readonly kind: "close" };

export interface SettleInput {
	readonly geometry: SnapGeometry;
	/** The point the drag started from. */
	readonly active: number;
	/** Pixels dragged toward opening; negative toward the edge. */
	readonly dragged: number;
	/** Pixels per millisecond. */
	readonly velocity: number;
	/** The viewport's size along the drag. */
	readonly dimension: number;
	/** Whether a drag may close the drawer. */
	readonly dismissible: boolean;
	/** vaul's `snapToSequentialPoint`: a fast release never skips a point. */
	readonly sequential: boolean;
	/** The share of the first point that, dragged past it, closes. */
	readonly closeThreshold: number;
}

/**
 * Where a release lands, as vaul's `onRelease`: a fling skips to the end
 * unless `sequential`, a quick short drag moves one point, anything else goes
 * to the nearest point.
 *
 * One addition: dragged past the first point by a quarter of its size, a
 * drawer that may close does, as the one without points does. vaul only
 * closes it by a fast release.
 */
export function settle(input: SettleInput): Settled {
	const { geometry, active, dragged, velocity, dimension } = input;
	const count = geometry.offsets.length;
	const last = count - 1;
	const here = geometry.offsets[active] ?? 0;
	const position = here - dragged;
	const opening = dragged > 0;

	if (!input.sequential && velocity > FLING_VELOCITY) {
		if (!opening) {
			return input.dismissible ? { kind: "close" } : { kind: "snap", index: 0 };
		}
		return { kind: "snap", index: last };
	}

	const first = geometry.offsets[0] ?? 0;
	const firstSize = geometry.sizes[0] ?? 0;
	if (
		input.dismissible &&
		!opening &&
		position - first >= firstSize * input.closeThreshold
	) {
		return { kind: "close" };
	}

	if (
		velocity > STEP_VELOCITY &&
		Math.abs(dragged) < dimension * STEP_MAX_SHARE
	) {
		if (opening) {
			return { kind: "snap", index: Math.min(last, active + 1) };
		}
		if (active === 0) {
			return input.dismissible ? { kind: "close" } : { kind: "snap", index: 0 };
		}
		return { kind: "snap", index: active - 1 };
	}

	return { kind: "snap", index: nearest(geometry.offsets, position) };
}

/** The index of the offset closest to `position`; the first one on a tie. */
export function nearest(offsets: readonly number[], position: number): number {
	let best = 0;
	for (let i = 1; i < offsets.length; i += 1) {
		const candidate = offsets[i];
		const current = offsets[best];
		if (candidate === undefined || current === undefined) continue;
		if (Math.abs(candidate - position) < Math.abs(current - position)) best = i;
	}
	return best;
}

/**
 * The arithmetic the charts share: gaps, ranges, round ticks, which category
 * labels fit. No drawing here, so every chart kind reads its data the same way.
 */

export interface ChartSeries {
	key: string;
	label: string;
	/** Any CSS colour. Defaults to `--chart-1`…`--chart-5` by position. */
	color?: string;
}

/** A category label as a datum may hold it. */
export type ChartCategory = string | number | Date;

/**
 * One row: a category plus one numeric value per series key. A value that is
 * missing, `null` or not a finite number is a gap.
 */
export type ChartDatum = Record<
	string,
	string | number | Date | null | undefined
>;

/** One end of the value axis: a number, or `"auto"` to fit the data. */
export type ChartBound = number | "auto";

/** Space kept between two category labels, in pixels. */
const LABEL_GAP = 8;

/** The value of `key`, or `null` for a gap. */
export function numberAt(datum: ChartDatum, key: string): number | null {
	const value = datum[key];
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function categoryAt(datum: ChartDatum, key: string): ChartCategory {
	const value = datum[key];
	if (
		typeof value === "string" ||
		typeof value === "number" ||
		value instanceof Date
	) {
		return value;
	}
	return "";
}

/**
 * The range the data covers.
 *
 * Gaps are skipped. With `zero` (the default), the range always includes zero.
 * A flat range is widened — to `0`–`1` when it sits on zero, by a tenth of its
 * value either side otherwise — so there is always something to scale
 * against, and no data at all reads as `0`–`1`.
 */
export function valueRange(
	data: readonly ChartDatum[],
	series: readonly ChartSeries[],
	options: { zero?: boolean } = {},
): { min: number; max: number } {
	const zero = options.zero !== false;
	let min = Number.POSITIVE_INFINITY;
	let max = Number.NEGATIVE_INFINITY;
	for (const datum of data) {
		for (const entry of series) {
			const value = numberAt(datum, entry.key);
			if (value === null) continue;
			if (value < min) min = value;
			if (value > max) max = value;
		}
	}
	if (min > max) return { min: 0, max: 1 };
	if (zero) {
		min = Math.min(min, 0);
		max = Math.max(max, 0);
	}
	// Flat. With `zero` that can only be all zeros; without, a flat series
	// away from zero is centred in a band a fifth of its value wide.
	if (min === max) {
		if (min === 0) return { min: 0, max: 1 };
		const pad = Math.abs(min) * 0.1;
		return { min: min - pad, max: max + pad };
	}
	return { min, max };
}

/**
 * A "round" step near `raw`: 1, 2, 2.5 or 5 times a power of ten — the steps
 * a reader can add up in their head.
 */
function niceStep(raw: number): number {
	const exponent = Math.floor(Math.log10(raw));
	const magnitude = 10 ** exponent;
	const fraction = raw / magnitude;
	const nice =
		fraction <= 1
			? 1
			: fraction <= 2
				? 2
				: fraction <= 2.5
					? 2.5
					: fraction <= 5
						? 5
						: 10;
	return Number((nice * magnitude).toPrecision(12));
}

/** Drop floating-point dust: `0.30000000000000004` → `0.3`. */
export function clean(value: number): number {
	return Number(value.toPrecision(12));
}

/**
 * Round ticks covering `min`–`max`, about `count` of them.
 *
 * The range is widened outwards to the nearest tick, so the first and last
 * ticks are the axis' ends.
 */
export function niceTicks(
	min: number,
	max: number,
	count = 5,
): { min: number; max: number; step: number; ticks: number[] } {
	let low = Math.min(min, max);
	let high = Math.max(min, max);
	if (!Number.isFinite(low) || !Number.isFinite(high)) {
		low = 0;
		high = 1;
	}
	if (low === high) {
		const pad = low === 0 ? 1 : Math.abs(low) * 0.1;
		low -= pad;
		high += pad;
	}
	const intervals = Math.max(1, Math.round(count) - 1);
	const step = niceStep((high - low) / intervals);
	const first = clean(Math.floor(low / step) * step);
	const last = clean(Math.ceil(high / step) * step);
	const ticks: number[] = [];
	for (let index = 0; ; index += 1) {
		const tick = clean(first + index * step);
		if (tick > last + step / 2) break;
		ticks.push(tick);
	}
	return { min: first, max: last, step, ticks };
}

export interface ValueAxisOptions {
	domain?: readonly [ChartBound, ChartBound];
	zero?: boolean;
	tickCount?: number;
}

/**
 * The value axis a chart draws: its ends and its ticks.
 *
 * An `"auto"` end fits the data and is rounded outwards to a tick. A number is
 * kept exactly and is a tick itself, with any round tick too close to it
 * dropped so the two labels do not collide.
 */
export function valueAxis(
	data: readonly ChartDatum[],
	series: readonly ChartSeries[],
	options: ValueAxisOptions = {},
): { min: number; max: number; ticks: number[] } {
	const [lowBound, highBound] = options.domain ?? ["auto", "auto"];
	const fitted = valueRange(data, series, { zero: options.zero });
	const fixedLow = typeof lowBound === "number" && Number.isFinite(lowBound);
	const fixedHigh = typeof highBound === "number" && Number.isFinite(highBound);
	let low = fixedLow ? lowBound : fitted.min;
	let high = fixedHigh ? highBound : fitted.max;
	// A fixed end beyond the data on the other side: keep the fixed end and
	// give the other one room.
	if (low >= high) {
		if (fixedLow && !fixedHigh) high = low + Math.abs(low || 1);
		else if (fixedHigh && !fixedLow) low = high - Math.abs(high || 1);
		else [low, high] = [Math.min(low, high), Math.max(low, high)];
	}
	const nice = niceTicks(low, high, options.tickCount);
	const min = fixedLow ? low : nice.min;
	const max = fixedHigh ? high : nice.max;
	if (min === max) return { min, max: max + 1, ticks: [min, max + 1] };
	const margin = nice.step / 2;
	const inside = nice.ticks.filter(
		(tick) =>
			tick >= min &&
			tick <= max &&
			!(fixedLow && tick !== min && tick - min < margin) &&
			!(fixedHigh && tick !== max && max - tick < margin),
	);
	const ticks = [
		...(fixedLow && !inside.includes(min) ? [min] : []),
		...inside,
		...(fixedHigh && !inside.includes(max) ? [max] : []),
	];
	return { min, max, ticks };
}

/**
 * Which category labels fit: every `step`-th one, the smallest step at which
 * the widest label no longer reaches its neighbour.
 */
export function visibleCategories(
	count: number,
	widestLabel: number,
	plotWidth: number,
): number[] {
	if (count === 0) return [];
	const slot = plotWidth / count;
	const step =
		slot <= 0
			? count
			: Math.max(1, Math.ceil((widestLabel + LABEL_GAP) / slot));
	const visible: number[] = [];
	for (let index = 0; index < count; index += step) visible.push(index);
	return visible;
}

/** The two ends a stacked value occupies: `lo` to `hi`, on the value axis. */
export interface ChartLayer {
	lo: number;
	hi: number;
}

/**
 * The layers of each series at each category.
 *
 * Without `stacked`, a layer runs from `base` to the value, and a gap is
 * `null`. Stacked, each series sits on the ones before it: positive values
 * pile up from zero, negative ones down from zero, so a negative never eats
 * into a positive. `expand` scales each category to a total of `1` (shadcn's
 * `stackOffset="expand"`: shares of the whole). With `keepGaps` false a gap
 * stacks as zero, so a stacked area stays one unbroken shape.
 */
export function chartLayers(
	data: readonly ChartDatum[],
	series: readonly ChartSeries[],
	options: {
		stacked?: boolean;
		expand?: boolean;
		base?: number;
		keepGaps?: boolean;
	} = {},
): (ChartLayer | null)[][] {
	const base = options.base ?? 0;
	if (options.stacked !== true) {
		return series.map((entry) =>
			data.map((datum) => {
				const value = numberAt(datum, entry.key);
				return value === null ? null : { lo: base, hi: value };
			}),
		);
	}
	const layers: (ChartLayer | null)[][] = series.map(() =>
		data.map(() => null),
	);
	data.forEach((datum, index) => {
		let total = 0;
		if (options.expand === true) {
			for (const entry of series) {
				total += Math.abs(numberAt(datum, entry.key) ?? 0);
			}
		}
		let positive = 0;
		let negative = 0;
		series.forEach((entry, seriesIndex) => {
			const raw = numberAt(datum, entry.key);
			if (raw === null && options.keepGaps !== false) return;
			let value = raw ?? 0;
			if (options.expand === true) value = total === 0 ? 0 : value / total;
			const row = layers[seriesIndex];
			if (row === undefined) return;
			if (value >= 0) {
				row[index] = { lo: clean(positive), hi: clean(positive + value) };
				positive += value;
			} else {
				row[index] = { lo: clean(negative + value), hi: clean(negative) };
				negative += value;
			}
		});
	});
	return layers;
}

/**
 * What a series' values come to, for a chart's summary: its lowest and highest
 * with where they are, or its single value. Gaps are skipped.
 */
export function extremesSummary(
	points: readonly { at: string; value: number | null }[],
	format: (value: number) => string,
): string {
	const known: { at: string; value: number }[] = [];
	for (const { at, value } of points) {
		if (value !== null) known.push({ at, value });
	}
	const first = known[0];
	if (first === undefined) return "no value";
	const write = (point: { at: string; value: number }): string =>
		`${format(point.value)} (${point.at})`;
	if (known.length === 1) return write(first);
	const low = known.reduce((a, b) => (b.value < a.value ? b : a));
	const high = known.reduce((a, b) => (b.value > a.value ? b : a));
	return `lowest ${write(low)}, highest ${write(high)}`;
}

/** A pseudo datum set whose values are `min` and `max`, to fit an axis to them. */
export function axisForRange(
	min: number,
	max: number,
	options: ValueAxisOptions = {},
): { min: number; max: number; ticks: number[] } {
	return valueAxis(
		[{ v: min }, { v: max }],
		[{ key: "v", label: "" }],
		options,
	);
}

/** The extent of a set of layers, or `null` with none. */
export function layerExtent(
	layers: readonly (readonly (ChartLayer | null)[])[],
): { min: number; max: number } | null {
	let min = Number.POSITIVE_INFINITY;
	let max = Number.NEGATIVE_INFINITY;
	for (const row of layers) {
		for (const layer of row) {
			if (layer === null) continue;
			min = Math.min(min, layer.lo, layer.hi);
			max = Math.max(max, layer.lo, layer.hi);
		}
	}
	return min > max ? null : { min, max };
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

type TimeStep =
	| { unit: "ms"; size: number }
	| { unit: "day" | "month" | "year"; count: number; size: number };

const TIME_STEPS: readonly TimeStep[] = [
	{ unit: "ms", size: SECOND },
	{ unit: "ms", size: 5 * SECOND },
	{ unit: "ms", size: 15 * SECOND },
	{ unit: "ms", size: 30 * SECOND },
	{ unit: "ms", size: MINUTE },
	{ unit: "ms", size: 5 * MINUTE },
	{ unit: "ms", size: 15 * MINUTE },
	{ unit: "ms", size: 30 * MINUTE },
	{ unit: "ms", size: HOUR },
	{ unit: "ms", size: 3 * HOUR },
	{ unit: "ms", size: 6 * HOUR },
	{ unit: "ms", size: 12 * HOUR },
	{ unit: "day", count: 1, size: DAY },
	{ unit: "day", count: 2, size: 2 * DAY },
	{ unit: "day", count: 7, size: 7 * DAY },
	{ unit: "month", count: 1, size: 30 * DAY },
	{ unit: "month", count: 3, size: 91 * DAY },
	{ unit: "month", count: 6, size: 182 * DAY },
	{ unit: "year", count: 1, size: 365 * DAY },
	{ unit: "year", count: 2, size: 730 * DAY },
	{ unit: "year", count: 5, size: 1825 * DAY },
	{ unit: "year", count: 10, size: 3650 * DAY },
	{ unit: "year", count: 25, size: 9125 * DAY },
	{ unit: "year", count: 100, size: 36500 * DAY },
];

/**
 * Round instants between `min` and `max` (milliseconds): whole seconds,
 * minutes, hours, local days, months or years, about `count` of them. The
 * calendar steps follow the calendar, so a month tick is the 1st, not 30 days
 * after the last one.
 */
export function timeTicks(min: number, max: number, count = 6): number[] {
	if (!(Number.isFinite(min) && Number.isFinite(max)) || min >= max) {
		return Number.isFinite(min) ? [min] : [];
	}
	const target = (max - min) / Math.max(1, count - 1);
	const step: TimeStep | undefined =
		TIME_STEPS.find((candidate) => candidate.size >= target) ??
		TIME_STEPS[TIME_STEPS.length - 1];
	if (step === undefined) return [min];
	const ticks: number[] = [];
	if (step.unit === "ms") {
		for (
			let at = Math.ceil(min / step.size) * step.size;
			at <= max;
			at += step.size
		) {
			ticks.push(at);
		}
		return ticks;
	}
	const start = new Date(min);
	if (step.unit === "day") {
		const cursor = new Date(
			start.getFullYear(),
			start.getMonth(),
			start.getDate(),
		);
		while (cursor.getTime() < min) cursor.setDate(cursor.getDate() + 1);
		for (
			;
			cursor.getTime() <= max;
			cursor.setDate(cursor.getDate() + step.count)
		) {
			ticks.push(cursor.getTime());
		}
		return ticks;
	}
	if (step.unit === "month") {
		const first = start.getMonth() - (start.getMonth() % step.count);
		const cursor = new Date(start.getFullYear(), first, 1);
		while (cursor.getTime() < min)
			cursor.setMonth(cursor.getMonth() + step.count);
		for (
			;
			cursor.getTime() <= max;
			cursor.setMonth(cursor.getMonth() + step.count)
		) {
			ticks.push(cursor.getTime());
		}
		return ticks;
	}
	const firstYear = Math.floor(start.getFullYear() / step.count) * step.count;
	const cursor = new Date(firstYear, 0, 1);
	while (cursor.getTime() < min)
		cursor.setFullYear(cursor.getFullYear() + step.count);
	for (
		;
		cursor.getTime() <= max;
		cursor.setFullYear(cursor.getFullYear() + step.count)
	) {
		ticks.push(cursor.getTime());
	}
	return ticks;
}

/** How a line goes from one point to the next. */
export type ChartCurve = "linear" | "monotone" | "step";

/**
 * An SVG path through `points`. `linear` joins them with straight lines,
 * `step` goes half way across then up (d3's `curveStep`), `monotone` is a
 * cubic that never overshoots a point (Fritsch-Carlson, d3's
 * `curveMonotoneX`). `move` false starts with `L`, to continue a path.
 */
export function curvePath(
	points: readonly { x: number; y: number }[],
	curve: ChartCurve,
	move = true,
): string {
	const first = points[0];
	if (first === undefined) return "";
	const parts = [`${move ? "M" : "L"}${clean(first.x)},${clean(first.y)}`];
	if (points.length === 1) return parts[0] ?? "";
	// Slope of each segment, and the tangent at each point: the average of the
	// two slopes around it, or zero at an extremum so a curve never overshoots.
	const slopes: number[] = [];
	for (let at = 0; at < points.length - 1; at += 1) {
		const a = points[at];
		const b = points[at + 1];
		if (a === undefined || b === undefined) continue;
		slopes.push(b.x === a.x ? 0 : (b.y - a.y) / (b.x - a.x));
	}
	const tangents = points.map((_, at) => {
		const left = slopes[at - 1];
		const right = slopes[at];
		if (left === undefined) return right ?? 0;
		if (right === undefined) return left;
		return left * right <= 0 ? 0 : (left + right) / 2;
	});
	for (let at = 1; at < points.length; at += 1) {
		const a = points[at - 1];
		const b = points[at];
		if (a === undefined || b === undefined) continue;
		if (curve === "step") {
			const middle = (a.x + b.x) / 2;
			parts.push(
				`L${clean(middle)},${clean(a.y)}`,
				`L${clean(middle)},${clean(b.y)}`,
				`L${clean(b.x)},${clean(b.y)}`,
			);
			continue;
		}
		if (curve === "linear" || points.length < 3) {
			parts.push(`L${clean(b.x)},${clean(b.y)}`);
			continue;
		}
		const slope = slopes[at - 1] ?? 0;
		let m0 = tangents[at - 1] ?? 0;
		let m1 = tangents[at] ?? 0;
		if (slope === 0) {
			m0 = 0;
			m1 = 0;
		} else {
			const alpha = m0 / slope;
			const beta = m1 / slope;
			const norm = alpha * alpha + beta * beta;
			if (norm > 9) {
				const scale = 3 / Math.sqrt(norm);
				m0 = scale * alpha * slope;
				m1 = scale * beta * slope;
			}
		}
		tangents[at] = m1;
		const dx = (b.x - a.x) / 3;
		parts.push(
			`C${clean(a.x + dx)},${clean(a.y + m0 * dx)} ${clean(b.x - dx)},${clean(b.y - m1 * dx)} ${clean(b.x)},${clean(b.y)}`,
		);
	}
	return parts.join(" ");
}

/** The point at `degrees` clockwise from twelve o'clock, `radius` from the centre. */
export function polarPoint(
	cx: number,
	cy: number,
	radius: number,
	degrees: number,
): { x: number; y: number } {
	const radians = (degrees * Math.PI) / 180;
	return {
		x: clean(cx + radius * Math.sin(radians)),
		y: clean(cy - radius * Math.cos(radians)),
	};
}

/**
 * The path of a ring sector between `start` and `end` degrees (clockwise from
 * twelve o'clock), `inner` to `outer` from the centre. With `inner` of zero it
 * is a pie slice. A sweep of a full turn is kept just short of it, so the arc
 * has two distinct ends.
 */
export function sectorPath(
	cx: number,
	cy: number,
	inner: number,
	outer: number,
	start: number,
	end: number,
): string {
	const sweep = Math.min(Math.max(end - start, 0), 359.99);
	const stop = start + sweep;
	const large = sweep > 180 ? 1 : 0;
	const a = polarPoint(cx, cy, outer, start);
	const b = polarPoint(cx, cy, outer, stop);
	if (inner <= 0) {
		return `M${cx},${cy} L${a.x},${a.y} A${outer},${outer} 0 ${large} 1 ${b.x},${b.y} Z`;
	}
	const c = polarPoint(cx, cy, inner, stop);
	const d = polarPoint(cx, cy, inner, start);
	return `M${a.x},${a.y} A${outer},${outer} 0 ${large} 1 ${b.x},${b.y} L${c.x},${c.y} A${inner},${inner} 0 ${large} 0 ${d.x},${d.y} Z`;
}

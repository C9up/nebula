/**
 * Pie, donut, radar, radial and polar scatter charts, drawn as inline SVG.
 *
 * shadcn's gallery has three polar families: `PieChart` (with `innerRadius` it
 * is a donut, with a centre label the "donut with text"), `RadarChart`, and
 * `RadialBarChart`. They are drawn here in a square `viewBox`, so the whole
 * drawing scales with its width and the server's markup is the finished chart:
 * every position is an attribute, no `style` attribute is written.
 *
 * **Reading them.** Each chart is one focusable group, like `Chart`: the arrow
 * keys walk its points (slices, axes or rings), the point is announced with
 * its value in a live region and outlined in the drawing, and a tooltip shows
 * it. A summary of the values describes the group, and the same numbers are a
 * real `<table>`, visually hidden. A series is never told apart by colour
 * alone: with several, each slice or ring has its pattern, each radar polygon
 * its dash and each scattered point its shape, the legend draws them the same
 * way, and every entry has its name in the legend, the tooltip and the table.
 *
 * `PolarScatterChart` is not one of shadcn's: it places free points by angle
 * and distance from the centre, the disc of a radar.
 *
 * The pointer is read from `pointermove` and `pointerdown`, not through
 * aurora's `@pan`: a chart follows a hover and a tap with no distance to pass,
 * and `@pan` would set `touch-action: none`, which stops the page scrolling
 * under a finger laid on the chart.
 */

import { component, html, signal, type TemplateResult } from "@c9up/aurora";
import {
	type ChartDatum,
	type ChartSeries,
	extremesSummary,
	numberAt,
	polarPoint,
	sectorPath,
	valueAxis,
} from "../lib/chart-math.js";
import type { Child } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import {
	type ChartConfig,
	ChartContainer,
	ChartLegend,
	type ChartLegendItem,
	type ChartMark,
	type ChartPayloadItem,
	ChartTooltip,
	ChartTooltipContent,
	type ChartTooltipContentProps,
	type ChartTooltipOptions,
	chartColor,
	chartDash,
	chartDataTable,
	chartPatternFill,
	chartPatterns,
	chartPoint,
	chartShape,
} from "./ChartParts.js";

const SIZE = 200;
const CENTRE = SIZE / 2;
const FONT_SIZE = 10;

/** What every polar chart shares, in the figure around its drawing. */
interface PolarFigure {
	label: string;
	class?: Reactive<string>;
	roleDescription?: string;
	keyboardHint?: string;
	/** What the group is described by, before the keyboard hint. */
	summary: string;
	config?: ChartConfig;
	tooltipOptions?: ChartTooltipOptions;
	/** How many points the keyboard walks. */
	count: number;
	describe: (index: number) => string;
	/** The drawing's content, in a 200 by 200 box. */
	graphic: (active: () => number | undefined) => TemplateResult;
	/** Where the tooltip hangs for a point (shares of the box), and its body. */
	tooltip: (
		index: number,
	) => { x: number; y: number; body: ChartTooltipContentProps } | null;
	table: TemplateResult;
	legend: Child;
}

function indexOf(event: Event): number | undefined {
	const target = event.target;
	if (!(target instanceof Element)) return undefined;
	const holder = target.closest("[data-chart-index]");
	const value = holder?.getAttribute("data-chart-index");
	if (value === null || value === undefined) return undefined;
	const index = Number(value);
	return Number.isInteger(index) ? index : undefined;
}

/** The figure, the keyboard, the live region and the table of a polar chart. */
function polarFigure(options: PolarFigure): TemplateResult {
	const titleId = uid("chart-title");
	const hintId = uid("chart-hint");
	const summaryId = uid("chart-summary");
	const count = options.count;
	const active = signal<number | undefined>(undefined);

	// Four arrows, Home, End and Escape, which is only taken while a point is
	// read: one dispatcher by hand rather than a binding per key.
	function onKeyDown(event: KeyboardEvent): void {
		if (count === 0) return;
		const current = active();
		let next: number;
		switch (event.key) {
			case "ArrowRight":
			case "ArrowDown":
				next = current === undefined ? 0 : (current + 1) % count;
				break;
			case "ArrowLeft":
			case "ArrowUp":
				next =
					current === undefined ? count - 1 : (current - 1 + count) % count;
				break;
			case "Home":
				next = 0;
				break;
			case "End":
				next = count - 1;
				break;
			case "Escape":
				if (current === undefined) return;
				active(undefined);
				event.preventDefault();
				return;
			default:
				return;
		}
		event.preventDefault();
		active(next);
	}

	function pointAt(event: PointerEvent): void {
		const index = indexOf(event);
		if (index !== undefined && index < count) active(index);
	}

	return html`<figure
		data-slot="chart"
		class="${() => cn("mx-auto w-full max-w-xs [color-scheme:light] dark:[color-scheme:dark]", read(options.class))}"
	>
		${ChartContainer({
			config: options.config ?? {},
			class: "aspect-auto w-full flex-col justify-start",
			children: html`<div
			data-slot="chart-plot"
			role="group"
			aria-roledescription="${options.roleDescription ?? "chart"}"
			aria-labelledby="${titleId}"
			aria-describedby="${summaryId} ${hintId}"
			tabindex="0"
			class="focus-visible:ring-ring/50 relative w-full rounded-sm outline-none focus-visible:ring-3"
			@pointermove="${pointAt}"
			@pointerdown="${pointAt}"
			@pointerleave="${() => active(undefined)}"
			@keydown="${onKeyDown}"
			@blur="${() => active(undefined)}"
		>
			<svg
				aria-hidden="true"
				focusable="false"
				viewBox="0 0 ${SIZE} ${SIZE}"
				class="block aspect-square w-full overflow-visible"
			>${options.graphic(active)}</svg>
			${() => {
				const index = active();
				const place = index === undefined ? null : options.tooltip(index);
				if (place === null) return null;
				return ChartTooltip({
					x: place.x,
					y: place.y,
					class: "-translate-y-1/2",
					// The pointed place is outlined in the drawing itself.
					cursor: false,
					content: (options.tooltipOptions?.content ?? ChartTooltipContent)(
						place.body,
					),
				});
			}}
		</div>${options.legend}`,
		})}
		<span id="${titleId}" class="sr-only">${options.label}</span>
		<span id="${summaryId}" class="sr-only">${options.summary}</span>
		<span id="${hintId}" class="sr-only">${
			count === 0 ? "" : (options.keyboardHint ?? "Arrow keys read each point.")
		}</span>
		<div role="status" aria-live="polite" class="sr-only">${() => {
			const index = active();
			return index === undefined ? "" : options.describe(index);
		}}</div>
		<figcaption class="sr-only">${options.table}</figcaption>
	</figure>`;
}

function textAnchor(degrees: number): "start" | "middle" | "end" {
	const x = Math.sin((degrees * Math.PI) / 180);
	return x > 0.25 ? "start" : x < -0.25 ? "end" : "middle";
}

/** A short text in the middle of a ring: a value, and what it counts. */
function centreText(
	value: string | undefined,
	caption: string | undefined,
): TemplateResult | null {
	if (value === undefined && caption === undefined) return null;
	return html`<g data-slot="chart-centre" pointer-events="none">
		${
			value === undefined
				? null
				: html`<text
			x="${CENTRE}"
			y="${caption === undefined ? CENTRE : CENTRE - 2}"
			text-anchor="middle"
			dominant-baseline="${caption === undefined ? "middle" : "auto"}"
			font-size="26"
			font-weight="700"
			fill="var(--foreground)"
		>${value}</text>`
		}
		${
			caption === undefined
				? null
				: html`<text
			x="${CENTRE}"
			y="${value === undefined ? CENTRE : CENTRE + 14}"
			text-anchor="middle"
			dominant-baseline="${value === undefined ? "middle" : "auto"}"
			font-size="12"
			fill="var(--muted-foreground)"
		>${caption}</text>`
		}
	</g>`;
}

interface NamedValue {
	name: string;
	label: string;
	value: number | null;
	color: string;
	datum: ChartDatum;
}

function namedValues(
	data: readonly ChartDatum[],
	nameKey: string,
	dataKey: string,
	config: ChartConfig | undefined,
): NamedValue[] {
	return data.map((datum, index) => {
		const raw = datum[nameKey];
		const name = raw === undefined || raw === null ? "" : String(raw);
		const fill = datum.fill;
		return {
			name,
			label: config?.[name]?.label ?? name,
			value: numberAt(datum, dataKey),
			color: typeof fill === "string" ? fill : chartColor(config, name, index),
			datum,
		};
	});
}

// ---------------------------------------------------------------- pie / donut

export interface PieChartProps {
	/** One datum per slice. A datum's `fill`, when a string, is its colour. */
	data: readonly ChartDatum[];
	/** The datum property holding the slice's value. */
	dataKey: string;
	/** The datum property holding the slice's name. */
	nameKey: string;
	/** The chart's accessible name, and the hidden table's caption. */
	label: string;
	/** Names, labels and colours by slice name. */
	config?: ChartConfig;
	/** Hole size as a share of the radius, 0 to 1. `0` (default) is a pie. */
	innerRadius?: number;
	/** Degrees, clockwise from twelve o'clock. Default `0`. */
	startAngle?: number;
	/** Default `startAngle + 360`; a half turn makes a half pie. */
	endAngle?: number;
	/** Gap between slices, in degrees. Default `0`. */
	padAngle?: number;
	/** The big text in the middle of a donut. */
	centerValue?: string;
	/** The small text under it. */
	centerLabel?: string;
	/** Writes each slice's `"value"` or `"name"` around the drawing. */
	labels?: false | "value" | "name";
	/** Name of a slice drawn pushed out, as shadcn's "donut active". */
	highlight?: string;
	/** Lists the slices under the drawing. Default `true`. */
	legend?: boolean;
	formatValue?: (value: number) => string;
	locale?: string;
	roleDescription?: string;
	keyboardHint?: string;
	/** Replaces the generated sentence describing the values. */
	summary?: string;
	/** The tooltip's body, as shadcn's `<ChartTooltip content>`. */
	tooltip?: ChartTooltipOptions;
	class?: Reactive<string>;
}

export const PieChart = component<PieChartProps>((props) => {
	const items = namedValues(
		props.data,
		props.nameKey,
		props.dataKey,
		props.config,
	);
	const numberFormat = new Intl.NumberFormat(props.locale);
	const percentFormat = new Intl.NumberFormat(props.locale, {
		style: "percent",
		maximumFractionDigits: 1,
	});
	const formatValue =
		props.formatValue ?? ((value: number) => numberFormat.format(value));
	const valueText = (value: number | null): string =>
		value === null ? "—" : formatValue(value);

	const start = props.startAngle ?? 0;
	const end = props.endAngle ?? start + 360;
	const sweep = end - start;
	const pad = props.padAngle ?? 0;
	const outer = props.labels ? 72 : 92;
	const inner = outer * Math.min(Math.max(props.innerRadius ?? 0, 0), 0.95);
	const weights = items.map((item) =>
		item.value === null || item.value <= 0 ? 0 : item.value,
	);
	const total = weights.reduce((sum, weight) => sum + weight, 0);

	const slices = items.map((_, index) => {
		const before = weights.slice(0, index).reduce((sum, w) => sum + w, 0);
		const from = total === 0 ? start : start + (before / total) * sweep;
		const to =
			total === 0 ? start : from + ((weights[index] ?? 0) / total) * sweep;
		const gap = Math.min(pad / 2, (to - from) / 2);
		return { from: from + gap, to: to - gap, mid: (from + to) / 2 };
	});
	const share = (index: number): number =>
		total === 0 ? 0 : (weights[index] ?? 0) / total;
	const several = items.length > 1;
	const mark: ChartMark = several ? "pattern" : "shape";
	const patternId = uid("chart-pattern");
	const kind = inner > 0 ? "Donut chart" : "Pie chart";
	const summary =
		props.summary ??
		(items.length === 0
			? `${kind} with no data.`
			: `${kind}, ${items.length} ${items.length === 1 ? "slice" : "slices"}, total ${formatValue(total)}: ${extremesSummary(
					items.map((item) => ({ at: item.label, value: item.value })),
					formatValue,
				)}.`);

	function describe(index: number): string {
		const item = items[index];
		if (item === undefined) return "";
		return `${item.label}: ${valueText(item.value)} (${percentFormat.format(share(index))})`;
	}

	const sliceNode = (index: number): TemplateResult | null => {
		const item = items[index];
		const slice = slices[index];
		if (item === undefined || slice === undefined || slice.to <= slice.from) {
			return null;
		}
		const out =
			props.highlight !== undefined && item.name === props.highlight ? 8 : 0;
		const shift = polarPoint(0, 0, out, slice.mid);
		return html`<path
			data-chart-index="${index}"
			d="${sectorPath(CENTRE, CENTRE, inner, outer, slice.from, slice.to)}"
			transform="${out === 0 ? null : `translate(${shift.x} ${shift.y})`}"
			fill="${item.color}"
			stroke="var(--background)"
			stroke-width="1.5"
			stroke-linejoin="round"
		/>`;
	};

	/** The slice again, laying its pattern on it. */
	const patternNode = (index: number): TemplateResult | null => {
		const slice = slices[index];
		const fill = chartPatternFill(patternId, index);
		if (slice === undefined || slice.to <= slice.from || fill === null) {
			return null;
		}
		const out =
			props.highlight !== undefined && items[index]?.name === props.highlight
				? 8
				: 0;
		const shift = polarPoint(0, 0, out, slice.mid);
		return html`<path
			d="${sectorPath(CENTRE, CENTRE, inner, outer, slice.from, slice.to)}"
			transform="${out === 0 ? null : `translate(${shift.x} ${shift.y})`}"
			fill="${fill}"
		/>`;
	};

	return polarFigure({
		label: props.label,
		class: props.class,
		roleDescription: props.roleDescription,
		keyboardHint: props.keyboardHint,
		summary,
		config: props.config,
		tooltipOptions: props.tooltip,
		count: items.length,
		describe,
		graphic: (active) => html`<g>
			${several ? chartPatterns(patternId, items.length) : null}
			<g data-slot="chart-slices">${items.map((_, index) => sliceNode(index))}</g>
			${
				several
					? html`<g data-slot="chart-patterns" pointer-events="none">${items.map((_, index) => patternNode(index))}</g>`
					: null
			}
			${
				props.labels
					? html`<g data-slot="chart-labels" pointer-events="none">${items.map(
							(item, index) => {
								const slice = slices[index];
								if (slice === undefined || slice.to - slice.from < 12)
									return null;
								const point = polarPoint(CENTRE, CENTRE, outer + 8, slice.mid);
								return html`<g><text
									x="${point.x}"
									y="${point.y}"
									text-anchor="${textAnchor(slice.mid)}"
									dominant-baseline="middle"
									font-size="${FONT_SIZE}"
									fill="var(--foreground)"
								>${props.labels === "name" ? item.label : valueText(item.value)}</text></g>`;
							},
						)}</g>`
					: null
			}
			${centreText(props.centerValue, props.centerLabel)}
			${() => {
				const index = active();
				const slice = index === undefined ? undefined : slices[index];
				if (index === undefined || slice === undefined) return null;
				return html`<g data-slot="chart-marker" pointer-events="none"><path
					d="${sectorPath(CENTRE, CENTRE, inner, outer + 3, slice.from, slice.to)}"
					fill="none"
					stroke="var(--foreground)"
					stroke-width="2"
					stroke-linejoin="round"
				/></g>`;
			}}
		</g>`,
		tooltip: (index) => {
			const item = items[index];
			const slice = slices[index];
			if (item === undefined || slice === undefined) return null;
			const middle = polarPoint(CENTRE, CENTRE, (inner + outer) / 2, slice.mid);
			return {
				x: middle.x / SIZE,
				y: middle.y / SIZE,
				body: {
					active: true,
					config: props.config,
					hideLabel: true,
					formatValue,
					payload: [
						{
							name: item.name,
							label: item.label,
							dataKey: props.dataKey,
							value: item.value,
							color: item.color,
							shape: index,
							mark,
							payload: item.datum,
						},
					],
				},
			};
		},
		table: chartDataTable({
			caption: props.label,
			headers: [props.nameKey, props.dataKey, "%"],
			rows: items.map((item, index) => [
				item.label,
				valueText(item.value),
				percentFormat.format(share(index)),
			]),
		}),
		legend:
			props.legend === false
				? null
				: ChartLegend({
						config: props.config,
						payload: items.map(
							(item, index): ChartLegendItem => ({
								value: item.label,
								dataKey: item.name,
								color: item.color,
								shape: index,
								mark,
							}),
						),
					}),
	});
});

// ---------------------------------------------------------------------- radar

export interface RadarChartProps {
	/** One datum per axis. */
	data: readonly ChartDatum[];
	/** One polygon per series. */
	series: readonly ChartSeries[];
	/** The datum property naming each axis. */
	categoryKey: string;
	label: string;
	config?: ChartConfig;
	/** The grid's shape. Default `"polygon"`. */
	grid?: "polygon" | "circle" | "none";
	/** Fills the grid's outer shape, as shadcn's "grid fill". */
	gridFill?: boolean;
	/** Draws a line from the centre to each axis. Default `true`. */
	radialLines?: boolean;
	/** Draws a dot on each vertex. */
	dots?: boolean;
	/** Fills each polygon. Default `true`; `false` is "lines only". */
	filled?: boolean;
	/** How many rings the grid has. Default `4`. */
	levels?: number;
	legend?: boolean;
	formatValue?: (value: number) => string;
	locale?: string;
	roleDescription?: string;
	keyboardHint?: string;
	/** Replaces the generated sentence describing the values. */
	summary?: string;
	/** The tooltip's body, and `cursor: false` to leave out the axis line. */
	tooltip?: ChartTooltipOptions;
	class?: Reactive<string>;
}

export const RadarChart = component<RadarChartProps>((props) => {
	const series = props.series;
	const data = props.data;
	const count = data.length;
	const config = props.config;
	const numberFormat = new Intl.NumberFormat(props.locale);
	const formatValue =
		props.formatValue ?? ((value: number) => numberFormat.format(value));
	const valueText = (value: number | null): string =>
		value === null ? "—" : formatValue(value);
	const colorOf = (index: number): string => {
		const entry = series[index];
		return entry?.color ?? chartColor(config, entry?.key ?? "", index);
	};
	const labelOf = (entry: ChartSeries): string =>
		config?.[entry.key]?.label ?? entry.label;
	const categories = data.map((datum) => {
		const value = datum[props.categoryKey];
		return value === undefined || value === null
			? ""
			: value instanceof Date
				? value.toLocaleDateString(props.locale)
				: String(value);
	});
	const several = series.length > 1;
	const mark: ChartMark = !several
		? "shape"
		: props.dots === true
			? "line-shape"
			: "line";
	const summary =
		props.summary ??
		(count === 0
			? "Radar chart with no data."
			: `Radar chart, ${count} ${count === 1 ? "axis" : "axes"} from ${categories[0]} to ${categories[count - 1]}. ${series
					.map(
						(entry) =>
							`${labelOf(entry)}: ${extremesSummary(
								data.map((datum, index) => ({
									at: categories[index] ?? "",
									value: numberAt(datum, entry.key),
								})),
								formatValue,
							)}.`,
					)
					.join(" ")}`);

	const levels = Math.max(1, Math.round(props.levels ?? 4));
	const axis = valueAxis(data, series, { zero: true, tickCount: levels + 1 });
	const outer = 68;
	const angleOf = (index: number): number =>
		count === 0 ? 0 : (360 / count) * index;
	const radiusOf = (value: number): number =>
		((value - axis.min) / (axis.max - axis.min)) * outer;
	const grid = props.grid ?? "polygon";
	const rings = axis.ticks.filter((tick) => tick > axis.min);

	const ringPath = (radius: number): string => {
		if (grid === "circle") {
			return `M${CENTRE - radius},${CENTRE} a${radius},${radius} 0 1 0 ${radius * 2},0 a${radius},${radius} 0 1 0 ${-radius * 2},0 Z`;
		}
		return `${Array.from({ length: count }, (_, index) => {
			const point = polarPoint(CENTRE, CENTRE, radius, angleOf(index));
			return `${index === 0 ? "M" : "L"}${point.x},${point.y}`;
		}).join(" ")} Z`;
	};

	/** The polygon of series `seriesIndex`: vertices at gaps are left out. */
	const polygon = (seriesIndex: number): string => {
		const entry = series[seriesIndex];
		if (entry === undefined) return "";
		const points: string[] = [];
		data.forEach((datum, index) => {
			const value = numberAt(datum, entry.key);
			if (value === null) return;
			const point = polarPoint(CENTRE, CENTRE, radiusOf(value), angleOf(index));
			points.push(`${points.length === 0 ? "M" : "L"}${point.x},${point.y}`);
		});
		return points.length === 0 ? "" : `${points.join(" ")} Z`;
	};

	function describe(index: number): string {
		const datum = data[index];
		if (datum === undefined) return "";
		return `${categories[index] ?? ""} — ${series
			.map(
				(entry) =>
					`${labelOf(entry)}: ${valueText(numberAt(datum, entry.key))}`,
			)
			.join(", ")}`;
	}

	return polarFigure({
		label: props.label,
		class: props.class,
		roleDescription: props.roleDescription,
		keyboardHint: props.keyboardHint,
		summary,
		config,
		tooltipOptions: props.tooltip,
		count,
		describe,
		graphic: (active) => html`<g>
			${
				grid === "none"
					? null
					: html`<g data-slot="chart-grid" fill="none" stroke="var(--border)" stroke-width="1">
				${
					props.gridFill === true
						? html`<path d="${ringPath(outer)}" fill="var(--muted)" stroke="none" />`
						: null
				}
				${rings.map((tick) => html`<path d="${ringPath(radiusOf(tick))}" />`)}
			</g>`
			}
			${
				props.radialLines === false
					? null
					: html`<g stroke="var(--border)" stroke-width="1">${data.map(
							(_, index) => {
								const end = polarPoint(CENTRE, CENTRE, outer, angleOf(index));
								return html`<line x1="${CENTRE}" y1="${CENTRE}" x2="${end.x}" y2="${end.y}" />`;
							},
						)}</g>`
			}
			${series.map(
				(entry, seriesIndex) => html`<g data-series="${entry.key}">
				<path
					d="${polygon(seriesIndex)}"
					fill="${props.filled === false ? "none" : colorOf(seriesIndex)}"
					fill-opacity="${props.filled === false ? 0 : 0.5}"
					stroke="${colorOf(seriesIndex)}"
					stroke-width="2"
					stroke-linejoin="round"
					stroke-dasharray="${several ? chartDash(seriesIndex) || null : null}"
				/>
				${
					props.dots === true
						? data.map((datum, index) => {
								const value = numberAt(datum, entry.key);
								if (value === null) return null;
								const point = polarPoint(
									CENTRE,
									CENTRE,
									radiusOf(value),
									angleOf(index),
								);
								return chartPoint({
									x: point.x,
									y: point.y,
									series: seriesIndex,
									several,
									radius: 3,
									fill: colorOf(seriesIndex),
								});
							})
						: null
				}
			</g>`,
			)}
			<g data-slot="chart-axes">${categories.map((text, index) => {
				const angle = angleOf(index);
				const end = polarPoint(CENTRE, CENTRE, outer, angle);
				const at = polarPoint(CENTRE, CENTRE, outer + 10, angle);
				return html`<g data-chart-index="${index}">
					<line
						x1="${CENTRE}"
						y1="${CENTRE}"
						x2="${end.x}"
						y2="${end.y}"
						stroke="transparent"
						stroke-width="14"
					/>
					<text
						x="${at.x}"
						y="${at.y}"
						text-anchor="${textAnchor(angle)}"
						dominant-baseline="middle"
						font-size="${FONT_SIZE}"
						fill="var(--muted-foreground)"
					>${text}</text>
				</g>`;
			})}</g>
			${() => {
				const index = active();
				const datum = index === undefined ? undefined : data[index];
				if (index === undefined || datum === undefined) return null;
				const end = polarPoint(CENTRE, CENTRE, outer, angleOf(index));
				return html`<g data-slot="chart-marker" pointer-events="none">
					${
						props.tooltip?.cursor === false
							? null
							: html`<line x1="${CENTRE}" y1="${CENTRE}" x2="${end.x}" y2="${end.y}" stroke="var(--foreground)" stroke-width="1.5" />`
					}
					${series.map((entry, seriesIndex) => {
						const value = numberAt(datum, entry.key);
						if (value === null) return null;
						const point = polarPoint(
							CENTRE,
							CENTRE,
							radiusOf(value),
							angleOf(index),
						);
						return chartPoint({
							x: point.x,
							y: point.y,
							series: seriesIndex,
							several,
							radius: 4,
							fill: colorOf(seriesIndex),
							ring: true,
						});
					})}
				</g>`;
			}}
		</g>`,
		tooltip: (index) => {
			const datum = data[index];
			if (datum === undefined) return null;
			const at = polarPoint(CENTRE, CENTRE, outer * 0.6, angleOf(index));
			return {
				x: at.x / SIZE,
				y: at.y / SIZE,
				body: {
					active: true,
					label: categories[index],
					config,
					formatValue,
					payload: series.map(
						(entry, seriesIndex): ChartPayloadItem => ({
							name: entry.key,
							label: labelOf(entry),
							dataKey: entry.key,
							value: numberAt(datum, entry.key),
							color: colorOf(seriesIndex),
							shape: seriesIndex,
							mark,
							payload: datum,
						}),
					),
				},
			};
		},
		table: chartDataTable({
			caption: props.label,
			headers: [props.categoryKey, ...series.map(labelOf)],
			rows: data.map((datum, index) => [
				categories[index] ?? "",
				...series.map((entry) => valueText(numberAt(datum, entry.key))),
			]),
		}),
		legend:
			props.legend === false
				? null
				: ChartLegend({
						config,
						payload: series.map((entry, index) => ({
							value: labelOf(entry),
							dataKey: entry.key,
							color: colorOf(index),
							shape: index,
							mark,
						})),
					}),
	});
});

// --------------------------------------------------------------------- radial

export interface RadialChartProps {
	/**
	 * One datum per ring, or with `series` one datum (the first) split in
	 * stacked segments of one ring.
	 */
	data: readonly ChartDatum[];
	/** The datum property holding a ring's value. */
	dataKey?: string;
	/** The datum property holding a ring's name. */
	nameKey?: string;
	/** Stacked mode: the keys of the first datum making up the one ring. */
	series?: readonly ChartSeries[];
	label: string;
	config?: ChartConfig;
	/** Degrees, clockwise from twelve o'clock. Default `0`. */
	startAngle?: number;
	/** Default `startAngle + 360`. */
	endAngle?: number;
	/** Hole size as a share of the radius. Default `0.3`; `0.6` stacked. */
	innerRadius?: number;
	/** The value that fills a whole ring. Default the largest value (the total, stacked). */
	max?: number;
	/** Draws each ring's empty track. Default `true`. */
	background?: boolean;
	/** Draws a circle for each ring's edge, as shadcn's "radial grid". */
	grid?: boolean;
	/** Writes each ring's `"value"` or `"name"` at its start. */
	labels?: false | "value" | "name";
	centerValue?: string;
	centerLabel?: string;
	legend?: boolean;
	formatValue?: (value: number) => string;
	locale?: string;
	roleDescription?: string;
	keyboardHint?: string;
	/** Replaces the generated sentence describing the values. */
	summary?: string;
	/** The tooltip's body, as shadcn's `<ChartTooltip content>`. */
	tooltip?: ChartTooltipOptions;
	class?: Reactive<string>;
}

export const RadialChart = component<RadialChartProps>((props) => {
	const config = props.config;
	const stackedMode = props.series !== undefined;
	const numberFormat = new Intl.NumberFormat(props.locale);
	const formatValue =
		props.formatValue ?? ((value: number) => numberFormat.format(value));
	const valueText = (value: number | null): string =>
		value === null ? "—" : formatValue(value);

	const items: NamedValue[] = stackedMode
		? (props.series ?? []).map((entry, index) => ({
				name: entry.key,
				label: config?.[entry.key]?.label ?? entry.label,
				value: numberAt(props.data[0] ?? {}, entry.key),
				color: entry.color ?? chartColor(config, entry.key, index),
				datum: props.data[0] ?? {},
			}))
		: namedValues(
				props.data,
				props.nameKey ?? "name",
				props.dataKey ?? "value",
				config,
			);

	const start = props.startAngle ?? 0;
	const sweep = (props.endAngle ?? start + 360) - start;
	const outer = 92;
	const inner = outer * (props.innerRadius ?? (stackedMode ? 0.6 : 0.3));
	const values = items.map((item) =>
		item.value === null || item.value < 0 ? 0 : item.value,
	);
	const sum = values.reduce((a, b) => a + b, 0);
	const maxValue = props.max ?? (stackedMode ? sum : Math.max(...values, 0));
	const angleFor = (value: number): number =>
		maxValue <= 0 ? 0 : Math.min(value / maxValue, 1) * sweep;

	/** The ring each item sits on: the first is the innermost. */
	const ringCount = stackedMode ? 1 : Math.max(items.length, 1);
	const band = (outer - inner) / ringCount;
	const ringOf = (index: number): { inner: number; outer: number } => {
		if (stackedMode) return { inner, outer };
		const from = inner + band * index;
		const gap = Math.min(2, band * 0.15);
		return { inner: from + gap / 2, outer: from + band - gap / 2 };
	};
	const arcOf = (index: number): { from: number; to: number } => {
		if (!stackedMode) {
			return { from: start, to: start + angleFor(values[index] ?? 0) };
		}
		const before = values.slice(0, index).reduce((a, b) => a + b, 0);
		return {
			from: start + angleFor(before),
			to: start + angleFor(before + (values[index] ?? 0)),
		};
	};

	function describe(index: number): string {
		const item = items[index];
		return item === undefined ? "" : `${item.label}: ${valueText(item.value)}`;
	}

	const several = items.length > 1;
	const mark: ChartMark = several ? "pattern" : "shape";
	const patternId = uid("chart-pattern");
	const unit = stackedMode ? "segment" : "ring";
	const summary =
		props.summary ??
		(items.length === 0
			? "Radial chart with no data."
			: `Radial chart, ${items.length} ${unit}${items.length === 1 ? "" : "s"}${
					stackedMode ? `, total ${formatValue(sum)}` : ""
				}: ${extremesSummary(
					items.map((item) => ({ at: item.label, value: item.value })),
					formatValue,
				)}.`);

	return polarFigure({
		label: props.label,
		class: props.class,
		roleDescription: props.roleDescription,
		keyboardHint: props.keyboardHint,
		summary,
		config,
		tooltipOptions: props.tooltip,
		count: items.length,
		describe,
		graphic: (active) => html`<g>
			${several ? chartPatterns(patternId, items.length) : null}
			${
				props.grid === true
					? html`<g data-slot="chart-grid" fill="none" stroke="var(--border)" stroke-width="1">${items.map(
							(_, index) => {
								const ring = ringOf(index);
								const middle = (ring.inner + ring.outer) / 2;
								return html`<path d="${sectorPath(CENTRE, CENTRE, middle, middle + 0.01, start, start + Math.min(sweep, 359.99))}" />`;
							},
						)}</g>`
					: null
			}
			${
				props.background === false
					? null
					: html`<g data-slot="chart-tracks" fill="var(--muted)">${(
							stackedMode ? [0] : items.map((_, index) => index)
						).map((index) => {
							const ring = ringOf(index);
							return html`<path d="${sectorPath(CENTRE, CENTRE, ring.inner, ring.outer, start, start + sweep)}" />`;
						})}</g>`
			}
			<g data-slot="chart-rings">${items.map((item, index) => {
				const ring = ringOf(index);
				const arc = arcOf(index);
				if (arc.to <= arc.from) return null;
				return html`<path
					data-chart-index="${index}"
					d="${sectorPath(CENTRE, CENTRE, ring.inner, ring.outer, arc.from, arc.to)}"
					fill="${item.color}"
					stroke="var(--background)"
					stroke-width="${stackedMode ? 1.5 : 0}"
				/>`;
			})}</g>
			${
				several
					? html`<g data-slot="chart-patterns" pointer-events="none">${items.map(
							(_, index) => {
								const ring = ringOf(index);
								const arc = arcOf(index);
								const fill = chartPatternFill(patternId, index);
								return arc.to <= arc.from || fill === null
									? null
									: html`<path d="${sectorPath(CENTRE, CENTRE, ring.inner, ring.outer, arc.from, arc.to)}" fill="${fill}" />`;
							},
						)}</g>`
					: null
			}
			${
				props.labels
					? html`<g data-slot="chart-labels" pointer-events="none">${items.map(
							(item, index) => {
								if (stackedMode) return null;
								const ring = ringOf(index);
								return html`<g><text
									x="${CENTRE - 4}"
									y="${CENTRE - (ring.inner + ring.outer) / 2}"
									text-anchor="end"
									dominant-baseline="middle"
									font-size="${Math.min(FONT_SIZE, Math.max(6, band * 0.7))}"
									fill="var(--foreground)"
								>${props.labels === "name" ? item.label : valueText(item.value)}</text></g>`;
							},
						)}</g>`
					: null
			}
			${centreText(props.centerValue, props.centerLabel)}
			${() => {
				const index = active();
				if (index === undefined || items[index] === undefined) return null;
				const ring = ringOf(index);
				const arc = arcOf(index);
				return html`<g data-slot="chart-marker" pointer-events="none"><path
					d="${sectorPath(CENTRE, CENTRE, ring.inner - 1, ring.outer + 1, arc.from, Math.max(arc.to, arc.from + 0.5))}"
					fill="none"
					stroke="var(--foreground)"
					stroke-width="2"
					stroke-linejoin="round"
				/></g>`;
			}}
		</g>`,
		tooltip: (index) => {
			const item = items[index];
			if (item === undefined) return null;
			const ring = ringOf(index);
			const arc = arcOf(index);
			const at = polarPoint(
				CENTRE,
				CENTRE,
				(ring.inner + ring.outer) / 2,
				(arc.from + arc.to) / 2,
			);
			return {
				x: at.x / SIZE,
				y: at.y / SIZE,
				body: {
					active: true,
					config,
					hideLabel: true,
					formatValue,
					payload: [
						{
							name: item.name,
							label: item.label,
							dataKey: item.name,
							value: item.value,
							color: item.color,
							shape: index,
							mark,
							payload: item.datum,
						},
					],
				},
			};
		},
		table: chartDataTable({
			caption: props.label,
			headers: [
				stackedMode ? "series" : (props.nameKey ?? "name"),
				props.dataKey ?? "value",
			],
			rows: items.map((item) => [item.label, valueText(item.value)]),
		}),
		legend:
			(props.legend ?? items.length > 1)
				? ChartLegend({
						config,
						payload: items.map(
							(item, index): ChartLegendItem => ({
								value: item.label,
								dataKey: item.name,
								color: item.color,
								shape: index,
								mark,
							}),
						),
					})
				: null,
	});
});

// -------------------------------------------------------------- polar scatter

export interface PolarScatterChartProps {
	/** One datum per point. */
	data: readonly ChartDatum[];
	/** The groups of points: each has its shape and its colour. */
	series: readonly ChartSeries[];
	/** The datum property holding the angle: degrees clockwise from the top. */
	angleKey: string;
	/** The datum property holding the distance, `0` (centre) to `1` (edge). */
	radiusKey: string;
	/** The datum property naming the point. */
	labelKey: string;
	/**
	 * The datum property holding the key of the point's series. Default
	 * `"series"`; with a single series it may be left out of the data.
	 */
	seriesKey?: string;
	/** The chart's accessible name, and the hidden table's caption. */
	label: string;
	config?: ChartConfig;
	/** Where the rings are, `0` to `1`. Default `[0.25, 0.5, 0.75, 1]`. */
	rings?: readonly number[];
	/** What is written on each ring, in the order of `rings`. */
	ringLabels?: readonly string[];
	/** `"none"` draws no ring, nor its label. Default `"circle"`. */
	grid?: "circle" | "none";
	/** A wedge turning round the disc, stopped by `prefers-reduced-motion`. */
	sweep?: boolean;
	legend?: boolean;
	/** Writes a distance, in the tooltip and the table. Default a percentage. */
	formatValue?: (value: number) => string;
	locale?: string;
	roleDescription?: string;
	keyboardHint?: string;
	/** Replaces the generated sentence describing the points. */
	summary?: string;
	/** The tooltip's body, as shadcn's `<ChartTooltip content>`. */
	tooltip?: ChartTooltipOptions;
	class?: Reactive<string>;
}

export const PolarScatterChart = component<PolarScatterChartProps>((props) => {
	const series = props.series;
	const config = props.config;
	const percentFormat = new Intl.NumberFormat(props.locale, {
		style: "percent",
		maximumFractionDigits: 0,
	});
	const angleFormat = new Intl.NumberFormat(props.locale, {
		style: "unit",
		unit: "degree",
		unitDisplay: "narrow",
		maximumFractionDigits: 0,
	});
	const formatValue =
		props.formatValue ?? ((value: number) => percentFormat.format(value));
	const labelOf = (index: number): string => {
		const entry = series[index];
		return entry === undefined
			? ""
			: (config?.[entry.key]?.label ?? entry.label);
	};
	const colorOf = (index: number): string => {
		const entry = series[index];
		return entry?.color ?? chartColor(config, entry?.key ?? "", index);
	};
	const outer = 88;
	const clamp = (value: number): number => Math.min(Math.max(value, 0), 1);

	// In reading order, round the disc then outwards. A point without an angle,
	// a distance or a known series has no place, and is left out.
	const points = props.data
		.flatMap((datum) => {
			const angle = numberAt(datum, props.angleKey);
			const distance = numberAt(datum, props.radiusKey);
			const key = datum[props.seriesKey ?? "series"];
			const group =
				key === undefined && series.length === 1
					? 0
					: series.findIndex((entry) => entry.key === key);
			if (angle === null || distance === null || group < 0) return [];
			const turn = ((angle % 360) + 360) % 360;
			const radius = clamp(distance);
			return [
				{
					datum,
					name: String(datum[props.labelKey] ?? ""),
					angle: turn,
					radius,
					group,
					...polarPoint(CENTRE, CENTRE, radius * outer, turn),
				},
			];
		})
		.sort((a, b) => a.angle - b.angle || a.radius - b.radius);

	function describe(index: number): string {
		const point = points[index];
		if (point === undefined) return "";
		return `${point.name} — ${labelOf(point.group)}: ${formatValue(point.radius)}, ${angleFormat.format(point.angle)}`;
	}

	const summary =
		props.summary ??
		(points.length === 0
			? "Polar scatter chart with no data."
			: `Polar scatter chart, ${points.length} ${points.length === 1 ? "point" : "points"}. ${series
					.flatMap((_, group) => {
						const own = points.filter((point) => point.group === group);
						const nearest = own.reduce<(typeof own)[number] | undefined>(
							(best, point) =>
								best === undefined || point.radius < best.radius ? point : best,
							undefined,
						);
						return nearest === undefined
							? []
							: [
									`${labelOf(group)}: ${own.length}, nearest the centre ${nearest.name} (${formatValue(nearest.radius)}).`,
								];
					})
					.join(" ")}`);

	const rings =
		props.grid === "none"
			? []
			: (props.rings ?? [0.25, 0.5, 0.75, 1]).map((ring, index) => ({
					radius: clamp(ring) * outer,
					text: props.ringLabels?.[index],
				}));

	return polarFigure({
		label: props.label,
		class: props.class,
		roleDescription: props.roleDescription,
		keyboardHint: props.keyboardHint,
		summary,
		config,
		tooltipOptions: props.tooltip,
		count: points.length,
		describe,
		graphic: (active) => html`<g>
			${
				rings.length === 0
					? null
					: html`<g data-slot="chart-grid" fill="none" stroke="var(--border)" stroke-width="1">${rings.map(
							(ring) =>
								html`<circle cx="${CENTRE}" cy="${CENTRE}" r="${ring.radius}" />`,
						)}</g>`
			}
			${
				// The group is moved to the centre so that the turn, around the
				// origin of what is inside it, is around the middle of the disc.
				props.sweep === true
					? html`<g data-slot="chart-sweep" transform="translate(${CENTRE} ${CENTRE})" pointer-events="none"><g class="animate-spin [animation-duration:4s] motion-reduce:hidden motion-reduce:animate-none">
					<path d="${sectorPath(0, 0, 0, outer, -60, 0)}" fill="var(--chart-1)" fill-opacity="0.15" />
					<line x1="0" y1="0" x2="0" y2="${-outer}" stroke="var(--chart-1)" stroke-width="1.5" />
				</g></g>`
					: null
			}
			<g data-slot="chart-ring-labels" pointer-events="none">${rings.map(
				(ring) =>
					ring.text === undefined
						? null
						: html`<g><text
					x="${CENTRE}"
					y="${CENTRE - ring.radius}"
					text-anchor="middle"
					dominant-baseline="middle"
					font-size="${FONT_SIZE - 2}"
					fill="var(--muted-foreground)"
					stroke="var(--background)"
					stroke-width="3"
					paint-order="stroke"
				>${ring.text}</text></g>`,
			)}</g>
			<g data-slot="chart-points">${points.map(
				(point, index) =>
					html`<g data-chart-index="${index}" data-series="${series[point.group]?.key}" transform="translate(${point.x} ${point.y})">
					<circle r="8" fill="transparent" />
					<path d="${chartShape(point.group)}" transform="translate(-4 -4)" fill="${colorOf(point.group)}" />
				</g>`,
			)}</g>
			${() => {
				const index = active();
				const point = index === undefined ? undefined : points[index];
				if (point === undefined) return null;
				return html`<g data-slot="chart-marker" pointer-events="none"><circle
					cx="${point.x}"
					cy="${point.y}"
					r="7"
					fill="none"
					stroke="var(--foreground)"
					stroke-width="2"
				/></g>`;
			}}
		</g>`,
		tooltip: (index) => {
			const point = points[index];
			const entry = point === undefined ? undefined : series[point.group];
			if (point === undefined || entry === undefined) return null;
			return {
				x: point.x / SIZE,
				y: point.y / SIZE,
				body: {
					active: true,
					label: point.name,
					config,
					formatValue,
					payload: [
						{
							name: entry.key,
							label: labelOf(point.group),
							dataKey: entry.key,
							value: point.radius,
							color: colorOf(point.group),
							shape: point.group,
							payload: point.datum,
						},
					],
				},
			};
		},
		table: chartDataTable({
			caption: props.label,
			headers: [
				props.labelKey,
				props.seriesKey ?? "series",
				props.angleKey,
				props.radiusKey,
			],
			rows: points.map((point) => [
				point.name,
				labelOf(point.group),
				angleFormat.format(point.angle),
				formatValue(point.radius),
			]),
		}),
		legend:
			props.legend === false
				? null
				: ChartLegend({
						config,
						payload: series.map((entry, index) => ({
							value: labelOf(index),
							dataKey: entry.key,
							color: colorOf(index),
							shape: index,
						})),
					}),
	});
});

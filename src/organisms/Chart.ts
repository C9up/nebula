/**
 * Chart — line, area and bar charts drawn as inline SVG.
 *
 * shadcn's Chart is a theming wrapper around Recharts. nebula cannot follow it
 * there, Recharts being React, so the charts are drawn here, with no
 * dependency, and the wrapper's parts (`ChartContainer`, `ChartTooltip`,
 * `ChartTooltipContent`, `ChartLegend`, `ChartLegendContent`) live in
 * `ChartParts.ts` under shadcn's names; this chart's tooltip and legend are
 * built from them. Pie, radar and radial charts are in `ChartPolar.ts`.
 *
 * This one covers a categorical, numeric or time axis against a numeric axis:
 * lines (linear, monotone or step), areas, bars, stacked (or stacked to 100%)
 * areas and bars, and horizontal bars (`layout: "vertical"`, Recharts' name).
 * Dual axes, brushes, candlesticks, heatmaps and funnels are a charting
 * library's job.
 *
 * The colours come from `--chart-1` ... `--chart-5`, or from `config`, so a
 * chart re-themes with the rest of the design system.
 *
 * **Geometry.** Text is never stretched. The drawing is two SVGs in pixel
 * space — the value axis in a fixed gutter, the plot at full width — with
 * every horizontal position written as a percentage of the plot's width and
 * every vertical one in pixels. Only the curves and bars live in a nested SVG
 * stretched to the plot (`preserveAspectRatio="none"`), with strokes that do
 * not scale. Everything is an attribute: no `style` attribute, which a strict
 * Content-Security-Policy blocks, and the server's markup is the chart.
 *
 * **Missing values.** A value that is absent, `null` or not a finite number is
 * a gap: the line breaks, the area stops, no bar is drawn, and the table says
 * so. Drawing it as `0` would invent a number. (A stacked area stacks a gap
 * as zero, to stay one shape.)
 *
 * **Reading it.** An SVG chart is invisible to a screen reader whatever ARIA is
 * put on it, so the same data is emitted as a real `<table>`, visually hidden.
 * The plot also takes focus: the arrow keys walk the categories (or the
 * points of a numeric axis), and what the pointer or the keyboard points at is
 * shown in a tooltip and announced in a live region. A series is never told
 * apart by colour alone: with several, each line has its dash and each bar its
 * pattern, the legend and the tooltip draw them the same way, and the name is
 * written in the legend, the tooltip, the table and the live region. A summary
 * of the values describes the plot.
 *
 * The pointer is read from `pointermove` and `pointerdown`, not through
 * aurora's `@pan`: a chart follows a hover and a tap with no distance to pass,
 * and `@pan` would set `touch-action: none`, which stops the page scrolling
 * under a finger laid on the chart.
 */

import { component, html, signal, type TemplateResult } from "@c9up/aurora";
import {
	axisForRange,
	type ChartBound,
	type ChartCategory,
	type ChartCurve,
	type ChartDatum,
	type ChartLayer,
	type ChartSeries,
	categoryAt,
	chartLayers,
	clean,
	curvePath,
	extremesSummary,
	layerExtent,
	niceTicks,
	numberAt,
	timeTicks,
	type ValueAxisOptions,
	valueAxis,
	valueRange,
	visibleCategories,
} from "../lib/chart-math.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { ChartHorizontalBars } from "./ChartHorizontal.js";
import {
	type ChartConfig,
	ChartContainer,
	ChartLegend,
	type ChartMark,
	ChartTooltip,
	ChartTooltipContent,
	type ChartTooltipOptions,
	chartColor,
	chartDash,
	chartPatternFill,
	chartPatterns,
	chartPoint,
} from "./ChartParts.js";

export {
	type ChartBound,
	type ChartCategory,
	type ChartCurve,
	type ChartDatum,
	type ChartSeries,
	niceTicks,
	timeTicks,
	type ValueAxisOptions,
	valueAxis,
	valueRange,
	visibleCategories,
};

export interface ChartProps {
	data: readonly ChartDatum[];
	series: readonly ChartSeries[];
	/** Key in each datum holding the category label. */
	categoryKey: string;
	type?: "line" | "area" | "bar";
	/** The chart's height in pixels, category labels included. Default `240`. */
	height?: number;
	/** Announced as the chart's name, and used as the data table's caption. */
	label: string;
	/** Draw a horizontal gridline at each value tick. Default `true`. */
	grid?: boolean;
	/**
	 * Write the value ticks in a gutter left of the plot. Default `true`.
	 * `false` is a Recharts chart without a `<YAxis>`, as shadcn's bar chart
	 * demo: the gridlines stay, the plot takes the whole width.
	 */
	valueAxis?: boolean;
	/** The series names under the plot. Default `true`. */
	legend?: boolean;
	/**
	 * The value axis' range, `[min, max]`. Each end is a number, or `"auto"` to
	 * fit the data and round outwards to a tick. Default `["auto", "auto"]`.
	 */
	domain?: readonly [ChartBound, ChartBound];
	/**
	 * Stretch an `"auto"` end to include zero. Default `true`. Always on for
	 * bars: a bar is measured from zero, and one that starts elsewhere
	 * exaggerates every difference.
	 */
	zero?: boolean;
	/** Draw the smallest value at the top — a ranking, where 1 is best. */
	reversed?: boolean;
	/** About how many ticks the value axis gets. Default `5`. */
	tickCount?: number;
	/** Formats a value on the axis, in the tooltip and in the table. */
	formatValue?: (value: number) => string;
	/** Formats a category on the axis, in the tooltip and in the table. */
	formatCategory?: (category: ChartCategory) => string;
	/** BCP 47 locale for the default formatters. Default: the runtime's own. */
	locale?: string;
	/** What a screen reader calls the plot. Default `"chart"`. */
	roleDescription?: string;
	/**
	 * How a screen reader is told to read the plot. Default `"Arrow keys read
	 * each category."`.
	 */
	keyboardHint?: string;
	/**
	 * What a screen reader is told the chart shows, after its name. Default: a
	 * sentence in English with each series' lowest and highest value.
	 */
	summary?: string;
	/** The tooltip's cursor and body, as shadcn's `<ChartTooltip>` takes them. */
	tooltip?: ChartTooltipOptions;
	/**
	 * shadcn's `ChartConfig`: a label, icon and colour (or a light and dark
	 * colour) per series key. A series' own `color` still wins.
	 */
	config?: ChartConfig;
	/** Piles the series of an `area` or `bar` chart on one another. */
	stacked?: boolean;
	/** `"expand"` scales each stack to 100% (shadcn's `stackOffset`). */
	stackOffset?: "none" | "expand";
	/** How a line or area goes from point to point. Default `"linear"`. */
	curve?: ChartCurve;
	/**
	 * What the horizontal axis is. `"category"` (default) spaces the data evenly;
	 * `"number"` and `"time"` place each point by its value (a number, or a
	 * `Date` or a millisecond count for `"time"`), sorted by it. Not for bars.
	 */
	xAxis?: "category" | "number" | "time";
	/** Draws a dot on every value of a line or area. */
	dots?: boolean;
	/**
	 * Recharts' name: `"horizontal"` (default) has the categories along the
	 * horizontal axis; `"vertical"` has them down the side, so bars lie flat.
	 * Only for `bar`: ignored by the other types.
	 */
	layout?: "horizontal" | "vertical";
	class?: Reactive<string>;
}

/** Where the plot's drawing starts and stops, in pixels from its top. */
const PADDING = { top: 8, bottom: 24 };
/** Font size of every axis label, in pixels. */
const FONT_SIZE = 11;
/**
 * Average advance of one character at {@link FONT_SIZE}. An estimate — the
 * server cannot measure text — erring wide, so labels never touch.
 */
const CHARACTER_WIDTH = FONT_SIZE * 0.62;
/**
 * The plot's width before it is measured: on the server, and until the first
 * resize report. Labels are thinned for this width, then for the real one.
 */
const NOMINAL_PLOT_WIDTH = 600;

/** Share of the plot's width kept empty at each end of a numeric or time axis. */
const X_PADDING = 0.03;
/** Width of the stretched drawing on a numeric or time axis, in its own units. */
const X_UNITS = 1000;

export const Chart = component<ChartProps>((props) => {
	if (props.layout === "vertical" && props.type === "bar") {
		return ChartHorizontalBars(props);
	}

	const titleId = uid("chart-title");
	const hintId = uid("chart-hint");
	const summaryId = uid("chart-summary");
	const patternId = uid("chart-pattern");
	const height = props.height ?? 240;
	const type = props.type ?? "line";
	const series = props.series;
	const config = props.config;
	const stacked = props.stacked === true && type !== "line";
	const expand = stacked && props.stackOffset === "expand";
	const curve = props.curve ?? "linear";
	const xMode = type === "bar" ? "category" : (props.xAxis ?? "category");
	const numericX = xMode !== "category";

	const several = series.length > 1;
	const mark: ChartMark = !several
		? "shape"
		: type === "bar"
			? "pattern"
			: props.dots === true
				? "line-shape"
				: "line";

	const colorOf = (index: number): string => {
		const entry = series[index];
		return entry?.color ?? chartColor(config, entry?.key ?? "", index);
	};
	const labelOf = (entry: ChartSeries): string =>
		config?.[entry.key]?.label ?? entry.label;

	/** The x of a datum on a numeric or time axis, or `NaN`. */
	const xOf = (datum: ChartDatum): number => {
		const value = datum[props.categoryKey];
		if (value instanceof Date) return value.getTime();
		return typeof value === "number" ? value : Number.NaN;
	};
	// A numeric or time axis places points by their value: in x order, and
	// those without a usable x left out (the table says nothing of them either).
	const data: readonly ChartDatum[] = numericX
		? props.data
				.filter((datum) => Number.isFinite(xOf(datum)))
				.sort((a, b) => xOf(a) - xOf(b))
		: props.data;
	const count = data.length;
	const xs = data.map(xOf);
	const xMin = numericX ? (xs[0] ?? 0) : 0;
	const xMax = numericX ? (xs[count - 1] ?? 1) : 1;

	const numberFormat = new Intl.NumberFormat(props.locale);
	const percentFormat = new Intl.NumberFormat(props.locale, {
		style: "percent",
		maximumFractionDigits: 0,
	});
	const dateFormat = new Intl.DateTimeFormat(props.locale, {
		dateStyle: "medium",
	});
	const formatValue =
		props.formatValue ?? ((value: number) => numberFormat.format(value));
	/** What an axis tick reads: a share, for a chart stacked to 100%. */
	const formatTick = (value: number): string =>
		expand && props.formatValue === undefined
			? percentFormat.format(value)
			: formatValue(value);
	const formatCategory =
		props.formatCategory ??
		((category: ChartCategory) =>
			category instanceof Date
				? dateFormat.format(category)
				: xMode === "number" && typeof category === "number"
					? numberFormat.format(category)
					: String(category));
	const categoryOf = (datum: ChartDatum): ChartCategory => {
		const value = categoryAt(datum, props.categoryKey);
		return xMode === "time" && typeof value === "number"
			? new Date(value)
			: value;
	};

	// The layers, and the axis they are measured on.
	let axis: { min: number; max: number; ticks: number[] };
	let layers: (ChartLayer | null)[][];
	if (stacked) {
		layers = chartLayers(data, series, {
			stacked: true,
			expand,
			keepGaps: type !== "area",
		});
		const extent = layerExtent(layers) ?? { min: 0, max: 1 };
		axis = axisForRange(Math.min(extent.min, 0), Math.max(extent.max, 0), {
			domain: expand ? [0, 1] : props.domain,
			zero: true,
			tickCount: props.tickCount,
		});
	} else {
		axis = valueAxis(data, series, {
			domain: props.domain,
			zero: type === "bar" || props.zero !== false,
			tickCount: props.tickCount,
		});
		layers = [];
	}
	const reversed = props.reversed === true;

	const top = PADDING.top;
	const bottom = height - PADDING.bottom;
	const plotHeight = Math.max(bottom - top, 1);

	/** Pixels from the top for `value`. */
	const y = (value: number): number => {
		const share = (value - axis.min) / (axis.max - axis.min);
		return top + (reversed ? share : 1 - share) * plotHeight;
	};
	/** Centre of category `index`, as a share of the plot's width. */
	const centre = (index: number): number => {
		if (count === 0) return 0;
		if (!numericX) return (index + 0.5) / count;
		if (xMax === xMin) return 0.5;
		return (
			X_PADDING +
			(1 - 2 * X_PADDING) * (((xs[index] ?? xMin) - xMin) / (xMax - xMin))
		);
	};
	const percent = (share: number): string => `${clean(share * 100)}%`;
	/** Where `index` is in the stretched drawing's own units. */
	const unitsWide = numericX ? X_UNITS : Math.max(count, 1);
	const ux = (index: number): number => centre(index) * unitsWide;

	/** The line bars and areas grow from: zero when the axis shows it. */
	const baselineValue = Math.min(Math.max(0, axis.min), axis.max);
	if (!stacked) {
		layers = chartLayers(data, series, { base: baselineValue });
	}

	const tickLabels = axis.ticks.map((tick) => formatTick(tick));
	const gutter = Math.ceil(
		Math.max(...tickLabels.map((text) => text.length), 1) * CHARACTER_WIDTH +
			10,
	);
	const categoryLabels = data.map((datum) => formatCategory(categoryOf(datum)));

	/** The labels under the plot: each category, or the ticks of a numeric axis. */
	const labelItems: { share: number; text: string }[] = (() => {
		if (!numericX) {
			return categoryLabels.map((text, index) => ({
				share: centre(index),
				text,
			}));
		}
		if (count === 0) return [];
		const ticks =
			xMode === "time"
				? timeTicks(xMin, xMax, 8)
				: niceTicks(xMin, xMax, 8).ticks.filter(
						(tick) => tick >= xMin && tick <= xMax,
					);
		return ticks.map((tick) => ({
			share:
				xMax === xMin
					? 0.5
					: X_PADDING + (1 - 2 * X_PADDING) * ((tick - xMin) / (xMax - xMin)),
			text: formatCategory(xMode === "time" ? new Date(tick) : tick),
		}));
	})();
	const widestLabel =
		Math.max(...labelItems.map((item) => item.text.length), 0) *
		CHARACTER_WIDTH;

	const plotWidth = signal(NOMINAL_PLOT_WIDTH);
	/** The category the pointer or the keyboard points at. */
	const active = signal<number | undefined>(undefined);

	const valueText = (value: number | null): string =>
		value === null ? "—" : formatValue(value);

	/** What the live region says for `index`. */
	function describe(index: number): string {
		const datum = data[index];
		if (datum === undefined) return "";
		const values = series.map(
			(entry) => `${labelOf(entry)}: ${valueText(numberAt(datum, entry.key))}`,
		);
		return `${categoryLabels[index] ?? ""} — ${values.join(", ")}`;
	}

	const summary = (): string => {
		if (props.summary !== undefined) return props.summary;
		const kind = `${type.charAt(0).toUpperCase()}${type.slice(1)} chart${stacked ? ", stacked" : ""}`;
		if (count === 0) return `${kind} with no data.`;
		const span =
			count === 1
				? `1 point: ${categoryLabels[0]}`
				: `${count} points from ${categoryLabels[0]} to ${categoryLabels[count - 1]}`;
		const parts = series.map(
			(entry) =>
				`${labelOf(entry)}: ${extremesSummary(
					data.map((datum, index) => ({
						at: categoryLabels[index] ?? "",
						value: numberAt(datum, entry.key),
					})),
					formatValue,
				)}.`,
		);
		return `${kind}, ${span}. ${parts.join(" ")}`;
	};

	/** Follows the plot's width for as long as the element is there. */
	function measure(plot: Element): (() => void) | undefined {
		// jsdom and old browsers have no ResizeObserver: the nominal width stays.
		if (typeof ResizeObserver !== "function") return undefined;
		const observer = new ResizeObserver((entries) => {
			const width = entries[0]?.contentRect.width;
			if (width !== undefined && width > 0) plotWidth(width);
		});
		observer.observe(plot);
		return () => observer.disconnect();
	}

	function pointAt(event: PointerEvent): void {
		const plot = event.currentTarget;
		if (!(plot instanceof Element) || count === 0) return;
		const box = plot.getBoundingClientRect();
		if (box.width <= 0) return;
		const share = (event.clientX - box.left) / box.width;
		if (!numericX) {
			active(Math.min(count - 1, Math.max(0, Math.floor(share * count))));
			return;
		}
		let nearest = 0;
		for (let index = 1; index < count; index += 1) {
			if (Math.abs(centre(index) - share) < Math.abs(centre(nearest) - share)) {
				nearest = index;
			}
		}
		active(nearest);
	}

	// Four arrows, Home, End and Escape, which is only taken while a point is
	// read: one dispatcher by hand rather than a binding per key.
	function onKeyDown(event: KeyboardEvent): void {
		if (count === 0) return;
		const current = active();
		let next: number | undefined;
		switch (event.key) {
			case "ArrowRight":
			case "ArrowDown":
				next = current === undefined ? 0 : Math.min(count - 1, current + 1);
				break;
			case "ArrowLeft":
			case "ArrowUp":
				next = current === undefined ? count - 1 : Math.max(0, current - 1);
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

	return html`<figure
		data-slot="chart"
		class="${() => cn("w-full [color-scheme:light] dark:[color-scheme:dark]", read(props.class))}"
	>
		${ChartContainer({
			config: config ?? {},
			class: "aspect-auto w-full flex-col justify-start",
			children: html`<div class="flex w-full">
			${props.valueAxis === false ? null : renderValueAxis()}
			<div
				ref=${measure}
				data-slot="chart-plot"
				role="group"
				aria-roledescription="${props.roleDescription ?? "chart"}"
				aria-labelledby="${titleId}"
				aria-describedby="${summaryId} ${hintId}"
				tabindex="0"
				class="focus-visible:ring-ring/50 relative min-w-0 flex-1 rounded-sm outline-none focus-visible:ring-3"
				@pointermove="${pointAt}"
				@pointerdown="${pointAt}"
				@pointerleave="${() => active(undefined)}"
				@keydown="${onKeyDown}"
				@blur="${() => active(undefined)}"
			>
				<svg
					aria-hidden="true"
					focusable="false"
					width="100%"
					height="${height}"
					class="block overflow-visible"
				>
					${props.grid === false ? null : axis.ticks.map(renderGridline)}
					${() => (type === "bar" ? renderBand(active()) : null)}
					<svg
						x="0"
						y="${top - 4}"
						width="100%"
						height="${plotHeight + 8}"
						viewBox="${`0 ${top - 4} ${unitsWide} ${plotHeight + 8}`}"
						preserveAspectRatio="none"
					>${series.map((entry, index) =>
						type === "bar"
							? renderBars(entry, index)
							: renderCurve(entry, index),
					)}</svg>
					${type === "bar" && several ? renderPatterns() : null}
					${type === "bar" ? null : series.map(renderPoints)}
					${() =>
						visibleCategories(labelItems.length, widestLabel, plotWidth()).map(
							(index) => html`<g><text
								x="${percent(labelItems[index]?.share ?? 0)}"
								y="${height - 6}"
								text-anchor="middle"
								font-size="${FONT_SIZE}"
								fill="var(--muted-foreground)"
							>${labelItems[index]?.text}</text></g>`,
						)}
					${() => renderMarker(active())}
				</svg>
				${() => renderTooltip(active())}
			</div>
		</div>${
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
					})
		}`,
		})}
		<span id="${titleId}" class="sr-only">${props.label}</span>
		<span id="${summaryId}" class="sr-only">${summary()}</span>
		<span id="${hintId}" class="sr-only">${
			count === 0
				? ""
				: (props.keyboardHint ?? "Arrow keys read each category.")
		}</span>
		<div role="status" aria-live="polite" class="sr-only">${() => {
			const index = active();
			return index === undefined ? "" : describe(index);
		}}</div>
		<figcaption class="sr-only">${renderDataTable()}</figcaption>
	</figure>`;

	function renderValueAxis(): TemplateResult {
		return html`<svg
			data-slot="chart-value-axis"
			aria-hidden="true"
			focusable="false"
			width="${gutter}"
			height="${height}"
			class="shrink-0 overflow-visible"
		>${axis.ticks.map(
			(tick, index) => html`<g><text
				x="${gutter - 6}"
				y="${y(tick)}"
				text-anchor="end"
				dominant-baseline="middle"
				font-size="${FONT_SIZE}"
				fill="var(--muted-foreground)"
			>${tickLabels[index]}</text></g>`,
		)}</svg>`;
	}

	function renderGridline(tick: number): TemplateResult {
		return html`<g><line
			x1="0"
			x2="100%"
			y1="${y(tick)}"
			y2="${y(tick)}"
			stroke="var(--border)"
			stroke-opacity="0.5"
			stroke-width="1"
		/></g>`;
	}

	/**
	 * The runs of consecutive layers, each one an unbroken stretch of line. A
	 * gap ends a run; nothing is drawn across it.
	 */
	function runsOf(
		seriesIndex: number,
	): { index: number; lo: number; hi: number }[][] {
		const runs: { index: number; lo: number; hi: number }[][] = [];
		let run: { index: number; lo: number; hi: number }[] = [];
		const row = layers[seriesIndex] ?? [];
		row.forEach((layer, index) => {
			if (layer === null || layer === undefined) {
				if (run.length > 0) runs.push(run);
				run = [];
				return;
			}
			run.push({ index, lo: layer.lo, hi: layer.hi });
		});
		if (run.length > 0) runs.push(run);
		return runs;
	}

	function renderCurve(entry: ChartSeries, index: number): TemplateResult {
		const color = colorOf(index);
		const dash = several ? chartDash(index) || null : null;
		// A round cap would close the gaps of a dash.
		const cap = dash === null ? "round" : "butt";
		const runs = runsOf(index);
		const line = runs
			.map((run) =>
				curvePath(
					run.map((point) => ({ x: ux(point.index), y: y(point.hi) })),
					curve,
				),
			)
			.join(" ");
		const area = runs
			.filter((run) => run.length > 1)
			.map((run) => {
				const upper = curvePath(
					run.map((point) => ({ x: ux(point.index), y: y(point.hi) })),
					curve,
				);
				const lower = curvePath(
					[...run]
						.reverse()
						.map((point) => ({ x: ux(point.index), y: y(point.lo) })),
					curve,
					false,
				);
				return `${upper} ${lower} Z`;
			})
			.join(" ");
		return html`<g data-series="${entry.key}">
			${
				type === "area" && area !== ""
					? html`<path d="${area}" fill="${color}" fill-opacity="${stacked ? 0.4 : 0.15}" />`
					: null
			}
			${
				type === "area" && stacked
					? null
					: html`<path
				d="${line}"
				fill="none"
				stroke="${color}"
				stroke-width="2"
				stroke-linecap="${cap}"
				stroke-linejoin="round"
				stroke-dasharray="${dash}"
				vector-effect="non-scaling-stroke"
			/>`
			}
			${
				type === "area" && stacked
					? html`<path
				d="${line}"
				fill="none"
				stroke="${color}"
				stroke-width="1.5"
				stroke-linecap="${cap}"
				stroke-linejoin="round"
				stroke-dasharray="${dash}"
				vector-effect="non-scaling-stroke"
			/>`
					: null
			}
		</g>`;
	}

	/**
	 * With `dots`, a dot on every value; otherwise only on a value with a gap
	 * on both sides, which has no segment to be part of and, drawn as a line,
	 * would be invisible.
	 */
	function renderPoints(entry: ChartSeries, index: number): TemplateResult {
		const points =
			props.dots === true
				? runsOf(index).flat()
				: runsOf(index)
						.filter((run) => run.length === 1)
						.flat();
		return html`<g data-lone="${entry.key}">${points.map((point) =>
			chartPoint({
				x: percent(centre(point.index)),
				y: y(point.hi),
				series: index,
				several,
				radius: props.dots === true ? 3 : 2.5,
				fill: colorOf(index),
			}),
		)}</g>`;
	}

	function renderBars(entry: ChartSeries, seriesIndex: number): TemplateResult {
		// Share each slot between the series so grouped bars sit side by side,
		// with a quarter of the slot left as the gap between groups. Stacked
		// bars share the slot's whole bar instead.
		const barWidth = stacked ? 0.75 : 0.75 / Math.max(series.length, 1);
		const offset = stacked ? 0 : barWidth * seriesIndex;
		return html`<g data-series="${entry.key}" fill="${colorOf(seriesIndex)}">
			${data.map((_, index) => {
				const layer = layers[seriesIndex]?.[index];
				if (layer === null || layer === undefined) return null;
				const from = y(layer.lo);
				const to = y(layer.hi);
				return html`<rect
					x="${clean(index + 0.125 + offset)}"
					y="${clean(Math.min(from, to))}"
					width="${clean(barWidth)}"
					height="${clean(Math.abs(from - to))}"
				/>`;
			})}
		</g>`;
	}

	/**
	 * The patterns over the bars. The bars are in the stretched drawing, which
	 * would stretch a pattern with them: these rectangles are placed by
	 * percentage, in pixels.
	 */
	function renderPatterns(): TemplateResult {
		const barWidth = stacked ? 0.75 : 0.75 / series.length;
		return html`<g data-slot="chart-patterns">${chartPatterns(patternId, series.length)}${series.map(
			(_, seriesIndex) => {
				const fill = chartPatternFill(patternId, seriesIndex);
				if (fill === null) return null;
				const offset = stacked ? 0 : barWidth * seriesIndex;
				return html`<g fill="${fill}">${data.map((_, index) => {
					const layer = layers[seriesIndex]?.[index];
					if (layer === null || layer === undefined) return null;
					const from = y(layer.lo);
					const to = y(layer.hi);
					return html`<rect
						x="${percent((index + 0.125 + offset) / count)}"
						y="${clean(Math.min(from, to))}"
						width="${percent(barWidth / count)}"
						height="${clean(Math.abs(from - to))}"
					/>`;
				})}</g>`;
			},
		)}</g>`;
	}

	/**
	 * A bar chart's pointer: the whole category's slot, filled in muted under
	 * the bars, as Recharts' rectangle tooltip cursor that shadcn paints
	 * `fill-muted`.
	 */
	function renderBand(index: number | undefined): TemplateResult | null {
		if (props.tooltip?.cursor === false) return null;
		if (index === undefined || data[index] === undefined) return null;
		return html`<g data-slot="chart-marker"><rect
			x="${percent(index / count)}"
			y="${top}"
			width="${percent(1 / count)}"
			height="${plotHeight}"
			fill="var(--muted)"
		/></g>`;
	}

	/** The guide under the pointer, and a dot on each value it crosses. */
	function renderMarker(index: number | undefined): TemplateResult | null {
		const datum = index === undefined ? undefined : data[index];
		if (index === undefined || datum === undefined || type === "bar")
			return null;
		const x = percent(centre(index));
		return html`<g data-slot="chart-marker">
			${
				props.tooltip?.cursor === false
					? null
					: html`<line
				x1="${x}"
				x2="${x}"
				y1="${top}"
				y2="${bottom}"
				stroke="var(--border)"
				stroke-width="1"
			/>`
			}
			${series.map((entry, seriesIndex) => {
				const layer = layers[seriesIndex]?.[index];
				if (layer === null || layer === undefined) return null;
				if (numberAt(datum, entry.key) === null) return null;
				return chartPoint({
					x,
					y: y(layer.hi),
					series: seriesIndex,
					several,
					radius: 4,
					fill: colorOf(seriesIndex),
					ring: true,
				});
			})}
		</g>`;
	}

	/** The values at the pointed category, in a shadcn tooltip. */
	function renderTooltip(index: number | undefined): TemplateResult | null {
		const datum = index === undefined ? undefined : data[index];
		if (index === undefined || datum === undefined) return null;
		return ChartTooltip({
			x: centre(index),
			// The chart draws its own cursor, under the data.
			cursor: false,
			content: (props.tooltip?.content ?? ChartTooltipContent)({
				active: true,
				label: categoryLabels[index],
				config,
				formatValue,
				payload: series.map((entry, seriesIndex) => ({
					name: entry.key,
					label: labelOf(entry),
					dataKey: entry.key,
					value: numberAt(datum, entry.key),
					color: colorOf(seriesIndex),
					shape: seriesIndex,
					mark,
					payload: datum,
				})),
			}),
		});
	}

	/** The same numbers as a real table, for anything that cannot see the SVG. */
	function renderDataTable(): TemplateResult {
		return html`<table>
			<caption>${props.label}</caption>
			<thead>
				<tr>
					<th scope="col">${props.categoryKey}</th>
					${series.map((entry) => html`<th scope="col">${labelOf(entry)}</th>`)}
				</tr>
			</thead>
			<tbody>
				${data.map(
					(datum, index) => html`<tr>
						<th scope="row">${categoryLabels[index]}</th>
						${series.map(
							(entry) =>
								html`<td>${valueText(numberAt(datum, entry.key))}</td>`,
						)}
					</tr>`,
				)}
			</tbody>
		</table>`;
	}
});

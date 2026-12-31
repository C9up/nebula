/**
 * Horizontal bars: `Chart` with `layout: "vertical"` (Recharts' name for bars
 * lying flat, as in shadcn's "Bar Chart - Horizontal").
 *
 * The categories run down the side, in a fixed gutter, and the value axis runs
 * along the bottom. Every horizontal position is a percentage of the plot's
 * width and every vertical one is in pixels, so text is never stretched and no
 * `style` attribute is written. Bars can be grouped (side by side within a
 * category) or stacked, and a stack can be scaled to 100%.
 *
 * Reading it works as in the vertical chart: the plot is one focusable group,
 * the arrow keys walk the categories and the live region reads each one, and a
 * hidden `<table>` holds the same numbers.
 *
 * The pointer is read from `pointermove` and `pointerdown`, not through
 * aurora's `@pan`: a chart follows a hover and a tap with no distance to pass,
 * and `@pan` would set `touch-action: none`, which stops the page scrolling
 * under a finger laid on the chart.
 */

import { component, html, signal, type TemplateResult } from "@c9up/aurora";
import {
	axisForRange,
	type ChartCategory,
	type ChartDatum,
	type ChartSeries,
	categoryAt,
	chartLayers,
	clean,
	extremesSummary,
	layerExtent,
	numberAt,
	valueAxis,
} from "../lib/chart-math.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import {
	type ChartConfig,
	ChartContainer,
	ChartLegend,
	type ChartMark,
	ChartTooltip,
	ChartTooltipContent,
	type ChartTooltipOptions,
	chartColor,
	chartPatternFill,
	chartPatterns,
} from "./ChartParts.js";

/** The part of `ChartProps` that horizontal bars read. */
export interface ChartHorizontalProps {
	data: readonly ChartDatum[];
	series: readonly ChartSeries[];
	categoryKey: string;
	height?: number;
	label: string;
	grid?: boolean;
	valueAxis?: boolean;
	legend?: boolean;
	domain?: readonly [number | "auto", number | "auto"];
	reversed?: boolean;
	tickCount?: number;
	formatValue?: (value: number) => string;
	formatCategory?: (category: ChartCategory) => string;
	locale?: string;
	roleDescription?: string;
	keyboardHint?: string;
	summary?: string;
	tooltip?: ChartTooltipOptions;
	config?: ChartConfig;
	stacked?: boolean;
	stackOffset?: "none" | "expand";
	class?: Reactive<string>;
}

const PADDING = { top: 8, bottom: 24 };
const FONT_SIZE = 11;
const CHARACTER_WIDTH = FONT_SIZE * 0.62;

export const ChartHorizontalBars = component<ChartHorizontalProps>((props) => {
	const titleId = uid("chart-title");
	const hintId = uid("chart-hint");
	const summaryId = uid("chart-summary");
	const patternId = uid("chart-pattern");
	const height = props.height ?? 240;
	const data = props.data;
	const series = props.series;
	const config = props.config;
	const count = data.length;
	const stacked = props.stacked === true;
	const expand = stacked && props.stackOffset === "expand";
	const reversed = props.reversed === true;
	const several = series.length > 1;
	const mark: ChartMark = several ? "pattern" : "shape";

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
	const formatTick = (value: number): string =>
		expand && props.formatValue === undefined
			? percentFormat.format(value)
			: formatValue(value);
	const formatCategory =
		props.formatCategory ??
		((category: ChartCategory) =>
			category instanceof Date
				? dateFormat.format(category)
				: String(category));

	const colorOf = (index: number): string => {
		const entry = series[index];
		return entry?.color ?? chartColor(config, entry?.key ?? "", index);
	};
	const labelOf = (entry: ChartSeries): string =>
		config?.[entry.key]?.label ?? entry.label;

	// Bars always start at zero.
	const layers = chartLayers(data, series, { stacked, expand });
	const extent = layerExtent(layers) ?? { min: 0, max: 1 };
	const axis = stacked
		? axisForRange(Math.min(extent.min, 0), Math.max(extent.max, 0), {
				domain: expand ? [0, 1] : props.domain,
				zero: true,
				tickCount: props.tickCount,
			})
		: valueAxis(data, series, {
				domain: props.domain,
				zero: true,
				tickCount: props.tickCount,
			});

	const top = PADDING.top;
	const bottom = height - PADDING.bottom;
	const plotHeight = Math.max(bottom - top, 1);
	const band = count === 0 ? plotHeight : plotHeight / count;

	/** Share of the plot's width for `value`. */
	const x = (value: number): number => {
		const share = (value - axis.min) / (axis.max - axis.min);
		return reversed ? 1 - share : share;
	};
	const percent = (share: number): string => `${clean(share * 100)}%`;
	const baseline = x(Math.min(Math.max(0, axis.min), axis.max));

	const categoryLabels = data.map((datum) =>
		formatCategory(categoryAt(datum, props.categoryKey)),
	);
	const gutter = Math.ceil(
		Math.max(...categoryLabels.map((text) => text.length), 1) *
			CHARACTER_WIDTH +
			10,
	);
	const tickLabels = axis.ticks.map((tick) => formatTick(tick));

	const active = signal<number | undefined>(undefined);
	const valueText = (value: number | null): string =>
		value === null ? "—" : formatValue(value);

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
		const kind = `Horizontal bar chart${stacked ? ", stacked" : ""}`;
		if (count === 0) return `${kind} with no data.`;
		const span =
			count === 1
				? `1 category: ${categoryLabels[0]}`
				: `${count} categories from ${categoryLabels[0]} to ${categoryLabels[count - 1]}`;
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

	function pointAt(event: PointerEvent): void {
		const plot = event.currentTarget;
		if (!(plot instanceof Element) || count === 0) return;
		const box = plot.getBoundingClientRect();
		const at = event.clientY - box.top - top;
		active(Math.min(count - 1, Math.max(0, Math.floor(at / band))));
	}

	// Four arrows, Home, End and Escape, which is only taken while a point is
	// read: one dispatcher by hand rather than a binding per key.
	function onKeyDown(event: KeyboardEvent): void {
		if (count === 0) return;
		const current = active();
		let next: number | undefined;
		switch (event.key) {
			case "ArrowDown":
			case "ArrowRight":
				next = current === undefined ? 0 : Math.min(count - 1, current + 1);
				break;
			case "ArrowUp":
			case "ArrowLeft":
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
		data-layout="vertical"
		class="${() => cn("w-full [color-scheme:light] dark:[color-scheme:dark]", read(props.class))}"
	>
		${ChartContainer({
			config: config ?? {},
			class: "aspect-auto w-full flex-col justify-start",
			children: html`<div class="flex w-full">
			${renderCategoryAxis()}
			<div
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
					${() => renderBand(active())}
					${series.map((entry, index) => renderBars(entry, index))}
					${several ? renderPatterns() : null}
					${
						props.valueAxis === false
							? null
							: axis.ticks.map(
									(tick, index) => html`<g><text
								x="${percent(x(tick))}"
								y="${height - 6}"
								text-anchor="middle"
								font-size="${FONT_SIZE}"
								fill="var(--muted-foreground)"
							>${tickLabels[index]}</text></g>`,
								)
					}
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

	function renderCategoryAxis(): TemplateResult {
		return html`<svg
			data-slot="chart-category-axis"
			aria-hidden="true"
			focusable="false"
			width="${gutter}"
			height="${height}"
			class="shrink-0 overflow-visible"
		>${categoryLabels.map(
			(text, index) => html`<g><text
				x="${gutter - 6}"
				y="${top + band * (index + 0.5)}"
				text-anchor="end"
				dominant-baseline="middle"
				font-size="${FONT_SIZE}"
				fill="var(--muted-foreground)"
			>${text}</text></g>`,
		)}</svg>`;
	}

	function renderGridline(tick: number): TemplateResult {
		return html`<g><line
			x1="${percent(x(tick))}"
			x2="${percent(x(tick))}"
			y1="${top}"
			y2="${bottom}"
			stroke="var(--border)"
			stroke-opacity="0.5"
			stroke-width="1"
		/></g>`;
	}

	function renderBars(
		entry: ChartSeries,
		seriesIndex: number,
		pattern?: string,
	): TemplateResult {
		const thickness =
			(band * 0.75) / (stacked ? 1 : Math.max(series.length, 1));
		const offset = stacked ? 0 : thickness * seriesIndex;
		return html`<g data-series="${pattern === undefined ? entry.key : null}" fill="${pattern ?? colorOf(seriesIndex)}">
			${data.map((_, index) => {
				const layer = layers[seriesIndex]?.[index];
				if (layer === null || layer === undefined) return null;
				const from = x(layer.lo);
				const to = x(layer.hi);
				return html`<rect
					x="${percent(Math.min(from, to))}"
					y="${clean(top + band * index + band * 0.125 + offset)}"
					width="${percent(Math.abs(to - from))}"
					height="${clean(thickness)}"
				/>`;
			})}
		</g>`;
	}

	/** The same rectangles as the bars, laying each series' pattern on them. */
	function renderPatterns(): TemplateResult {
		return html`<g data-slot="chart-patterns">${chartPatterns(patternId, series.length)}${series.map(
			(entry, seriesIndex) => {
				const fill = chartPatternFill(patternId, seriesIndex);
				return fill === null ? null : renderBars(entry, seriesIndex, fill);
			},
		)}</g>`;
	}

	function renderBand(index: number | undefined): TemplateResult | null {
		if (props.tooltip?.cursor === false) return null;
		if (index === undefined || data[index] === undefined) return null;
		return html`<g data-slot="chart-marker"><rect
			x="0"
			y="${clean(top + band * index)}"
			width="100%"
			height="${clean(band)}"
			fill="var(--muted)"
		/></g>`;
	}

	function renderTooltip(index: number | undefined): TemplateResult | null {
		const datum = index === undefined ? undefined : data[index];
		if (index === undefined || datum === undefined) return null;
		let end = baseline;
		series.forEach((_, seriesIndex) => {
			const layer = layers[seriesIndex]?.[index];
			if (layer !== null && layer !== undefined) {
				end = Math.max(end, x(layer.hi), x(layer.lo));
			}
		});
		return ChartTooltip({
			x: Math.min(0.95, Math.max(0.05, end)),
			y: (top + band * (index + 0.5)) / height,
			class: "-translate-y-1/2",
			// The chart draws its own cursor, under the bars.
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

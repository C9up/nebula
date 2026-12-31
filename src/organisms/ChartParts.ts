/**
 * The parts of a chart, under shadcn's names.
 *
 * shadcn's `chart.tsx` is `ChartContainer` (a config of label, icon and colour
 * per series, with a light and a dark theme), `ChartTooltip` and
 * `ChartTooltipContent`, `ChartLegend` and `ChartLegendContent`, all glued to
 * Recharts. Here they are plain components over the same props, with no
 * Recharts: a chart builds a payload (the values it points at) and hands it to
 * the parts, which draw the tooltip and the legend.
 *
 * **Colour.** A series' colour is `config[key].color`, or for `theme` the CSS
 * `light-dark()` of its two colours (the container sets `color-scheme` from
 * the `.dark` class), or `--chart-1` ... `--chart-5` by position. It is always
 * an SVG attribute or a custom property set through the CSSOM: never a `style`
 * attribute, so a strict Content-Security-Policy leaves the server's markup as
 * the finished chart.
 *
 * **Not colour alone.** With more than one series, the drawing itself tells
 * them apart: a dash per line, a pattern per bar or slice, a shape per point.
 * The legend and the tooltip draw each entry the way the chart does, next to a
 * name written as text. The first series keeps the plain look, so a chart with
 * one series is shadcn's.
 */

import { component, html, type TemplateResult } from "@c9up/aurora";
import type { Child } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";

/** The two themes a colour can be given for. */
export interface ChartTheme {
	light: string;
	dark: string;
}

/** What a series is called and coloured: one entry per series key. */
export type ChartConfig = Record<
	string,
	{
		label?: string;
		icon?: () => Child;
		/** Any CSS colour. */
		color?: string;
		/** A colour per theme, instead of `color`. */
		theme?: ChartTheme;
	}
>;

/** One entry of what a tooltip shows: a series or a slice at the pointed place. */
export interface ChartPayloadItem {
	/** As Recharts': the series' key, or the slice's name. */
	name?: string;
	/** What to write when the config names nothing. Default `name`. */
	label?: string;
	dataKey?: string;
	value?: number | string | null;
	color?: string;
	/** `"none"` leaves the entry out. */
	type?: "none";
	/** The series' index, which picks its shape, dash or pattern. */
	shape?: number;
	/** How the chart draws the series. Default `"shape"`. */
	mark?: ChartMark;
	/** The datum the entry comes from. */
	payload?: Record<string, unknown>;
}

/** One entry of a legend. */
export interface ChartLegendItem {
	value?: string;
	dataKey?: string;
	color?: string;
	type?: "none";
	shape?: number;
	mark?: ChartMark;
	payload?: Record<string, unknown>;
}

/**
 * How a series is drawn, for its swatch to draw it the same way: a filled
 * shape, a (dashed) line, a line with its point's shape on it, or a patterned
 * fill.
 */
export type ChartMark = "shape" | "line" | "line-shape" | "pattern";

const DASHES = ["", "6 4", "2 3", "10 3 2 3", "14 5", "6 3 2 3 2 3"];

/** The `stroke-dasharray` of series `index`; the first one is solid. */
export function chartDash(index: number): string {
	return DASHES[index % DASHES.length] ?? "";
}

/** The strokes of each pattern's 8 by 8 tile; the first one is a plain fill. */
const PATTERNS = [
	"",
	"M-2 2L2 -2M0 8L8 0M6 10L10 6",
	"M4 4h0.01",
	"M-2 6L2 10M0 0L8 8M6 -2L10 2",
	"M0 4H8",
	"M4 0V8",
];

function patternStrokes(index: number): string {
	return PATTERNS[index % PATTERNS.length] ?? "";
}

/**
 * The shape marking the points of series `index` on a line or a radar: a circle
 * first, as shadcn's dots, then the other shapes.
 */
export function chartMarkerShape(index: number): number {
	return index % 6 > 1 ? index % 6 : index % 6 === 0 ? 1 : 0;
}

/** The fill that lays pattern `index` over a colour, or `null` for none. */
export function chartPatternFill(id: string, index: number): string | null {
	return patternStrokes(index) === ""
		? null
		: `url(#${id}-${index % PATTERNS.length})`;
}

/**
 * The patterns of one chart, in the background colour so they show on any
 * series colour. `id` must be unique to the chart.
 */
export function chartPatterns(id: string, count: number): TemplateResult {
	const used = Array.from(
		{ length: Math.min(count, PATTERNS.length) - 1 },
		(_, index) => index + 1,
	);
	return html`<g><defs>${used.map(
		(index) => html`<g><pattern
			id="${id}-${index}"
			width="8"
			height="8"
			patternUnits="userSpaceOnUse"
		><path
			d="${patternStrokes(index)}"
			fill="none"
			stroke="var(--background)"
			stroke-width="${index === 2 ? 3 : 1.5}"
			stroke-linecap="${index === 2 ? "round" : "butt"}"
		/></pattern></g>`,
	)}</defs></g>`;
}

/**
 * The CSS colour of series `key`: its config's `color`, the `light-dark()` of
 * its `theme`, or `--chart-N` by `index`.
 */
export function chartColor(
	config: ChartConfig | undefined,
	key: string,
	index: number,
): string {
	const entry = config?.[key];
	if (entry?.theme !== undefined) {
		return `light-dark(${entry.theme.light}, ${entry.theme.dark})`;
	}
	return entry?.color ?? `var(--chart-${(index % 5) + 1})`;
}

/**
 * The `--color-<key>` custom properties of a config, as shadcn's `ChartStyle`
 * writes them, for one theme. Returned as a map: applied through the CSSOM.
 */
export function chartStyleVariables(
	config: ChartConfig,
	theme: "light" | "dark",
): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [key, entry] of Object.entries(config)) {
		const color = entry.theme?.[theme] ?? entry.color;
		if (color !== undefined) out[`--color-${key}`] = color;
	}
	return out;
}

/** The path of shape `index` in an 8 by 8 box. */
export function chartShape(index: number): string {
	switch (index % 6) {
		case 1:
			return "M4 0.5a3.5 3.5 0 1 0 0.001 0z";
		case 2:
			return "M4 0.5L7.8 7.5L0.2 7.5z";
		case 3:
			return "M4 0L8 4L4 8L0 4z";
		case 4:
			return "M2.5 0h3v2.5H8v3H5.5V8h-3V5.5H0v-3h2.5z";
		case 5:
			return "M0 0L8 0L4 8z";
		default:
			return "M0 0h8v8H0z";
	}
}

/**
 * A colour box in the shape of series `shape`. The colour is an SVG `fill`, so
 * a strict CSP does not block it; the box carries the size.
 */
export function chartSwatch(
	color: string,
	shape: number,
	box = "h-2 w-2",
	mark: ChartMark = "shape",
): TemplateResult {
	if (mark === "line" || mark === "line-shape") {
		// No viewBox: the dash keeps the length it has on the chart.
		return html`<span aria-hidden="true" data-mark="${mark}" class="${cn("inline-block shrink-0", box, "w-5")}"><svg
			focusable="false"
			class="block size-full overflow-visible"
		><line
			x1="0"
			x2="100%"
			y1="50%"
			y2="50%"
			stroke="${color}"
			stroke-width="2"
			stroke-dasharray="${chartDash(shape) || null}"
		/>${
			mark === "line-shape"
				? html`<svg x="50%" y="50%" class="overflow-visible"><path
					d="${chartShape(chartMarkerShape(shape))}"
					transform="translate(-4 -4)"
					fill="${color}"
				/></svg>`
				: null
		}</svg></span>`;
	}
	if (mark === "pattern") {
		const strokes = patternStrokes(shape);
		return html`<span aria-hidden="true" data-mark="${mark}" class="${cn("inline-block shrink-0", box)}"><svg
			focusable="false"
			viewBox="0 0 8 8"
			preserveAspectRatio="none"
			class="block size-full"
		><path d="${chartShape(0)}" fill="${color}" />${
			strokes === ""
				? null
				: html`<path
					d="${strokes}"
					fill="none"
					stroke="var(--background)"
					stroke-width="${shape % PATTERNS.length === 2 ? 3 : 1.5}"
					stroke-linecap="${shape % PATTERNS.length === 2 ? "round" : "butt"}"
				/>`
		}</svg></span>`;
	}
	return html`<span aria-hidden="true" class="${cn("inline-block shrink-0", box)}"><svg
		focusable="false"
		viewBox="0 0 8 8"
		preserveAspectRatio="none"
		class="block size-full"
	><path d="${chartShape(shape)}" fill="${color}" /></svg></span>`;
}

/**
 * One point of a series on a drawing: a dot, or with several series the shape
 * that is the series' own. `radius` is half its width.
 */
export function chartPoint(options: {
	x: number | string;
	y: number;
	series: number;
	/** Whether there are other series to be told from. */
	several: boolean;
	radius: number;
	fill: string;
	/** Rings the point in the background colour, as the pointed one is. */
	ring?: boolean;
}): TemplateResult {
	const { x, y, radius, fill } = options;
	const shape = options.several ? chartMarkerShape(options.series) : 1;
	const stroke = options.ring === true ? "var(--background)" : null;
	const width = options.ring === true ? 2 : null;
	if (shape === 1) {
		return html`<circle cx="${x}" cy="${y}" r="${radius}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" />`;
	}
	return html`<g><svg x="${x}" y="${y}" class="overflow-visible"><path
		d="${chartShape(shape)}"
		transform="scale(${radius / 4}) translate(-4 -4)"
		fill="${fill}"
		stroke="${stroke}"
		stroke-width="${width}"
	/></svg></g>`;
}

/** Looks up a payload entry's config the way shadcn's helper does. */
function configFor(
	config: ChartConfig | undefined,
	item: ChartPayloadItem | ChartLegendItem,
	key: string,
): ChartConfig[string] | undefined {
	if (config === undefined) return undefined;
	const own: Record<string, unknown> = { ...item };
	let name = key;
	const direct = own[key];
	const nested = item.payload?.[key];
	if (typeof direct === "string") name = direct;
	else if (typeof nested === "string") name = nested;
	return name in config ? config[name] : config[key];
}

export interface ChartContainerProps {
	/** Series and their label, icon and colour. */
	config: ChartConfig;
	/** Prefixes the `data-chart` id. */
	id?: string;
	class?: string;
	children?: Child;
}

/**
 * Holds a chart and its config. Sets `--color-<key>` for each configured
 * colour of the current theme, so a part of the page can use
 * `var(--color-desktop)`, and `color-scheme` so a theme colour resolves.
 */
export const ChartContainer = component<ChartContainerProps>((props) => {
	const chartId = `chart-${props.id ?? uid("chart")}`;
	/** Set through the CSSOM, on this container's own element. */
	const paint = (node: HTMLElement): void => {
		const variables = chartStyleVariables(props.config, "light");
		for (const [key, entry] of Object.entries(props.config)) {
			if (entry.theme !== undefined) {
				node.style.setProperty(
					`--color-${key}`,
					`light-dark(${entry.theme.light}, ${entry.theme.dark})`,
				);
			} else if (variables[`--color-${key}`] !== undefined) {
				node.style.setProperty(
					`--color-${key}`,
					variables[`--color-${key}`] ?? "",
				);
			}
		}
	};
	return html`<div
		ref=${paint}
		data-slot="chart-container"
		data-chart="${chartId}"
		class="${cn(
			"flex aspect-video justify-center text-xs [color-scheme:light] dark:[color-scheme:dark]",
			props.class,
		)}"
	>${props.children}</div>`;
});

export interface ChartTooltipProps {
	/** Where it points, as a share (0 to 1) of the plot's width. */
	x: number;
	/** And of its height; the tooltip hangs from the top when left out. */
	y?: number;
	/** `false` draws nothing. Default `true`. */
	active?: boolean;
	/** The vertical guide at `x`, as Recharts' `cursor`. Default `true`. */
	cursor?: boolean;
	/** What it holds, usually a {@link ChartTooltipContent}. */
	content?: Child;
	class?: string;
}

/**
 * The floating box at a pointed place. Hidden from assistive technology (a
 * live region says the same), and placed through `.style`, which goes through
 * the CSSOM: a `style` attribute would be blocked by a strict CSP.
 */
export const ChartTooltip = component<ChartTooltipProps>((props) => {
	if (props.active === false) return html`${null}`;
	const side =
		props.x < 0.2
			? "translate-x-2"
			: props.x > 0.8
				? "-translate-x-full -ml-2"
				: "-translate-x-1/2";
	const percent = (share: number): string =>
		`${Number((share * 100).toPrecision(12))}%`;
	const place =
		props.y === undefined
			? `left:${percent(props.x)}`
			: `left:${percent(props.x)};top:${percent(props.y)}`;
	return html`${
		props.cursor === false
			? null
			: html`<div
				data-slot="chart-cursor"
				aria-hidden="true"
				class="bg-border pointer-events-none absolute inset-y-0 w-px"
				.style="${`left:${percent(props.x)}`}"
			></div>`
	}<div
		data-slot="chart-tooltip"
		aria-hidden="true"
		class="${cn(
			"pointer-events-none absolute z-10",
			props.y === undefined ? "top-0" : "",
			side,
			props.class,
		)}"
		.style="${place}"
	>${props.content}</div>`;
});

/** What a chart's own tooltip may be told, after shadcn's `<ChartTooltip>`. */
export interface ChartTooltipOptions {
	/** `false` leaves out the guide line or band under the pointer. */
	cursor?: boolean;
	/** The body, in place of {@link ChartTooltipContent}. */
	content?: (props: ChartTooltipContentProps) => Child;
}

export interface ChartTooltipContentProps {
	/** `false` draws nothing. Default `true`. */
	active?: boolean;
	payload: readonly ChartPayloadItem[];
	label?: string | number;
	config?: ChartConfig;
	indicator?: "line" | "dot" | "dashed";
	hideLabel?: boolean;
	hideIndicator?: boolean;
	labelFormatter?: (
		label: string | number | undefined,
		payload: readonly ChartPayloadItem[],
	) => Child;
	labelClassName?: string;
	/** Writes a whole row, in place of the indicator, name and value. */
	formatter?: (
		value: number | string,
		name: string,
		item: ChartPayloadItem,
		index: number,
		payload: Record<string, unknown> | undefined,
	) => Child;
	/** Writes a number; `toLocaleString` by default, as shadcn. */
	formatValue?: (value: number) => string;
	/** Overrides the indicator's colour. */
	color?: string;
	/** The payload field naming each entry, to look its config up. */
	nameKey?: string;
	/** The payload field naming the label, to look its config up. */
	labelKey?: string;
	class?: string;
}

/** What a tooltip holds: the label, then a row per entry of the payload. */
export function ChartTooltipContent(
	props: ChartTooltipContentProps,
): TemplateResult | null {
	const { payload, config } = props;
	const indicator = props.indicator ?? "dot";
	if (props.active === false || payload.length === 0) return null;

	const first = payload[0];
	if (first === undefined) return null;
	let tooltipLabel: TemplateResult | null = null;
	if (props.hideLabel !== true) {
		const key = `${props.labelKey ?? first.dataKey ?? first.name ?? "value"}`;
		const itemConfig = configFor(config, first, key);
		const value =
			props.labelKey === undefined && typeof props.label === "string"
				? (config?.[props.label]?.label ?? props.label)
				: (itemConfig?.label ??
					(props.label === undefined ? undefined : String(props.label)));
		if (props.labelFormatter !== undefined) {
			tooltipLabel = html`<div class="${cn("font-medium", props.labelClassName)}">${props.labelFormatter(props.label ?? value, payload)}</div>`;
		} else if (value !== undefined && value !== "") {
			tooltipLabel = html`<div class="${cn("font-medium", props.labelClassName)}">${value}</div>`;
		}
	}
	const nestLabel = payload.length === 1 && indicator !== "dot";

	const rows = payload
		.filter((item) => item.type !== "none")
		.map((item, index) => {
			const key = `${props.nameKey ?? item.name ?? item.dataKey ?? "value"}`;
			const itemConfig = configFor(config, item, key);
			const color = props.color ?? item.color ?? "var(--chart-1)";
			const shape = item.shape ?? index;
			// `null` is a gap in the data, written as the table writes it.
			const valueText =
				item.value === undefined
					? null
					: item.value === null
						? "—"
						: typeof item.value === "number"
							? (props.formatValue ?? ((v: number) => v.toLocaleString()))(
									item.value,
								)
							: String(item.value);
			const name = itemConfig?.label ?? item.label ?? item.name ?? "";
			if (props.formatter !== undefined && item.value != null && item.name) {
				return html`<div class="${cn(
					"flex w-full flex-wrap items-stretch gap-2 [&>svg]:h-2.5 [&>svg]:w-2.5 [&>svg]:text-muted-foreground",
					indicator === "dot" && "items-center",
				)}">${props.formatter(item.value, item.name, item, index, item.payload)}</div>`;
			}
			return html`<div class="${cn(
				"flex w-full flex-wrap items-stretch gap-2 [&>svg]:h-2.5 [&>svg]:w-2.5 [&>svg]:text-muted-foreground",
				indicator === "dot" && "items-center",
			)}">
				${
					itemConfig?.icon !== undefined
						? itemConfig.icon()
						: props.hideIndicator === true
							? null
							: renderIndicator(indicator, color, shape, nestLabel, item.mark)
				}
				<div class="${cn("flex flex-1 justify-between leading-none", nestLabel ? "items-end" : "items-center")}">
					<div class="grid gap-1.5">
						${nestLabel ? tooltipLabel : null}
						<span class="text-muted-foreground">${name}</span>
					</div>
					${
						valueText === null
							? null
							: html`<span class="font-mono font-medium text-foreground tabular-nums">${" "}${valueText}</span>`
					}
				</div>
			</div>`;
		});

	return html`<div
		data-slot="chart-tooltip-content"
		class="${cn(
			"grid min-w-32 items-start gap-1.5 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl",
			props.class,
		)}"
	>
		${nestLabel ? null : tooltipLabel}
		<div class="grid gap-1.5">${rows}</div>
	</div>`;
}

function renderIndicator(
	indicator: "line" | "dot" | "dashed",
	color: string,
	shape: number,
	nest: boolean,
	mark: ChartMark | undefined,
): TemplateResult {
	if (indicator === "dot") {
		return chartSwatch(color, shape, "h-2.5 w-2.5", mark);
	}
	return html`<span aria-hidden="true" class="${cn("inline-block shrink-0", indicator === "line" ? "w-1" : "w-0.5", nest && indicator === "dashed" ? "my-0.5" : "")}"><svg
		focusable="false"
		viewBox="0 0 4 8"
		preserveAspectRatio="none"
		class="block size-full"
	><line
		x1="2"
		x2="2"
		y1="0"
		y2="8"
		stroke="${color}"
		stroke-width="${indicator === "line" ? 4 : 1.5}"
		stroke-dasharray="${indicator === "dashed" ? "2 1.5" : null}"
	/></svg></span>`;
}

export interface ChartLegendContentProps {
	payload: readonly ChartLegendItem[];
	config?: ChartConfig;
	hideIcon?: boolean;
	nameKey?: string;
	verticalAlign?: "top" | "bottom";
	class?: string;
}

/**
 * The legend's body: a list, each entry a colour in the shape of its series
 * and the series' name as text.
 */
export function ChartLegendContent(
	props: ChartLegendContentProps,
): TemplateResult | null {
	const items = props.payload.filter((item) => item.type !== "none");
	if (items.length === 0) return null;
	return html`<ul
		data-slot="chart-legend"
		class="${cn(
			"flex flex-wrap items-center justify-center gap-4 text-xs",
			props.verticalAlign === "top" ? "pb-3" : "pt-3",
			props.class,
		)}"
	>${items.map((item, index) => {
		const key = `${props.nameKey ?? item.dataKey ?? "value"}`;
		const itemConfig = configFor(props.config, item, key);
		const label = itemConfig?.label ?? item.value ?? "";
		return html`<li class="flex items-center gap-1.5 [&>svg]:h-3 [&>svg]:w-3 [&>svg]:text-muted-foreground">
			${
				itemConfig?.icon !== undefined && props.hideIcon !== true
					? itemConfig.icon()
					: props.hideIcon === true
						? null
						: chartSwatch(
								item.color ?? "var(--chart-1)",
								item.shape ?? index,
								"h-2 w-2",
								item.mark,
							)
			}
			${" "}${label}
		</li>`;
	})}</ul>`;
}

export interface ChartLegendProps extends ChartLegendContentProps {
	/** A custom body, in place of {@link ChartLegendContent}. */
	content?: (props: ChartLegendContentProps) => Child;
}

/** The legend under (or over) a chart. Wraps `ChartLegendContent`. */
export function ChartLegend(props: ChartLegendProps): Child {
	const { content, ...rest } = props;
	return content === undefined ? ChartLegendContent(rest) : content(rest);
}

/**
 * The same numbers as a real table, for anything that cannot see the SVG: the
 * first row heads the columns, the first cell of each other row heads it.
 */
export function chartDataTable(options: {
	caption: string;
	headers: readonly string[];
	rows: readonly (readonly string[])[];
}): TemplateResult {
	return html`<table>
		<caption>${options.caption}</caption>
		<thead><tr>${options.headers.map((header) => html`<th scope="col">${header}</th>`)}</tr></thead>
		<tbody>${options.rows.map(
			(row) =>
				html`<tr>${row.map((cell, index) =>
					index === 0
						? html`<th scope="row">${cell}</th>`
						: html`<td>${cell}</td>`,
				)}</tr>`,
		)}</tbody>
	</table>`;
}

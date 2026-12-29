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
 * **Not colour alone.** Every series also has a shape (square, circle,
 * triangle, diamond, cross, plus) drawn in the legend and the tooltip, and a
 * name written as text wherever its colour appears.
 */

import { component, html, onMount, type TemplateResult } from "@c9up/aurora";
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
	name?: string;
	dataKey?: string;
	value?: number | string | null;
	color?: string;
	/** `"none"` leaves the entry out. */
	type?: "none";
	/** Index of the series' shape, see {@link chartShape}. */
	shape?: number;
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
	payload?: Record<string, unknown>;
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
): TemplateResult {
	return html`<span aria-hidden="true" class="${cn("inline-block shrink-0", box)}"><svg
		focusable="false"
		viewBox="0 0 8 8"
		preserveAspectRatio="none"
		class="block size-full"
	><path d="${chartShape(shape)}" fill="${color}" /></svg></span>`;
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
	onMount(() => {
		const node = document.querySelector<HTMLElement>(
			`[data-chart="${chartId}"]`,
		);
		if (node === null) return;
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
	});
	return html`<div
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
	return html`<div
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

export interface ChartTooltipContentProps {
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
	if (payload.length === 0) return null;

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
			const valueText =
				item.value === undefined || item.value === null
					? null
					: typeof item.value === "number"
						? (props.formatValue ?? ((v: number) => v.toLocaleString()))(
								item.value,
							)
						: String(item.value);
			const name = itemConfig?.label ?? item.name ?? "";
			if (props.formatter !== undefined && item.value != null && name !== "") {
				return html`<div class="${cn(
					"flex w-full flex-wrap items-stretch gap-2 [&>svg]:h-2.5 [&>svg]:w-2.5 [&>svg]:text-muted-foreground",
					indicator === "dot" && "items-center",
				)}">${props.formatter(item.value, name, item, index)}</div>`;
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
							: renderIndicator(indicator, color, shape, nestLabel)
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
): TemplateResult {
	if (indicator === "dot") return chartSwatch(color, shape, "h-2.5 w-2.5");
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
		stroke-dasharray="${indicator === "dashed" ? "2 1.5" : ""}"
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
						: chartSwatch(item.color ?? "var(--chart-1)", item.shape ?? index)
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

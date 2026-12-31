/**
 * Charts read without sight or without colour, and shadcn's props on the parts:
 * the described summary, what tells series apart in the drawing, the tooltip's
 * `active`, `formatter` and `cursor`, and the container a chart is built on.
 */

import { html, renderToString, resetIds } from "@c9up/aurora";
import { describe, expect, it } from "vitest";
import { Chart, type ChartProps } from "../../src/organisms/Chart.js";
import {
	ChartTooltip,
	ChartTooltipContent,
} from "../../src/organisms/ChartParts.js";
import {
	PieChart,
	RadarChart,
	RadialChart,
} from "../../src/organisms/ChartPolar.js";
import { mount } from "./helpers.js";

const SERIES = [
	{ key: "desktop", label: "Desktop" },
	{ key: "mobile", label: "Mobile" },
];
const MONTHS = [
	{ month: "Jan", desktop: 186, mobile: 80 },
	{ month: "Feb", desktop: 305, mobile: null },
	{ month: "Mar", desktop: 73, mobile: 120 },
];
const BROWSERS = [
	{ browser: "chrome", visitors: 275 },
	{ browser: "safari", visitors: 200 },
];

function chart(overrides: Partial<ChartProps> = {}): ChartProps {
	return {
		label: "Visitors",
		categoryKey: "month",
		data: MONTHS,
		series: SERIES,
		...overrides,
	};
}

function serve(template: ReturnType<typeof Chart>): HTMLElement {
	const host = document.createElement("div");
	host.innerHTML = renderToString(template);
	return host;
}

/** What the plot is described by, as the server wrote it. */
function described(host: HTMLElement): string {
	const ids =
		host
			.querySelector("[role='group']")
			?.getAttribute("aria-describedby")
			?.split(" ") ?? [];
	return ids
		.map((id) => host.querySelector(`[id='${id}']`)?.textContent ?? "")
		.join(" ");
}

const pie = {
	label: "Browsers",
	data: BROWSERS,
	dataKey: "visitors",
	nameKey: "browser",
	locale: "en-GB",
} as const;

describe("a chart's summary", () => {
	it("describes the plot with each series' ends, then the keyboard", () => {
		const text = described(serve(Chart(chart({ locale: "en-GB" }))));
		expect(text).toContain("Line chart, 3 points from Jan to Mar.");
		expect(text).toContain("Desktop: lowest 73 (Mar), highest 305 (Feb).");
		expect(text).toContain("Mobile: lowest 80 (Jan), highest 120 (Mar).");
		expect(text).toContain("Arrow keys read each category.");
	});

	it("is written for horizontal bars, pies, radars and radials too", () => {
		expect(
			described(serve(Chart(chart({ type: "bar", layout: "vertical" })))),
		).toContain("Horizontal bar chart, 3 categories from Jan to Mar.");
		expect(described(serve(PieChart(pie)))).toContain(
			"Pie chart, 2 slices, total 475: lowest 200 (safari), highest 275 (chrome).",
		);
		expect(
			described(
				serve(
					RadarChart({
						label: "Visitors",
						categoryKey: "month",
						data: MONTHS,
						series: SERIES,
					}),
				),
			),
		).toContain("Radar chart, 3 axes from Jan to Mar.");
		expect(described(serve(RadialChart(pie)))).toContain(
			"Radial chart, 2 rings:",
		);
	});

	it("is replaced by `summary`, and says when there is nothing", () => {
		expect(
			described(serve(Chart(chart({ summary: "Ventes en hausse." })))),
		).toContain("Ventes en hausse.");
		expect(described(serve(Chart(chart({ data: [] }))))).toContain(
			"Line chart with no data.",
		);
		expect(described(serve(PieChart({ ...pie, summary: "Two." })))).toContain(
			"Two.",
		);
	});
});

describe("series told apart in the drawing", () => {
	const dashes = (host: HTMLElement): (string | null | undefined)[] =>
		SERIES.map((entry) =>
			host
				.querySelector(`[data-series='${entry.key}'] path[fill='none']`)
				?.getAttribute("stroke-dasharray"),
		);

	it("dashes every line after the first, stacked areas included", () => {
		expect(dashes(serve(Chart(chart())))).toEqual([null, "6 4"]);
		expect(
			dashes(serve(Chart(chart({ type: "area", stacked: true })))),
		).toEqual([null, "6 4"]);
	});

	it("gives each series' dots its own shape", () => {
		const host = serve(Chart(chart({ dots: true })));
		expect(host.querySelectorAll("[data-lone='desktop'] circle")).toHaveLength(
			3,
		);
		expect(host.querySelectorAll("[data-lone='mobile'] path")).toHaveLength(2);
	});

	it("lays a pattern on every bar series after the first", () => {
		for (const layout of ["horizontal", "vertical"] as const) {
			const host = serve(Chart(chart({ type: "bar", layout })));
			const overlay = host.querySelector(
				"[data-slot='chart-patterns'] > g[fill]",
			);
			const id = overlay?.getAttribute("fill")?.slice(5, -1);
			expect(host.querySelector(`pattern[id='${id}']`)).not.toBeNull();
			// The gap has no bar, so no pattern either.
			expect(overlay?.querySelectorAll("rect")).toHaveLength(2);
		}
	});

	it("lays a pattern on slices and rings, and dashes radar polygons", () => {
		for (const template of [PieChart(pie), RadialChart(pie)]) {
			const host = serve(template);
			expect(
				host.querySelectorAll("[data-slot='chart-patterns'] path[fill^='url']"),
			).toHaveLength(1);
			expect(
				host.querySelector(
					"[data-slot='chart-legend'] li:last-child path + path",
				),
			).not.toBeNull();
		}
		const radar = serve(
			RadarChart({
				label: "Visitors",
				categoryKey: "month",
				data: MONTHS,
				series: SERIES,
			}),
		);
		expect(
			radar
				.querySelector("[data-series='mobile'] path")
				?.getAttribute("stroke-dasharray"),
		).toBe("6 4");
	});

	it("leaves a single series as shadcn draws it", () => {
		const one = { series: [{ key: "desktop", label: "Desktop" }] };
		const line = serve(Chart(chart(one)));
		expect(line.querySelector("[stroke-dasharray]")).toBeNull();
		const bar = serve(Chart(chart({ ...one, type: "bar" })));
		expect(bar.querySelector("pattern")).toBeNull();
		expect(bar.querySelector("[data-slot='chart-patterns']")).toBeNull();
	});

	it("never reuses a pattern id between two charts", () => {
		resetIds();
		const host = serve(
			html`<div>${Chart(chart({ type: "bar" }))}${Chart(chart({ type: "bar" }))}${PieChart(pie)}</div>`,
		);
		const ids = [...host.querySelectorAll("pattern")].map((p) => p.id);
		expect(ids.length).toBeGreaterThan(2);
		expect(new Set(ids).size).toBe(ids.length);
	});
});

describe("shadcn's props on the parts", () => {
	const payload = [
		{ name: "desktop", value: 305, payload: { month: "Feb" } },
		{ name: "mobile", value: 200, payload: { month: "Feb" } },
	];
	const config = { desktop: { label: "Computers" } };

	it("draws no content when not active", () => {
		expect(ChartTooltipContent({ payload, active: false })).toBeNull();
		expect(ChartTooltipContent({ payload, active: true })).not.toBeNull();
	});

	it("calls formatter as shadcn does, with the item's name", () => {
		const calls: unknown[][] = [];
		serve(
			html`${ChartTooltipContent({
				payload,
				config,
				formatter: (...args) => {
					calls.push(args);
					return "x";
				},
			})}`,
		);
		expect(calls[0]).toEqual([305, "desktop", payload[0], 0, { month: "Feb" }]);
	});

	it("draws the tooltip's cursor unless told not to", () => {
		const cursor = (value?: boolean): Element | null =>
			serve(html`${ChartTooltip({ x: 0.5, cursor: value })}`).querySelector(
				"[data-slot='chart-cursor']",
			);
		expect(cursor()).not.toBeNull();
		expect(cursor(false)).toBeNull();
	});

	it("hands a chart's tooltip to its `tooltip` options", () => {
		for (const layout of ["horizontal", "vertical"] as const) {
			const view = mount(
				Chart(
					chart({
						type: "bar",
						layout,
						tooltip: {
							cursor: false,
							content: (props) =>
								ChartTooltipContent({
									...props,
									formatter: (value, name) => `${name}=${value};`,
								}),
						},
					}),
				),
			);
			view.host
				.querySelector("[data-slot='chart-plot']")
				?.dispatchEvent(
					new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
				);
			expect(
				document.querySelector("[data-slot='chart-tooltip']")?.textContent,
			).toContain("desktop=186;");
			expect(view.host.querySelector("[data-slot='chart-marker']")).toBeNull();
			view.dispose();
		}
	});

	it("builds every chart on ChartContainer", () => {
		for (const template of [
			Chart(chart()),
			Chart(chart({ type: "bar", layout: "vertical" })),
			PieChart(pie),
		]) {
			const host = serve(template);
			expect(
				host.querySelector(
					"[data-slot='chart'] > [data-slot='chart-container'] [data-slot='chart-plot']",
				),
			).not.toBeNull();
		}
	});

	it("draws a line, not bars, for a line chart told to lie vertical", () => {
		const host = serve(Chart(chart({ type: "line", layout: "vertical" })));
		expect(host.querySelector("[data-series] rect")).toBeNull();
		expect(
			host.querySelector("[data-series='desktop'] path[fill='none']"),
		).not.toBeNull();
	});
});

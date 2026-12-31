/**
 * Chart beyond lines, areas and plain bars: stacked (and 100%) areas and bars,
 * curves, numeric and time axes, horizontal bars, and the config's colours.
 */

import { renderToString, resetIds } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	chartLayers,
	curvePath,
	polarPoint,
	sectorPath,
	timeTicks,
} from "../../src/lib/chart-math.js";
import {
	Chart,
	type ChartDatum,
	type ChartProps,
} from "../../src/organisms/Chart.js";
import { mount } from "./helpers.js";

const SERIES = [
	{ key: "desktop", label: "Desktop" },
	{ key: "mobile", label: "Mobile" },
];
const VISITS: ChartDatum[] = [
	{ month: "Jan", desktop: 100, mobile: 50 },
	{ month: "Feb", desktop: 200, mobile: 100 },
	{ month: "Mar", desktop: 100, mobile: 300 },
];

function props(overrides: Partial<ChartProps> = {}): ChartProps {
	return {
		label: "Visitors",
		categoryKey: "month",
		data: VISITS,
		series: SERIES,
		...overrides,
	};
}

function server(overrides: Partial<ChartProps> = {}): HTMLElement {
	resetIds();
	const host = document.createElement("div");
	host.innerHTML = renderToString(Chart(props(overrides)));
	return host;
}

afterEach(() => {
	document.body.innerHTML = "";
});

describe("chart math", () => {
	it("stacks positives up and negatives down, and scales a stack to 1", () => {
		const data = [{ a: 2, b: -1, c: 2 }];
		const series = ["a", "b", "c"].map((key) => ({ key, label: key }));
		const layers = chartLayers(data, series, { stacked: true });
		expect(layers.map((row) => row[0])).toEqual([
			{ lo: 0, hi: 2 },
			{ lo: -1, hi: 0 },
			{ lo: 2, hi: 4 },
		]);
		const expanded = chartLayers(data, series, { stacked: true, expand: true });
		expect(expanded[2]?.[0]).toEqual({ lo: 0.4, hi: 0.8 });
	});

	it("stacks a gap as zero, or leaves it out", () => {
		const data = [{ a: 1, b: null }];
		const series = ["a", "b"].map((key) => ({ key, label: key }));
		expect(chartLayers(data, series, { stacked: true })[1]?.[0]).toBeNull();
		expect(
			chartLayers(data, series, { stacked: true, keepGaps: false })[1]?.[0],
		).toEqual({ lo: 1, hi: 1 });
	});

	it("picks round calendar ticks", () => {
		const jan = new Date(2024, 0, 1).getTime();
		const ticks = timeTicks(jan, new Date(2024, 11, 31).getTime(), 6);
		expect(ticks.map((t) => new Date(t).getMonth())).toEqual([0, 3, 6, 9]);
		expect(ticks.every((t) => new Date(t).getDate() === 1)).toBe(true);
		const hours = timeTicks(0, 6 * 3_600_000, 7);
		expect(hours.length).toBeGreaterThan(3);
		expect(timeTicks(5, 5)).toEqual([5]);
	});

	it("draws linear, step and monotone paths through the same points", () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: 10, y: 10 },
			{ x: 20, y: 0 },
		];
		expect(curvePath(points, "linear")).toBe("M0,0 L10,10 L20,0");
		expect(curvePath(points, "step")).toContain("L5,0 L5,10 L10,10");
		const monotone = curvePath(points, "monotone");
		expect(monotone.startsWith("M0,0 C")).toBe(true);
		expect(monotone.endsWith("20,0")).toBe(true);
		expect(curvePath(points, "linear", false).startsWith("L")).toBe(true);
	});

	it("places points and sectors clockwise from twelve o'clock", () => {
		expect(polarPoint(100, 100, 50, 0)).toEqual({ x: 100, y: 50 });
		expect(polarPoint(100, 100, 50, 90)).toEqual({ x: 150, y: 100 });
		expect(sectorPath(100, 100, 0, 50, 0, 90)).toBe(
			"M100,100 L100,50 A50,50 0 0 1 150,100 Z",
		);
		expect(sectorPath(100, 100, 20, 50, 0, 270)).toContain("0 1 1");
	});
});

describe("Chart > stacked", () => {
	it("stacks areas on one another with the axis fitted to the total", () => {
		const host = server({ type: "area", stacked: true });
		const axis = [
			...host.querySelectorAll("[data-slot='chart-value-axis'] text"),
		].map((n) => n.textContent);
		expect(axis).toContain("400");
		const fills = host.querySelectorAll(
			"svg[preserveAspectRatio='none'] path[fill-opacity]",
		);
		expect(fills).toHaveLength(2);
	});

	it("draws stacked bars one over the other, full width of the slot", () => {
		const host = server({ type: "bar", stacked: true });
		const first = host.querySelectorAll("[data-series='desktop'] rect");
		const second = host.querySelectorAll("[data-series='mobile'] rect");
		expect(first[0]?.getAttribute("width")).toBe("0.75");
		expect(first[0]?.getAttribute("x")).toBe(second[0]?.getAttribute("x"));
		// Mobile sits on desktop: its top is above desktop's top.
		const top = (rect: Element | undefined) => Number(rect?.getAttribute("y"));
		expect(top(second[0])).toBeLessThan(top(first[0]));
	});

	it("scales stacks to 100% and writes percentages on the axis", () => {
		const host = server({
			type: "bar",
			stacked: true,
			stackOffset: "expand",
			locale: "en-GB",
		});
		const axis = [
			...host.querySelectorAll("[data-slot='chart-value-axis'] text"),
		].map((n) => n.textContent);
		expect(axis).toContain("100%");
		expect(axis).toContain("0%");
		// The table keeps the real numbers.
		expect(host.querySelector("tbody td")?.textContent).toBe("100");
	});

	it("keeps unstacked series side by side", () => {
		const host = server({ type: "bar" });
		expect(
			host.querySelector("[data-series='desktop'] rect")?.getAttribute("width"),
		).toBe("0.375");
	});
});

describe("Chart > curve and dots", () => {
	it("bends the line when asked", () => {
		const path = (curve?: ChartProps["curve"]) =>
			server({ curve })
				.querySelector("[data-series='desktop'] path")
				?.getAttribute("d") ?? "";
		expect(path()).not.toContain("C");
		expect(path("monotone")).toContain("C");
		expect(path("step")).toContain("L1.5,");
	});

	it("draws a dot on every value", () => {
		const host = server({ dots: true });
		expect(host.querySelectorAll("[data-lone='desktop'] circle")).toHaveLength(
			3,
		);
		expect(
			server().querySelectorAll("[data-lone='desktop'] circle"),
		).toHaveLength(0);
	});
});

describe("Chart > numeric and time axes", () => {
	const points: ChartDatum[] = [
		{ x: 10, y: 1 },
		{ x: 0, y: 5 },
		{ x: 2, y: 3 },
		{ x: Number.NaN, y: 9 },
	];

	it("places points by their value, in order, leaving out those without one", () => {
		const host = server({
			categoryKey: "x",
			series: [{ key: "y", label: "Y" }],
			data: points,
			xAxis: "number",
			dots: true,
		});
		const cx = [...host.querySelectorAll("[data-lone='y'] circle")].map((c) =>
			parseFloat(c.getAttribute("cx") ?? ""),
		);
		expect(cx).toHaveLength(3);
		// Evenly spaced would put the second at 50%; by value it is at 5.6%.
		expect(cx[0]).toBeCloseTo(3, 0);
		expect(cx[1]).toBeCloseTo(0.03 * 100 + 0.94 * 20, 0);
		expect(cx[2]).toBeCloseTo(97, 0);
		const rows = [...host.querySelectorAll("tbody th")].map(
			(n) => n.textContent,
		);
		expect(rows).toEqual(["0", "2", "10"]);
	});

	it("labels the axis with round numbers, not with each datum", () => {
		const host = server({
			categoryKey: "x",
			series: [{ key: "y", label: "Y" }],
			data: points,
			xAxis: "number",
		});
		const labels = [
			...host.querySelectorAll("[data-slot='chart-plot'] > svg > g > text"),
		].map((n) => n.textContent);
		expect(labels).toContain("0");
		expect(labels).toContain("10");
		expect(labels).not.toContain("1");
	});

	it("takes dates, and writes ticks on the calendar", () => {
		const data = Array.from({ length: 12 }, (_, month) => ({
			day: new Date(2024, month, 15),
			value: month,
		}));
		const host = server({
			categoryKey: "day",
			series: [{ key: "value", label: "Value" }],
			data,
			xAxis: "time",
			locale: "en-GB",
			formatCategory: (c) =>
				c instanceof Date
					? c.toLocaleDateString("en-GB", { month: "short" })
					: String(c),
		});
		const labels = [
			...host.querySelectorAll("[data-slot='chart-plot'] > svg > g > text"),
		].map((n) => n.textContent);
		expect(labels).toContain("Apr");
		expect(labels).toContain("Jul");
		expect(labels).not.toContain("Feb");
	});

	it("points at the nearest point, and reads it", () => {
		const view = mount(
			Chart(
				props({
					categoryKey: "x",
					series: [{ key: "y", label: "Y" }],
					data: points,
					xAxis: "number",
				}),
			),
		);
		const plot = view.host.querySelector<HTMLElement>(
			"[data-slot='chart-plot']",
		);
		plot?.getBoundingClientRect;
		if (plot === null) throw new Error("no plot");
		plot.getBoundingClientRect = () =>
			DOMRect.fromRect({ x: 0, width: 1000, height: 240 });
		plot.dispatchEvent(new PointerEvent("pointermove", { clientX: 200 }));
		expect(view.host.querySelector("[role='status']")?.textContent).toBe(
			"2 — Y: 3",
		);
		view.dispose();
	});
});

describe("Chart > horizontal bars", () => {
	it("writes the categories down the side and the value ticks along the bottom", () => {
		const host = server({ type: "bar", layout: "vertical", locale: "en-GB" });
		const categories = [
			...host.querySelectorAll("[data-slot='chart-category-axis'] text"),
		].map((n) => n.textContent);
		expect(categories).toEqual(["Jan", "Feb", "Mar"]);
		const ticks = [
			...host.querySelectorAll("[data-slot='chart-plot'] > svg > g > text"),
		].map((n) => n.textContent);
		expect(ticks).toContain("0");
		expect(ticks.length).toBeGreaterThan(2);
	});

	it("measures bars from the left, in percent of the plot", () => {
		const host = server({
			type: "bar",
			layout: "vertical",
			series: [{ key: "desktop", label: "Desktop" }],
			data: [
				{ month: "Jan", desktop: 50 },
				{ month: "Feb", desktop: 100 },
			],
		});
		const rects = [...host.querySelectorAll("[data-series='desktop'] rect")];
		expect(rects[0]?.getAttribute("x")).toBe("0%");
		expect(rects[0]?.getAttribute("width")).toBe("50%");
		expect(rects[1]?.getAttribute("width")).toBe("100%");
		expect(Number(rects[0]?.getAttribute("y"))).toBeLessThan(
			Number(rects[1]?.getAttribute("y")),
		);
	});

	it("stacks and groups", () => {
		const grouped = server({ type: "bar", layout: "vertical" });
		const stacked = server({ type: "bar", layout: "vertical", stacked: true });
		const yOf = (host: HTMLElement, key: string) =>
			host.querySelector(`[data-series='${key}'] rect`)?.getAttribute("y");
		expect(yOf(grouped, "desktop")).not.toBe(yOf(grouped, "mobile"));
		expect(yOf(stacked, "desktop")).toBe(yOf(stacked, "mobile"));
		const second = stacked.querySelector("[data-series='mobile'] rect");
		expect(parseFloat(second?.getAttribute("x") ?? "")).toBeGreaterThan(0);
	});

	it("is read by the keyboard like the others, down the categories", () => {
		const view = mount(Chart(props({ type: "bar", layout: "vertical" })));
		const plot = view.host.querySelector<HTMLElement>(
			"[data-slot='chart-plot']",
		);
		const press = (key: string) =>
			plot?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
		press("ArrowDown");
		expect(view.host.querySelector("[role='status']")?.textContent).toBe(
			"Jan — Desktop: 100, Mobile: 50",
		);
		press("End");
		expect(view.host.querySelector("[role='status']")?.textContent).toContain(
			"Mar",
		);
		expect(
			document.querySelector("[data-slot='chart-tooltip']")?.textContent,
		).toContain("300");
		press("Escape");
		expect(document.querySelector("[data-slot='chart-tooltip']")).toBeNull();
		view.dispose();
	});

	it("has a hidden table and no style attribute", () => {
		const host = server({ type: "bar", layout: "vertical" });
		expect(host.querySelectorAll("figcaption table tbody tr")).toHaveLength(3);
		expect(host.querySelector("[style]")).toBeNull();
	});
});

describe("Chart > config", () => {
	it("colours and names the series from the config, and a series' own colour wins", () => {
		const host = server({
			config: {
				desktop: { label: "Desktop users", color: "#112233" },
				mobile: { theme: { light: "#aabbcc", dark: "#334455" } },
			},
			series: [
				{ key: "desktop", label: "Desktop" },
				{ key: "mobile", label: "Mobile", color: "hotpink" },
			],
			type: "bar",
		});
		expect(
			host.querySelector("[data-series='desktop']")?.getAttribute("fill"),
		).toBe("#112233");
		expect(
			host.querySelector("[data-series='mobile']")?.getAttribute("fill"),
		).toBe("hotpink");
		expect(
			host.querySelector("[data-slot='chart-legend']")?.textContent,
		).toContain("Desktop users");
		expect(
			host.querySelector("th[scope='col']:nth-child(2)")?.textContent,
		).toBe("Desktop users");
		const themed = server({
			config: { mobile: { theme: { light: "#aabbcc", dark: "#334455" } } },
			type: "bar",
		});
		expect(
			themed.querySelector("[data-series='mobile']")?.getAttribute("fill"),
		).toBe("light-dark(#aabbcc, #334455)");
	});

	it("never writes a style attribute", () => {
		for (const overrides of [
			{ type: "area", stacked: true },
			{ type: "bar", stacked: true, layout: "vertical" },
		] satisfies Partial<ChartProps>[]) {
			expect(server(overrides).querySelector("[style]")).toBeNull();
		}
	});

	it("tells series apart without colour: names and dashes in the legend", () => {
		const host = server();
		const dashes = [
			...host.querySelectorAll("[data-slot='chart-legend'] line"),
		].map((line) => line.getAttribute("stroke-dasharray"));
		expect(dashes).toEqual([null, "6 4"]);
	});
});

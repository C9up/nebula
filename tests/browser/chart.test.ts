/// <reference types="@vitest/browser-playwright" />
/**
 * Charts in Chromium: real layout. The server drawing is laid out at its real
 * size, theme colours resolve through light-dark(), the pointer and the keyboard
 * reach points, and the tooltip lands where the point is.
 */

import "../../nebula.css";
import { render, renderToString } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Chart } from "../../src/organisms/Chart.js";
import { ChartContainer } from "../../src/organisms/ChartParts.js";
import {
	PieChart,
	RadarChart,
	RadialChart,
} from "../../src/organisms/ChartPolar.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
	host = document.createElement("div");
	host.style.width = "500px";
	document.body.appendChild(host);
});

afterEach(() => {
	dispose?.();
	dispose = undefined;
	host.remove();
	for (const tip of document.querySelectorAll("[data-slot='chart-tooltip']"))
		tip.remove();
});

const wait = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

const MONTHS = [
	{ month: "Jan", desktop: 186, mobile: 80 },
	{ month: "Feb", desktop: 305, mobile: 200 },
	{ month: "Mar", desktop: 237, mobile: 120 },
];
const SERIES = [
	{ key: "desktop", label: "Desktop" },
	{ key: "mobile", label: "Mobile" },
];
const BROWSERS = [
	{ browser: "chrome", visitors: 275 },
	{ browser: "safari", visitors: 200 },
	{ browser: "firefox", visitors: 25 },
];
const bar = {
	label: "Visitors",
	categoryKey: "month",
	data: MONTHS,
	series: SERIES,
} as const;

const status = (): string =>
	host.querySelector("[role='status']")?.textContent ?? "";
const press = (key: string): void => {
	host
		.querySelector("[data-slot='chart-plot']")
		?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
};

describe("charts in Chromium", () => {
	it("lays the server drawing out before any script runs", () => {
		host.innerHTML = renderToString(
			Chart({ ...bar, type: "bar", stacked: true }),
		);
		const plot = host.querySelector("[data-slot='chart-plot']");
		const box = plot?.getBoundingClientRect();
		expect(box?.width).toBeGreaterThan(300);
		expect(box?.height).toBeGreaterThan(100);
		const rects = [...host.querySelectorAll("[data-series='desktop'] rect")];
		expect(rects.length).toBe(3);
		expect(rects[1]?.getBoundingClientRect().height).toBeGreaterThan(
			rects[0]?.getBoundingClientRect().height ?? 0,
		);
		expect(host.querySelector("[style]")).toBeNull();
	});

	it("keeps the hidden table out of the layout but in the tree", () => {
		host.innerHTML = renderToString(Chart({ ...bar, type: "line" }));
		const table = host.querySelector("table");
		expect(
			table?.closest("figcaption")?.getBoundingClientRect().width,
		).toBeLessThanOrEqual(1);
		expect(table?.textContent).toContain("305");
	});

	it("resolves a theme colour through light-dark()", () => {
		dispose = render(
			ChartContainer({
				id: "t",
				config: {
					desktop: {
						label: "Desktop",
						theme: { light: "rgb(1, 2, 3)", dark: "rgb(4, 5, 6)" },
					},
				},
				children: Chart({
					...bar,
					type: "bar",
					config: {
						desktop: {
							theme: { light: "rgb(1, 2, 3)", dark: "rgb(4, 5, 6)" },
						},
					},
				}),
			}),
			host,
		);
		const rect = host.querySelector("[data-series='desktop'] rect");
		if (rect === null) throw new Error("no bar");
		expect(getComputedStyle(rect).fill).toBe("rgb(1, 2, 3)");
		document.documentElement.classList.add("dark");
		try {
			expect(getComputedStyle(rect).fill).toBe("rgb(4, 5, 6)");
		} finally {
			document.documentElement.classList.remove("dark");
		}
	});

	it("puts the tooltip beside the point the keyboard reached", async () => {
		dispose = render(Chart({ ...bar, type: "bar" }), host);
		press("ArrowRight");
		press("ArrowRight");
		await wait(30);
		expect(status()).toContain("Feb");
		const tip = host.querySelector<HTMLElement>("[data-slot='chart-tooltip']");
		expect(tip?.textContent).toContain("305");
		const plot = host
			.querySelector("[data-slot='chart-plot']")
			?.getBoundingClientRect();
		const at = tip?.getBoundingClientRect();
		expect(at?.left).toBeGreaterThan(plot?.left ?? 0);
		expect(at?.right).toBeLessThan((plot?.right ?? 0) + 1);
	});

	it("reaches the slice of a pie under the real pointer", async () => {
		dispose = render(
			PieChart({
				data: BROWSERS,
				dataKey: "visitors",
				nameKey: "browser",
				label: "Browsers",
			}),
			host,
		);
		const slice = host.querySelectorAll("[data-slot='chart-slices'] path")[1];
		const box = slice?.getBoundingClientRect();
		slice?.dispatchEvent(
			new PointerEvent("pointermove", {
				bubbles: true,
				clientX: (box?.left ?? 0) + (box?.width ?? 0) / 2,
				clientY: (box?.top ?? 0) + (box?.height ?? 0) / 2,
			}),
		);
		await wait(30);
		expect(status()).toContain("safari: 200");
	});

	it("draws the donut centre inside the hole", () => {
		host.innerHTML = renderToString(
			PieChart({
				data: BROWSERS,
				dataKey: "visitors",
				nameKey: "browser",
				label: "Browsers",
				innerRadius: 0.6,
				centerValue: "500",
				centerLabel: "Visitors",
			}),
		);
		const centre = host
			.querySelector("[data-slot='chart-centre']")
			?.getBoundingClientRect();
		const plot = host
			.querySelector("[data-slot='chart-plot']")
			?.getBoundingClientRect();
		expect(centre).toBeDefined();
		const cx = (centre?.left ?? 0) + (centre?.width ?? 0) / 2;
		const px = (plot?.left ?? 0) + (plot?.width ?? 0) / 2;
		expect(Math.abs(cx - px)).toBeLessThan(2);
	});

	it("walks a radar and a radial with the arrows", async () => {
		dispose = render(
			RadarChart({
				data: MONTHS,
				series: SERIES,
				categoryKey: "month",
				label: "Months",
			}),
			host,
		);
		press("ArrowRight");
		await wait(30);
		expect(status()).toContain("Jan");
		dispose();
		dispose = render(
			RadialChart({
				data: BROWSERS,
				dataKey: "visitors",
				nameKey: "browser",
				label: "Browsers",
			}),
			host,
		);
		press("ArrowRight");
		await wait(30);
		expect(status()).toContain("chrome");
	});

	it("lays horizontal bars out with the categories on the left", () => {
		host.innerHTML = renderToString(
			Chart({ ...bar, type: "bar", layout: "vertical" }),
		);
		const first = host
			.querySelector("[data-slot='chart-category-axis'] text")
			?.getBoundingClientRect();
		const rect = host
			.querySelector("[data-series='desktop'] rect")
			?.getBoundingClientRect();
		expect(first?.right).toBeLessThanOrEqual((rect?.left ?? 0) + 1);
		expect(rect?.width).toBeGreaterThan(50);
	});
});

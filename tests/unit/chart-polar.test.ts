/**
 * Pie, donut, radar and radial charts: drawn on the server, read by keyboard
 * and by pointer, with a table of the same numbers.
 */

import { hydrate, renderToString, resetIds } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	PieChart,
	type PieChartProps,
	RadarChart,
	type RadarChartProps,
	RadialChart,
	type RadialChartProps,
} from "../../src/organisms/ChartPolar.js";
import { mount } from "./helpers.js";

const BROWSERS = [
	{ browser: "chrome", visitors: 275 },
	{ browser: "safari", visitors: 200 },
	{ browser: "firefox", visitors: 25 },
];
const CONFIG = {
	chrome: { label: "Chrome", color: "#111111" },
	safari: { label: "Safari" },
};

function pie(overrides: Partial<PieChartProps> = {}): PieChartProps {
	return {
		data: BROWSERS,
		dataKey: "visitors",
		nameKey: "browser",
		label: "Browsers",
		...overrides,
	};
}
const MONTHS = [
	{ month: "Jan", desktop: 186, mobile: 80 },
	{ month: "Feb", desktop: 305, mobile: 200 },
	{ month: "Mar", desktop: 237, mobile: 120 },
	{ month: "Apr", desktop: 73, mobile: 190 },
];
function radar(overrides: Partial<RadarChartProps> = {}): RadarChartProps {
	return {
		data: MONTHS,
		series: [
			{ key: "desktop", label: "Desktop" },
			{ key: "mobile", label: "Mobile" },
		],
		categoryKey: "month",
		label: "Months",
		...overrides,
	};
}
function radial(overrides: Partial<RadialChartProps> = {}): RadialChartProps {
	return {
		data: BROWSERS,
		dataKey: "visitors",
		nameKey: "browser",
		label: "Browsers",
		...overrides,
	};
}

const serve = (template: ReturnType<typeof PieChart>): HTMLElement => {
	resetIds();
	const host = document.createElement("div");
	host.innerHTML = renderToString(template);
	return host;
};

afterEach(() => {
	document.body.innerHTML = "";
});

const press = (target: Element | null, key: string): void => {
	target?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
};
const status = (host: ParentNode): string =>
	host.querySelector("[role='status']")?.textContent ?? "";

describe("PieChart", () => {
	it("draws one slice per value on the server, with a title, a table and a legend", () => {
		const host = serve(PieChart(pie({ locale: "en-GB", config: CONFIG })));
		expect(
			host.querySelectorAll("[data-slot='chart-slices'] path"),
		).toHaveLength(3);
		expect(
			host.querySelector("[role='group']")?.getAttribute("aria-labelledby"),
		).toBe(host.querySelector(".sr-only")?.id);
		const rows = [...host.querySelectorAll("tbody tr")].map(
			(row) => row.textContent,
		);
		expect(rows[0]).toBe("Chrome27555%");
		expect(host.querySelector("caption")?.textContent).toBe("Browsers");
		expect(
			host.querySelector("[data-slot='chart-legend']")?.textContent,
		).toContain("Safari");
		expect(host.querySelector("[style]")).toBeNull();
	});

	it("colours from a datum's fill, then the config, then --chart-N", () => {
		const host = serve(
			PieChart(
				pie({
					data: [{ ...BROWSERS[0], fill: "red" }, ...BROWSERS.slice(1)],
					config: CONFIG,
				}),
			),
		);
		const fills = [
			...host.querySelectorAll("[data-slot='chart-slices'] path"),
		].map((p) => p.getAttribute("fill"));
		expect(fills).toEqual(["red", "var(--chart-2)", "var(--chart-3)"]);
		const configured = serve(PieChart(pie({ config: CONFIG })));
		expect(
			configured
				.querySelector("[data-slot='chart-slices'] path")
				?.getAttribute("fill"),
		).toBe("#111111");
	});

	it("is a donut with an inner radius, and writes the centre label", () => {
		const donut = serve(
			PieChart(
				pie({ innerRadius: 0.6, centerValue: "500", centerLabel: "Visitors" }),
			),
		);
		expect(
			donut
				.querySelector("[data-slot='chart-centre']")
				?.textContent?.replace(/\s+/g, ""),
		).toBe("500Visitors");
		const d =
			donut
				.querySelector("[data-slot='chart-slices'] path")
				?.getAttribute("d") ?? "";
		expect(d.match(/A/g)).toHaveLength(2);
		const flat = serve(PieChart(pie()));
		expect(
			flat.querySelector("[data-slot='chart-slices'] path")?.getAttribute("d"),
		).toContain("M100,100");
		expect(flat.querySelector("[data-slot='chart-centre']")).toBeNull();
	});

	it("keeps a half pie within its angles", () => {
		const host = serve(PieChart(pie({ startAngle: -90, endAngle: 90 })));
		const first =
			host
				.querySelector("[data-slot='chart-slices'] path")
				?.getAttribute("d") ?? "";
		expect(first.startsWith("M100,100 L8,100")).toBe(true);
	});

	it("leaves a zero slice out of the drawing but keeps it in the table", () => {
		const host = serve(
			PieChart(pie({ data: [...BROWSERS, { browser: "edge", visitors: 0 }] })),
		);
		expect(
			host.querySelectorAll("[data-slot='chart-slices'] path"),
		).toHaveLength(3);
		expect(host.querySelectorAll("tbody tr")).toHaveLength(4);
	});

	it("writes values or names around the drawing, and pushes out the highlighted slice", () => {
		const host = serve(PieChart(pie({ labels: "name", highlight: "safari" })));
		expect(
			[...host.querySelectorAll("[data-slot='chart-labels'] text")].map(
				(t) => t.textContent,
			),
		).toContain("chrome");
		expect(
			host.querySelectorAll("[data-slot='chart-slices'] path[transform]"),
		).toHaveLength(1);
	});

	it("is read slice by slice with the arrow keys, announcing the value and share", () => {
		const view = mount(PieChart(pie({ locale: "en-GB" })));
		const plot = view.host.querySelector("[data-slot='chart-plot']");
		press(plot, "ArrowRight");
		expect(status(view.host)).toBe("chrome: 275 (55%)");
		expect(
			document.querySelector("[data-slot='chart-tooltip']")?.textContent,
		).toContain("275");
		expect(
			view.host.querySelector("[data-slot='chart-marker'] path"),
		).not.toBeNull();
		press(plot, "ArrowLeft");
		expect(status(view.host)).toBe("firefox: 25 (5%)");
		press(plot, "Home");
		expect(status(view.host)).toContain("chrome");
		press(plot, "End");
		expect(status(view.host)).toContain("firefox");
		press(plot, "Escape");
		expect(status(view.host)).toBe("");
		expect(document.querySelector("[data-slot='chart-tooltip']")).toBeNull();
		view.dispose();
	});

	it("points at the slice under the pointer", () => {
		const view = mount(PieChart(pie({ locale: "en-GB" })));
		const slice = view.host.querySelectorAll(
			"[data-slot='chart-slices'] path",
		)[1];
		slice?.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
		expect(status(view.host)).toContain("safari: 200");
		view.host
			.querySelector("[data-slot='chart-plot']")
			?.dispatchEvent(new PointerEvent("pointerleave"));
		expect(status(view.host)).toBe("");
		view.dispose();
	});

	it("hydrates the server's drawing without doubling it", () => {
		const host = document.createElement("div");
		document.body.appendChild(host);
		resetIds();
		host.innerHTML = renderToString(PieChart(pie()));
		hydrate(host, () => PieChart(pie()));
		expect(host.querySelectorAll("[data-slot='chart']")).toHaveLength(1);
		press(host.querySelector("[data-slot='chart-plot']"), "ArrowRight");
		expect(status(host)).toContain("chrome");
	});
});

describe("RadarChart", () => {
	it("draws a grid, an axis per category and a polygon per series", () => {
		const host = serve(RadarChart(radar()));
		expect(host.querySelectorAll("[data-series]")).toHaveLength(2);
		expect(host.querySelectorAll("[data-slot='chart-axes'] text")).toHaveLength(
			4,
		);
		expect(
			[...host.querySelectorAll("[data-slot='chart-axes'] text")].map(
				(t) => t.textContent,
			),
		).toEqual(["Jan", "Feb", "Mar", "Apr"]);
		expect(
			host.querySelectorAll("[data-slot='chart-grid'] path").length,
		).toBeGreaterThan(2);
		const polygon =
			host.querySelector("[data-series='desktop'] path")?.getAttribute("d") ??
			"";
		expect(polygon.match(/L/g)).toHaveLength(3);
		expect(host.querySelector("[style]")).toBeNull();
	});

	it("takes a circle grid, none, a filled grid, and lines only", () => {
		expect(
			serve(RadarChart(radar({ grid: "circle" })))
				.querySelector("[data-slot='chart-grid'] path")
				?.getAttribute("d"),
		).toContain("a");
		expect(
			serve(RadarChart(radar({ grid: "none" }))).querySelector(
				"[data-slot='chart-grid']",
			),
		).toBeNull();
		expect(
			serve(RadarChart(radar({ gridFill: true }))).querySelector(
				"[data-slot='chart-grid'] path[fill='var(--muted)']",
			),
		).not.toBeNull();
		const lines = serve(RadarChart(radar({ filled: false })));
		expect(
			lines.querySelector("[data-series='desktop'] path")?.getAttribute("fill"),
		).toBe("none");
		expect(
			serve(RadarChart(radar({ radialLines: false }))).querySelectorAll(
				"[data-slot='chart-plot'] line",
			).length,
		).toBe(4);
	});

	it("draws dots on request, and skips a gap", () => {
		const data = [
			...MONTHS.slice(0, 3),
			{ month: "Apr", desktop: null, mobile: 190 },
		];
		const host = serve(RadarChart(radar({ data, dots: true })));
		expect(
			host.querySelectorAll("[data-series='desktop'] circle"),
		).toHaveLength(3);
		// The second series has a shape of its own.
		expect(
			host.querySelectorAll("[data-series='mobile'] svg path"),
		).toHaveLength(4);
		expect(host.querySelector("tbody tr:last-child td")?.textContent).toBe("—");
	});

	it("is read axis by axis, with every series' value", () => {
		const view = mount(RadarChart(radar({ locale: "en-GB" })));
		const plot = view.host.querySelector("[data-slot='chart-plot']");
		press(plot, "ArrowRight");
		expect(status(view.host)).toBe("Jan — Desktop: 186, Mobile: 80");
		press(plot, "ArrowRight");
		expect(
			document.querySelector("[data-slot='chart-tooltip']")?.textContent,
		).toContain("305");
		expect(
			view.host.querySelectorAll(
				"[data-slot='chart-marker'] :is(circle, path)",
			),
		).toHaveLength(2);
		press(plot, "End");
		press(plot, "ArrowRight");
		expect(status(view.host)).toContain("Jan");
		view.dispose();
	});
});

describe("RadialChart", () => {
	it("draws a ring per value with its empty track, the largest filling its turn", () => {
		const host = serve(RadialChart(radial()));
		expect(
			host.querySelectorAll("[data-slot='chart-rings'] path"),
		).toHaveLength(3);
		expect(
			host.querySelectorAll("[data-slot='chart-tracks'] path"),
		).toHaveLength(3);
		expect(
			host.querySelector("[data-slot='chart-legend']")?.textContent,
		).toContain("firefox");
		expect(host.querySelectorAll("tbody tr")).toHaveLength(3);
	});

	it("keeps its angles, writes centre text and a grid, and stops tracks", () => {
		const host = serve(
			RadialChart(
				radial({
					data: [BROWSERS[0] ?? {}],
					startAngle: 0,
					endAngle: 250,
					max: 550,
					centerValue: "275",
					centerLabel: "Visitors",
					grid: true,
					background: false,
				}),
			),
		);
		expect(host.querySelector("[data-slot='chart-tracks']")).toBeNull();
		expect(
			host
				.querySelector("[data-slot='chart-centre']")
				?.textContent?.replace(/\s+/g, ""),
		).toBe("275Visitors");
		expect(host.querySelectorAll("[data-slot='chart-grid'] path")).toHaveLength(
			1,
		);
		expect(host.querySelector("[data-slot='chart-legend']")).toBeNull();
	});

	it("stacks segments of one ring over a half turn", () => {
		const host = serve(
			RadialChart({
				data: [{ desktop: 1260, mobile: 570 }],
				series: [
					{ key: "desktop", label: "Desktop" },
					{ key: "mobile", label: "Mobile" },
				],
				label: "Visitors",
				startAngle: -90,
				endAngle: 90,
				locale: "en-GB",
			}),
		);
		expect(
			host.querySelectorAll("[data-slot='chart-rings'] path"),
		).toHaveLength(2);
		expect(
			host.querySelectorAll("[data-slot='chart-tracks'] path"),
		).toHaveLength(1);
		expect(host.querySelectorAll("tbody tr")).toHaveLength(2);
	});

	it("is read ring by ring", () => {
		const view = mount(
			RadialChart(radial({ locale: "en-GB", labels: "name" })),
		);
		expect(
			view.host.querySelectorAll("[data-slot='chart-labels'] text"),
		).toHaveLength(3);
		press(view.host.querySelector("[data-slot='chart-plot']"), "ArrowRight");
		expect(status(view.host)).toBe("chrome: 275");
		view.dispose();
	});
});

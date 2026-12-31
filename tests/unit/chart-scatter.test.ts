/**
 * The polar scatter chart: where its points land, its rings, the sweep, what is
 * read of it, and the server's markup being the hydrated one.
 */

import { hydrate, renderToString, resetIds } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	PolarScatterChart,
	type PolarScatterChartProps,
} from "../../src/organisms/ChartPolar.js";
import { disposeAll, mount } from "./helpers.js";

afterEach(disposeAll);

const DEADLINES = [
	{ name: "Tax return", angle: 180, radius: 1, kind: "admin" },
	{ name: "Rent", angle: 0, radius: 0.5, kind: "home" },
	{ name: "Insurance", angle: 90, radius: 0, kind: "home" },
];

function props(
	overrides: Partial<PolarScatterChartProps> = {},
): PolarScatterChartProps {
	return {
		label: "Deadlines",
		data: DEADLINES,
		series: [
			{ key: "home", label: "Home" },
			{ key: "admin", label: "Admin" },
		],
		angleKey: "angle",
		radiusKey: "radius",
		labelKey: "name",
		seriesKey: "kind",
		locale: "en-GB",
		...overrides,
	};
}

function serve(overrides: Partial<PolarScatterChartProps> = {}): HTMLElement {
	resetIds();
	const host = document.createElement("div");
	host.innerHTML = renderToString(PolarScatterChart(props(overrides)));
	return host;
}

const places = (host: ParentNode): (string | null)[] =>
	[...host.querySelectorAll("[data-slot='chart-points'] > g")].map((point) =>
		point.getAttribute("transform"),
	);

const press = (host: HTMLElement, key: string): void => {
	host
		.querySelector("[data-slot='chart-plot']")
		?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
};

const status = (host: HTMLElement): string =>
	host.querySelector("[role='status']")?.textContent ?? "";

describe("PolarScatterChart", () => {
	it("places each point by its angle, clockwise from the top, and its distance", () => {
		// In reading order: 0, 90 then 180 degrees, in a disc of radius 88.
		expect(places(serve())).toEqual([
			"translate(100 56)",
			"translate(100 100)",
			"translate(100 188)",
		]);
	});

	it("keeps a distance inside the disc and leaves out a point with no place", () => {
		const data = [
			{ name: "Far", angle: 90, radius: 3, kind: "home" },
			{ name: "No angle", radius: 0.5, kind: "home" },
			{ name: "Unknown", angle: 0, radius: 0.5, kind: "other" },
		];
		const host = serve({ data });
		expect(places(host)).toEqual(["translate(188 100)"]);
		expect(host.querySelectorAll("tbody tr")).toHaveLength(1);
	});

	it("gives each series its shape, on the disc and in the legend", () => {
		const host = serve();
		const shapeOf = (key: string): string | null | undefined =>
			host
				.querySelector(`[data-slot='chart-points'] [data-series='${key}'] path`)
				?.getAttribute("d");
		expect(shapeOf("home")).not.toBe(shapeOf("admin"));
		expect(
			[...host.querySelectorAll("[data-slot='chart-legend'] path")].map(
				(path) => path.getAttribute("d"),
			),
		).toEqual([shapeOf("home"), shapeOf("admin")]);
	});

	it("draws the rings with their labels written on them, or none", () => {
		const host = serve({
			rings: [0.5, 1],
			ringLabels: ["30 days", "6 months"],
		});
		expect(
			[...host.querySelectorAll("[data-slot='chart-grid'] circle")].map(
				(ring) => ring.getAttribute("r"),
			),
		).toEqual(["44", "88"]);
		expect(
			[...host.querySelectorAll("[data-slot='chart-ring-labels'] text")].map(
				(text) => `${text.textContent} ${text.getAttribute("y")}`,
			),
		).toEqual(["30 days 56", "6 months 12"]);
		const bare = serve({ grid: "none", ringLabels: ["30 days"] });
		expect(bare.querySelector("[data-slot='chart-grid']")).toBeNull();
		expect(
			bare.querySelector("[data-slot='chart-ring-labels'] text"),
		).toBeNull();
	});

	it("sweeps only when asked, with an animation reduced motion stops", () => {
		expect(serve().querySelector("[data-slot='chart-sweep']")).toBeNull();
		const turning = serve({ sweep: true }).querySelector(
			"[data-slot='chart-sweep'] > g",
		);
		expect(turning?.getAttribute("class")).toContain("animate-spin");
		expect(turning?.getAttribute("class")).toContain(
			"motion-reduce:animate-none",
		);
		expect(serve({ sweep: true }).querySelector("[style]")).toBeNull();
	});

	it("is walked from point to point by keyboard, with a tooltip", () => {
		const view = mount(PolarScatterChart(props()));
		press(view.host, "ArrowRight");
		expect(status(view.host)).toBe("Rent — Home: 50%, 0°");
		press(view.host, "ArrowRight");
		expect(status(view.host)).toBe("Insurance — Home: 0%, 90°");
		press(view.host, "End");
		expect(status(view.host)).toBe("Tax return — Admin: 100%, 180°");
		press(view.host, "ArrowRight");
		expect(status(view.host)).toBe("Rent — Home: 50%, 0°");
		press(view.host, "ArrowLeft");
		expect(
			view.host.querySelector("[data-slot='chart-tooltip']")?.textContent,
		).toContain("Tax return");
		press(view.host, "Escape");
		expect(status(view.host)).toBe("");
		expect(view.host.querySelector("[data-slot='chart-tooltip']")).toBeNull();
	});

	it("points at the point under the pointer", () => {
		const view = mount(PolarScatterChart(props()));
		view.host
			.querySelector("[data-chart-index='2'] circle")
			?.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
		expect(status(view.host)).toContain("Tax return");
	});

	it("has a summary and a table, with the caller's formats", () => {
		const host = serve({
			formatValue: (value) => `${Math.round(value * 180)} days`,
		});
		const ids = host
			.querySelector("[role='group']")
			?.getAttribute("aria-describedby")
			?.split(" ");
		expect(host.querySelector(`[id='${ids?.[0]}']`)?.textContent).toBe(
			"Polar scatter chart, 3 points. Home: 2, nearest the centre Insurance (0 days). Admin: 1, nearest the centre Tax return (180 days).",
		);
		expect(
			[...host.querySelectorAll("tbody tr:first-child > *")].map(
				(cell) => cell.textContent,
			),
		).toEqual(["Rent", "Home", "0°", "90 days"]);
		expect(serve({ data: [] }).textContent).toContain(
			"Polar scatter chart with no data.",
		);
	});

	it("takes a single series without a series key in the data", () => {
		const host = serve({
			data: [{ name: "A", angle: 0, radius: 1 }],
			series: [{ key: "all", label: "All" }],
			seriesKey: undefined,
		});
		expect(places(host)).toEqual(["translate(100 12)"]);
	});

	it("hydrates the server's markup without changing it", () => {
		const overrides = { sweep: true, ringLabels: ["a", "b", "c", "d"] };
		const host = serve(overrides);
		document.body.appendChild(host);
		const plain = (): string => host.innerHTML.replace(/<!--.*?-->/g, "");
		const before = plain();
		resetIds();
		const stop = hydrate(host, () => PolarScatterChart(props(overrides)));
		expect(plain()).toBe(before);
		press(host, "ArrowRight");
		expect(status(host)).toContain("Rent");
		stop();
		host.remove();
	});
});

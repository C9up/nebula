/**
 * The parts of a chart a Recharts chart may leave out, and the bar chart's
 * pointer, as shadcn's interactive bar chart shows them: no value axis, no
 * legend, and the pointed category's slot filled in muted under the bars.
 */

import { afterEach, describe, expect, it } from "vitest";
import { Chart, type ChartProps } from "../../src/organisms/Chart.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

function props(overrides: Partial<ChartProps> = {}): ChartProps {
	return {
		type: "bar",
		label: "Visitors",
		categoryKey: "date",
		data: [
			{ date: "Apr 1", desktop: 222 },
			{ date: "Apr 2", desktop: 97 },
			{ date: "Apr 3", desktop: 167 },
			{ date: "Apr 4", desktop: 242 },
		],
		series: [{ key: "desktop", label: "Desktop" }],
		...overrides,
	};
}

function plotOf(host: HTMLElement): HTMLElement {
	const plot = host.querySelector("[data-slot='chart-plot']");
	if (!(plot instanceof HTMLElement)) throw new Error("no plot");
	return plot;
}

describe("nebula > Chart options", () => {
	it("draws the value axis and the legend by default", () => {
		const view = mount(Chart(props()));
		expect(
			view.host.querySelector("[data-slot='chart-value-axis']"),
		).not.toBeNull();
		expect(
			view.host.querySelector("[data-slot='chart-legend']"),
		).not.toBeNull();
	});

	it("leaves them out on request, and keeps the gridlines", () => {
		const view = mount(Chart(props({ valueAxis: false, legend: false })));
		expect(
			view.host.querySelector("[data-slot='chart-value-axis']"),
		).toBeNull();
		expect(view.host.querySelector("[data-slot='chart-legend']")).toBeNull();
		expect(view.host.querySelectorAll("line").length).toBeGreaterThan(0);
	});

	it("fills the pointed category's slot under the bars", () => {
		const view = mount(Chart(props()));
		const plot = plotOf(view.host);
		plot.getBoundingClientRect = () =>
			DOMRect.fromRect({ x: 0, width: 400, height: 240 });
		plot.dispatchEvent(new PointerEvent("pointermove", { clientX: 150 }));
		const band = view.host.querySelector("[data-slot='chart-marker'] rect");
		expect(band?.getAttribute("x")).toBe("25%");
		expect(band?.getAttribute("width")).toBe("25%");
		expect(band?.getAttribute("fill")).toBe("var(--muted)");
		// Under the bars: drawn before the series.
		const series = view.host.querySelector("[data-series='desktop']");
		expect(
			band !== null &&
				series !== null &&
				(band.compareDocumentPosition(series) &
					Node.DOCUMENT_POSITION_FOLLOWING) !==
					0,
		).toBe(true);
		expect(
			view.host.querySelector("[data-slot='chart-marker'] line"),
		).toBeNull();
	});
});

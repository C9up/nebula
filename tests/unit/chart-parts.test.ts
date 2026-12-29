/**
 * The parts of a chart under shadcn's names: the container with its config,
 * the tooltip and its content, the legend and its content.
 */

import {
	renderToString,
	resetIds,
	type TemplateResult,
	html as tpl,
} from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import type { Child } from "../../src/lib/children.js";
import {
	type ChartConfig,
	ChartContainer,
	ChartLegend,
	ChartLegendContent,
	ChartTooltip,
	ChartTooltipContent,
	chartColor,
	chartShape,
	chartStyleVariables,
} from "../../src/organisms/ChartParts.js";
import { mount } from "./helpers.js";

const CONFIG: ChartConfig = {
	desktop: { label: "Desktop", color: "#112233" },
	mobile: { label: "Mobile", theme: { light: "#aabbcc", dark: "#334455" } },
};

const html = (template: TemplateResult | Child): HTMLElement => {
	resetIds();
	const host = document.createElement("div");
	host.innerHTML = renderToString(tpl`${template}`);
	return host;
};

afterEach(() => {
	document.body.innerHTML = "";
});

describe("chartColor", () => {
	it("takes the config's colour, its two themes, or --chart-N by position", () => {
		expect(chartColor(CONFIG, "desktop", 0)).toBe("#112233");
		expect(chartColor(CONFIG, "mobile", 1)).toBe(
			"light-dark(#aabbcc, #334455)",
		);
		expect(chartColor(CONFIG, "other", 2)).toBe("var(--chart-3)");
		expect(chartColor(undefined, "x", 6)).toBe("var(--chart-2)");
	});

	it("writes --color-<key> for one theme", () => {
		expect(chartStyleVariables(CONFIG, "dark")).toEqual({
			"--color-desktop": "#112233",
			"--color-mobile": "#334455",
		});
	});

	it("gives each series its own shape, starting over after six", () => {
		const shapes = [0, 1, 2, 3, 4, 5].map(chartShape);
		expect(new Set(shapes).size).toBe(6);
		expect(chartShape(6)).toBe(chartShape(0));
	});
});

describe("ChartContainer", () => {
	it("holds its children, sets the colour scheme and the config's variables", () => {
		const view = mount(
			ChartContainer({ id: "t", config: CONFIG, children: "inside" }),
		);
		const box = view.host.querySelector<HTMLElement>(
			"[data-slot='chart-container']",
		);
		expect(box?.textContent).toBe("inside");
		expect(box?.getAttribute("data-chart")).toBe("chart-t");
		expect(box?.className).toContain("dark:[color-scheme:dark]");
		expect(box?.style.getPropertyValue("--color-desktop")).toBe("#112233");
		expect(box?.hasAttribute("style")).toBe(true); // set through the CSSOM, after mount
		view.dispose();
	});

	it("writes no style attribute on the server", () => {
		const host = html(ChartContainer({ config: CONFIG, children: "x" }));
		expect(host.querySelector("[style]")).toBeNull();
	});
});

describe("ChartTooltipContent", () => {
	const payload = [
		{ name: "desktop", dataKey: "desktop", value: 186, color: "red" },
		{ name: "mobile", dataKey: "mobile", value: 80, color: "blue" },
	];

	it("writes the label, then a row per entry with its configured name and value", () => {
		const host = html(
			ChartTooltipContent({ payload, label: "January", config: CONFIG }),
		);
		const text = host.textContent ?? "";
		expect(text).toContain("January");
		expect(text).toContain("Desktop");
		expect(text).toContain("186");
		expect(text).toContain("Mobile");
		expect(
			host.querySelectorAll("[data-slot='chart-tooltip-content'] svg"),
		).toHaveLength(2);
	});

	it("leaves out the label, the indicator, and the entries typed none", () => {
		const host = html(
			ChartTooltipContent({
				payload: [...payload, { name: "hidden", value: 1, type: "none" }],
				label: "January",
				hideLabel: true,
				hideIndicator: true,
			}),
		);
		expect(host.textContent).not.toContain("January");
		expect(host.textContent).not.toContain("hidden");
		expect(host.querySelector("svg")).toBeNull();
	});

	it("formats labels and values, and takes a custom row formatter", () => {
		const host = html(
			ChartTooltipContent({
				payload,
				label: "jan",
				labelFormatter: (label) => `Month ${label}`,
				formatValue: (value) => `${value} visits`,
			}),
		);
		expect(host.textContent).toContain("Month jan");
		expect(host.textContent).toContain("186 visits");
		const custom = html(
			ChartTooltipContent({
				payload,
				formatter: (value, name) => `${name}=${value}`,
			}),
		);
		expect(custom.textContent).toContain("desktop=186");
	});

	it("nests the label with a line indicator when there is one entry", () => {
		const host = html(
			ChartTooltipContent({
				payload: [payload[0] ?? {}],
				label: "January",
				indicator: "line",
			}),
		);
		expect(
			host.querySelector("[data-slot='chart-tooltip-content']")?.textContent,
		).toContain("January");
		expect(host.querySelector("line")).not.toBeNull();
	});

	it("returns nothing for an empty payload", () => {
		expect(ChartTooltipContent({ payload: [] })).toBeNull();
	});
});

describe("ChartTooltip", () => {
	it("is hidden from assistive technology, placed through the CSSOM, and flips at the edges", () => {
		const view = mount(ChartTooltip({ x: 0.9, y: 0.25, content: "tip" }));
		const tip = view.host.querySelector<HTMLElement>(
			"[data-slot='chart-tooltip']",
		);
		expect(tip?.getAttribute("aria-hidden")).toBe("true");
		expect(tip?.style.left).toBe("90%");
		expect(tip?.style.top).toBe("25%");
		expect(tip?.className).toContain("-translate-x-full");
		view.dispose();
		expect(
			html(
				ChartTooltip({ x: 0.5, active: false, content: "tip" }),
			).querySelector("[data-slot='chart-tooltip']"),
		).toBeNull();
		expect(
			html(ChartTooltip({ x: 0.5, content: "tip" })).querySelector("[style]"),
		).toBeNull();
	});
});

describe("ChartLegend", () => {
	const payload = [
		{ value: "desktop", dataKey: "desktop", color: "red" },
		{ value: "mobile", dataKey: "mobile", color: "blue" },
	];

	it("lists each series as an item with its name as text and its own shape", () => {
		const host = html(ChartLegendContent({ payload, config: CONFIG }));
		const items = [...host.querySelectorAll("li")];
		expect(items.map((item) => item.textContent?.trim())).toEqual([
			"Desktop",
			"Mobile",
		]);
		const shapes = items.map((item) =>
			item.querySelector("path")?.getAttribute("d"),
		);
		expect(shapes[0]).not.toBe(shapes[1]);
	});

	it("hides the icons, hangs at the top, and takes a custom body", () => {
		const host = html(
			ChartLegendContent({ payload, hideIcon: true, verticalAlign: "top" }),
		);
		expect(host.querySelector("svg")).toBeNull();
		expect(host.querySelector("ul")?.className).toContain("pb-3");
		const custom = html(
			ChartLegend({
				payload,
				content: (props) => tpl`n=${props.payload.length}`,
			}),
		);
		expect(custom.textContent).toBe("n=2");
	});

	it("is nothing without entries", () => {
		expect(ChartLegendContent({ payload: [] })).toBeNull();
	});
});

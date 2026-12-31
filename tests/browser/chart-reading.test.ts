/// <reference types="@vitest/browser-playwright" />
/**
 * What only a browser shows of the charts: the dashes and patterns as painted,
 * the sweep turning round the middle of the disc and stopping under reduced
 * motion.
 */

import "../../nebula.css";
import { hydrate, render, renderToString, resetIds } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cdp } from "vitest/browser";
import { Chart } from "../../src/organisms/Chart.js";
import { PieChart, PolarScatterChart } from "../../src/organisms/ChartPolar.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
	host = document.createElement("div");
	host.style.width = "400px";
	document.body.appendChild(host);
});

afterEach(async () => {
	dispose?.();
	dispose = undefined;
	host.remove();
	await cdp().send("Emulation.setEmulatedMedia", { features: [] });
});

const MONTHS = [
	{ month: "Jan", desktop: 186, mobile: 80 },
	{ month: "Feb", desktop: 305, mobile: 200 },
];
const SERIES = [
	{ key: "desktop", label: "Desktop" },
	{ key: "mobile", label: "Mobile" },
];
const bar = {
	label: "Visitors",
	categoryKey: "month",
	data: MONTHS,
	series: SERIES,
	type: "bar",
} as const;

const scatter = () =>
	PolarScatterChart({
		label: "Deadlines",
		data: [{ name: "Rent", angle: 90, radius: 0.5 }],
		series: [{ key: "home", label: "Home" }],
		angleKey: "angle",
		radiusKey: "radius",
		labelKey: "name",
		rings: [0.5, 1],
		ringLabels: ["30 days", "6 months"],
		sweep: true,
	});

const box = (selector: string): DOMRect => {
	const node = host.querySelector(selector);
	if (node === null) throw new Error(`no ${selector}`);
	return node.getBoundingClientRect();
};

describe("charts told apart and read, in Chromium", () => {
	it("lays each pattern exactly on its bar, unstretched", () => {
		dispose = render(Chart(bar), host);
		const drawn = [...host.querySelectorAll("[data-series='mobile'] rect")];
		const laid = [
			...host.querySelectorAll("[data-slot='chart-patterns'] > g[fill] rect"),
		];
		expect(laid).toHaveLength(drawn.length);
		drawn.forEach((rect, index) => {
			const a = rect.getBoundingClientRect();
			const b = laid[index]?.getBoundingClientRect();
			expect(Math.abs(a.x - (b?.x ?? 0))).toBeLessThan(1);
			expect(Math.abs(a.width - (b?.width ?? 0))).toBeLessThan(1);
			expect(Math.abs(a.height - (b?.height ?? 0))).toBeLessThan(1);
		});
		const fill = laid[0]?.parentElement?.getAttribute("fill") ?? "";
		expect(host.querySelector(fill.slice(4, -1))?.tagName).toBe("pattern");
	});

	it("shows a slice's pattern without taking the pointer from it", () => {
		dispose = render(
			PieChart({
				label: "Browsers",
				data: [
					{ browser: "chrome", visitors: 1 },
					{ browser: "safari", visitors: 1 },
				],
				dataKey: "visitors",
				nameKey: "browser",
			}),
			host,
		);
		const slice = box("[data-chart-index='1']");
		const hit = document.elementFromPoint(
			slice.x + slice.width / 2,
			slice.y + slice.height / 2,
		);
		expect(hit?.getAttribute("data-chart-index")).toBe("1");
	});

	it("turns the sweep round the middle of the disc, and not under reduced motion", async () => {
		resetIds();
		host.innerHTML = renderToString(scatter());
		const before = box("[data-slot='chart-plot']");
		resetIds();
		dispose = hydrate(host, scatter);
		const after = box("[data-slot='chart-plot']");
		expect([after.width, after.height]).toEqual([before.width, before.height]);

		const turning = host.querySelector("[data-slot='chart-sweep'] > g");
		if (turning === null) throw new Error("no sweep");
		expect(getComputedStyle(turning).animationName).toBe("spin");
		// Held at half a turn: the wedge starts 60 degrees before the top, so it
		// now lies below the middle, and no further from it than the radius.
		const [animation] = turning.getAnimations();
		if (animation === undefined) throw new Error("no animation");
		animation.pause();
		const duration = Number(animation.effect?.getComputedTiming().duration);
		animation.currentTime = duration / 2;
		const disc = box("[data-slot='chart-grid'] circle:last-child");
		const wedge = box("[data-slot='chart-sweep'] path");
		const middle = { x: disc.x + disc.width / 2, y: disc.y + disc.height / 2 };
		expect(Math.abs(wedge.y - middle.y)).toBeLessThan(2);
		expect(Math.abs(wedge.x - middle.x)).toBeLessThan(2);
		expect(wedge.bottom).toBeLessThanOrEqual(disc.bottom + 1);

		await cdp().send("Emulation.setEmulatedMedia", {
			features: [{ name: "prefers-reduced-motion", value: "reduce" }],
		});
		expect(getComputedStyle(turning).animationName).toBe("none");
	});

	it("writes each ring's label on its ring", () => {
		dispose = render(scatter(), host);
		const rings = [...host.querySelectorAll("[data-slot='chart-grid'] circle")];
		const labels = [
			...host.querySelectorAll("[data-slot='chart-ring-labels'] text"),
		];
		rings.forEach((ring, index) => {
			const label = labels[index]?.getBoundingClientRect();
			const top = ring.getBoundingClientRect().top;
			expect(label?.top).toBeLessThan(top);
			expect(label?.bottom).toBeGreaterThan(top);
		});
	});
});

/**
 * The tones of a Badge in Chromium: the contrast of their text on their tinted
 * background over the page, from the computed colours, in both themes, and the
 * shape of each dot.
 */

import "../../nebula.css";
import { html, renderToString } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import { Badge } from "../../src/atoms/Badge.js";

const STATES = ["success", "warning", "info", "neutral"] as const;

/** `destructive` is the failure tone: it has a dot shape like the others. */
const TONES = [...STATES, "destructive"] as const;

let host: HTMLElement | undefined;

afterEach(() => {
	host?.remove();
	document.documentElement.classList.remove("dark");
});

function show(markup: string): HTMLElement {
	host = document.createElement("div");
	host.innerHTML = markup;
	document.body.appendChild(host);
	return host;
}

/**
 * The sRGB pixel the colours make, painted one over the other as the browser
 * composites them: computed values come back as oklch or oklab.
 */
function painted(...colours: string[]): [number, number, number] {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = 1;
	const context = canvas.getContext("2d");
	if (context === null) throw new Error("no canvas");
	for (const colour of ["white", ...colours]) {
		context.fillStyle = colour;
		context.fillRect(0, 0, 1, 1);
	}
	const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data;
	return [r, g, b];
}

function luminance([r, g, b]: [number, number, number]): number {
	const linear = (channel: number): number => {
		const value = channel / 255;
		return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

describe.each(["light", "dark"])("Badge tones, %s", (theme) => {
	it.each(STATES)("writes %s at 4.5:1 or more", (variant) => {
		document.documentElement.classList.toggle("dark", theme === "dark");
		const root = show(
			`<div class="bg-background">${renderToString(Badge({ variant, children: "State" }))}</div>`,
		);
		const badge = root.querySelector<HTMLElement>("[data-slot=badge]");
		if (badge?.parentElement == null) throw new Error("no badge");
		const page = getComputedStyle(badge.parentElement).backgroundColor;
		const style = getComputedStyle(badge);
		const behind = painted(page, style.backgroundColor);
		const text = painted(page, style.backgroundColor, style.color);
		const [low = 0, high = 0] = [luminance(behind), luminance(text)].sort(
			(a, b) => a - b,
		);
		const ratio = (high + 0.05) / (low + 0.05);
		expect(behind).not.toEqual(painted(page));
		expect(ratio).toBeGreaterThanOrEqual(4.5);
	});
});

describe("Badge dot", () => {
	it("takes a shape of its own for each state", () => {
		const root = show(
			renderToString(
				html`${TONES.map((variant) =>
					Badge({ variant, dot: true, children: variant }),
				)}`,
			),
		);
		const shapes = [
			...root.querySelectorAll<HTMLElement>("[data-slot=badge-dot]"),
		].map((dot) => {
			const style = getComputedStyle(dot);
			const filled = style.backgroundColor !== "rgba(0, 0, 0, 0)";
			return [
				dot.offsetWidth,
				dot.offsetHeight,
				style.borderTopLeftRadius === "0px",
				style.rotate,
				filled,
			].join(" ");
		});
		expect(shapes).toHaveLength(TONES.length);
		expect(new Set(shapes).size).toBe(TONES.length);
	});
});

import { describe, expect, it } from "vitest";
import {
	type ColorFormat,
	formatColor,
	hsvaToRgba,
	oklchToRgba,
	parseColor,
	type Rgba,
	rgbaToHsva,
	rgbaToOklch,
	sameColor,
} from "../../src/lib/color.js";

const RED: Rgba = { r: 255, g: 0, b: 0, a: 1 };

/** The colour as `#rrggbbaa`-style text, for comparisons that ignore float noise. */
function hexOf(text: string): string | undefined {
	const color = parseColor(text);
	return color === undefined ? undefined : formatColor(color, "hex");
}

describe("parseColor", () => {
	it("reads every hex length, with or without the #", () => {
		expect(parseColor("#f00")).toEqual(RED);
		expect(parseColor("#F00")).toEqual(RED);
		expect(parseColor("ff0000")).toEqual(RED);
		expect(parseColor("#ff000080")).toEqual({ ...RED, a: 128 / 255 });
		expect(parseColor("#f008")).toEqual({ ...RED, a: 136 / 255 });
		expect(parseColor("  #3B82F6  ")).toEqual({ r: 59, g: 130, b: 246, a: 1 });
	});

	it("reads rgb() with commas or spaces, percentages and an alpha", () => {
		expect(parseColor("rgb(255, 0, 0)")).toEqual(RED);
		expect(parseColor("rgba(255, 0, 0, 0.5)")).toEqual({ ...RED, a: 0.5 });
		expect(parseColor("rgb(255 0 0 / 50%)")).toEqual({ ...RED, a: 0.5 });
		expect(parseColor("rgb(100% 0% 0%)")).toEqual(RED);
		// Out of range is clamped, as a browser does.
		expect(parseColor("rgb(300 -4 0 / 2)")).toEqual(RED);
	});

	it("reads hsl() with any angle unit", () => {
		expect(hexOf("hsl(0 100% 50%)")).toBe("#ff0000");
		expect(hexOf("hsl(120, 100%, 25%)")).toBe("#008000");
		expect(hexOf("hsla(240, 100%, 50%, 0.5)")).toBe("#0000ff80");
		expect(hexOf("hsl(0.5turn 100% 50%)")).toBe("#00ffff");
		expect(hexOf("hsl(200grad 100% 50%)")).toBe("#00ffff");
		expect(hexOf("hsl(3.14159rad 100% 50%)")).toBe("#00ffff");
		expect(hexOf("hsl(217deg 91% 60%)")).toBe("#3c83f6");
		expect(hexOf("hsl(0 0% 100%)")).toBe("#ffffff");
	});

	it("reads oklch() with a percentage or a fraction for L", () => {
		expect(hexOf("oklch(62.8% 0.2577 29.23)")).toBe("#ff0000");
		expect(hexOf("oklch(0.628 0.2577 29.23)")).toBe("#ff0000");
		expect(hexOf("oklch(100% 0 0)")).toBe("#ffffff");
		expect(hexOf("oklch(0% 0 none)")).toBe("#000000");
		expect(hexOf("oklch(62.8% 0.2577 29.23 / 0.5)")).toBe("#ff000080");
	});

	it("refuses what is not a colour", () => {
		for (const text of [
			"",
			"#12",
			"#12345",
			"#ggg",
			"blue",
			"rgb(1 2)",
			"rgb(1, 2, 3, 4, 5)",
			"rgb(1 2 3 / 0.5 / 1)",
			"hsl(a b c)",
			"hsl(10% 50% 50%)",
			"rgb(1deg 2 3)",
			"oklch(50% 0.1)",
			"rgb(1 2 3",
		]) {
			expect(parseColor(text), text).toBeUndefined();
		}
	});
});

describe("formatColor", () => {
	it("writes each format, opaque", () => {
		const blue: Rgba = { r: 59, g: 130, b: 246, a: 1 };
		expect(formatColor(blue, "hex")).toBe("#3b82f6");
		expect(formatColor(blue, "rgb")).toBe("rgb(59 130 246)");
		expect(formatColor(RED, "hsl")).toBe("hsl(0 100% 50%)");
		expect(formatColor(RED, "oklch")).toBe("oklch(62.8% 0.2577 29.23)");
	});

	it("writes the alpha only when translucent", () => {
		const half: Rgba = { ...RED, a: 0.5 };
		expect(formatColor(half, "hex")).toBe("#ff000080");
		expect(formatColor(half, "rgb")).toBe("rgb(255 0 0 / 0.5)");
		expect(formatColor(half, "hsl")).toBe("hsl(0 100% 50% / 0.5)");
		expect(formatColor(half, "oklch")).toBe("oklch(62.8% 0.2577 29.23 / 0.5)");
	});

	it("gives a grey no hue and no chroma noise", () => {
		const grey: Rgba = { r: 128, g: 128, b: 128, a: 1 };
		expect(formatColor(grey, "hsl")).toBe("hsl(0 0% 50.2%)");
		expect(formatColor(grey, "oklch")).toMatch(/^oklch\([\d.]+% 0 0\)$/);
	});

	it("reads back as the same 8-bit colour in every format", () => {
		const formats: ColorFormat[] = ["hex", "rgb", "hsl", "oklch"];
		// A fixed walk over the cube, so a failure is reproducible.
		for (let r = 0; r <= 255; r += 17) {
			for (let g = 3; g <= 255; g += 36) {
				for (let b = 7; b <= 255; b += 41) {
					const color: Rgba = { r, g, b, a: 1 };
					for (const format of formats) {
						const text = formatColor(color, format);
						const back = parseColor(text);
						expect(back, text).toBeDefined();
						if (back !== undefined)
							expect(sameColor(back, color), `${text} ← ${r} ${g} ${b}`).toBe(
								true,
							);
					}
				}
			}
		}
	});
});

describe("HSV and OKLCH conversions", () => {
	it("turns HSV into RGB", () => {
		expect(
			formatColor(hsvaToRgba({ h: 210, s: 100, v: 100, a: 1 }), "hex"),
		).toBe("#0080ff");
		expect(hsvaToRgba({ h: 0, s: 0, v: 0, a: 1 })).toEqual({
			r: 0,
			g: 0,
			b: 0,
			a: 1,
		});
		expect(
			formatColor(hsvaToRgba({ h: 360, s: 100, v: 100, a: 1 }), "hex"),
		).toBe("#ff0000");
	});

	it("turns RGB into HSV, and back", () => {
		const hsva = rgbaToHsva({ r: 59, g: 130, b: 246, a: 0.4 });
		expect(hsva.h).toBeCloseTo(217.2, 1);
		expect(hsva.s).toBeCloseTo(76.0, 1);
		expect(hsva.v).toBeCloseTo(96.5, 1);
		expect(hsva.a).toBe(0.4);
		expect(formatColor(hsvaToRgba(hsva), "hex")).toBe("#3b82f666");
	});

	it("keeps the previous hue on a grey and the previous saturation on black", () => {
		expect(
			rgbaToHsva({ r: 50, g: 50, b: 50, a: 1 }, { h: 210, s: 40 }),
		).toEqual({ h: 210, s: 0, v: (50 / 255) * 100, a: 1 });
		expect(rgbaToHsva({ r: 0, g: 0, b: 0, a: 1 }, { h: 210, s: 40 })).toEqual({
			h: 210,
			s: 40,
			v: 0,
			a: 1,
		});
	});

	it("round-trips OKLCH", () => {
		const oklch = rgbaToOklch(RED);
		expect(oklch.l).toBeCloseTo(0.628, 3);
		expect(oklch.c).toBeCloseTo(0.2577, 3);
		expect(oklch.h).toBeCloseTo(29.23, 1);
		expect(sameColor(oklchToRgba(oklch), RED)).toBe(true);
	});

	it("clips an OKLCH colour outside sRGB", () => {
		const clipped = oklchToRgba({ l: 0.7, c: 0.4, h: 150, a: 1 });
		for (const channel of [clipped.r, clipped.g, clipped.b]) {
			expect(channel).toBeGreaterThanOrEqual(0);
			expect(channel).toBeLessThanOrEqual(255);
		}
	});
});

describe("sameColor", () => {
	it("compares at 8 bits per channel", () => {
		expect(
			sameColor({ r: 10.2, g: 0, b: 0, a: 1 }, { r: 10, g: 0, b: 0, a: 1 }),
		).toBe(true);
		expect(
			sameColor({ r: 11, g: 0, b: 0, a: 1 }, { r: 10, g: 0, b: 0, a: 1 }),
		).toBe(false);
		expect(sameColor({ ...RED, a: 0.5 }, RED)).toBe(false);
	});
});

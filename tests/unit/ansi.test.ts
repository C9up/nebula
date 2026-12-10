/**
 * `lib/ansi.ts`: SGR codes read into styled runs, other sequences dropped,
 * and the classes a style becomes.
 */

import { describe, expect, it } from "vitest";
import {
	ansiClass,
	parseAnsi,
	rgbToAnsi,
	stripAnsi,
} from "../../src/lib/ansi.js";

const ESC = "\u001b";

describe("parseAnsi", () => {
	it("reads the 16 colours, bold and a reset", () => {
		expect(parseAnsi(`${ESC}[1;31merror${ESC}[0m: not found`)).toEqual([
			{ text: "error", fg: 1, bold: true },
			{ text: ": not found" },
		]);
		expect(parseAnsi(`${ESC}[92mok${ESC}[39m ${ESC}[44mbg${ESC}[49m`)).toEqual([
			{ text: "ok", fg: 10 },
			{ text: " " },
			{ text: "bg", bg: 4 },
		]);
	});

	it("reads 256 colours and RGB, with semicolons or colons", () => {
		expect(parseAnsi(`${ESC}[38;5;208mx`)).toEqual([{ text: "x", fg: 208 }]);
		expect(parseAnsi(`${ESC}[48;5;21mx`)).toEqual([{ text: "x", bg: 21 }]);
		expect(parseAnsi(`${ESC}[38;2;255;0;0mx`)).toEqual([
			{ text: "x", fg: 196 },
		]);
		expect(parseAnsi(`${ESC}[38:2::0:0:255mx`)).toEqual([
			{ text: "x", fg: 21 },
		]);
		expect(parseAnsi(`${ESC}[38:5:42;1mx`)).toEqual([
			{ text: "x", fg: 42, bold: true },
		]);
	});

	it("reads the other attributes and turns them off one by one", () => {
		expect(
			parseAnsi(`${ESC}[2;3;4;9;7ma${ESC}[22;23mb${ESC}[24;29;27mc`),
		).toEqual([
			{
				text: "a",
				dim: true,
				italic: true,
				underline: true,
				strike: true,
				inverse: true,
			},
			{ text: "b", underline: true, strike: true, inverse: true },
			{ text: "c" },
		]);
		expect(parseAnsi(`${ESC}[mplain`)).toEqual([{ text: "plain" }]);
	});

	it("drops other sequences, and keeps the last write of a carriage return", () => {
		expect(
			stripAnsi(
				`${ESC}[2K${ESC}[1Gdone ${ESC}]8;;https://x.dev${ESC}\\link${ESC}]8;;${ESC}\\`,
			),
		).toBe("done link");
		expect(stripAnsi(`${ESC}]0;title\u0007text`)).toBe("text");
		expect(stripAnsi("10%\r50%\r100%")).toBe("100%");
		expect(stripAnsi("line\r")).toBe("line");
		expect(parseAnsi(`10%\r${ESC}[32m100%`)).toEqual([{ text: "100%", fg: 2 }]);
	});

	it("joins runs of one style", () => {
		expect(parseAnsi(`${ESC}[31ma${ESC}[31mb`)).toEqual([
			{ text: "ab", fg: 1 },
		]);
	});
});

describe("rgbToAnsi", () => {
	it("finds the cube colour or the grey nearest", () => {
		expect(rgbToAnsi(0, 0, 0)).toBe(16);
		expect(rgbToAnsi(255, 255, 255)).toBe(231);
		expect(rgbToAnsi(128, 128, 128)).toBe(244);
		expect(rgbToAnsi(95, 135, 175)).toBe(67);
	});
});

describe("ansiClass", () => {
	it("gives themed base colours, palette classes, and no style", () => {
		expect(ansiClass({ fg: 1 })).toBe("text-red-700 dark:text-red-400");
		expect(ansiClass({ fg: 208, bg: 21 })).toBe("text-[#ff8700] bg-[#0000ff]");
		expect(ansiClass({ inverse: true })).toBe("text-background bg-foreground");
		expect(ansiClass({ fg: 2, inverse: true })).toBe(
			"text-background bg-green-600",
		);
		expect(ansiClass({ bold: true, underline: true, strike: true })).toBe(
			"font-bold [text-decoration-line:underline_line-through]",
		);
		expect(ansiClass({})).toBe("");
	});
});

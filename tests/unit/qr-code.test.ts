/**
 * The encoder is checked against symbols made by another one: each digest is
 * the SHA-256 of the matrix libqrencode 4.1.1 draws for the same bytes and
 * level. The cases are those where both pick the same mask (their penalty
 * scores differ a little, and any mask reads).
 */

import { createHash } from "node:crypto";
import { html, hydrate, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	encodeQr,
	type QrLevel,
	type QrMatrix,
	QrTextTooLongError,
} from "../../src/lib/qr.js";
import { QrCode } from "../../src/molecules/QrCode.js";
import { disposeAll, mount } from "./helpers.js";

afterEach(() => {
	disposeAll();
	document.body.innerHTML = "";
});

/** `length` letters drawn from `seed`, the same as when the digests were made. */
function letters(length: number, seed: number): string {
	const alphabet =
		"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ .,:/?&=-_";
	let state = seed;
	let out = "";
	for (let i = 0; i < length; i++) {
		state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
		out += alphabet[(state >> 16) % alphabet.length];
	}
	return out;
}

function rows({ size, isDark }: QrMatrix): string[] {
	return Array.from({ length: size }, (_, y) =>
		Array.from({ length: size }, (_, x) => (isDark(x, y) ? "1" : "0")).join(""),
	);
}

function digest(matrix: QrMatrix): string {
	return createHash("sha256")
		.update(rows(matrix).join("\n"))
		.digest("hex")
		.slice(0, 16);
}

/** Version, level, bytes that just fill it, digest. */
const FULL: [number, QrLevel, number, string][] = [
	[1, "M", 14, "08f154ca4d8178cb"],
	[1, "H", 7, "b9b5346765c569c3"],
	[2, "L", 32, "eb5f903ba7b29864"],
	[2, "Q", 20, "886d86aaf746aa7a"],
	[7, "M", 122, "36877159940b1bfb"],
	[7, "Q", 86, "e985c8c542c571d2"],
	[7, "H", 64, "6244df0a9ea806e3"],
	[10, "L", 271, "04daaebbe0861bf3"],
	[10, "Q", 151, "3671eedb11bec9d3"],
	[10, "H", 119, "bb2b67a0f6f2fd3a"],
	[25, "H", 535, "10a423595766fa63"],
	[26, "M", 1059, "1cefce87a9a6b052"],
	[32, "Q", 1112, "9be9d68599174bd0"],
	[40, "L", 2953, "b74bc56a52979bd9"],
	[40, "M", 2331, "3767f4a4083a6e6b"],
	[40, "H", 1273, "47ddebc7224b64fe"],
];

const UTF8: [QrLevel, string, string][] = [
	["M", "Héllo wörld — àéîõü ç", "773670474032b642"],
	["H", "Héllo wörld — àéîõü ç", "e564adecbad67b82"],
	["L", "QR 🚀 emoji 👩‍👩‍👧 ✓", "108bf6d85a2902ef"],
	["L", "日本語のテキスト".repeat(12), "872adc7f75a9246a"],
];

describe("nebula > encodeQr", () => {
	it.each(FULL)(
		"draws version %i, level %s, as libqrencode does",
		(version, level, length, expected) => {
			const seed = version * 7 + level.charCodeAt(0);
			const matrix = encodeQr(letters(length, seed), { level });
			expect(matrix.size).toBe(version * 4 + 17);
			expect(digest(matrix)).toBe(expected);
		},
	);

	it.each(UTF8)("encodes UTF-8 at level %s: %s", (level, text, expected) => {
		expect(digest(encodeQr(text, { level }))).toBe(expected);
	});

	it("defaults to level M and says nothing outside the symbol", () => {
		expect(rows(encodeQr("abc"))).toEqual(
			rows(encodeQr("abc", { level: "M" })),
		);
		const matrix = encodeQr("");
		expect(matrix.size).toBe(21);
		expect(matrix.isDark(-1, 0)).toBe(false);
		expect(matrix.isDark(21, 0)).toBe(false);
	});

	it.each([
		["L", 2953],
		["M", 2331],
		["Q", 1663],
		["H", 1273],
	] as const)("holds at most %s %i bytes", (level, limit) => {
		expect(encodeQr("a".repeat(limit), { level }).size).toBe(177);
		let thrown: unknown;
		try {
			encodeQr("a".repeat(limit + 1), { level });
		} catch (error) {
			thrown = error;
		}
		expect(thrown).toBeInstanceOf(QrTextTooLongError);
		expect(thrown).toMatchObject({
			code: "E_NEBULA_QR_TEXT_TOO_LONG",
			length: limit + 1,
			limit,
			level,
		});
	});
});

/** The modules the drawn path covers, without the margin. */
function drawn(svg: Element): string[] {
	const side = Number(svg.getAttribute("viewBox")?.split(" ")[2]);
	const grid = Array.from({ length: side - 8 }, () =>
		Array<string>(side - 8).fill("0"),
	);
	const d = svg.querySelector("path")?.getAttribute("d") ?? "";
	for (const [, x, y, width] of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
		grid[Number(y) - 4]?.fill(
			"1",
			Number(x) - 4,
			Number(x) - 4 + Number(width),
		);
	}
	return grid.map((row) => row.join(""));
}

function svgIn(host: HTMLElement): SVGElement {
	const svg = host.querySelector<SVGElement>("svg[data-slot=qr-code]");
	if (svg === null) throw new Error("no code");
	return svg;
}

describe("nebula > QrCode", () => {
	it("is a named image with a four module margin and one path", () => {
		const { host } = mount(
			html`${QrCode({ value: "https://example.com", label: "Pair a phone" })}`,
		);
		const svg = svgIn(host);
		const matrix = encodeQr("https://example.com");
		expect(svg.getAttribute("role")).toBe("img");
		expect(svg.getAttribute("aria-label")).toBe("Pair a phone");
		expect(svg.getAttribute("viewBox")).toBe(
			`0 0 ${matrix.size + 8} ${matrix.size + 8}`,
		);
		expect(svg.querySelectorAll("path")).toHaveLength(1);
		expect(svg.querySelector("rect")?.getAttribute("fill")).toBe("#ffffff");
		expect(svg.querySelector("path")?.getAttribute("fill")).toBe("#000000");
		expect(svg.hasAttribute("style")).toBe(false);
		expect(drawn(svg)).toEqual(rows(matrix));
	});

	it("is drawn by the server, hydrates, and follows its value and level", () => {
		const value = signal("one");
		const level = signal<QrLevel>("M");
		const page = () =>
			html`${QrCode({ value: () => value(), level: () => level(), label: "Code" })}`;
		const host = document.createElement("div");
		document.body.appendChild(host);
		resetIds();
		host.innerHTML = renderToString(page());
		const svg = svgIn(host);
		expect(drawn(svg)).toEqual(rows(encodeQr("one")));
		const stop = hydrate(host, page);
		expect(svgIn(host)).toBe(svg);
		value("two");
		value("a much longer text that needs a larger symbol than before");
		level("H");
		expect(drawn(svg)).toEqual(rows(encodeQr(value(), { level: "H" })));
		stop();
		host.remove();
		expect(document.body.childElementCount).toBe(0);
	});
});

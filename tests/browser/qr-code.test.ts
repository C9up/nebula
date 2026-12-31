/**
 * QrCode in Chromium: the pixels it paints are dark on light in both themes,
 * with a light margin around.
 */

import "../../nebula.css";
import { renderToString } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import { encodeQr } from "../../src/lib/qr.js";
import { QrCode } from "../../src/molecules/QrCode.js";

let host: HTMLElement | undefined;

afterEach(() => {
	host?.remove();
	document.documentElement.classList.remove("dark");
});

/** The colour the SVG paints at the centre of a module, margin included. */
async function painter(svg: SVGSVGElement) {
	const side = svg.viewBox.baseVal.width;
	const image = new Image();
	const source = new XMLSerializer().serializeToString(svg);
	image.src = `data:image/svg+xml,${encodeURIComponent(source)}`;
	await image.decode();
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = side * 4;
	const context = canvas.getContext("2d");
	if (context === null) throw new Error("no canvas");
	context.drawImage(image, 0, 0, side * 4, side * 4);
	return (x: number, y: number): number =>
		context.getImageData(x * 4 + 2, y * 4 + 2, 1, 1).data[0] ?? -1;
}

describe.each(["light", "dark"])("QrCode, %s", (theme) => {
	it("paints black modules on white, inside a white margin", async () => {
		document.documentElement.classList.toggle("dark", theme === "dark");
		host = document.createElement("div");
		host.innerHTML = renderToString(
			QrCode({ value: "nebula", label: "Code", class: "size-64" }),
		);
		document.body.appendChild(host);
		const svg = host.querySelector("svg");
		if (svg === null) throw new Error("no code");
		expect(svg.getBoundingClientRect().width).toBe(256);
		expect(svg.getBoundingClientRect().height).toBe(256);
		for (const part of ["rect", "path"] as const) {
			const element = svg.querySelector(part);
			if (element === null) throw new Error(`no ${part}`);
			expect(getComputedStyle(element).fill).toBe(
				part === "rect" ? "rgb(255, 255, 255)" : "rgb(0, 0, 0)",
			);
		}
		const at = await painter(svg);
		const matrix = encodeQr("nebula");
		const wrong: string[] = [];
		for (let y = 0; y < matrix.size + 8; y++) {
			for (let x = 0; x < matrix.size + 8; x++) {
				const expected = matrix.isDark(x - 4, y - 4) ? 0 : 255;
				if (at(x, y) !== expected) wrong.push(`${x},${y}`);
			}
		}
		expect(wrong).toEqual([]);
	});
});

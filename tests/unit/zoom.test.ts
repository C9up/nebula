import { describe, expect, it } from "vitest";
import { wheelFactor } from "../../src/lib/canvasGeometry.js";
import { boundView, containBox, WHOLE, zoomView } from "../../src/lib/zoom.js";

const frame = { width: 400, height: 200 };
const portrait = { width: 100, height: 200 };

describe("zoom", () => {
	it("letterboxes a picture, and takes the frame while its size is unknown", () => {
		expect(containBox(frame, portrait)).toEqual({
			x: 150,
			y: 0,
			width: 100,
			height: 200,
		});
		expect(containBox(frame, { width: 800, height: 100 })).toEqual({
			x: 0,
			y: 75,
			width: 400,
			height: 50,
		});
		expect(containBox(frame, { width: 0, height: 0 })).toEqual({
			x: 0,
			y: 0,
			...frame,
		});
	});

	it("never goes under scale 1 nor over the maximum", () => {
		expect(boundView({ x: 90, y: 40, zoom: 0.2 }, frame, portrait, 8)).toEqual(
			WHOLE,
		);
		expect(zoomView(WHOLE, 100, { x: 0, y: 0 }, frame, portrait, 3).zoom).toBe(
			3,
		);
		expect(zoomView(WHOLE, 2, { x: 0, y: 0 }, frame, portrait, 0.5)).toEqual(
			WHOLE,
		);
	});

	it("centres the axis the picture does not fill, and covers the other", () => {
		// At 4: the picture is 400 by 800 in a 400 by 200 frame.
		const view = boundView({ x: 999, y: 999, zoom: 4 }, frame, portrait, 8);
		expect(view).toEqual({ x: -600, y: -0, zoom: 4 });
		const other = boundView({ x: -999, y: -999, zoom: 4 }, frame, portrait, 8);
		expect(other).toEqual({ x: -600, y: -600, zoom: 4 });
		// At 2: 200 wide in 400, so centred across.
		expect(boundView({ x: 50, y: 0, zoom: 2 }, frame, portrait, 8).x).toBe(
			-200,
		);
	});

	it("keeps the point zoomed around where it is, within the bounds", () => {
		const view = zoomView(
			WHOLE,
			4,
			{ x: 180, y: 50 },
			frame,
			{ width: 400, height: 200 },
			8,
		);
		expect(view).toEqual({ x: -540, y: -150, zoom: 4 });
	});

	it("turns a wheel event into a bounded factor", () => {
		const at = (deltaY: number, deltaMode = 0, ctrlKey = false) =>
			wheelFactor({ deltaY, deltaMode, ctrlKey });
		expect(at(-100)).toBeCloseTo(2 ** 0.2);
		expect(at(100)).toBeCloseTo(2 ** -0.2);
		expect(at(-3, 1)).toBeCloseTo(2 ** 0.15);
		expect(at(-1000, 0, true)).toBe(2);
		expect(at(1000, 0, true)).toBe(0.5);
	});
});

import { describe, expect, it } from "vitest";
import { resolvePosition } from "../../src/primitives/floating.js";

const anchor = { x: 100, y: 100, width: 80, height: 30 };
const surface = { x: 0, y: 0, width: 200, height: 120 };
const viewport = { width: 1000, height: 800 };

describe("resolvePosition > alignOffset", () => {
	it("moves a start-aligned surface toward the end", () => {
		const at = resolvePosition(anchor, surface, viewport, {
			placement: "bottom-start",
			alignOffset: -4,
		});
		// Menubar's -4: the panel starts 4px left of its trigger.
		expect(at.x).toBe(96);
	});

	it("moves an end-aligned surface the other way", () => {
		const at = resolvePosition({ ...anchor, x: 400 }, surface, viewport, {
			placement: "bottom-end",
			alignOffset: 10,
		});
		expect(at.x).toBe(400 + 80 - 200 - 10);
	});

	it("leaves a centred surface where it is", () => {
		const at = resolvePosition(anchor, surface, viewport, {
			placement: "bottom",
			alignOffset: 10,
		});
		expect(at.x).toBe(100 + 40 - 100);
	});

	it("runs along y for a side placement", () => {
		const at = resolvePosition(anchor, surface, viewport, {
			placement: "right-start",
			alignOffset: 6,
		});
		expect(at.y).toBe(106);
	});

	it("follows the mirrored alignment in right-to-left", () => {
		const wide = { ...anchor, x: 400 };
		const at = resolvePosition(wide, surface, viewport, {
			placement: "bottom-start",
			alignOffset: -4,
			rtl: true,
		});
		// `start` is the right edge in RTL, and -4 pushes past it to the
		// right, as floating-ui's `alignmentAxis` does.
		expect(at.x).toBe(400 + 80 - 200 + 4);
	});
});

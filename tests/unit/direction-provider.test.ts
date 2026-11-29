/**
 * DirectionProvider writes the page's own answer, `dir`, instead of holding a
 * second one, so nebula's components and the browser read the same thing.
 */

import { renderToString, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import { DirectionProvider, useDirection } from "../../src/atoms/Direction.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const wrapper = (): HTMLElement | null =>
	document.querySelector<HTMLElement>("[data-slot=direction]");

describe("nebula > DirectionProvider", () => {
	it("sets dir on a wrapper that adds no box", () => {
		mount(DirectionProvider({ direction: "rtl", children: "مرحبا" }));
		expect(wrapper()?.getAttribute("dir")).toBe("rtl");
		expect(wrapper()?.className).toBe("contents");
	});

	it("takes Radix's dir as well, direction first", () => {
		mount(DirectionProvider({ dir: "rtl", children: "a" }));
		expect(wrapper()?.getAttribute("dir")).toBe("rtl");
		document.body.innerHTML = "";
		mount(DirectionProvider({ dir: "rtl", direction: "ltr", children: "a" }));
		expect(wrapper()?.getAttribute("dir")).toBe("ltr");
	});

	it("follows a signal, for a language switcher", () => {
		const direction = signal<"ltr" | "rtl">("ltr");
		mount(DirectionProvider({ direction, children: "a" }));
		direction("rtl");
		expect(wrapper()?.getAttribute("dir")).toBe("rtl");
	});

	it("writes dir in the server's markup", () => {
		expect(renderToString(DirectionProvider({ direction: "rtl" }))).toContain(
			'dir="rtl"',
		);
	});

	it("reads the direction an element is laid out in", () => {
		mount(DirectionProvider({ direction: "rtl", children: "a" }));
		const inside = document.createElement("span");
		wrapper()?.append(inside);
		expect(useDirection(inside)).toBe("rtl");
		expect(useDirection()).toBe("ltr");
	});
});

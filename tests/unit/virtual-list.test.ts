/**
 * The pure layer of the virtual list: layouts and ranges, with no DOM.
 *
 * What needs a real layout engine — measuring, anchoring, scrolling to an
 * index, `window` as the scroller — runs in Chromium under tests/browser.
 */

import { renderToString, signal } from "@c9up/aurora";
import { describe, expect, it } from "vitest";
import {
	fixedLayout,
	type VirtualLayout,
	variableLayout,
	virtualActive,
	virtualList,
	visibleRange,
} from "../../src/primitives/virtualList.js";

/** Every start, for comparing two layouts item by item. */
function starts(layout: VirtualLayout): number[] {
	return Array.from({ length: layout.count }, (_, index) =>
		layout.startOf(index),
	);
}

describe("fixedLayout", () => {
	it("places items at multiples of their size", () => {
		const layout = fixedLayout(4, 10);
		expect(starts(layout)).toEqual([0, 10, 20, 30]);
		expect(layout.totalSize).toBe(40);
		expect(layout.sizeOf(2)).toBe(10);
	});

	it("adds the gap between items and the paddings around them", () => {
		const layout = fixedLayout(3, 10, {
			gap: 2,
			paddingStart: 5,
			paddingEnd: 7,
		});
		expect(starts(layout)).toEqual([5, 17, 29]);
		// 5 + 3 * 10 + 2 * 2 + 7: no gap after the last item.
		expect(layout.totalSize).toBe(46);
	});

	it("finds the item at an offset, clamped to the list", () => {
		const layout = fixedLayout(5, 10, { paddingStart: 4 });
		expect(layout.indexAt(-100)).toBe(0);
		expect(layout.indexAt(0)).toBe(0);
		expect(layout.indexAt(14)).toBe(1);
		expect(layout.indexAt(13.9)).toBe(0);
		expect(layout.indexAt(10_000)).toBe(4);
	});

	it("is empty with no items: paddings only, no index", () => {
		const layout = fixedLayout(0, 10, { paddingStart: 3, paddingEnd: 4 });
		expect(layout.totalSize).toBe(7);
		expect(layout.indexAt(0)).toBe(-1);
	});
});

describe("variableLayout", () => {
	it("keeps prefix sums of the sizes", () => {
		const layout = variableLayout([10, 30, 5, 20]);
		expect(starts(layout)).toEqual([0, 10, 40, 45]);
		expect(layout.totalSize).toBe(65);
		expect(layout.sizeOf(1)).toBe(30);
	});

	it("agrees with the fixed layout when every size is the same", () => {
		const spacing = { gap: 3, paddingStart: 2, paddingEnd: 9 };
		const fixed = fixedLayout(50, 17, spacing);
		const variable = variableLayout(new Array(50).fill(17), spacing);
		expect(starts(variable)).toEqual(starts(fixed));
		expect(variable.totalSize).toBe(fixed.totalSize);
		for (const offset of [-5, 0, 1, 19, 20, 21, 500, 999, 5000]) {
			expect(variable.indexAt(offset), `offset ${offset}`).toBe(
				fixed.indexAt(offset),
			);
		}
	});

	it("finds the item at an offset by binary search", () => {
		const layout = variableLayout([10, 30, 5, 20]);
		expect(layout.indexAt(0)).toBe(0);
		expect(layout.indexAt(9.99)).toBe(0);
		expect(layout.indexAt(10)).toBe(1);
		expect(layout.indexAt(39)).toBe(1);
		expect(layout.indexAt(40)).toBe(2);
		expect(layout.indexAt(44)).toBe(2);
		expect(layout.indexAt(45)).toBe(3);
		expect(layout.indexAt(1000)).toBe(3);
		expect(layout.indexAt(-1)).toBe(0);
	});

	it("puts an offset inside a gap on the item before it", () => {
		const layout = variableLayout([10, 10], { gap: 6 });
		expect(layout.indexAt(12)).toBe(0);
		expect(layout.indexAt(16)).toBe(1);
	});

	it("handles a hundred thousand items", () => {
		const sizes = Array.from({ length: 100_000 }, (_, index) =>
			index % 2 === 0 ? 20 : 40,
		);
		const layout = variableLayout(sizes);
		expect(layout.totalSize).toBe(3_000_000);
		expect(layout.indexAt(1_500_000)).toBe(50_000);
		expect(layout.startOf(50_000)).toBe(1_500_000);
	});

	it("is empty with no sizes", () => {
		const layout = variableLayout([], { paddingStart: 1, paddingEnd: 2 });
		expect(layout.totalSize).toBe(3);
		expect(layout.indexAt(0)).toBe(-1);
	});
});

describe("visibleRange", () => {
	const layout = fixedLayout(100, 10);

	it("covers the items intersecting the viewport", () => {
		expect(visibleRange(layout, 0, 50)).toEqual({ start: 0, end: 5 });
		// 25..75 touches items 2 (20–30) to 7 (70–80).
		expect(visibleRange(layout, 25, 50)).toEqual({ start: 2, end: 8 });
	});

	it("leaves out an item that starts exactly at the far edge", () => {
		expect(visibleRange(layout, 0, 30)).toEqual({ start: 0, end: 3 });
	});

	it("widens by the overscan and clamps to the list", () => {
		expect(visibleRange(layout, 0, 50, 3)).toEqual({ start: 0, end: 8 });
		expect(visibleRange(layout, 500, 50, 3)).toEqual({ start: 47, end: 58 });
		expect(visibleRange(layout, 960, 100, 3)).toEqual({
			start: 93,
			end: 100,
		});
	});

	it("still yields the item at the offset with an empty viewport", () => {
		expect(visibleRange(layout, 0, 0)).toEqual({ start: 0, end: 1 });
		expect(visibleRange(layout, 0, 0, 2)).toEqual({ start: 0, end: 3 });
	});

	it("is empty for an empty list", () => {
		expect(visibleRange(fixedLayout(0, 10), 0, 500, 5)).toEqual({
			start: 0,
			end: 0,
		});
	});

	it("accounts for the gap and the paddings", () => {
		const spaced = fixedLayout(100, 10, { gap: 10, paddingStart: 100 });
		// The first 100 px are padding: only item 0 (100–110) is in 0..105.
		expect(visibleRange(spaced, 0, 105)).toEqual({ start: 0, end: 1 });
		// 120..160: item 1 (120–130) and item 2 (140–150); item 3 starts at 160.
		expect(visibleRange(spaced, 120, 40)).toEqual({ start: 1, end: 3 });
	});

	it("works on variable sizes", () => {
		const variable = variableLayout([100, 10, 10, 10, 100, 10]);
		// 105..135: items 1, 2, 3 and 4, which starts at 130.
		expect(visibleRange(variable, 105, 30)).toEqual({ start: 1, end: 5 });
		expect(visibleRange(variable, 0, 100)).toEqual({ start: 0, end: 1 });
	});
});

describe("virtualList without a DOM to read", () => {
	it("renders the first window from initialViewport", () => {
		const list = virtualList({
			container: () => null,
			count: 1000,
			size: 20,
			overscan: 2,
			initialViewport: 100,
		});
		expect(list.items().map((item) => item.index)).toEqual([
			0, 1, 2, 3, 4, 5, 6,
		]);
		expect(list.totalSize()).toBe(20_000);
		list.destroy();
	});

	it("gives each item its key, start and size", () => {
		const list = virtualList({
			container: () => null,
			count: 3,
			size: (index) => (index + 1) * 10,
			getKey: (index) => `row-${index}`,
			gap: 4,
			initialViewport: 1000,
		});
		expect(list.items()).toEqual([
			{ index: 0, key: "row-0", start: 0, size: 10 },
			{ index: 1, key: "row-1", start: 14, size: 20 },
			{ index: 2, key: "row-2", start: 38, size: 30 },
		]);
		expect(list.totalSize()).toBe(68);
		list.destroy();
	});

	it("follows a count accessor", () => {
		const count = signal(2);
		const list = virtualList({
			container: () => null,
			count,
			size: 10,
			initialViewport: 1000,
		});
		expect(list.items()).toHaveLength(2);
		count(5);
		expect(list.items()).toHaveLength(5);
		expect(list.totalSize()).toBe(50);
		count(0);
		expect(list.items()).toEqual([]);
		expect(list.totalSize()).toBe(0);
		list.destroy();
	});

	it("starts at initialOffset", () => {
		const list = virtualList({
			container: () => null,
			count: 100,
			size: 10,
			overscan: 0,
			initialViewport: 30,
			initialOffset: 500,
		});
		expect(list.items().map((item) => item.index)).toEqual([50, 51, 52]);
		list.destroy();
	});

	it("leaves the scroll alone before attach", () => {
		const list = virtualList({
			container: () => null,
			count: 100,
			size: 10,
			initialViewport: 30,
		});
		list.scrollToIndex(80);
		expect(list.items()[0]?.index).toBe(0);
		list.destroy();
	});

	it("renders the same window on the server", async () => {
		const { html, each } = await import("@c9up/aurora");
		const list = virtualList({
			container: () => null,
			count: 10_000,
			size: 24,
			overscan: 1,
			initialViewport: 72,
		});
		const markup = renderToString(
			html`<ul>${each(
				list.items,
				(item) => item.key,
				(item) => html`<li data-index="${() => item().index}"></li>`,
			)}</ul>`,
		);
		expect(markup.match(/data-index="\d+"/g)).toEqual([
			'data-index="0"',
			'data-index="1"',
			'data-index="2"',
			'data-index="3"',
		]);
		list.destroy();
	});
});

describe("virtualActive", () => {
	function setup(
		count: number,
		options: { disabled?: number[]; loop?: boolean } = {},
	) {
		const list = virtualList({
			container: () => null,
			count,
			size: 10,
			initialViewport: 50,
		});
		const scrolled: number[] = [];
		const spy = {
			...list,
			scrollToIndex: (index: number) => scrolled.push(index),
		};
		const active = virtualActive({
			list: spy,
			count,
			id: (index) => `item-${index}`,
			isDisabled: (index) => options.disabled?.includes(index) ?? false,
			loop: options.loop,
		});
		const press = (key: string) =>
			active.handleKey(new KeyboardEvent("keydown", { key, cancelable: true }));
		return { list, active, press, scrolled };
	}

	it("moves with the arrows, Home and End, and scrolls to the item", () => {
		const { active, press, scrolled } = setup(10);
		expect(active.active()).toBe(-1);
		expect(active.activeDescendant()).toBeUndefined();
		press("ArrowDown");
		expect(active.active()).toBe(0);
		press("ArrowDown");
		expect(active.active()).toBe(1);
		expect(active.activeDescendant()).toBe("item-1");
		press("End");
		expect(active.active()).toBe(9);
		press("ArrowDown");
		expect(active.active()).toBe(9);
		press("Home");
		expect(active.active()).toBe(0);
		press("ArrowUp");
		expect(active.active()).toBe(0);
		// An arrow at an edge without `loop` changes nothing and scrolls nothing.
		expect(scrolled).toEqual([0, 1, 9, 0]);
	});

	it("wraps when asked to", () => {
		const { active, press } = setup(3, { loop: true });
		press("ArrowUp");
		expect(active.active()).toBe(2);
		press("ArrowDown");
		expect(active.active()).toBe(0);
	});

	it("steps over disabled items", () => {
		const { active, press } = setup(6, { disabled: [0, 2, 3, 5] });
		press("Home");
		expect(active.active()).toBe(1);
		press("ArrowDown");
		expect(active.active()).toBe(4);
		press("End");
		expect(active.active()).toBe(4);
	});

	it("pages by the viewport", () => {
		const { active, press } = setup(100);
		press("Home");
		press("PageDown");
		// A 50 px viewport over 10 px items: five items down.
		expect(active.active()).toBe(5);
		press("PageDown");
		expect(active.active()).toBe(10);
		press("PageUp");
		expect(active.active()).toBe(5);
	});

	it("selects with Enter and ignores keys that are not its own", () => {
		const list = virtualList({
			container: () => null,
			count: 5,
			size: 10,
		});
		const selected: number[] = [];
		const active = virtualActive({
			list,
			count: 5,
			id: String,
			onSelect: (index) => selected.push(index),
		});
		const key = (name: string, init: KeyboardEventInit = {}) =>
			active.handleKey(new KeyboardEvent("keydown", { key: name, ...init }));
		expect(key("Enter")).toBe(false);
		key("ArrowDown");
		expect(key("Enter")).toBe(true);
		expect(selected).toEqual([0]);
		expect(key("a")).toBe(false);
		expect(key("ArrowDown", { ctrlKey: true })).toBe(false);
		expect(active.active()).toBe(0);
	});

	it("pulls the active index back when the count shrinks", () => {
		const count = signal(10);
		const list = virtualList({ container: () => null, count, size: 10 });
		const active = virtualActive({ list, count, id: String, initial: 8 });
		count(4);
		expect(active.active()).toBe(3);
		count(0);
		expect(active.active()).toBe(-1);
		active.destroy();
	});
});

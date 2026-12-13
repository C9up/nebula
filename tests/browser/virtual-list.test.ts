/**
 * The virtual list in Chromium: what needs a layout engine.
 *
 * Measuring real sizes, holding the reading position when something above it
 * grows or is inserted, scrolling to an index under each alignment, `window`
 * as the scroller, the horizontal axis, right to left, sticky headings, the
 * keyboard reaching an item that is not mounted yet, and hydrating the server's first window without a jump.
 */

import {
	each,
	html,
	hydrate,
	type ReadSignal,
	render,
	renderToString,
	resetIds,
	signal,
} from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	type VirtualItem,
	type VirtualList,
	type VirtualListOptions,
	virtualActive,
	virtualList,
} from "../../src/primitives/virtualList.js";

let host: HTMLElement;
const cleanups: (() => void)[] = [];

beforeEach(() => {
	host = document.createElement("div");
	document.body.appendChild(host);
});

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
	window.scrollTo(0, 0);
});

const frame = () =>
	new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** Let the list measure, anchor and correct: a few frames. */
async function settle(frames = 8): Promise<void> {
	for (let i = 0; i < frames; i++) await frame();
}

interface Setup {
	list: VirtualList;
	scroller: HTMLElement;
	container: HTMLElement;
	/** The mounted row of an index, if it is mounted. */
	row(index: number): HTMLElement | null;
	/** The indexes mounted now, in order. */
	mounted(): number[];
}

/**
 * A list of rows in a 200 px scroller. A row's size is `sizeOf(key)` — the
 * real size, which the list only learns by measuring when `measure` is on.
 */
function mountList(
	keys: ReadSignal<readonly string[]>,
	sizeOf: (key: string) => number,
	options: Partial<VirtualListOptions> & {
		horizontal?: boolean;
		/** A right-to-left page: the scroller has `direction: rtl`. */
		rtl?: boolean;
	} = {},
): Setup {
	const horizontal = options.horizontal === true;
	const rtl = options.rtl === true;
	let container: HTMLElement | null = null;
	let scroller: HTMLElement | null = null;
	const list = virtualList({
		container: () => container,
		scrollElement: () => scroller,
		count: () => keys().length,
		getKey: (index) => keys()[index] ?? index,
		size: 20,
		overscan: 2,
		orientation: horizontal ? "horizontal" : "vertical",
		...options,
	});

	const axis = horizontal ? "width" : "height";
	const cross = horizontal ? "height:40px" : "width:100%";
	// Right to left, an item's start is from the right edge.
	const place = (item: VirtualItem) =>
		horizontal
			? list.direction() === "rtl"
				? `right:0;transform:translateX(${-item.start}px)`
				: `left:0;transform:translateX(${item.start}px)`
			: `left:0;transform:translateY(${item.start}px)`;
	const frameStyle = horizontal
		? `width:200px;height:60px;overflow:auto;position:relative${rtl ? ";direction:rtl" : ""}`
		: "height:200px;width:300px;overflow:auto;position:relative";

	const dispose = render(
		html`<div class="scroller" .style="${frameStyle}">
			<div class="rows" .style="${() => `position:relative;${axis}:${list.totalSize()}px;${cross}`}">${each(
				list.items,
				(item) => item.key,
				(item) =>
					html`<div class="row" data-index="${() => item().index}" data-key="${() => item().key}" .style="${() =>
						`position:absolute;top:0;${cross};${axis}:${sizeOf(String(item().key))}px;${place(item())}`}">${() => item().key}</div>`,
			)}</div>
		</div>`,
		host,
	);
	scroller = host.querySelector<HTMLElement>(".scroller");
	container = host.querySelector<HTMLElement>(".rows");
	if (scroller === null || container === null) throw new Error("not mounted");
	list.attach();
	cleanups.push(() => {
		list.destroy();
		dispose();
	});

	const rows = container;
	return {
		list,
		scroller,
		container: rows,
		row: (index) => rows.querySelector<HTMLElement>(`[data-index="${index}"]`),
		mounted: () =>
			[...rows.querySelectorAll<HTMLElement>("[data-index]")]
				.map((row) => Number(row.dataset.index))
				.sort((a, b) => a - b),
	};
}

/** Where a row sits in its scroller's viewport, in px from the viewport's top. */
function topIn(scroller: HTMLElement, row: HTMLElement): number {
	return row.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
}

function keysOf(count: number, prefix = "k"): string[] {
	return Array.from({ length: count }, (_, index) => `${prefix}${index}`);
}

describe("a fixed-size list", () => {
	it("mounts only the rows in view and follows the scroll", async () => {
		const keys = signal<readonly string[]>(keysOf(10_000));
		const view = mountList(keys, () => 20);
		await settle(2);
		// 200 px of 20 px rows, plus an overscan of 2 after.
		expect(view.mounted()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
		expect(view.container.getBoundingClientRect().height).toBe(200_000);

		view.scroller.scrollTop = 100_000;
		view.scroller.dispatchEvent(new Event("scroll"));
		await settle(2);
		const mounted = view.mounted();
		expect(mounted[0]).toBe(4998);
		expect(mounted.at(-1)).toBe(5011);
		expect(host.querySelectorAll(".row").length).toBeLessThan(20);
	});
});

describe("a measured list", () => {
	/** Real sizes the estimate of 20 knows nothing about. */
	const real = (key: string) => 20 + (Number(key.slice(1)) % 4) * 15;

	it("learns the real sizes and places the rows end to end", async () => {
		const keys = signal<readonly string[]>(keysOf(200));
		const view = mountList(keys, real, { measure: true });
		await settle();
		const rows = view.mounted();
		for (let i = 1; i < rows.length; i++) {
			const above = view.row(rows[i - 1] ?? 0);
			const below = view.row(rows[i] ?? 0);
			if (above === null || below === null) throw new Error("row missing");
			expect(below.getBoundingClientRect().top).toBeCloseTo(
				above.getBoundingClientRect().bottom,
				3,
			);
		}
		// Every mounted row carries its real size; the container is as long as
		// the layout says.
		for (const index of rows) {
			expect(view.list.layout().sizeOf(index)).toBe(real(`k${index}`));
		}
		expect(view.container.getBoundingClientRect().height).toBe(
			view.list.totalSize(),
		);
	});

	it("keeps a measured size with its key across a filter", async () => {
		const keys = signal<readonly string[]>(keysOf(50));
		const view = mountList(keys, real, { measure: true });
		await settle();
		expect(view.list.layout().sizeOf(3)).toBe(real("k3"));
		// k3 moves to index 0; its size moves with it before any re-measure.
		keys(keys().filter((key) => key === "k3" || Number(key.slice(1)) > 40));
		expect(view.list.layout().sizeOf(0)).toBe(real("k3"));
	});

	it("holds the reading position when rows are inserted at the head", async () => {
		const keys = signal<readonly string[]>(keysOf(300));
		const view = mountList(keys, real, { measure: true });
		await settle();
		view.scroller.scrollTop = 2000;
		view.scroller.dispatchEvent(new Event("scroll"));
		await settle();

		const reading = view.mounted().find((index) => {
			const row = view.row(index);
			return row !== null && topIn(view.scroller, row) >= 0;
		});
		if (reading === undefined) throw new Error("nothing in view");
		const key = `k${reading}`;
		const readingRow = view.row(reading);
		if (readingRow === null) throw new Error("reading row unmounted");
		const before = topIn(view.scroller, readingRow);

		keys([...keysOf(25, "new"), ...keys()]);
		await settle();

		const moved = host.querySelector<HTMLElement>(`[data-key="${key}"]`);
		if (moved === null) throw new Error(`${key} unmounted`);
		expect(Number(moved.dataset.index)).toBe(reading + 25);
		expect(topIn(view.scroller, moved)).toBeCloseTo(before, 0);
	});

	it("holds the reading position when a row above grows", async () => {
		const tall = signal(false);
		const keys = signal<readonly string[]>(keysOf(300));
		// Overscan 2 mounts k98 and k99 above the viewport: k98 is the one to grow.
		const size = (key: string) => (key === "k98" && tall() ? 400 : 30);
		const view = mountList(keys, size, { measure: true, size: 30 });
		await settle();
		// k100 at the top of the viewport.
		view.list.scrollToIndex(100, { align: "start" });
		await settle();
		const anchor = view.row(100);
		if (anchor === null) throw new Error("k100 unmounted");
		expect(topIn(view.scroller, anchor)).toBeCloseTo(0, 0);
		expect(view.row(98)).not.toBeNull();
		tall(true);
		await settle();
		expect(view.list.layout().sizeOf(98)).toBe(400);
		const after = view.row(100);
		if (after === null) throw new Error("k100 unmounted");
		expect(topIn(view.scroller, after)).toBeCloseTo(0, 0);
	});
});

describe("scrollToIndex", () => {
	const aligned = async (
		align: "start" | "center" | "end",
		measure: boolean,
	) => {
		const keys = signal<readonly string[]>(keysOf(1000));
		const size = (key: string) =>
			measure ? 20 + (Number(key.slice(1)) % 3) * 10 : 20;
		const view = mountList(keys, size, { measure });
		await settle();
		view.list.scrollToIndex(500, { align });
		await settle(16);
		const row = view.row(500);
		if (row === null) throw new Error("row 500 unmounted");
		return {
			top: topIn(view.scroller, row),
			height: row.getBoundingClientRect().height,
		};
	};

	for (const measure of [false, true]) {
		const label = measure ? "measured" : "fixed";

		it(`puts the item at the start (${label})`, async () => {
			const { top } = await aligned("start", measure);
			expect(top).toBeCloseTo(0, 0);
		});

		it(`puts the item at the end (${label})`, async () => {
			const { top, height } = await aligned("end", measure);
			expect(top + height).toBeCloseTo(200, 0);
		});

		it(`puts the item in the center (${label})`, async () => {
			const { top, height } = await aligned("center", measure);
			expect(top + height / 2).toBeCloseTo(100, 0);
		});
	}

	it("scrolls the least with auto, and not at all for an item in view", async () => {
		const keys = signal<readonly string[]>(keysOf(1000));
		const view = mountList(keys, () => 20);
		await settle();
		view.list.scrollToIndex(3, { align: "auto" });
		expect(view.scroller.scrollTop).toBe(0);
		// Below: it lands at the bottom edge.
		view.list.scrollToIndex(50, { align: "auto" });
		await settle(2);
		expect(view.scroller.scrollTop).toBe(51 * 20 - 200);
		// Above: it lands at the top edge.
		view.list.scrollToIndex(10, { align: "auto" });
		await settle(2);
		expect(view.scroller.scrollTop).toBe(200);
	});

	it("clamps to the list's ends", async () => {
		const keys = signal<readonly string[]>(keysOf(100));
		const view = mountList(keys, () => 20);
		await settle();
		view.list.scrollToIndex(99, { align: "start" });
		await settle(2);
		expect(view.scroller.scrollTop).toBe(100 * 20 - 200);
		view.list.scrollToIndex(-5, { align: "end" });
		await settle(2);
		expect(view.scroller.scrollTop).toBe(0);
	});
});

describe("a scaled scroller", () => {
	it("reads where it is scrolled to through a scale, as a popup's zoom", async () => {
		const keys = signal<readonly string[]>(keysOf(1000));
		const view = mountList(keys, () => 20);
		// Set before the scroll reads it: the list reads its start through it.
		view.scroller.style.transform = "scale(0.5)";
		view.scroller.scrollTop = 10_000;
		await settle();
		const mounted = view.mounted();
		// The viewport shows rows 500 to 509: all of them are built.
		for (let index = 500; index < 510; index++) {
			expect(mounted, `row ${index}`).toContain(index);
		}
		expect(mounted.length).toBeLessThan(20);
	});
});

describe("window as the scroller", () => {
	it("follows the page's scroll and scrolls the page to an index", async () => {
		// Something above the list: the list starts 300 px down the page.
		const spacer = document.createElement("div");
		spacer.style.height = "300px";
		host.before(spacer);
		cleanups.push(() => spacer.remove());

		let container: HTMLElement | null = null;
		const list = virtualList({
			container: () => container,
			scrollElement: () => window,
			count: 5000,
			size: 25,
			overscan: 0,
		});
		const dispose = render(
			html`<div class="rows" .style="${() => `position:relative;height:${list.totalSize()}px`}">${each(
				list.items,
				(item) => item.key,
				(item) =>
					html`<div data-index="${() => item().index}" .style="${() =>
						`position:absolute;left:0;right:0;height:25px;transform:translateY(${item().start}px)`}"></div>`,
			)}</div>`,
			host,
		);
		container = host.querySelector<HTMLElement>(".rows");
		list.attach();
		cleanups.push(() => {
			list.destroy();
			dispose();
		});
		await settle(2);

		const first = () => list.items()[0]?.index;
		expect(first()).toBe(0);

		window.scrollTo(0, 300 + 25 * 1000);
		await settle(2);
		expect(first()).toBe(1000);

		list.scrollToIndex(2000, { align: "start" });
		await settle(2);
		const row = host.querySelector<HTMLElement>('[data-index="2000"]');
		if (row === null) throw new Error("row 2000 unmounted");
		expect(row.getBoundingClientRect().top).toBeCloseTo(0, 0);
		expect(window.scrollY).toBe(300 + 25 * 2000);
	});
});

describe("the horizontal axis", () => {
	it("virtualizes along x and scrolls to an index", async () => {
		const keys = signal<readonly string[]>(keysOf(1000));
		const view = mountList(keys, () => 50, { horizontal: true, size: 50 });
		await settle(2);
		// 200 px of 50 px columns, plus the overscan of 2.
		expect(view.mounted()).toEqual([0, 1, 2, 3, 4, 5]);
		expect(view.container.getBoundingClientRect().width).toBe(50_000);

		view.list.scrollToIndex(400, { align: "center" });
		await settle(2);
		const column = view.row(400);
		if (column === null) throw new Error("column 400 unmounted");
		const box = column.getBoundingClientRect();
		const frameBox = view.scroller.getBoundingClientRect();
		expect(box.left + box.width / 2 - frameBox.left).toBeCloseTo(100, 0);
		expect(view.scroller.scrollTop).toBe(0);
	});
});

describe("a horizontal list right to left", () => {
	/** Distance of a column's right edge from the scroller's right edge. */
	const fromRight = (scroller: HTMLElement, column: HTMLElement): number =>
		scroller.getBoundingClientRect().right -
		scroller.clientLeft -
		(scroller.getBoundingClientRect().width -
			scroller.clientLeft -
			scroller.clientWidth) -
		column.getBoundingClientRect().right;

	it("reads the direction, starts at the right, and follows a negative scrollLeft", async () => {
		const keys = signal<readonly string[]>(keysOf(1000));
		const view = mountList(keys, () => 50, {
			horizontal: true,
			rtl: true,
			size: 50,
		});
		await settle(2);
		expect(view.list.direction()).toBe("rtl");
		expect(view.mounted()).toEqual([0, 1, 2, 3, 4, 5]);
		const first = view.row(0);
		if (first === null) throw new Error("column 0 unmounted");
		expect(fromRight(view.scroller, first)).toBeCloseTo(0, 0);

		// Scrolling towards the end, leftwards: scrollLeft goes negative.
		view.scroller.scrollLeft = -5000;
		await settle(2);
		expect(view.scroller.scrollLeft).toBe(-5000);
		expect(view.mounted()).toContain(100);
		expect(view.mounted()).not.toContain(0);
		const column = view.row(100);
		if (column === null) throw new Error("column 100 unmounted");
		expect(fromRight(view.scroller, column)).toBeCloseTo(0, 0);
	});

	it("scrolls to an index under each alignment", async () => {
		const keys = signal<readonly string[]>(keysOf(1000));
		const view = mountList(keys, () => 50, {
			horizontal: true,
			rtl: true,
			size: 50,
		});
		await settle(2);
		view.list.scrollToIndex(400, { align: "start" });
		await settle(2);
		let column = view.row(400);
		if (column === null) throw new Error("column 400 unmounted");
		expect(view.scroller.scrollLeft).toBe(-20_000);
		expect(fromRight(view.scroller, column)).toBeCloseTo(0, 0);

		view.list.scrollToIndex(600, { align: "center" });
		await settle(2);
		column = view.row(600);
		if (column === null) throw new Error("column 600 unmounted");
		const box = column.getBoundingClientRect();
		const frameBox = view.scroller.getBoundingClientRect();
		expect(box.left + box.width / 2 - frameBox.left).toBeCloseTo(100, 0);

		view.list.scrollToIndex(0, { align: "auto" });
		await settle(2);
		expect(view.scroller.scrollLeft).toBe(0);
	});

	it("measures columns and holds the one in view when columns are inserted before it", async () => {
		const keys = signal<readonly string[]>(keysOf(500));
		// Real widths of 30 to 90 px, which the list learns by measuring.
		const width = (key: string): number => 30 + (Number(key.slice(1)) % 7) * 10;
		const view = mountList(keys, width, {
			horizontal: true,
			rtl: true,
			direction: "rtl",
			measure: true,
			size: 50,
		});
		await settle();
		view.list.scrollToIndex(200, { align: "start" });
		// A scroll to an index corrects itself for twelve frames, and holds
		// no anchor meanwhile.
		await settle(14);
		const column = view.row(200);
		if (column === null) throw new Error("column 200 unmounted");
		expect(fromRight(view.scroller, column)).toBeCloseTo(0, 0);

		// The reader scrolls a little further, into the column.
		view.scroller.scrollLeft -= 10;
		await settle();
		const into = fromRight(view.scroller, column);
		keys([...keysOf(20, "new"), ...keys()]);
		await settle();
		const moved =
			view.container.querySelector<HTMLElement>('[data-key="k200"]');
		if (moved === null) throw new Error("k200 unmounted");
		expect(fromRight(view.scroller, moved)).toBeCloseTo(into, 0);
		expect(view.scroller.scrollLeft).toBeLessThan(-10_000 - 20 * 30);
	});
});

describe("sticky items", () => {
	/**
	 * 100 rows of 20 px, a heading every 10th. A heading sits in a wrapper as
	 * long as its group, in `position: sticky`: the next wrapper pushes it out.
	 * The wrapper is placed with `top`: Chromium works out a sticky offset
	 * without an ancestor's transform, and a `translateY` throws it off.
	 */
	function mountSticky(): Setup {
		let container: HTMLElement | null = null;
		let scroller: HTMLElement | null = null;
		const list = virtualList({
			container: () => container,
			scrollElement: () => scroller,
			count: 100,
			size: 20,
			overscan: 2,
			sticky: (index) => index % 10 === 0,
		});
		const dispose = render(
			html`<div class="scroller" .style="${"height:200px;width:300px;overflow:auto;position:relative"}">
				<div class="rows" .style="${() => `position:relative;height:${list.totalSize()}px`}">${each(
					list.items,
					(item) => item.key,
					(item) =>
						item().groupSize === undefined
							? html`<div class="row" data-index="${() => item().index}" .style="${() =>
									`position:absolute;top:0;left:0;width:100%;height:20px;transform:translateY(${item().start}px)`}">${() => item().index}</div>`
							: html`<div class="group" .style="${() =>
									`position:absolute;left:0;width:100%;z-index:1;pointer-events:none;height:${item().groupSize}px;top:${item().start}px`}"><div class="row heading" data-index="${() => item().index}" .style="${"position:sticky;top:0;height:20px;background:white"}">${() => item().index}</div></div>`,
				)}</div>
			</div>`,
			host,
		);
		scroller = host.querySelector<HTMLElement>(".scroller");
		container = host.querySelector<HTMLElement>(".rows");
		if (scroller === null || container === null) throw new Error("not mounted");
		list.attach();
		cleanups.push(() => {
			list.destroy();
			dispose();
		});
		const rows = container;
		return {
			list,
			scroller,
			container: rows,
			row: (index) =>
				rows.querySelector<HTMLElement>(`[data-index="${index}"]`),
			mounted: () =>
				[...rows.querySelectorAll<HTMLElement>("[data-index]")]
					.map((row) => Number(row.dataset.index))
					.sort((a, b) => a - b),
		};
	}

	function mountedRow(view: Setup, index: number): HTMLElement {
		const row = view.row(index);
		if (row === null) throw new Error(`row ${index} is not mounted`);
		return row;
	}

	async function scrollTo(view: Setup, top: number): Promise<void> {
		view.scroller.scrollTop = top;
		view.scroller.dispatchEvent(new Event("scroll"));
		await settle(2);
	}

	it("keeps the heading of the rows in view built and stuck at the top", async () => {
		const view = mountSticky();
		await settle(2);
		await scrollTo(view, 25 * 20 + 5);
		const mounted = view.mounted();
		expect(mounted[0]).toBe(20);
		expect(mounted[1]).toBeGreaterThan(21);
		const heading = mountedRow(view, 20);
		expect(topIn(view.scroller, heading)).toBe(0);
		expect(view.list.items()[0]).toMatchObject({ index: 20, groupSize: 200 });

		// Further on, the next heading takes its place.
		await scrollTo(view, 35 * 20);
		expect(view.mounted()[0]).toBe(30);
		expect(view.row(20)).toBeNull();
		expect(topIn(view.scroller, mountedRow(view, 30))).toBe(0);
	});

	it("lets the next heading push the one stuck out of the way", async () => {
		const view = mountSticky();
		await settle(2);
		// 10 px short of heading 40: heading 30 is pushed up by 10 px.
		await scrollTo(view, 39 * 20 + 10);
		expect(topIn(view.scroller, mountedRow(view, 30))).toBe(-10);
		expect(topIn(view.scroller, mountedRow(view, 40))).toBe(10);
	});

	it("scrolls to an index below its heading, not under it", async () => {
		const view = mountSticky();
		await settle(2);
		view.list.scrollToIndex(45, { align: "start" });
		await settle(2);
		expect(view.scroller.scrollTop).toBe(45 * 20 - 20);
		expect(topIn(view.scroller, mountedRow(view, 45))).toBe(20);

		// Above, by the least that shows it below the heading.
		view.list.scrollToIndex(43);
		await settle(2);
		expect(view.scroller.scrollTop).toBe(43 * 20 - 20);
		// In view below the heading: no scroll.
		view.list.scrollToIndex(46);
		await settle(2);
		expect(view.scroller.scrollTop).toBe(43 * 20 - 20);
		// A heading itself goes to the very top.
		view.list.scrollToIndex(50, { align: "start" });
		await settle(2);
		expect(view.scroller.scrollTop).toBe(50 * 20);
	});
});

describe("the active item by index", () => {
	/** A listbox of `count` options of 20px, focused, its keys handled. */
	function activeListbox(
		count: number,
		onSelect?: (index: number) => void,
	): {
		container: HTMLElement;
		current: ReturnType<typeof virtualActive>;
		press: (key: string) => void;
	} {
		let container: HTMLElement | null = null;
		const list = virtualList({
			container: () => container,
			count,
			size: 20,
		});
		const current = virtualActive({
			list,
			container: () => container,
			count,
			id: (index) => `option-${index}`,
			onSelect,
		});
		const dispose = render(
			html`<div class="rows" role="listbox" tabindex="0" aria-activedescendant="${() => current.activeDescendant()}" .style="${() =>
				`height:200px;overflow:auto;position:relative`}"><div .style="${() =>
				`height:${list.totalSize()}px`}">${each(
				list.items,
				(item) => item.key,
				(item) =>
					html`<div role="option" id="${() => `option-${item().index}`}" data-index="${() => item().index}" aria-setsize="${count}" aria-posinset="${() => item().index + 1}" aria-selected="${() => String(current.active() === item().index)}" .style="${() =>
						`position:absolute;top:0;height:20px;width:100%;transform:translateY(${item().start}px)`}"></div>`,
			)}</div></div>`,
			host,
		);
		container = host.querySelector<HTMLElement>(".rows");
		if (container === null) throw new Error("not mounted");
		list.attach();
		cleanups.push(() => {
			current.destroy();
			list.destroy();
			dispose();
		});
		const element = container;
		element.focus();
		const press = (key: string): void => {
			element.dispatchEvent(
				new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
			);
		};
		return { container: element, current, press };
	}

	it("reaches an unmounted item from the keyboard", async () => {
		const { container, current, press } = activeListbox(10_000);

		press("End");
		await settle(2);
		expect(current.active()).toBe(9999);
		const id = container.getAttribute("aria-activedescendant");
		expect(id).toBe("option-9999");
		const option = document.getElementById(id ?? "");
		expect(option).not.toBeNull();
		expect(option?.getAttribute("aria-posinset")).toBe("10000");
		expect(option?.getAttribute("aria-setsize")).toBe("10000");
		expect(option?.getAttribute("aria-selected")).toBe("true");

		press("PageUp");
		await settle(2);
		expect(current.active()).toBe(9989);
		expect(document.getElementById("option-9989")).not.toBeNull();

		press("Home");
		await settle(2);
		expect(container.scrollTop).toBe(0);
		expect(container.getAttribute("aria-activedescendant")).toBe("option-0");
	});

	it("names no option scrolled out of the built ones, and keeps the active index", async () => {
		const selected: number[] = [];
		const { container, current, press } = activeListbox(10_000, (index) =>
			selected.push(index),
		);
		press("ArrowDown");
		press("ArrowDown");
		await settle(2);
		expect(container.getAttribute("aria-activedescendant")).toBe("option-1");

		// The wheel takes the active option far out of the built ones.
		container.scrollTop = 100_000;
		await settle(2);
		expect(document.getElementById("option-1")).toBeNull();
		expect(container.hasAttribute("aria-activedescendant")).toBe(false);
		expect(current.active()).toBe(1);

		press("Enter");
		expect(selected).toEqual([1]);
		// The next key goes on from it, back into view and named.
		press("ArrowDown");
		await settle(2);
		expect(container.getAttribute("aria-activedescendant")).toBe("option-2");
		expect(document.getElementById("option-2")).not.toBeNull();
	});
});

describe("server rendering", () => {
	it("hydrates the server's first window without a jump", async () => {
		const page = () => {
			let container: HTMLElement | null = null;
			const list = virtualList({
				container: () => container,
				count: 1000,
				size: 20,
				overscan: 2,
				initialViewport: 200,
			});
			cleanups.push(() => list.destroy());
			const view = html`<div class="rows" .style="${() =>
				`height:200px;overflow:auto;position:relative`}"><div .style="${() =>
				`height:${list.totalSize()}px`}">${each(
				list.items,
				(item) => item.key,
				(item) =>
					html`<div class="row" data-index="${() => item().index}">${() => item().key}</div>`,
			)}</div></div>`;
			return { list, view, set: (el: HTMLElement | null) => (container = el) };
		};

		resetIds();
		const server = page();
		host.innerHTML = renderToString(server.view);
		const serverRows = [...host.querySelectorAll(".row")].map(
			(row) => row.textContent,
		);
		expect(serverRows).toHaveLength(12);
		const first = host.querySelector(".row");

		resetIds();
		const client = page();
		const dispose = hydrate(host, () => client.view);
		cleanups.push(dispose);
		// The server's rows were adopted, not rebuilt.
		expect(host.querySelector(".row")).toBe(first);
		client.set(host.querySelector<HTMLElement>(".rows"));
		client.list.attach();
		await settle(2);
		const scroller = host.querySelector<HTMLElement>(".rows");
		expect(scroller?.scrollTop).toBe(0);
		expect(
			[...host.querySelectorAll(".row")].map((row) => row.textContent),
		).toEqual(serverRows);
	});
});

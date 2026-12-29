/**
 * ScrollArea in Chromium: the drawn bars against real layout - thumb size and
 * position set by script, dragging, a click on the track, the hide types, the
 * native bar hidden only once mounted, and a virtual list scrolling inside it.
 */

import {
	each,
	html,
	hydrate,
	render,
	renderToString,
	resetIds,
} from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../../nebula.css";
import {
	ScrollArea,
	type ScrollAreaProps,
	ScrollBar,
} from "../../src/atoms/ScrollArea.js";
import { virtualList } from "../../src/primitives/virtualList.js";

let host: HTMLElement;
const cleanups: (() => void)[] = [];

beforeEach(() => {
	host = document.createElement("div");
	document.body.appendChild(host);
});
afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
});

const frame = () =>
	new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
async function settle(frames = 6): Promise<void> {
	for (let i = 0; i < frames; i++) await frame();
}
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function need<T extends Element>(root: ParentNode, selector: string): T {
	const found = root.querySelector<T>(selector);
	if (found === null) throw new Error(`missing ${selector}`);
	return found;
}

const tall = () => html`<div class="h-[1000px] w-24">tall</div>`;

function mountArea(
	props: ScrollAreaProps,
	content: () => ReturnType<typeof html>,
): HTMLElement {
	host.innerHTML = "";
	cleanups.push(render(ScrollArea({ ...props, children: content() }), host));
	return need(host, "[data-slot=scroll-area]");
}

const parts = (root: HTMLElement) => ({
	viewport: need<HTMLElement>(root, "[data-slot=scroll-area-viewport]"),
	bar: need<HTMLElement>(root, "[data-slot=scroll-area-scrollbar]"),
	thumb: need<HTMLElement>(root, "[data-slot=scroll-area-thumb]"),
});

function pointer(
	target: Element,
	type: string,
	x: number,
	y: number,
	pointerType = "mouse",
): void {
	target.dispatchEvent(
		new PointerEvent(type, {
			bubbles: true,
			cancelable: true,
			clientX: x,
			clientY: y,
			button: 0,
			pointerId: 1,
			pointerType,
		}),
	);
}

describe("ScrollArea bars in Chromium", () => {
	it("sizes and moves the thumb by script, and hides the native bar once mounted", async () => {
		const root = mountArea({ type: "always", class: "h-48 w-48" }, tall);
		await settle();
		const { viewport, bar, thumb } = parts(root);
		expect(viewport.clientHeight).toBe(192);
		const trackLength = bar.clientHeight - 2;
		const expected = Math.max(18, (trackLength * 192) / 1000);
		expect(Number.parseFloat(thumb.style.height)).toBeCloseTo(expected, 0);
		expect(getComputedStyle(viewport).scrollbarWidth).toBe("none");
		expect(viewport.getAttribute("tabindex")).toBe("0");
		viewport.scrollTop = 400;
		await settle();
		const moved = Number.parseFloat(thumb.style.transform.split(",")[1] ?? "0");
		expect(moved).toBeGreaterThan(0);
	});

	it("keeps the native bar before the script and has no style attribute in the server HTML", async () => {
		const view = () => ScrollArea({ class: "h-48 w-48", children: tall() });
		resetIds();
		const markup = renderToString(view());
		expect(markup).not.toMatch(/\sstyle=/);
		host.innerHTML = markup;
		const viewport = need<HTMLElement>(
			host,
			"[data-slot=scroll-area-viewport]",
		);
		expect(getComputedStyle(viewport).scrollbarWidth).toBe("thin");
		expect(viewport.hasAttribute("tabindex")).toBe(false);
		resetIds();
		cleanups.push(hydrate(host, view));
		await settle();
		expect(getComputedStyle(viewport).scrollbarWidth).toBe("none");
	});

	it("drags the thumb and jumps on a track click", async () => {
		const root = mountArea({ type: "always", class: "h-48 w-48" }, tall);
		await settle();
		const { viewport, bar, thumb } = parts(root);
		const rect = thumb.getBoundingClientRect();
		const x = rect.left + 2;
		pointer(thumb, "pointerdown", x, rect.top + 5);
		pointer(bar, "pointermove", x, rect.top + 5 + 40);
		pointer(bar, "pointerup", x, rect.top + 45);
		const range = 1000 - 192;
		const room = bar.clientHeight - 2 - thumb.getBoundingClientRect().height;
		expect(viewport.scrollTop).toBeGreaterThan(0);
		expect(viewport.scrollTop).toBeCloseTo((40 / room) * range, -1);

		viewport.scrollTop = 0;
		await settle();
		const track = bar.getBoundingClientRect();
		pointer(bar, "pointerdown", track.left + 2, track.bottom - 3);
		pointer(bar, "pointerup", track.left + 2, track.bottom - 3);
		expect(viewport.scrollTop).toBeGreaterThan(range - 60);
	});

	it("never takes a touch: the bar ignores touch pointers", async () => {
		const root = mountArea({ type: "always", class: "h-48 w-48" }, tall);
		await settle();
		const { viewport, bar, thumb } = parts(root);
		const rect = thumb.getBoundingClientRect();
		pointer(thumb, "pointerdown", rect.left + 2, rect.top + 5, "touch");
		pointer(bar, "pointermove", rect.left + 2, rect.top + 60, "touch");
		expect(viewport.scrollTop).toBe(0);
		expect(getComputedStyle(viewport).touchAction).not.toBe("none");
	});

	it("shows by type: auto, hover with its delay, scroll after a scroll", async () => {
		const auto = mountArea({ type: "auto", class: "h-48 w-48" }, tall);
		await settle();
		expect(parts(auto).bar.dataset.state).toBe("visible");

		const short = mountArea(
			{ type: "auto", class: "h-48 w-48" },
			() => html`<p>short</p>`,
		);
		await settle();
		expect(parts(short).bar.dataset.state).toBe("hidden");
		expect(parts(short).viewport.hasAttribute("tabindex")).toBe(false);

		const hover = mountArea(
			{ type: "hover", scrollHideDelay: 80, class: "h-48 w-48" },
			tall,
		);
		await settle();
		// The real pointer may rest over the page: start from a known state.
		hover.dispatchEvent(
			new PointerEvent("pointerleave", { pointerType: "mouse" }),
		);
		await wait(250);
		expect(parts(hover).bar.dataset.state).toBe("hidden");
		hover.dispatchEvent(
			new PointerEvent("pointerenter", { pointerType: "mouse" }),
		);
		await settle(2);
		expect(parts(hover).bar.dataset.state).toBe("visible");
		hover.dispatchEvent(
			new PointerEvent("pointerleave", { pointerType: "mouse" }),
		);
		await wait(250);
		expect(parts(hover).bar.dataset.state).toBe("hidden");

		const scroll = mountArea(
			{ type: "scroll", scrollHideDelay: 80, class: "h-48 w-48" },
			tall,
		);
		await settle();
		expect(parts(scroll).bar.dataset.state).toBe("hidden");
		parts(scroll).viewport.scrollTop = 50;
		await settle(2);
		expect(parts(scroll).bar.dataset.state).toBe("visible");
		await wait(300);
		expect(parts(scroll).bar.dataset.state).toBe("hidden");
	});

	it("runs shadcn's horizontal example with a ScrollBar child", async () => {
		host.innerHTML = "";
		cleanups.push(
			render(
				ScrollArea({
					type: "always",
					class: "w-48 whitespace-nowrap",
					children: html`<div class="h-10 w-[600px]">wide</div>${ScrollBar({ orientation: "horizontal" })}`,
				}),
				host,
			),
		);
		await settle();
		const root = need<HTMLElement>(host, "[data-slot=scroll-area]");
		const horizontal = need<HTMLElement>(root, "[data-orientation=horizontal]");
		const thumb = need<HTMLElement>(
			horizontal,
			"[data-slot=scroll-area-thumb]",
		);
		const { viewport } = parts(root);
		expect(getComputedStyle(viewport).overflowX).toBe("auto");
		expect(Number.parseFloat(thumb.style.width)).toBeGreaterThan(17);
		const rect = thumb.getBoundingClientRect();
		pointer(thumb, "pointerdown", rect.left + 3, rect.top + 2);
		pointer(horizontal, "pointermove", rect.left + 33, rect.top + 2);
		pointer(horizontal, "pointerup", rect.left + 33, rect.top + 2);
		expect(viewport.scrollLeft).toBeGreaterThan(0);
	});

	it("serves a virtual list that uses the viewport as its scroller", async () => {
		host.innerHTML = "";
		let viewport: HTMLElement | null = null;
		let rows: HTMLElement | null = null;
		const list = virtualList({
			container: () => rows,
			scrollElement: () => viewport,
			count: () => 500,
			size: 20,
			overscan: 2,
		});
		cleanups.push(
			render(
				ScrollArea({
					type: "always",
					class: "h-48 w-48",
					children: html`<div class="rows" .style="${() => `position:relative;height:${list.totalSize()}px`}">${each(
						list.items,
						(item) => item.key,
						(item) =>
							html`<div data-index="${() => item().index}" .style="${() => `position:absolute;left:0;height:20px;transform:translateY(${item().start}px)`}">row ${() => item().index}</div>`,
					)}</div>`,
				}),
				host,
			),
		);
		viewport = need<HTMLElement>(host, "[data-slot=scroll-area-viewport]");
		rows = need<HTMLElement>(host, ".rows");
		list.attach();
		cleanups.push(() => list.destroy());
		await settle();
		const { thumb } = parts(need<HTMLElement>(host, "[data-slot=scroll-area]"));
		const first = host.querySelectorAll("[data-index]").length;
		expect(first).toBeGreaterThan(5);
		expect(first).toBeLessThan(40);
		viewport.scrollTop = 5000;
		await settle();
		const indexes = [...host.querySelectorAll<HTMLElement>("[data-index]")].map(
			(row) => Number(row.dataset.index),
		);
		expect(Math.min(...indexes)).toBeGreaterThan(200);
		expect(
			Number.parseFloat(thumb.style.transform.split(",")[1] ?? "0"),
		).toBeGreaterThan(5);
	});
});

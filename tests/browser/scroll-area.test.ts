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
	signal,
} from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../../nebula.css";
import {
	ScrollArea,
	type ScrollAreaProps,
	ScrollBar,
} from "../../src/atoms/ScrollArea.js";
import {
	Command,
	CommandInput,
	CommandItem,
	CommandList,
} from "../../src/organisms/Command.js";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "../../src/organisms/Select.js";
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

	it("wires a ScrollBar that arrives, leaves and comes back after the mount", async () => {
		const loaded = signal(false);
		cleanups.push(
			render(
				ScrollArea({
					type: "always",
					class: "w-48 whitespace-nowrap",
					children: () =>
						loaded()
							? html`<div class="h-10 w-[600px]">wide</div>${ScrollBar({ orientation: "horizontal" })}`
							: html`<p>loading</p>`,
				}),
				host,
			),
		);
		await settle();
		const root = need<HTMLElement>(host, "[data-slot=scroll-area]");
		const { viewport } = parts(root);
		expect(root.querySelector("[data-orientation=horizontal]")).toBeNull();
		for (let round = 0; round < 2; round += 1) {
			loaded(true);
			await settle();
			const bars = root.querySelectorAll<HTMLElement>(
				"[data-orientation=horizontal]",
			);
			expect(bars).toHaveLength(1);
			const bar = need<HTMLElement>(root, "[data-orientation=horizontal]");
			const thumb = need<HTMLElement>(bar, "[data-slot=scroll-area-thumb]");
			expect(bar.dataset.state).toBe("visible");
			expect(getComputedStyle(bar).opacity).not.toBe("0");
			expect(Number.parseFloat(thumb.style.width)).toBeGreaterThan(17);
			const rect = thumb.getBoundingClientRect();
			pointer(thumb, "pointerdown", rect.left + 3, rect.top + 2);
			pointer(bar, "pointermove", rect.left + 33, rect.top + 2);
			pointer(bar, "pointerup", rect.left + 33, rect.top + 2);
			expect(viewport.scrollLeft).toBeGreaterThan(0);
			loaded(false);
			await settle();
			expect(root.querySelector("[data-orientation=horizontal]")).toBeNull();
		}
	});

	it("draws one vertical bar when the app's own arrives after the mount", async () => {
		const own = signal(false);
		cleanups.push(
			render(
				ScrollArea({
					type: "always",
					class: "h-48 w-48",
					children: () => html`${tall()}${own() ? ScrollBar({}) : null}`,
				}),
				host,
			),
		);
		const root = need<HTMLElement>(host, "[data-slot=scroll-area]");
		for (const present of [false, true, false]) {
			own(present);
			await settle();
			const bars = root.querySelectorAll<HTMLElement>(
				"[data-orientation=vertical]",
			);
			expect(bars).toHaveLength(1);
			expect(bars[0]?.dataset.state).toBe("visible");
			expect(
				need<HTMLElement>(root, "[data-slot=scroll-area-thumb]").style.height,
			).not.toBe("");
		}
	});

	it("wires the bar of a nested area to that area alone", async () => {
		cleanups.push(
			render(
				ScrollArea({
					type: "always",
					class: "h-48 w-48",
					children: html`${tall()}${ScrollArea({
						type: "always",
						class: "w-24 whitespace-nowrap",
						children: html`<div class="h-10 w-[600px]">wide</div>${ScrollBar({ orientation: "horizontal" })}`,
					})}`,
				}),
				host,
			),
		);
		await settle();
		const [outer, inner] = [
			...host.querySelectorAll<HTMLElement>("[data-slot=scroll-area-viewport]"),
		];
		const thumb = need<HTMLElement>(
			host,
			"[data-orientation=horizontal] [data-slot=scroll-area-thumb]",
		);
		const rect = thumb.getBoundingClientRect();
		pointer(thumb, "pointerdown", rect.left + 1, rect.top + 2);
		pointer(thumb, "pointermove", rect.left + 21, rect.top + 2);
		pointer(thumb, "pointerup", rect.left + 21, rect.top + 2);
		expect(inner?.scrollLeft).toBeGreaterThan(0);
		expect(outer?.scrollLeft).toBe(0);
	});

	it("is a tab stop only for an axis that can scroll", async () => {
		// Vertical by default: what overflows sideways is clipped, not scrolled.
		const root = mountArea(
			{ type: "auto", class: "h-48 w-48" },
			() => html`<div class="h-10 w-[600px]">wide</div>`,
		);
		await settle();
		expect(parts(root).viewport.hasAttribute("tabindex")).toBe(false);
	});

	it("scrolls a Command's list, and follows its highlight and its search", async () => {
		cleanups.push(
			render(
				Command({
					label: "Rows",
					children: () =>
						html`${CommandInput({})}${ScrollArea({
							type: "always",
							class: "h-40 w-48",
							children: CommandList({
								class: "max-h-none overflow-visible",
								children: () =>
									html`${Array.from({ length: 40 }, (_, at) =>
										CommandItem({ value: `row ${at}`, children: `row ${at}` }),
									)}`,
							}),
						})}`,
				}),
				host,
			),
		);
		const root = need<HTMLElement>(host, "[data-slot=scroll-area]");
		await settle();
		const { viewport, thumb } = parts(root);
		const size = thumb.getBoundingClientRect().height;
		const input = need<HTMLInputElement>(host, "input");
		input.focus();
		input.dispatchEvent(
			new KeyboardEvent("keydown", { key: "End", bubbles: true }),
		);
		await settle();
		expect(viewport.scrollTop).toBeGreaterThan(500);
		const last = need(root, "[data-slot=command-item][aria-selected=true]");
		expect(last.textContent?.trim()).toBe("row 39");
		expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
			viewport.getBoundingClientRect().bottom + 1,
		);
		input.value = "row 1";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		await settle();
		expect(thumb.getBoundingClientRect().height).toBeGreaterThan(size);
	});

	it("scrolls a Select's options, and follows its highlight", async () => {
		cleanups.push(
			render(
				Select({
					children: () =>
						html`${SelectTrigger({ children: SelectValue({}) })}${SelectContent(
							{
								position: "popper",
								children: () =>
									ScrollArea({
										type: "always",
										class: "h-40",
										children: html`${Array.from({ length: 40 }, (_, at) =>
											SelectItem({ value: `r${at}`, children: `row ${at}` }),
										)}`,
									}),
							},
						)}`,
				}),
				host,
			),
		);
		const trigger = need<HTMLElement>(host, "[data-slot=select-trigger]");
		trigger.focus();
		trigger.click();
		await settle(12);
		const root = need<HTMLElement>(document, "[data-slot=scroll-area]");
		const { viewport, thumb } = parts(root);
		expect(thumb.getBoundingClientRect().height).toBeGreaterThan(0);
		document.activeElement?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "End", bubbles: true }),
		);
		await settle();
		expect(viewport.scrollTop).toBeGreaterThan(500);
		document.activeElement?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
		);
		await settle();
		expect(trigger.textContent).toContain("row 39");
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

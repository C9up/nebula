/**
 * `MessageScrollerItems` in Chromium, a reader scrolled up: a row that grows
 * above what they read is made up for once, and a row that grows within it
 * moves nothing above it. The browser's own scroll anchoring and the window's
 * anchor must not both make up for it, nor the browser alone anchor on a
 * message built in full after the block. A message built in full before the
 * block that grows is made up for as well.
 */

import "../../nebula.css";
import {
	html,
	type ReadSignal,
	render,
	signal,
	type TemplateResult,
} from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	MessageScroller,
	MessageScrollerContent,
	MessageScrollerItem,
	MessageScrollerItems,
	MessageScrollerProvider,
	MessageScrollerViewport,
} from "../../src/organisms/MessageScroller.js";

interface Turn {
	id: string;
	role: "user" | "assistant";
	text: string;
}

const LONG =
	"A longer reply, which wraps onto several lines in a narrow log so that it takes room. ";

function turn(index: number): Turn {
	const user = index % 2 === 0;
	return {
		id: `m${index}`,
		role: user ? "user" : "assistant",
		text: user ? `Question ${index}` : `Reply ${index}.`,
	};
}

const conversation = (count: number): Turn[] =>
	Array.from({ length: count }, (_, index) => turn(index));

let host: HTMLElement;
const cleanups: (() => void)[] = [];
const errors: string[] = [];
const onError = (event: ErrorEvent): void => {
	errors.push(event.message);
};

beforeEach(() => {
	host = document.createElement("div");
	host.style.width = "400px";
	host.style.height = "480px";
	document.body.appendChild(host);
	errors.length = 0;
	window.addEventListener("error", onError);
});

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
	window.removeEventListener("error", onError);
});

const frame = () =>
	new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function settle(frames = 4): Promise<void> {
	for (let i = 0; i < frames; i++) await frame();
}

/**
 * The log; `live` adds a message built in full after the block, `before` one
 * before it.
 */
function mountLog(
	turns: ReadSignal<readonly Turn[]>,
	{ live = false, before }: { live?: boolean; before?: TemplateResult } = {},
): void {
	cleanups.push(
		render(
			MessageScrollerProvider({
				children: () =>
					MessageScroller({
						children: MessageScrollerViewport({
							children: MessageScrollerContent({
								class: "p-4",
								children: () =>
									html`${
										before === undefined
											? null
											: MessageScrollerItem({
													messageId: "before",
													children: before,
												})
									}${MessageScrollerItems<Turn>({
										items: turns,
										messageId: (t) => t.id,
										scrollAnchor: (t) => t.role === "user",
										textValue: (t) => t.text,
										render: (t) =>
											html`<p class="text-sm">${() => t().text}</p>`,
									})}${
										live
											? MessageScrollerItem({
													messageId: "live",
													children: html`<p class="text-sm">${LONG.repeat(8)}</p>`,
												})
											: null
									}`,
							}),
						}),
					}),
			}),
			host,
		),
	);
}

const viewport = (): HTMLElement => {
	const element = document.querySelector<HTMLElement>(
		"[data-slot=message-scroller-viewport]",
	);
	if (element === null) throw new Error("no viewport");
	return element;
};

const rows = (): HTMLElement[] => [
	...document.querySelectorAll<HTMLElement>(
		"[data-slot=message-scroller-items] [data-message-id]",
	),
];

function row(id: string): HTMLElement {
	const element = rows().find(
		(candidate) => candidate.dataset.messageId === id,
	);
	if (element === undefined) throw new Error(`no row ${id}`);
	return element;
}

/** A row's top, relative to the viewport's top. */
const topOf = (id: string): number =>
	row(id).getBoundingClientRect().top - viewport().getBoundingClientRect().top;

/** The first row whose top is in view, and the last built wholly above it. */
function aroundTop(): { read: string; next: string; hidden: string } {
	const box = viewport().getBoundingClientRect();
	const built = rows();
	const at = built.findIndex(
		(element) => element.getBoundingClientRect().top >= box.top,
	);
	const hidden = built.findLast(
		(element) => element.getBoundingClientRect().bottom < box.top,
	);
	const id = (element: HTMLElement | undefined): string =>
		element?.dataset.messageId ?? "";
	if (at === -1 || hidden === undefined) throw new Error("no rows to read");
	return { read: id(built[at]), next: id(built[at + 1]), hidden: id(hidden) };
}

/** The reader takes the viewport: a wheel, then a scroll. */
async function readAt(offset: number): Promise<void> {
	const box = viewport();
	box.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
	box.scrollTop = offset;
	await settle(6);
}

/** Give the turn `id` a longer text, as a reply that streams in. */
function grow(turns: ReturnType<typeof signal<readonly Turn[]>>, id: string) {
	turns(
		turns().map((t) =>
			t.id === id ? { ...t, text: `${t.text} ${LONG.repeat(4)}` } : t,
		),
	);
}

describe("MessageScrollerItems, a row that grows while the reader is up", () => {
	it("keeps the message read in place when a row above it grows", async () => {
		const turns = signal<readonly Turn[]>(conversation(400));
		mountLog(turns);
		await settle(8);
		await readAt(viewport().scrollHeight / 2);
		const { read, hidden: above } = aroundTop();
		const top = topOf(read);
		const height = row(above).getBoundingClientRect().height;
		grow(turns, above);
		await settle(6);
		expect(topOf(read)).toBeCloseTo(top, 0);
		expect(row(above).getBoundingClientRect().height).toBeGreaterThan(
			height + 40,
		);
		expect(errors).toEqual([]);
	});

	it("keeps the rows above in place when a row in view grows", async () => {
		const turns = signal<readonly Turn[]>(conversation(400));
		mountLog(turns);
		await settle(8);
		await readAt(viewport().scrollHeight / 2);
		const { read, next: below } = aroundTop();
		const top = topOf(read);
		const belowTop = topOf(below);
		grow(turns, read);
		await settle(6);
		expect(topOf(read)).toBeCloseTo(top, 0);
		expect(topOf(below)).toBeGreaterThan(belowTop + 40);
		expect(errors).toEqual([]);
	});

	it("does the same with a message built in full in view after the block", async () => {
		const turns = signal<readonly Turn[]>(conversation(400));
		mountLog(turns, { live: true });
		await settle(8);
		const box = viewport();
		// From the end, whose rows are measured, up until that message is
		// 300 px down the viewport.
		await readAt(box.scrollHeight);
		const live = (): number =>
			(document.querySelector("[data-message-id=live]")?.getBoundingClientRect()
				.top ?? 0) - box.getBoundingClientRect().top;
		await readAt(box.scrollTop + live() - 300);
		expect(live()).toBeCloseTo(300, 0);
		// A row above the one read grows, then the one read.
		const above = aroundTop();
		const aboveTop = topOf(above.read);
		grow(turns, above.hidden);
		await settle(6);
		expect(topOf(above.read)).toBeCloseTo(aboveTop, 0);
		const within = aroundTop();
		const withinTop = topOf(within.read);
		grow(turns, within.read);
		await settle(6);
		expect(topOf(within.read)).toBeCloseTo(withinTop, 0);
		expect(errors).toEqual([]);
	});

	it("keeps the message read in place when a message built in full before the block grows", async () => {
		const turns = signal<readonly Turn[]>(conversation(400));
		const extra = signal(0);
		mountLog(turns, {
			before: html`<p class="text-sm">${LONG}</p><div .style="${() => `height:${extra()}px`}"></div>`,
		});
		await settle(8);
		const before = document.querySelector<HTMLElement>(
			"[data-message-id=before]",
		);
		if (before === null) throw new Error("no message before the block");
		// Laid out though off screen, as one near the viewport is.
		before.style.contentVisibility = "visible";
		await settle(2);
		await readAt(viewport().scrollHeight / 2);
		const height = before.getBoundingClientRect().height;
		const first = aroundTop();
		const firstTop = topOf(first.read);
		extra(120);
		await settle(12);
		expect(before.getBoundingClientRect().height).toBeCloseTo(height + 120, 0);
		expect(topOf(first.read)).toBeCloseTo(firstTop, 0);
		// A row of the block above the one read still moves it once.
		const then = aroundTop();
		const thenTop = topOf(then.read);
		grow(turns, then.hidden);
		await settle(12);
		expect(topOf(then.read)).toBeCloseTo(thenTop, 0);
		expect(errors).toEqual([]);
	});

	it("keeps the message read in place when a message before the block grows by its padding or border", async () => {
		const turns = signal<readonly Turn[]>(conversation(400));
		mountLog(turns, { before: html`<p class="text-sm">${LONG}</p>` });
		await settle(8);
		const before = document.querySelector<HTMLElement>(
			"[data-message-id=before]",
		);
		if (before === null) throw new Error("no message before the block");
		// Laid out though off screen, as one near the viewport is.
		before.style.contentVisibility = "visible";
		await settle(2);
		await readAt(viewport().scrollHeight / 2);
		// Its content box stays the same size: only its border box grows.
		const height = before.getBoundingClientRect().height;
		const first = aroundTop();
		const firstTop = topOf(first.read);
		before.style.paddingBottom = "120px";
		await settle(12);
		expect(before.getBoundingClientRect().height).toBeCloseTo(height + 120, 0);
		expect(topOf(first.read)).toBeCloseTo(firstTop, 0);
		const then = aroundTop();
		const thenTop = topOf(then.read);
		before.style.borderBottom = "40px solid transparent";
		await settle(12);
		expect(before.getBoundingClientRect().height).toBeCloseTo(height + 160, 0);
		expect(topOf(then.read)).toBeCloseTo(thenTop, 0);
		expect(errors).toEqual([]);
	});
});

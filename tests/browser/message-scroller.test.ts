/**
 * `MessageScrollerItems` in Chromium: a conversation of 5,000 messages of
 * their own heights, of which only those in view are built. It opens at the
 * end; it follows a reply that streams in while the reader is there; a new
 * anchored turn goes to the top with the turn before it peeking; a reader who
 * scrolled up keeps the message they read when messages arrive below or the
 * history loads above; `scrollToMessage` reaches a message not built.
 */

import "../../nebula.css";
import { component, html, type ReadSignal, render, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	MessageScroller,
	MessageScrollerButton,
	type MessageScrollerCommands,
	MessageScrollerContent,
	MessageScrollerItem,
	MessageScrollerItems,
	MessageScrollerProvider,
	MessageScrollerViewport,
	type MessageScrollerVisibilityState,
	useMessageScroller,
	useMessageScrollerVisibility,
} from "../../src/organisms/MessageScroller.js";

interface Turn {
	id: string;
	role: "user" | "assistant";
	text: string;
}

const LONG =
	"A longer reply, which wraps onto several lines in a narrow log so that the messages are not all of one height. ";

function turn(index: number, prefix = "m"): Turn {
	const user = index % 2 === 0;
	return {
		id: `${prefix}${index}`,
		role: user ? "user" : "assistant",
		text: user
			? `Question ${prefix}${index}`
			: `Reply ${prefix}${index}. ${LONG.repeat(1 + (index % 5))}`,
	};
}

const conversation = (count: number, prefix = "m"): Turn[] =>
	Array.from({ length: count }, (_, index) => turn(index, prefix));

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

let commands: MessageScrollerCommands | undefined;
let visibility: ReadSignal<MessageScrollerVisibilityState> | undefined;

const Probe = component(() => {
	commands = useMessageScroller();
	visibility = useMessageScrollerVisibility();
	return html``;
});

function mountLog(turns: ReadSignal<readonly Turn[]>, autoScroll = true): void {
	cleanups.push(
		render(
			MessageScrollerProvider({
				autoScroll,
				children: () =>
					html`${MessageScroller({
						children: html`${MessageScrollerViewport({
							children: MessageScrollerContent({
								class: "p-4",
								children: () =>
									MessageScrollerItems<Turn>({
										items: turns,
										messageId: (t) => t.id,
										scrollAnchor: (t) => t.role === "user",
										textValue: (t) => t.text,
										render: (t) =>
											html`<p class="text-sm">${() => t().text}</p>`,
									}),
							}),
						})}${MessageScrollerButton({})}${Probe({})}`,
					})}`,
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

const row = (id: string): HTMLElement | undefined =>
	rows().find((element) => element.dataset.messageId === id);

/** A row's top, relative to the viewport's top. */
function topOf(id: string): number | undefined {
	const element = row(id);
	if (element === undefined) return undefined;
	return (
		element.getBoundingClientRect().top - viewport().getBoundingClientRect().top
	);
}

/** The first row whose bottom is below the viewport's top. */
function firstShown(): { id: string; top: number } {
	const box = viewport().getBoundingClientRect();
	for (const element of rows()) {
		const rect = element.getBoundingClientRect();
		if (rect.bottom > box.top + 1) {
			return { id: element.dataset.messageId ?? "", top: rect.top - box.top };
		}
	}
	throw new Error("no row in view");
}

const gapToEnd = (): number => {
	const box = viewport();
	return box.scrollHeight - box.clientHeight - box.scrollTop;
};

/** The reader takes the viewport: a wheel, then a scroll. */
async function readAt(offset: number): Promise<void> {
	const box = viewport();
	box.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
	box.scrollTop = offset;
	await settle(6);
}

describe("MessageScrollerItems in a browser", () => {
	it("opens at the end of 5,000 messages, building only those in view", async () => {
		const turns = signal<readonly Turn[]>(conversation(5000));
		mountLog(turns);
		await settle(8);
		const box = viewport();
		expect(box.hasAttribute("data-pending-scroll")).toBe(false);
		expect(box.scrollHeight).toBeGreaterThan(5000 * 40);
		expect(gapToEnd()).toBeLessThanOrEqual(1);
		expect(rows().length).toBeLessThan(30);
		const last = row("m4999");
		expect(last).toBeDefined();
		expect(last?.getBoundingClientRect().bottom).toBeLessThanOrEqual(
			box.getBoundingClientRect().bottom + 0.5,
		);
		// The log keeps its role; the window's rows are not read out as they
		// come and go.
		const log = document.querySelector("[data-slot=message-scroller-content]");
		expect(log?.getAttribute("role")).toBe("log");
		expect(
			document
				.querySelector("[data-slot=message-scroller-items]")
				?.getAttribute("aria-live"),
		).toBe("off");
		expect(errors).toEqual([]);
	});

	it("covers the viewport with rows wherever the reader scrolls", async () => {
		const turns = signal<readonly Turn[]>(conversation(5000));
		mountLog(turns);
		await settle(8);
		for (const offset of [0, 12_345, 150_000]) {
			await readAt(offset);
			const box = viewport().getBoundingClientRect();
			const built = rows().map((element) => element.getBoundingClientRect());
			expect(built.some((rect) => rect.top <= box.top + 16 + 0.5)).toBe(true);
			expect(built.some((rect) => rect.bottom >= box.bottom - 0.5)).toBe(true);
			expect(rows().length).toBeLessThan(30);
		}
		expect(errors).toEqual([]);
	});

	it("follows a reply that streams in while the reader is at the end", async () => {
		const turns = signal<readonly Turn[]>(conversation(5000));
		mountLog(turns);
		await settle(8);
		const reply: Turn = { id: "r1", role: "assistant", text: "Thinking" };
		turns([...turns(), reply]);
		await settle(4);
		for (let step = 0; step < 8; step++) {
			turns([
				...turns().slice(0, -1),
				{ ...reply, text: `${reply.text} ${LONG.repeat(step + 1)}` },
			]);
			await settle(3);
			expect(gapToEnd()).toBeLessThanOrEqual(1);
		}
		expect(row("r1")?.textContent).toContain("Thinking");
		expect(errors).toEqual([]);
	});

	it("scrolls a new anchored turn to the top, the turn before it peeking", async () => {
		const turns = signal<readonly Turn[]>(conversation(5000));
		mountLog(turns);
		await settle(8);
		turns([...turns(), { id: "q1", role: "user", text: "A new question" }]);
		await settle(8);
		// The content's padding, then the 64 px peek of the turn before.
		expect(topOf("q1")).toBeCloseTo(16 + 64, 0);
		const reply: Turn = { id: "r1", role: "assistant", text: "Hm" };
		turns([...turns(), reply]);
		for (let step = 0; step < 4; step++) {
			turns([
				...turns().slice(0, -1),
				{ ...reply, text: `${reply.text} ${LONG.repeat(step + 1)}` },
			]);
			await settle(3);
			expect(topOf("q1")).toBeCloseTo(16 + 64, 0);
		}
		expect(errors).toEqual([]);
	});

	it("keeps the message read when messages arrive below", async () => {
		const turns = signal<readonly Turn[]>(conversation(5000));
		mountLog(turns);
		await settle(8);
		await readAt(100_000);
		const before = firstShown();
		// Replies: a question of the user's own would be scrolled to the top.
		turns([
			...turns(),
			...conversation(3, "n").map((t) => ({
				...t,
				role: "assistant" as const,
			})),
		]);
		await settle(6);
		expect(topOf(before.id)).toBeCloseTo(before.top, 0);
		expect(errors).toEqual([]);
	});

	it("keeps the message read when the history loads above", async () => {
		const turns = signal<readonly Turn[]>(conversation(5000));
		mountLog(turns);
		await settle(8);
		await readAt(100_000);
		let before = firstShown();
		turns([...conversation(200, "h"), ...turns()]);
		await settle(6);
		expect(topOf(before.id)).toBeCloseTo(before.top, 0);

		// At the very top too: the reader who reached it to load more stays on
		// the message they were reading.
		await readAt(0);
		before = firstShown();
		expect(before.id).toBe("h0");
		turns([...conversation(50, "g"), ...turns()]);
		await settle(6);
		expect(topOf("h0")).toBeCloseTo(before.top, 0);

		// And at the bottom, where the new scroll range is needed to hold it.
		await readAt(viewport().scrollHeight);
		before = firstShown();
		turns([...conversation(400, "f"), ...turns()]);
		await settle(6);
		expect(topOf(before.id)).toBeCloseTo(before.top, 0);
		expect(errors).toEqual([]);
	});

	it("scrolls to a message not built, and counts the messages on screen", async () => {
		const turns = signal<readonly Turn[]>(conversation(5000));
		mountLog(turns);
		await settle(8);
		expect(row("m1234")).toBeUndefined();
		expect(commands?.scrollToMessage("m1234", { align: "start" })).toBe(true);
		await settle(16);
		expect(topOf("m1234")).toBeCloseTo(16, 0);
		// The question is short: it sits above the line the peek draws under
		// the top, and its reply is the first message counted on screen.
		const seen = visibility?.();
		expect(seen?.visibleMessageIds[0]).toBe("m1235");
		expect(seen?.visibleMessageIds.length).toBeGreaterThan(1);
		expect(seen?.currentAnchorId).toBe("m1234");
		expect(errors).toEqual([]);
	});

	it("announces a message added to the log", async () => {
		const turns = signal<readonly Turn[]>(conversation(50));
		mountLog(turns);
		await settle(6);
		turns([...turns(), { id: "q1", role: "user", text: "Is it read out?" }]);
		await settle(2);
		const announcer = document.querySelector(
			"[data-message-scroller-announcer]",
		);
		expect(announcer?.textContent).toBe("Is it read out?");
		expect(announcer?.closest("[role=log]")).not.toBeNull();
		expect(announcer?.closest("[aria-live=off]")).toBeNull();
	});
});

describe("MessageScrollerItem in a browser", () => {
	it("scrolls to a message among others not yet drawn", async () => {
		// Heights far from the 10rem assumed for a message out of view.
		const turns = Array.from({ length: 24 }, (_, index) => ({
			id: `i${index}`,
			height: index % 2 === 0 ? 48 : 420 + (index % 5) * 60,
		}));
		cleanups.push(
			render(
				MessageScrollerProvider({
					children: () =>
						html`${MessageScroller({
							children: html`${MessageScrollerViewport({
								children: MessageScrollerContent({
									class: "p-4",
									children: () =>
										turns.map((t) =>
											MessageScrollerItem({
												messageId: t.id,
												children: html`<div style="${`height:${t.height}px`}">${t.id}</div>`,
											}),
										),
								}),
							})}${Probe({})}`,
						})}`,
				}),
				host,
			),
		);
		await settle(10);
		commands?.scrollToEnd();
		await settle(30);

		for (const id of ["i4", "i20", "i9", "i2"]) {
			commands?.scrollToMessage(id);
			await settle(40);
			const element = document.querySelector<HTMLElement>(
				`[data-message-id=${id}]`,
			);
			const top =
				(element?.getBoundingClientRect().top ?? Number.NaN) -
				viewport().getBoundingClientRect().top;
			expect(top, id).toBeGreaterThanOrEqual(0);
			expect(top, id).toBeLessThan(40);
		}
	});
});

/**
 * `MessageBranch` inside `MessageScrollerItems`, in Chromium: changing the
 * branch of an answer changes its height, and the reader keeps their place.
 * At the end of the conversation the view still follows the end; scrolled up,
 * the message being read does not move.
 */

import "../../nebula.css";
import { html, type ReadSignal, render, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	MessageBranch,
	MessageBranchContent,
	MessageBranchNext,
	MessageBranchPage,
	MessageBranchPrevious,
	MessageBranchSelector,
} from "../../src/organisms/MessageBranch.js";
import {
	MessageScroller,
	MessageScrollerContent,
	MessageScrollerItems,
	MessageScrollerProvider,
	MessageScrollerViewport,
} from "../../src/organisms/MessageScroller.js";

interface Turn {
	id: string;
	role: "user" | "assistant";
	/** One text per branch; a question has one. */
	versions: readonly string[];
}

const LONG =
	"A longer version of the reply, which wraps onto several lines in a narrow log. ";

function turn(index: number): Turn {
	const user = index % 2 === 0;
	return user
		? { id: `m${index}`, role: "user", versions: [`Question ${index}`] }
		: {
				id: `m${index}`,
				role: "assistant",
				versions: [
					`Reply ${index}, short.`,
					`Reply ${index}, long. ${LONG.repeat(4)}`,
					`Reply ${index}, medium. ${LONG}`,
				],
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

function message(t: () => Turn) {
	const versions = t().versions;
	if (versions.length === 1) return html`<p class="text-sm">${versions[0]}</p>`;
	return MessageBranch({
		children: () =>
			html`${MessageBranchContent({
				children: versions.map((text) => html`<p class="text-sm">${text}</p>`),
			})}${MessageBranchSelector({
				children: html`${MessageBranchPrevious({})}${MessageBranchPage({})}${MessageBranchNext({})}`,
			})}`,
	});
}

function mountLog(turns: ReadSignal<readonly Turn[]>): void {
	cleanups.push(
		render(
			MessageScrollerProvider({
				children: () =>
					MessageScroller({
						children: MessageScrollerViewport({
							children: MessageScrollerContent({
								class: "p-4",
								children: () =>
									MessageScrollerItems<Turn>({
										items: turns,
										messageId: (t) => t.id,
										scrollAnchor: (t) => t.role === "user",
										textValue: (t) => t.versions[0] ?? "",
										render: message,
									}),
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

const gapToEnd = (): number => {
	const box = viewport();
	return box.scrollHeight - box.clientHeight - box.scrollTop;
};

/** The first answer whose top is in view, with its branch buttons. */
function answerInView(): { id: string; top: number; next: HTMLElement } {
	const box = viewport().getBoundingClientRect();
	for (const element of rows()) {
		const rect = element.getBoundingClientRect();
		const next = element.querySelector<HTMLElement>(
			"[data-slot=message-branch-next]",
		);
		if (next !== null && rect.top >= box.top && rect.top < box.bottom - 80) {
			return {
				id: element.dataset.messageId ?? "",
				top: rect.top - box.top,
				next,
			};
		}
	}
	throw new Error("no answer in view");
}

async function readAt(offset: number): Promise<void> {
	const box = viewport();
	box.dispatchEvent(new WheelEvent("wheel", { bubbles: true }));
	box.scrollTop = offset;
	await settle(6);
}

describe("MessageBranch in a MessageScroller", () => {
	it("keeps following the end when the last answer changes branch", async () => {
		const turns = signal<readonly Turn[]>(conversation(400));
		mountLog(turns);
		await settle(8);
		expect(gapToEnd()).toBeLessThanOrEqual(1);
		const last = rows().at(-1);
		const next = last?.querySelector<HTMLElement>(
			"[data-slot=message-branch-next]",
		);
		const before = last?.getBoundingClientRect().height ?? 0;
		next?.click();
		await settle(6);
		expect(last?.getBoundingClientRect().height ?? 0).toBeGreaterThan(before);
		expect(gapToEnd()).toBeLessThanOrEqual(1);
		expect(
			last?.querySelector("[data-slot=message-branch-page]")?.textContent,
		).toBe("2 of 3");
		expect(errors).toEqual([]);
	});

	// A branch change is a row that grows (or shrinks) in view: the scroller
	// must compensate once, not twice (bug 055, fixed in 46a9f6b).
	it("keeps the answer being read in place when it changes branch", async () => {
		const turns = signal<readonly Turn[]>(conversation(400));
		mountLog(turns);
		await settle(8);
		await readAt(viewport().scrollHeight / 2);
		const answer = answerInView();
		answer.next.click();
		await settle(6);
		expect(topOf(answer.id)).toBeCloseTo(answer.top, 0);
		// And on, to a shorter version.
		answer.next.click();
		await settle(6);
		expect(topOf(answer.id)).toBeCloseTo(answer.top, 0);
		expect(errors).toEqual([]);
	});
});

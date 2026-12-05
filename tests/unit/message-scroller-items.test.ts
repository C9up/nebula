/**
 * `MessageScrollerItems` in jsdom and on the server.
 *
 * jsdom has no layout: the viewport reads no height, so the window stays the
 * one the estimate gives — the last screenful when the log opens at the end,
 * the first when it opens at the start. What the server sends, what the log
 * says to a screen reader, and `scrollToMessage` for a message not built are
 * what these tests hold; the scrolling itself is checked in Chromium
 * (`tests/browser/message-scroller.test.ts`).
 */

import {
	component,
	html,
	renderToString,
	resetIds,
	signal,
} from "@c9up/aurora";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
	MessageScroller,
	type MessageScrollerCommands,
	MessageScrollerContent,
	type MessageScrollerDefaultScrollPosition,
	MessageScrollerItems,
	MessageScrollerProvider,
	MessageScrollerViewport,
	useMessageScroller,
} from "../../src/organisms/MessageScroller.js";
import { type Mounted, mount } from "./helpers.js";

interface Turn {
	id: string;
	role: "user" | "assistant";
	text: string;
}

const conversation = (count: number): Turn[] =>
	Array.from({ length: count }, (_, index) => ({
		id: `m${index}`,
		role: index % 2 === 0 ? "user" : "assistant",
		text: `Message ${index}`,
	}));

let commands: MessageScrollerCommands | undefined;

const Probe = component(() => {
	commands = useMessageScroller();
	return html``;
});

function log(
	turns: () => readonly Turn[],
	defaultScrollPosition?: MessageScrollerDefaultScrollPosition,
) {
	return MessageScrollerProvider({
		defaultScrollPosition,
		children: () =>
			html`${MessageScroller({
				children: html`${MessageScrollerViewport({
					children: MessageScrollerContent({
						children: () =>
							MessageScrollerItems<Turn>({
								items: turns,
								messageId: (t) => t.id,
								scrollAnchor: (t) => t.role === "user",
								textValue: (t) => t.text,
								render: (t) => html`<p>${() => t().text}</p>`,
							}),
					}),
				})}${Probe({})}`,
			})}`,
	});
}

const builtIds = (out: string): string[] =>
	[...out.matchAll(/data-message-id="(m\d+)"/g)].map((match) => match[1] ?? "");

const views: Mounted[] = [];

// jsdom has no `scrollTo`; the scroller calls it on every change.
const savedScrollTo = Object.getOwnPropertyDescriptor(
	Element.prototype,
	"scrollTo",
);

beforeAll(() => {
	Object.defineProperty(Element.prototype, "scrollTo", {
		configurable: true,
		value(this: Element, options: ScrollToOptions) {
			if (options.top !== undefined) this.scrollTop = options.top;
		},
	});
});

afterAll(() => {
	if (savedScrollTo === undefined) {
		Reflect.deleteProperty(Element.prototype, "scrollTo");
	} else Object.defineProperty(Element.prototype, "scrollTo", savedScrollTo);
});

afterEach(() => {
	for (const view of views.splice(0)) view.dispose();
	commands = undefined;
});

describe("nebula > MessageScrollerItems", () => {
	it("sends the server the last screenful, with no style attribute", () => {
		resetIds();
		const out = renderToString(log(() => conversation(5000)));
		const ids = builtIds(out);
		expect(ids.length).toBeGreaterThan(2);
		expect(ids.length).toBeLessThan(30);
		expect(ids.at(-1)).toBe("m4999");
		expect(out).toContain('role="log"');
		expect(out).toContain('aria-live="off"');
		expect(out).toContain("data-message-scroller-announcer");
		// CSP: the spacers' heights are set by the script, never as attributes.
		expect(out).not.toContain("style=");
	});

	it("sends the first screenful to a log that opens at the start", () => {
		resetIds();
		const ids = builtIds(
			renderToString(log(() => conversation(5000), "start")),
		);
		expect(ids[0]).toBe("m0");
		expect(ids.length).toBeLessThan(30);
	});

	it("keeps the window's rows out of the live region, and announces what arrives", async () => {
		const turns = signal<readonly Turn[]>(conversation(50));
		const view = mount(log(turns));
		views.push(view);
		const block = view.host.querySelector("[data-slot=message-scroller-items]");
		expect(block?.getAttribute("aria-live")).toBe("off");
		expect(block?.closest("[role=log]")).not.toBeNull();
		const announcer = view.host.querySelector(
			"[data-message-scroller-announcer]",
		);
		// The first fill is not read out: it is the page, not news.
		await Promise.resolve();
		expect(announcer?.textContent).toBe("");
		turns([...turns(), { id: "q1", role: "user", text: "Is it read out?" }]);
		await Promise.resolve();
		await Promise.resolve();
		expect(announcer?.textContent).toBe("Is it read out?");
		expect(announcer?.closest("[aria-live=off]")).toBeNull();
	});

	it("scrolls to a message the window has not built", () => {
		const view = mount(log(() => conversation(5000)));
		views.push(view);
		const ids = [
			...view.host.querySelectorAll<HTMLElement>("[data-message-id]"),
		].map((row) => row.dataset.messageId);
		expect(ids).not.toContain("m1234");
		expect(commands?.scrollToMessage("m1234", { align: "start" })).toBe(true);
		expect(commands?.scrollToMessage("nope")).toBe(false);
	});
});

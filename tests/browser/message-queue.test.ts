/**
 * MessageQueue in Chromium: where the focus goes when a message leaves is the
 * browser's to say, as is the size of a button under a finger.
 */

/// <reference types="@vitest/browser-playwright" />

import "../../nebula.css";
import { each, html, memo, render, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import {
	MessageQueue,
	MessageQueueFooter,
	MessageQueueHeader,
	MessageQueueItem,
	MessageQueueItemAction,
	MessageQueueItemActions,
	MessageQueueItemAttachments,
	MessageQueueItemContent,
	MessageQueueItemDescription,
	MessageQueueItemEdit,
	MessageQueueItemRemove,
	MessageQueueItemSend,
	MessageQueueList,
} from "../../src/organisms/MessageQueue.js";
import { QueueItemFile } from "../../src/organisms/Queue.js";

interface Message {
	id: string;
	text: string;
	busy?: boolean;
	locked?: boolean;
	error?: string;
}
const three: readonly Message[] = [
	{ id: "a", text: "First" },
	{ id: "b", text: "Second" },
	{ id: "c", text: "Third" },
];

const messages = signal<readonly Message[]>(three);
let calls: string[] = [];
/** What a click does to the list; by default the message leaves at once. */
let act: (action: string, id: string) => void;
let host: HTMLElement;
const cleanups: (() => void)[] = [];

const without = (id: string): void => {
	messages(messages().filter((message) => message.id !== id));
};
const change = (id: string, patch: Partial<Message>): void => {
	messages(
		messages().map((message) =>
			message.id === id ? { ...message, ...patch } : message,
		),
	);
};

beforeEach(async () => {
	await page.viewport(800, 700);
	messages(three);
	calls = [];
	act = (_action, id) => without(id);
	host = document.createElement("div");
	host.style.width = "400px";
	document.body.append(host);
});
afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
});

const run = (action: string, id: string) => () => {
	calls.push(`${action} ${id}`);
	act(action, id);
};

const queue = () =>
	MessageQueue({
		label: "Waiting",
		returnFocus: () => host.querySelector("textarea"),
		children: html`
			${MessageQueueHeader({ children: () => `${messages().length} waiting` })}
			${MessageQueueList({
				children: each(
					messages,
					(message) => message.id,
					(message) =>
						MessageQueueItem({
							busy: () => message().busy === true,
							locked: () => message().locked === true,
							children: () => html`
								${MessageQueueItemContent({ children: () => message().text })}
								${() => {
									const error = message().error;
									return error === undefined
										? null
										: MessageQueueItemDescription({
												tone: "destructive",
												children: error,
											});
								}}
								${MessageQueueItemAttachments({ children: QueueItemFile({ children: "a.txt" }) })}
								${MessageQueueItemActions({
									children: html`
										${MessageQueueItemSend({ onClick: run("send", message().id) })}
										${MessageQueueItemEdit({ onClick: run("edit", message().id) })}
										${MessageQueueItemRemove({ onClick: run("remove", message().id) })}
										${MessageQueueItemAction({ label: "Move up", children: "↑", onClick: run("up", message().id) })}
									`,
								})}
							`,
						}),
				),
			})}
			${MessageQueueFooter({})}
		`,
	});

function show(conditional = false): void {
	const any = memo(() => messages().length > 0);
	cleanups.push(
		render(
			html`<div>
				<p id="outside">Some text</p>
				${conditional ? () => (any() ? queue() : null) : queue()}
				<textarea aria-label="Message"></textarea>
				<button type="button" id="other">Other</button>
			</div>`,
			host,
		),
	);
}

function find(selector: string): HTMLElement {
	const found = host.querySelector<HTMLElement>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}
const items = (): HTMLElement[] => [
	...host.querySelectorAll<HTMLElement>('[data-slot="message-queue-item"]'),
];
function button(row: number, name: string): HTMLElement {
	const found = items()[row]?.querySelector<HTMLElement>(
		`button[aria-label="${name}"]`,
	);
	if (!found) throw new Error(`no ${name} in row ${row}`);
	return found;
}
/** Where the focus is: the message's text and the button's name. */
function focus(): string {
	const active = document.activeElement;
	if (active === null || active === document.body) return "nowhere";
	const item = active.closest('[data-slot="message-queue-item"]');
	const name = active.getAttribute("aria-label") ?? active.id;
	return item === null
		? name
		: `${item.querySelector("p")?.textContent} ${name}`;
}
const wait = (ms = 30) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));
async function press(keys: string): Promise<void> {
	await userEvent.keyboard(keys);
	await wait();
}

describe("MessageQueue", () => {
	it("is a named section holding a list, with a header that is announced", () => {
		show();
		expect(find("section").getAttribute("aria-label")).toBe("Waiting");
		expect(find("ul").querySelectorAll(":scope > li")).toHaveLength(3);
		expect(
			find('[data-slot="message-queue-header"]').getAttribute("aria-live"),
		).toBe("polite");
		expect(find('[data-slot="message-queue-footer"]').offsetHeight).toBe(0);
		for (const name of ["Send now", "Edit", "Remove", "Move up"]) {
			expect(button(0, name).checkVisibility({ opacityProperty: true })).toBe(
				true,
			);
		}
	});

	it("sends, edits and removes each message", async () => {
		act = () => {};
		show();
		await userEvent.click(button(0, "Send now"));
		await userEvent.click(button(1, "Edit"));
		await userEvent.click(button(2, "Remove"));
		await userEvent.click(button(1, "Move up"));
		expect(calls).toEqual(["send a", "edit b", "remove c", "up b"]);
	});

	it("moves the focus to the same button of the next, else of the previous, else to the field", async () => {
		show();
		button(1, "Remove").focus();
		await press("{Enter}");
		expect(focus()).toBe("Third Remove");
		await press("{Enter}");
		expect(focus()).toBe("First Remove");
		await press("{Enter}");
		expect(focus()).toBe("Message");
	});

	it("does so after a mouse click too, for send and edit as for remove", async () => {
		show();
		await userEvent.click(button(0, "Edit"));
		await wait();
		expect(focus()).toBe("Second Edit");
		await userEvent.click(button(0, "Send now"));
		await wait();
		expect(focus()).toBe("Third Send now");
	});

	it("follows a message the application removes later, busy meanwhile", async () => {
		act = (_action, id) => change(id, { busy: true });
		show();
		button(0, "Remove").focus();
		await press("{Enter}");
		expect(focus()).toBe("First Remove");
		expect(button(0, "Remove").getAttribute("aria-disabled")).toBe("true");
		expect(items()[0]?.getAttribute("aria-busy")).toBe("true");
		await press("{Enter} ");
		await userEvent.click(button(0, "Edit"), { force: true });
		expect(calls).toEqual(["remove a"]);
		button(0, "Remove").focus();
		without("a");
		await wait();
		expect(focus()).toBe("Second Remove");
	});

	it("leaves a person who moved on where they are", async () => {
		act = () => {};
		show();
		button(0, "Remove").focus();
		await press("{Enter}");
		find("#other").focus();
		without("a");
		await wait();
		expect(focus()).toBe("other");
		button(0, "Remove").focus();
		await userEvent.click(find("#outside"));
		without("b");
		await wait();
		expect(focus()).toBe("nowhere");
	});

	it("leaves the focus where the application put it", async () => {
		act = (_action, id) => {
			without(id);
			find("textarea").focus();
		};
		show();
		await userEvent.click(button(0, "Edit"));
		await wait();
		expect(focus()).toBe("Message");
	});

	it("does not take the focus for a message that did not hold it", async () => {
		show();
		button(0, "Remove").focus();
		without("b");
		await wait();
		expect(focus()).toBe("First Remove");
		// And the neighbour is now the one that stands there.
		await press("{Enter}");
		expect(focus()).toBe("Third Remove");
	});

	it("handles two removals close together", async () => {
		act = () => {};
		show();
		button(0, "Remove").focus();
		without("a");
		without("b");
		await wait();
		expect(focus()).toBe("Third Remove");
	});

	it("takes the buttons of a locked message, moves the focus and gives them back", async () => {
		act = (_action, id) => change(id, { locked: true });
		show();
		button(0, "Send now").focus();
		await press("{Enter}");
		expect(items()[0]?.querySelectorAll("button")).toHaveLength(0);
		expect(items()).toHaveLength(3);
		expect(focus()).toBe("Second Send now");
		change("a", { locked: false });
		await wait();
		await userEvent.click(button(0, "Remove"));
		expect(calls).toEqual(["send a", "remove a"]);
	});

	it("finds its button again when the application draws the buttons anew", async () => {
		const drawn = signal(0);
		cleanups.push(
			render(
				MessageQueue({
					children: MessageQueueList({
						children: MessageQueueItem({
							children: () => html`
								${MessageQueueItemContent({ children: "Only" })}
								${() => {
									drawn();
									return MessageQueueItemActions({
										children: html`${MessageQueueItemEdit({})}${MessageQueueItemRemove({})}`,
									});
								}}
							`,
						}),
					}),
				}),
				host,
			),
		);
		const before = button(0, "Remove");
		before.focus();
		drawn(1);
		await wait();
		expect(before.isConnected).toBe(false);
		expect(focus()).toBe("Only Remove");
	});

	it("returns to the field when the whole queue goes with its last message", async () => {
		messages([{ id: "a", text: "First" }]);
		show(true);
		button(0, "Remove").focus();
		await press("{Enter}");
		expect(host.querySelector("section")).toBeNull();
		expect(focus()).toBe("Message");
		// And comes back as new.
		messages(three);
		await wait();
		button(0, "Remove").focus();
		await press("{Enter}");
		expect(focus()).toBe("Second Remove");
	});

	it("shows an error, cuts a long message at two lines and scrolls a long list", () => {
		messages(
			Array.from({ length: 12 }, (_unused, i) => ({
				id: `${i}`,
				text: i === 0 ? "long words ".repeat(80) : `Message ${i}`,
				error: i === 1 ? "Not sent" : undefined,
			})),
		);
		show();
		const content = find('[data-slot="message-queue-item-content"]');
		const line = Number.parseFloat(getComputedStyle(content).lineHeight);
		expect(content.offsetHeight).toBeLessThanOrEqual(line * 2 + 1);
		const list = find("ul");
		expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
		expect(find('[data-tone="destructive"]').textContent).toBe("Not sent");
		const actions = find(
			'[data-slot="message-queue-item-actions"]',
		).getBoundingClientRect();
		expect(actions.left).toBeGreaterThanOrEqual(
			content.getBoundingClientRect().right,
		);
	});

	it("gives a finger targets of 36 pixels", async () => {
		await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true });
		await cdp().send("Emulation.setEmulatedMedia", {
			features: [{ name: "pointer", value: "coarse" }],
		});
		try {
			show();
			await wait();
			expect(matchMedia("(pointer: coarse)").matches).toBe(true);
			const box = button(0, "Remove").getBoundingClientRect();
			expect([box.width, box.height]).toEqual([36, 36]);
		} finally {
			await cdp().send("Emulation.setTouchEmulationEnabled", {
				enabled: false,
			});
			await cdp().send("Emulation.setEmulatedMedia", { features: [] });
		}
	});
});

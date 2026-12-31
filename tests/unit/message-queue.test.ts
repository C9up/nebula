import { html, hydrate, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	MessageQueue,
	MessageQueueItem,
	MessageQueueItemActions,
	MessageQueueItemContent,
	MessageQueueItemRemove,
	MessageQueueList,
} from "../../src/organisms/MessageQueue.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
	vi.restoreAllMocks();
});

const view = (onClick: () => void, there: () => boolean = () => true) =>
	MessageQueue({
		children: MessageQueueList({
			children: () =>
				there()
					? MessageQueueItem({
							children: () => html`
								${MessageQueueItemContent({ children: "Hello" })}
								${MessageQueueItemActions({ children: MessageQueueItemRemove({ onClick }) })}
							`,
						})
					: null,
		}),
	});

function button(): HTMLButtonElement {
	const found = document.querySelector("button");
	if (found === null) throw new Error("no button");
	return found;
}

describe("MessageQueue", () => {
	it("is rendered on the server and hydrates with its buttons at work", () => {
		const onClick = vi.fn();
		const host = document.createElement("div");
		document.body.append(host);
		resetIds();
		host.innerHTML = renderToString(view(onClick));
		expect(host.querySelector("section")?.getAttribute("aria-label")).toBe(
			"Queued messages",
		);
		expect(button().getAttribute("aria-label")).toBe("Remove");
		expect(button().hasAttribute("aria-disabled")).toBe(false);
		const dispose = hydrate(host, () => view(onClick));
		button().click();
		expect(onClick).toHaveBeenCalledOnce();
		dispose();
	});

	it("listens to the document no more once unmounted", async () => {
		const added = vi.spyOn(document, "addEventListener");
		const removed = vi.spyOn(document, "removeEventListener");
		const mounted = mount(view(() => {}, signal(true)));
		await tick();
		mounted.dispose();
		expect(added.mock.calls.map((call) => call[0])).toContain("pointerdown");
		for (const [name, listener] of added.mock.calls) {
			expect(
				removed.mock.calls.some((c) => c[0] === name && c[1] === listener),
			).toBe(true);
		}
	});

	it("refuses a button outside a message", () => {
		expect(() => mount(MessageQueueItemRemove({}))).toThrow(
			"must be used within MessageQueueItem",
		);
	});
});

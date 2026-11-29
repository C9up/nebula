import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Conversation,
	ConversationContent,
	ConversationDownload,
	ConversationEmptyState,
	ConversationScrollButton,
	messagesToMarkdown,
} from "../../src/organisms/Conversation.js";
import { MessageScrollerItem } from "../../src/organisms/MessageScroller.js";
import { Chat } from "../../src/templates/Chat.js";
import { mount } from "./helpers.js";

afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = "";
});

describe("Chat", () => {
	it("is a section named by its title, with the three bands in order", () => {
		const view = mount(
			Chat({
				title: "New Thread",
				description: "Ask the agent.",
				actions: html`<button type="button">Reset</button>`,
				children: html`<p>thread</p>`,
				composer: html`<form>field</form>`,
			}),
		);
		const section = document.querySelector("section[data-slot=chat]");
		const title = document.querySelector("[data-slot=chat-title]");
		expect(title?.tagName).toBe("H2");
		expect(section?.getAttribute("aria-labelledby")).toBe(title?.id);
		const bands = [...(section?.children ?? [])].map((child) =>
			child.getAttribute("data-slot"),
		);
		expect(bands).toEqual(["chat-header", "chat-thread", "chat-composer"]);
		expect(
			document.querySelector("[data-slot=chat-thread]")?.className,
		).toContain("min-h-0");
		view.dispose();
	});

	it("leaves out the header when it has nothing to show", () => {
		const view = mount(Chat({ children: "thread" }));
		expect(document.querySelector("[data-slot=chat-header]")).toBeNull();
		expect(
			document.querySelector("section")?.hasAttribute("aria-labelledby"),
		).toBe(false);
		view.dispose();
	});
});

describe("Conversation", () => {
	it("is a named region holding a log that reports when it is busy", () => {
		const busy = signal(true);
		const view = mount(
			Conversation({
				children: () => html`
					${ConversationContent({
						label: "Messages",
						busy,
						children: MessageScrollerItem({
							messageId: "m1",
							scrollAnchor: true,
							children: "Hello",
						}),
					})}
					${ConversationScrollButton({})}
				`,
			}),
		);
		const region = document.querySelector(
			"[data-slot=message-scroller-viewport]",
		);
		expect(region?.getAttribute("role")).toBe("region");
		expect(region?.getAttribute("aria-label")).toBe("Messages");
		const log = document.querySelector("[role=log]");
		expect(log?.getAttribute("aria-busy")).toBe("true");
		busy(false);
		expect(log?.hasAttribute("aria-busy")).toBe(false);
		expect(
			document.querySelector("[data-scroll-anchor=true]")?.textContent,
		).toBe("Hello");
		expect(
			document.querySelector("[data-slot=message-scroller-button]")
				?.textContent,
		).toContain("Scroll to end");
		view.dispose();
	});

	it("shows an empty state with Vercel's defaults", () => {
		const view = mount(ConversationEmptyState({}));
		expect(document.body.textContent).toContain("No messages yet");
		expect(document.body.textContent).toContain(
			"Start a conversation to see messages here",
		);
		view.dispose();
	});
});

describe("messagesToMarkdown", () => {
	it("writes one paragraph per message, from text parts or plain text", () => {
		const markdown = messagesToMarkdown([
			{ role: "user", text: "Hi" },
			{
				role: "assistant",
				parts: [
					{ type: "reasoning", text: "hidden" },
					{ type: "text", text: "Hello" },
				],
			},
		]);
		expect(markdown).toBe("**User:** Hi\n\n**Assistant:** Hello");
	});
});

describe("ConversationDownload", () => {
	it("saves the conversation as a Markdown file", () => {
		const create = vi.fn<(blob: Blob) => string>(() => "blob:conversation");
		const revoke = vi.fn();
		Object.defineProperty(URL, "createObjectURL", {
			value: create,
			configurable: true,
		});
		Object.defineProperty(URL, "revokeObjectURL", {
			value: revoke,
			configurable: true,
		});
		const clicked: string[] = [];
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
			this: HTMLAnchorElement,
		) {
			clicked.push(this.download);
		});
		const view = mount(
			ConversationDownload({ messages: [{ role: "user", text: "Hi" }] }),
		);
		const button = document.querySelector("button");
		expect(button?.getAttribute("aria-label")).toBe("Download conversation");
		button?.click();
		expect(clicked).toEqual(["conversation.md"]);
		expect(create.mock.calls[0]?.[0].type).toBe("text/markdown");
		expect(revoke).toHaveBeenCalledWith("blob:conversation");
		view.dispose();
	});
});

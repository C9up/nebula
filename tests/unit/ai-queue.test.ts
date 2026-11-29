import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Queue,
	QueueItem,
	QueueItemAction,
	QueueItemActions,
	QueueItemAttachment,
	QueueItemContent,
	QueueItemDescription,
	QueueItemFile,
	QueueItemImage,
	QueueItemIndicator,
	QueueList,
	QueueSection,
	QueueSectionContent,
	QueueSectionLabel,
	QueueSectionTrigger,
} from "../../src/organisms/Queue.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

describe("Queue", () => {
	it("lists its todos in a section that starts open and folds", async () => {
		const todos = signal(["Add a dark variant", "Read the theme"]);
		const view = mount(
			Queue({
				children: QueueSection({
					children: () =>
						html`${QueueSectionTrigger({
							children: QueueSectionLabel({
								count: () => todos().length,
								label: "to do",
							}),
						})}${QueueSectionContent({
							children: QueueList({
								children: () =>
									todos().map((todo) =>
										QueueItem({
											children: html`${QueueItemIndicator()}${QueueItemContent({ children: todo })}`,
										}),
									),
							}),
						})}`,
				}),
			}),
		);
		const trigger = document.querySelector<HTMLButtonElement>(
			"[data-slot='trace-collapsible-trigger']",
		);
		expect(trigger?.getAttribute("aria-expanded")).toBe("true");
		expect(trigger?.textContent).toContain("2 to do");
		expect(
			document.querySelectorAll("ul[data-slot='queue-list'] > li"),
		).toHaveLength(2);

		todos(["Read the theme"]);
		expect(trigger?.textContent).toContain("1 to do");
		expect(
			document.querySelectorAll("li[data-slot='queue-item']"),
		).toHaveLength(1);

		trigger?.click();
		await tick();
		expect(
			document.querySelector<HTMLElement>(
				"[data-slot='trace-collapsible-content']",
			)?.hidden,
		).toBe(true);
		view.dispose();
	});

	it("draws a check for a todo that is done, and strikes it when asked", () => {
		const completed = signal(false);
		const view = mount(
			QueueItem({
				status: () => (completed() ? undefined : "running"),
				children: html`${QueueItemIndicator({ completed })}${QueueItemContent({
					completed,
					children: "Add a toggle",
				})}${QueueItemDescription({ completed, children: "Settings" })}`,
			}),
		);
		const line = document.querySelector<HTMLElement>(
			"[data-slot='trace-line']",
		);
		const icon = () =>
			document.querySelector("[data-slot='trace-icon'] svg")?.outerHTML;
		const empty = icon();
		expect(line?.dataset.status).toBe("running");
		completed(true);
		expect(icon()).not.toBe(empty);
		expect(line?.hasAttribute("data-status")).toBe(false);
		expect(
			document.querySelector("[data-slot='trace-title']")?.className,
		).toContain("line-through");
		expect(
			document.querySelector("[data-slot='trace-description']")?.className,
		).toContain("line-through");
		view.dispose();
	});

	it("names its actions and shows them on hover, focus and touch", () => {
		const onClick = vi.fn();
		const view = mount(
			QueueItem({
				children: html`${QueueItemContent({ children: "Check contrast" })}${QueueItemActions(
					{
						children: QueueItemAction({
							label: "Remove",
							onClick,
							children: "×",
						}),
					},
				)}`,
				attachment: QueueItemAttachment({
					children: html`${QueueItemImage({ src: "/chart.png" })}${QueueItemFile({ children: "notes.md" })}`,
				}),
			}),
		);
		const button = document.querySelector<HTMLButtonElement>(
			"[data-slot='button']",
		);
		expect(button?.getAttribute("aria-label")).toBe("Remove");
		expect(button?.className).toContain(
			"group-focus-within/queue-item:opacity-100",
		);
		expect(button?.className).toContain("pointer-coarse:opacity-100");
		button?.click();
		expect(onClick).toHaveBeenCalledOnce();
		expect(
			document
				.querySelector("[data-slot='queue-item-image']")
				?.getAttribute("alt"),
		).toBe("");
		expect(
			document.querySelector("[data-slot='queue-item-file']")?.textContent,
		).toBe("notes.md");
		view.dispose();
	});
});

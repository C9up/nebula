import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	Task,
	TaskContent,
	TaskItem,
	TaskItemFile,
	TaskTrigger,
} from "../../src/organisms/Task.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

describe("Task", () => {
	it("starts open, as a task shows its steps, and closes from its line", async () => {
		const view = mount(
			Task({
				children: () =>
					html`${TaskTrigger({ title: "Found the project files" })}${TaskContent(
						{
							children: html`${TaskItem({ children: "Searched for generateMetadata" })}${TaskItem(
								{
									children: html`Read ${TaskItemFile({ children: "app/page.tsx" })}`,
								},
							)}`,
						},
					)}`,
			}),
		);
		const trigger = document.querySelector<HTMLButtonElement>(
			"[data-slot='trace-collapsible-trigger']",
		);
		const content = document.querySelector<HTMLElement>(
			"[data-slot='trace-collapsible-content']",
		);
		expect(trigger?.getAttribute("aria-expanded")).toBe("true");
		expect(trigger?.textContent).toContain("Found the project files");
		expect(content?.querySelectorAll("[data-slot='trace-line']")).toHaveLength(
			2,
		);
		expect(
			document.querySelector("[data-slot='task-item-file']")?.textContent,
		).toBe("app/page.tsx");
		trigger?.click();
		await tick();
		expect(content?.hidden).toBe(true);
		view.dispose();
	});

	it("follows its status and title as the steps run", () => {
		const done = signal(false);
		const open = signal<boolean | undefined>(undefined);
		const view = mount(
			Task({
				open: () => open() ?? !done(),
				onOpenChange: open,
				children: () =>
					html`${TaskTrigger({
						status: () => (done() ? undefined : "running"),
						title: () =>
							done() ? "Updated the metadata" : "Updating the metadata",
					})}${TaskContent({
						children: TaskItem({
							status: () => (done() ? undefined : "running"),
							children: "Editing app/page.tsx",
						}),
					})}`,
			}),
		);
		const trigger = document.querySelector<HTMLButtonElement>(
			"[data-slot='trace-collapsible-trigger']",
		);
		const [line, step] = [
			...document.querySelectorAll<HTMLElement>("[data-slot='trace-line']"),
		];
		expect(line?.dataset.status).toBe("running");
		expect(step?.dataset.status).toBe("running");
		expect(trigger?.getAttribute("aria-expanded")).toBe("true");
		done(true);
		expect(line?.textContent).toBe("Updated the metadata");
		expect(line?.hasAttribute("data-status")).toBe(false);
		expect(trigger?.getAttribute("aria-expanded")).toBe("false");
		view.dispose();
	});
});

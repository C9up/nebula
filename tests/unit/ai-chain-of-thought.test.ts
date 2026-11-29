import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	ChainOfThought,
	ChainOfThoughtContent,
	ChainOfThoughtHeader,
	ChainOfThoughtImage,
	ChainOfThoughtSearchResult,
	ChainOfThoughtSearchResults,
	ChainOfThoughtStep,
	type ChainOfThoughtStepStatus,
} from "../../src/organisms/ChainOfThought.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const all = (selector: string): HTMLElement[] => [
	...document.querySelectorAll<HTMLElement>(selector),
];

describe("ChainOfThought", () => {
	it("opens and closes its steps from the summary", async () => {
		const view = mount(
			ChainOfThought({
				children: () =>
					html`${ChainOfThoughtHeader({ children: "Researched in 2 steps" })}${ChainOfThoughtContent(
						{
							children: html`${ChainOfThoughtStep({ label: "Read the log" })}${ChainOfThoughtStep(
								{ label: "Searched the web" },
							)}`,
						},
					)}`,
			}),
		);
		const [header] = all("[data-slot='trace-collapsible-trigger']");
		const [content] = all("[data-slot='trace-collapsible-content']");
		expect(header?.textContent).toContain("Researched in 2 steps");
		expect(header?.getAttribute("aria-expanded")).toBe("false");
		expect(content?.hidden).toBe(true);
		header?.click();
		expect(header?.getAttribute("aria-expanded")).toBe("true");
		expect(content?.hidden).toBe(false);
		expect(content?.querySelectorAll("[data-slot='trace-line']")).toHaveLength(
			2,
		);
		header?.click();
		await tick();
		expect(content?.hidden).toBe(true);
		view.dispose();
	});

	it("follows a controlled open state and reports the reader's toggle", () => {
		const open = signal(true);
		const changes: boolean[] = [];
		const view = mount(
			ChainOfThought({
				open,
				onOpenChange: (next) => {
					changes.push(next);
					open(next);
				},
				children: () =>
					html`${ChainOfThoughtHeader({ status: "running", children: "Researching" })}${ChainOfThoughtContent(
						{ children: ChainOfThoughtStep({ label: "Reading" }) },
					)}`,
			}),
		);
		const [header] = all("[data-slot='trace-collapsible-trigger']");
		expect(header?.getAttribute("aria-expanded")).toBe("true");
		expect(
			header
				?.querySelector("[data-slot='trace-line']")
				?.getAttribute("data-status"),
		).toBe("running");
		header?.click();
		expect(changes).toEqual([false]);
		open(true);
		expect(header?.getAttribute("aria-expanded")).toBe("true");
		view.dispose();
	});

	it("maps each step status onto the line", () => {
		const status = signal<ChainOfThoughtStepStatus>("active");
		const view = mount(ChainOfThoughtStep({ label: "Searching", status }));
		const line = document.querySelector<HTMLElement>(
			"[data-slot='trace-line']",
		);
		expect(line?.dataset.status).toBe("running");
		status("pending");
		expect(line?.dataset.status).toBe("pending");
		status("error");
		expect(line?.dataset.status).toBe("error");
		status("complete");
		expect(line?.hasAttribute("data-status")).toBe(false);
		view.dispose();
	});

	it("unfolds a step that has a detail, and only that one", () => {
		const view = mount(
			html`${ChainOfThoughtStep({ label: "Read the log" })}${ChainOfThoughtStep(
				{
					label: "Searched the code",
					description: "2 files",
					defaultOpen: true,
					children: ChainOfThoughtSearchResults({
						children: ChainOfThoughtSearchResult({
							children: "next.config.ts",
						}),
					}),
				},
			)}`,
		);
		const triggers = all("[data-slot='trace-collapsible-trigger']");
		expect(triggers).toHaveLength(1);
		expect(triggers[0]?.getAttribute("aria-expanded")).toBe("true");
		expect(triggers[0]?.textContent).toContain("2 files");
		const badge = document.querySelector<HTMLElement>("[data-slot='badge']");
		expect(badge?.dataset.variant).toBe("secondary");
		expect(badge?.textContent).toBe("next.config.ts");
		view.dispose();
	});

	it("captions an image in a figure", () => {
		const view = mount(
			ChainOfThoughtImage({ caption: "The build graph", children: "chart" }),
		);
		expect(document.querySelector("figure figcaption")?.textContent).toBe(
			"The build graph",
		);
		view.dispose();
	});
});

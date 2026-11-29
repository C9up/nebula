import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	Subagent,
	SubagentContent,
	SubagentHeader,
	SubagentInstructions,
	SubagentOutput,
	SubagentTool,
	SubagentTools,
} from "../../src/organisms/Subagent.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

describe("Subagent", () => {
	it("opens the run to show its task, tool calls and output", () => {
		const running = signal(true);
		const view = mount(
			Subagent({
				children: () =>
					html`${SubagentHeader({
						name: () =>
							running()
								? "Running the research agent"
								: "Ran the research agent",
						model: "gpt-5",
						status: () => (running() ? "running" : undefined),
					})}${SubagentContent({
						children: html`${SubagentInstructions({ children: "Find the cache key." })}${SubagentTools(
							{ children: SubagentTool({ title: "Ran grep" }) },
						)}${SubagentOutput({ schema: "{ cause: string }" })}`,
					})}`,
			}),
		);
		const [header] = document.querySelectorAll<HTMLButtonElement>(
			"[data-slot='trace-collapsible-trigger']",
		);
		const line = header?.querySelector<HTMLElement>("[data-slot='trace-line']");
		expect(line?.dataset.status).toBe("running");
		expect(line?.textContent).toContain("Running the research agent");
		expect(header?.querySelector("[data-slot='badge']")?.textContent).toBe(
			"gpt-5",
		);
		running(false);
		expect(line?.textContent).toContain("Ran the research agent");
		expect(line?.hasAttribute("data-status")).toBe(false);

		expect(header?.getAttribute("aria-expanded")).toBe("false");
		header?.click();
		expect(header?.getAttribute("aria-expanded")).toBe("true");
		expect(
			document.querySelector("[data-slot='subagent-instructions']")
				?.textContent,
		).toBe("InstructionsFind the cache key.");
		expect(
			document.querySelector("[data-slot='subagent-output']")?.textContent,
		).toContain("Output Schema");
		view.dispose();
	});

	it("picks a tool call's glyph from its status, and unfolds one with output", () => {
		const status = signal<"running" | "error" | undefined>("running");
		const view = mount(
			html`${SubagentTool({ title: "Running ls", status })}${SubagentTool({
				title: "Ran cat",
				defaultOpen: true,
				children: "1240",
			})}`,
		);
		const glyph = () =>
			document.querySelector("[data-slot='trace-icon'] svg")?.outerHTML ?? "";
		expect(glyph()).toContain("animate-spin");
		status("error");
		const failed = glyph();
		expect(failed).not.toContain("animate-spin");
		status(undefined);
		expect(glyph()).not.toBe(failed);
		const triggers = document.querySelectorAll(
			"[data-slot='trace-collapsible-trigger']",
		);
		expect(triggers).toHaveLength(1);
		expect(triggers[0]?.getAttribute("aria-expanded")).toBe("true");
		view.dispose();
	});

	it("takes its labels in another language", () => {
		const view = mount(
			html`${SubagentInstructions({ label: "Consignes", children: "…" })}${SubagentOutput(
				{ label: "Schéma de sortie", schema: "{}" },
			)}`,
		);
		expect(document.body.textContent).toContain("Consignes");
		expect(document.body.textContent).toContain("Schéma de sortie");
		view.dispose();
	});
});

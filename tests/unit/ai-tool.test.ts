import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import { SquareTerminalIcon } from "../../src/lib/icons.js";
import { Trace } from "../../src/molecules/Trace.js";
import {
	Tool,
	ToolContent,
	ToolHeader,
	ToolInput,
	ToolOutput,
	type ToolState,
	toolPhase,
} from "../../src/organisms/Tool.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const one = (selector: string): HTMLElement | null =>
	document.querySelector<HTMLElement>(selector);

function call(
	state: () => ToolState,
	options: { streaming?: () => boolean; errorText?: () => string } = {},
) {
	return Trace({
		children: Tool({
			state,
			streaming: options.streaming,
			children: () => html`
				${ToolHeader({ title: "pnpm --version", icon: SquareTerminalIcon() })}
				${ToolContent({
					children: ToolOutput({
						output: "10.18.0",
						errorText: options.errorText,
					}),
				})}
			`,
		}),
	});
}

describe("toolPhase", () => {
	it("maps the states as shadcn's table does", () => {
		expect(toolPhase("input-streaming")).toBe("running");
		expect(toolPhase("input-available", false)).toBe("error");
		expect(toolPhase("approval-requested")).toBe("approval");
		expect(
			toolPhase("approval-responded", true, { id: "a", approved: true }),
		).toBe("running");
		expect(
			toolPhase("approval-responded", true, { id: "a", approved: false }),
		).toBe("denied");
		expect(toolPhase("output-available")).toBe("done");
		expect(toolPhase("output-error")).toBe("error");
		expect(toolPhase("output-denied")).toBe("denied");
	});
});

describe("Tool", () => {
	it("is a running line with no trigger until its output arrives", async () => {
		const state = signal<ToolState>("input-available");
		const view = mount(call(state));
		expect(one("[data-slot='tool'] > [data-slot='trace-line']")).not.toBeNull();
		expect(one("[data-slot='trace-line']")?.dataset.status).toBe("running");
		expect(one("[data-slot='trace-title']")?.textContent).toBe(
			"Running pnpm --version",
		);
		expect(one("button")).toBeNull();
		expect(one("[data-slot='trace-collapsible-content']")).toBeNull();

		state("output-available");
		await tick();
		const trigger = one("[data-slot='trace-collapsible-trigger']");
		expect(trigger?.getAttribute("aria-expanded")).toBe("false");
		expect(one("[data-slot='trace-line']")?.hasAttribute("data-status")).toBe(
			false,
		);
		expect(one("[data-slot='trace-title']")?.textContent).toBe(
			"Ran pnpm --version",
		);
		// The icon handed over as a value survives the line being rebuilt.
		expect(one("[data-slot='trace-icon'] svg")).not.toBeNull();

		trigger?.click();
		await tick();
		expect(trigger?.getAttribute("aria-expanded")).toBe("true");
		expect(one("[data-slot='code-block-content']")?.textContent).toBe(
			"10.18.0",
		);
		view.dispose();
	});

	it("announces the changes of its title, not its first one", async () => {
		const state = signal<ToolState>("input-available");
		const view = mount(call(state));
		await tick();
		const status = one("[data-slot='tool-status']");
		expect(status?.getAttribute("aria-live")).toBe("polite");
		expect(status?.textContent).toBe("");
		state("output-available");
		await tick();
		expect(status?.textContent).toBe("Ran pnpm --version");
		view.dispose();
	});

	it("reads as failed once the chat stopped without a result", () => {
		const streaming = signal(true);
		const view = mount(call(() => "input-available", { streaming }));
		streaming(false);
		expect(one("[data-slot='trace-line']")?.dataset.status).toBe("error");
		expect(one("[data-slot='trace-title']")?.textContent).toBe(
			"Failed to run pnpm --version",
		);
		view.dispose();
	});

	it("shows nothing while it waits for approval", async () => {
		const state = signal<ToolState>("approval-requested");
		const view = mount(call(state));
		expect(one("[data-slot='tool']")).toBeNull();
		state("output-denied");
		await tick();
		expect(one("[data-slot='trace-title']")?.textContent).toBe(
			"Denied pnpm --version",
		);
		expect(one("button")).toBeNull();
		view.dispose();
	});

	it("unfolds on the error in red", async () => {
		const view = mount(
			Trace({
				children: Tool({
					state: "output-error",
					defaultOpen: true,
					children: () => html`
						${ToolHeader({ type: "tool-runCommand" })}
						${ToolContent({
							children: ToolOutput({ errorText: "command not found: pnpm" }),
						})}
					`,
				}),
			}),
		);
		await tick();
		expect(one("[data-slot='trace-line']")?.dataset.status).toBe("error");
		expect(one("[data-slot='trace-title']")?.textContent).toBe(
			"Failed to run runCommand",
		);
		expect(one("[data-slot='code-block']")?.dataset.variant).toBe(
			"destructive",
		);
		expect(one("[data-slot='code-block-content']")?.textContent).toBe(
			"command not found: pnpm",
		);
		view.dispose();
	});

	it("takes its verbs in another language", () => {
		const view = mount(
			Tool({
				state: "output-available",
				children: () =>
					ToolHeader({
						title: "node --version",
						labels: { done: "Exécuté" },
					}),
			}),
		);
		expect(one("[data-slot='trace-title']")?.textContent).toBe(
			"Exécuté node --version",
		);
		view.dispose();
	});
});

describe("ToolInput and ToolOutput", () => {
	it("show an object as indented JSON", () => {
		const view = mount(ToolInput({ input: { command: "ls" } }));
		expect(one("[data-slot='code-block-content']")?.textContent).toBe(
			'{\n  "command": "ls"\n}',
		);
		view.dispose();
	});

	it("render nothing without a result or an error", () => {
		const view = mount(ToolOutput({ output: "" }));
		expect(one("[data-slot='code-block']")).toBeNull();
		view.dispose();
	});
});

describe("Tool without content", () => {
	it("stays a plain line once it ran", () => {
		const view = mount(
			Tool({
				state: "output-available",
				children: () => ToolHeader({ title: "git status" }),
			}),
		);
		expect(one("button")).toBeNull();
		expect(one("[data-slot='trace-title']")?.textContent).toBe(
			"Ran git status",
		);
		view.dispose();
	});
});

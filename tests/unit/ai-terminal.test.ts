import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Terminal,
	TerminalActions,
	TerminalClearButton,
	TerminalContent,
	TerminalCopyButton,
	TerminalHeader,
	TerminalStatus,
	TerminalTitle,
} from "../../src/organisms/Terminal.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
	vi.unstubAllGlobals();
});

const one = (selector: string): HTMLElement | null =>
	document.querySelector<HTMLElement>(selector);

function command(
	output: () => string,
	isStreaming: () => boolean,
	exitCode?: () => number | undefined,
) {
	return Terminal({
		output,
		isStreaming,
		exitCode,
		children: () => html`
			${TerminalHeader({
				children: html`${TerminalTitle({
					children: () =>
						isStreaming() ? "Running pnpm build" : "Ran pnpm build",
				})}${TerminalStatus({ children: "…" })}`,
			})}
			${TerminalContent({})}
		`,
	});
}

describe("Terminal", () => {
	it("opens on the first output while it runs, and closes when it ends", async () => {
		const output = signal("");
		const streaming = signal(true);
		const view = mount(command(output, streaming));
		const trigger = one("[data-slot='trace-collapsible-trigger']");
		expect(one("[data-slot='trace-line']")?.dataset.status).toBe("running");
		expect(trigger?.getAttribute("aria-expanded")).toBe("false");
		expect(one("[data-slot='terminal-status']")?.textContent).toBe("…");

		output("> next build");
		await tick();
		expect(trigger?.getAttribute("aria-expanded")).toBe("true");
		expect(one("[data-slot='code-block-content']")?.textContent).toBe(
			"> next build",
		);

		streaming(false);
		await tick();
		expect(trigger?.getAttribute("aria-expanded")).toBe("false");
		expect(one("[data-slot='trace-line']")?.hasAttribute("data-status")).toBe(
			false,
		);
		expect(one("[data-slot='trace-title']")?.textContent).toBe(
			"Ran pnpm build",
		);
		expect(one("[data-slot='terminal-status']")).toBeNull();
		view.dispose();
	});

	it("stays as the reader left it", async () => {
		const output = signal("");
		const streaming = signal(true);
		const view = mount(command(output, streaming));
		const trigger = one("[data-slot='trace-collapsible-trigger']");
		output("line");
		await tick();
		trigger?.click();
		await tick();
		expect(trigger?.getAttribute("aria-expanded")).toBe("false");
		output("line\nmore");
		await tick();
		expect(trigger?.getAttribute("aria-expanded")).toBe("false");
		trigger?.click();
		streaming(false);
		await tick();
		expect(trigger?.getAttribute("aria-expanded")).toBe("true");
		view.dispose();
	});

	it("turns red on an exit code other than 0", () => {
		const view = mount(
			command(
				() => "error",
				() => false,
				() => 1,
			),
		);
		expect(one("[data-slot='trace-line']")?.dataset.status).toBe("error");
		view.dispose();
	});

	it("keeps the line in a polite live region inside the trigger", () => {
		const view = mount(
			command(
				() => "",
				() => true,
			),
		);
		const title = one(
			"[data-slot='trace-collapsible-trigger'] > [data-slot='terminal-title']",
		);
		expect(title?.getAttribute("aria-live")).toBe("polite");
		expect(
			one("[data-slot='code-block-content']")?.hasAttribute("aria-live"),
		).toBe(false);
		view.dispose();
	});

	it("builds a header with copy and clear buttons by default", async () => {
		const writeText = vi.fn(() => Promise.resolve());
		vi.stubGlobal("navigator", { clipboard: { writeText } });
		const onClear = vi.fn();
		const onCopy = vi.fn();
		const view = mount(
			Terminal({
				output: "v24.18.0",
				onClear,
				defaultOpen: true,
				children: () =>
					html`${TerminalHeader({
						children: html`${TerminalTitle({})}${TerminalActions({
							children: html`${TerminalCopyButton({ onCopy })}${TerminalClearButton({})}`,
						})}`,
					})}${TerminalContent({})}`,
			}),
		);
		// The buttons sit beside the trigger, never in it.
		expect(one("[data-slot='trace-collapsible-trigger'] button")).toBeNull();
		const copy = one("[data-slot='terminal-copy-button']");
		expect(copy?.getAttribute("aria-label")).toBe("Copy output");
		copy?.click();
		await tick();
		expect(writeText).toHaveBeenCalledWith("v24.18.0");
		expect(onCopy).toHaveBeenCalled();
		expect(copy?.getAttribute("aria-label")).toBe("Copied");
		one("[data-slot='terminal-clear-button']")?.click();
		expect(onClear).toHaveBeenCalled();
		view.dispose();
	});

	it("renders its default parts, without a clear button when nothing clears", () => {
		const view = mount(Terminal({ output: "" }));
		expect(one("[data-slot='trace-title']")?.textContent).toBe("Terminal");
		expect(one("[data-slot='terminal-copy-button']")).not.toBeNull();
		expect(one("[data-slot='terminal-clear-button']")).toBeNull();
		view.dispose();
	});

	it("reports a missing clipboard", () => {
		vi.stubGlobal("navigator", {});
		const onError = vi.fn();
		const view = mount(
			Terminal({
				output: "x",
				children: () => TerminalCopyButton({ onError }),
			}),
		);
		one("[data-slot='terminal-copy-button']")?.click();
		expect(onError).toHaveBeenCalled();
		view.dispose();
	});
});

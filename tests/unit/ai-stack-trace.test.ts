import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	parseStackTrace,
	StackTrace,
	StackTraceActions,
	StackTraceContent,
	StackTraceCopyButton,
	StackTraceError,
	StackTraceFrames,
	StackTraceHeader,
} from "../../src/organisms/StackTrace.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	vi.unstubAllGlobals();
	document.body.innerHTML = "";
});

const STACK = `TypeError: Cannot read properties of undefined (reading 'email')
    at seedUsers (prisma/seed.ts:27:34)
    at prisma/seed.ts:60:3
    at Module._compile (node:internal/modules/cjs/loader:1554:14)
    at Object.transformer (node_modules/tsx/dist/register.cjs:3:1104)`;

describe("parseStackTrace", () => {
	it("splits the error line from its frames and marks the framework's", () => {
		const trace = parseStackTrace(STACK);
		expect(trace.errorType).toBe("TypeError");
		expect(trace.errorMessage).toBe(
			"Cannot read properties of undefined (reading 'email')",
		);
		expect(trace.frames.map((frame) => frame.functionName)).toEqual([
			"seedUsers",
			null,
			"Module._compile",
			"Object.transformer",
		]);
		expect(trace.frames[0]).toMatchObject({
			filePath: "prisma/seed.ts",
			lineNumber: 27,
			columnNumber: 34,
			isInternal: false,
		});
		expect(trace.frames.map((frame) => frame.isInternal)).toEqual([
			false,
			false,
			true,
			true,
		]);
	});

	it("keeps a first line with no error type as the message", () => {
		const trace = parseStackTrace("Something broke");
		expect(trace.errorType).toBeNull();
		expect(trace.errorMessage).toBe("Something broke");
		expect(trace.frames).toEqual([]);
	});
});

function stack(
	options: {
		onFilePathClick?: (path: string, line?: number, column?: number) => void;
	} = {},
) {
	return StackTrace({
		trace: STACK,
		onFilePathClick: options.onFilePathClick,
		children: () =>
			html`${StackTraceHeader({
				children: html`${StackTraceError({})}${StackTraceActions({
					children: StackTraceCopyButton({}),
				})}`,
			})}${StackTraceContent({ children: StackTraceFrames({}) })}`,
	});
}

describe("StackTrace", () => {
	it("folds the frames under a red line that names the error", () => {
		const view = mount(stack());
		const trigger = view.host.querySelector<HTMLButtonElement>(
			"[data-slot='trace-collapsible-trigger']",
		);
		expect(trigger?.textContent).toContain(
			"Failed: TypeError: Cannot read properties",
		);
		expect(
			trigger
				?.querySelector("[data-slot='trace-line']")
				?.getAttribute("data-status"),
		).toBe("error");
		expect(trigger?.getAttribute("aria-expanded")).toBe("false");
		trigger?.click();
		expect(trigger?.getAttribute("aria-expanded")).toBe("true");
		view.dispose();
	});

	it("keeps the copy button out of the trigger", () => {
		const view = mount(stack());
		const copy = view.host.querySelector(
			"[data-slot='stack-trace-actions'] button",
		);
		expect(copy?.closest("[data-slot='trace-collapsible-trigger']")).toBeNull();
		expect(copy?.getAttribute("aria-label")).toBe("Copy stack trace");
		view.dispose();
	});

	it("copies the whole stack and says so", async () => {
		const writeText = vi.fn(() => Promise.resolve());
		vi.stubGlobal("navigator", { clipboard: { writeText } });
		const view = mount(stack());
		view.host
			.querySelector<HTMLButtonElement>(
				"[data-slot='stack-trace-actions'] button",
			)
			?.click();
		await tick();
		expect(writeText).toHaveBeenCalledWith(STACK);
		expect(
			view.host
				.querySelector("[data-slot='stack-trace-actions'] button")
				?.getAttribute("aria-label"),
		).toBe("Copied");
		view.dispose();
	});

	it("dims the framework's frames and filters them on request", () => {
		const view = mount(
			StackTrace({
				trace: STACK,
				defaultOpen: true,
				children: () =>
					StackTraceContent({
						children: StackTraceFrames({ showAppFrames: false }),
					}),
			}),
		);
		const frames = [
			...view.host.querySelectorAll("[data-slot='stack-trace-frame']"),
		];
		expect(frames).toHaveLength(2);
		expect(frames.every((frame) => frame.hasAttribute("data-internal"))).toBe(
			true,
		);
		view.dispose();
	});

	it("turns a file path into a button when the app can open it", () => {
		const opened: unknown[] = [];
		const view = mount(
			stack({ onFilePathClick: (...args) => opened.push(args) }),
		);
		const path = view.host.querySelector<HTMLButtonElement>(
			"button[data-slot='stack-trace-file-path']",
		);
		expect(path?.textContent).toBe("prisma/seed.ts:27:34");
		path?.click();
		expect(opened).toEqual([["prisma/seed.ts", 27, 34]]);
		view.dispose();
	});
});

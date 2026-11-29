import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	formatTestCounts,
	formatTestDuration,
	Test,
	TestError,
	type TestResultStatus,
	TestResults,
	TestResultsContent,
	TestResultsHeader,
	TestSuite,
	TestSuiteContent,
	TestSuiteName,
} from "../../src/organisms/TestResults.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const triggers = (root: ParentNode): HTMLButtonElement[] => [
	...root.querySelectorAll<HTMLButtonElement>(
		"[data-slot='trace-collapsible-trigger']",
	),
];

function run(failed: number) {
	return TestResults({
		summary: {
			passed: 2 - failed,
			failed,
			skipped: 0,
			total: 2,
			duration: 1250,
		},
		children: () =>
			html`${TestResultsHeader({})}${TestResultsContent({
				children: TestSuite({
					name: "payment.test.ts",
					status: failed > 0 ? "failed" : "passed",
					children: () =>
						html`${TestSuiteName({})}${TestSuiteContent({
							children: html`${Test({ name: "charges", status: "passed", duration: 45 })}${Test(
								{
									name: "retries",
									status: failed > 0 ? "failed" : "passed",
									children: TestError({ children: "Expected 2, received 1" }),
								},
							)}`,
						})}`,
				}),
			})}`,
	});
}

describe("TestResults", () => {
	it("formats counts and durations", () => {
		expect(
			formatTestCounts({ passed: 3, failed: 1, skipped: 2, total: 6 }),
		).toBe("Ran 6 tests, 1 failed, 2 skipped");
		expect(formatTestDuration(850)).toBe("850ms");
		expect(formatTestDuration(3245)).toBe("3.25s");
	});

	it("opens the run, the suite and the test where something failed", () => {
		const view = mount(run(1));
		const [header, suite, test] = triggers(view.host);
		expect(header?.textContent).toContain("Ran 2 tests, 1 failed");
		expect(header?.textContent).toContain("1.25s");
		for (const trigger of [header, suite, test]) {
			expect(trigger?.getAttribute("aria-expanded")).toBe("true");
			expect(
				trigger
					?.querySelector("[data-slot='trace-line']")
					?.getAttribute("data-status"),
			).toBe("error");
		}
		expect(
			view.host.querySelector("[data-slot='code-block']")?.textContent,
		).toBe("Expected 2, received 1");
		view.dispose();
	});

	it("stays folded when everything passed", () => {
		const view = mount(run(0));
		const [header] = triggers(view.host);
		expect(header?.getAttribute("aria-expanded")).toBe("false");
		expect(
			header
				?.querySelector("[data-slot='trace-line']")
				?.hasAttribute("data-status"),
		).toBe(false);
		view.dispose();
	});

	it("draws a test without details as a plain line with its duration", () => {
		const view = mount(
			Test({ name: "charges", status: "passed", duration: 45 }),
		);
		expect(
			view.host.querySelector("[data-slot='trace-collapsible']"),
		).toBeNull();
		expect(
			view.host.querySelector("[data-slot='trace-title']")?.textContent,
		).toBe("charges");
		expect(
			view.host.querySelector("[data-slot='trace-description']")?.textContent,
		).toBe("45ms");
		view.dispose();
	});

	it("follows a test whose status streams in", () => {
		const status = signal<TestResultStatus>("running");
		const view = mount(Test({ name: "charges", status }));
		const line = view.host.querySelector("[data-slot='trace-line']");
		expect(line?.getAttribute("data-status")).toBe("running");
		expect(view.host.querySelector(".animate-spin")).not.toBeNull();
		status("failed");
		expect(line?.getAttribute("data-status")).toBe("error");
		expect(
			view.host.querySelector("[data-slot='test-status-label']")?.textContent,
		).toBe("Failed: ");
		expect(view.host.querySelector(".animate-spin")).toBeNull();
		view.dispose();
	});
});

/**
 * TestResults — a test run, folded into suites and tests, opened where it
 * failed.
 *
 *   TestResults({ summary: { passed: 4, failed: 1, skipped: 0, total: 5 },
 *     children: () => html`
 *       ${TestResultsHeader({})}
 *       ${TestResultsContent({ children: TestSuite({
 *         name: "payment.test.ts", status: "failed",
 *         children: () => html`
 *           ${TestSuiteName({})}
 *           ${TestSuiteContent({ children: html`
 *             ${Test({ name: "charges the saved card", status: "passed" })}
 *             ${Test({ name: "retries a declined card", status: "failed",
 *               children: TestError({ children: "Expected 2 attempts" }) })}
 *           ` })}
 *         `,
 *       }) })}
 *     `,
 *   })
 *
 * The part names and props follow Vercel's AI Elements (`test-results.tsx`,
 * Copyright 2023 Vercel, Inc., Apache License 2.0,
 * http://www.apache.org/licenses/LICENSE-2.0). This file changes how each part
 * renders: it is built on nebula's Trace and CodeBlock, as shadcn's recipe is.
 * The run, each suite and each test with details is a step that unfolds, open
 * by default when something in it failed.
 */

import { component, createContext, html, inject, provide } from "@c9up/aurora";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import {
	CheckIcon,
	CircleDashedIcon,
	CircleXIcon,
	FileCodeIcon,
	FlaskConicalIcon,
	LoaderCircleIcon,
} from "../lib/icons.js";
import { type Reactive, read } from "../lib/props.js";
import { CodeBlock, CodeBlockContent } from "../molecules/CodeBlock.js";
import {
	Trace,
	TraceCollapsible,
	TraceCollapsibleContent,
	TraceCollapsibleTrigger,
	TraceDescription,
	TraceIcon,
	TraceLine,
	type TraceStatus,
	TraceTitle,
} from "../molecules/Trace.js";
import { controllable } from "../primitives/controllable.js";

export type TestResultStatus = "passed" | "failed" | "skipped" | "running";

/** The counts of a run. `duration` in milliseconds. */
export interface TestRunSummary {
	passed: number;
	failed: number;
	skipped: number;
	total: number;
	duration?: number;
}

/** "850ms", or "3.25s" from a second up. */
export function formatTestDuration(ms: number): string {
	return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(2)}s`;
}

/** "Ran 5 tests, 1 failed, 2 skipped". */
export function formatTestCounts(summary: TestRunSummary): string {
	return [
		`Ran ${summary.total} tests`,
		summary.failed > 0 ? `${summary.failed} failed` : undefined,
		summary.skipped > 0 ? `${summary.skipped} skipped` : undefined,
	]
		.filter((part) => part !== undefined)
		.join(", ");
}

/** A failure turns the line red; a run in progress shimmers. */
function lineStatus(status: TestResultStatus): TraceStatus | undefined {
	if (status === "failed") return "error";
	if (status === "running") return "running";
	return undefined;
}

interface OpenProps {
	/** Open at first render. By default, when something in it failed. */
	defaultOpen?: boolean;
}

/** As TraceCollapsible, a controlled `open` comes with its `onOpenChange`. */
type OpenState =
	| { open?: undefined; onOpenChange?: (open: boolean) => void }
	| { open: Reactive<boolean>; onOpenChange: (open: boolean) => void };

interface TestResultsApi {
	readonly summary: () => TestRunSummary | undefined;
}

const TestResultsContext = createContext<TestResultsApi>("TestResults");

type TestResultsBase = OpenProps & {
	summary?: Reactive<TestRunSummary | undefined>;
	class?: Reactive<string>;
	/** The header and the content, built in `() =>`. A header by default. */
	children?: Parts;
};

export type TestResultsProps = TestResultsBase & OpenState;

export const TestResults = component<TestResultsProps>((props) => {
	const summary = (): TestRunSummary | undefined => read(props.summary);
	const state = controllable<boolean>({
		value: props.open,
		initial: props.defaultOpen ?? (summary()?.failed ?? 0) > 0,
		onChange: props.onOpenChange,
	});
	provide<TestResultsApi>(TestResultsContext, { summary });
	return Trace({
		dataSlot: "test-results",
		class: props.class,
		children: TraceCollapsible({
			open: () => state.current(),
			onOpenChange: (open) => state.set(open),
			children: props.children ?? (() => TestResultsHeader({})),
		}),
	});
});

export interface TestResultsHeaderProps {
	/** The title. The summary and the duration by default. */
	children?: Slot;
	/** The glyph before the title. */
	icon?: Slot;
	class?: Reactive<string>;
}

/** The line that opens the run. Red when a test failed. */
export const TestResultsHeader = component<TestResultsHeaderProps>((props) => {
	const run = inject(TestResultsContext);
	return TraceCollapsibleTrigger({
		class: props.class,
		children: TraceLine({
			status: () => ((run.summary()?.failed ?? 0) > 0 ? "error" : undefined),
			children: html`${TraceIcon({
				children: props.icon ?? FlaskConicalIcon(),
			})}${
				props.children === undefined
					? html`${TestResultsSummary({})}${TestResultsDuration({})}`
					: slot(props.children)
			}`,
		}),
	});
});

export interface TestResultsTextProps {
	/** Replaces the text built from the summary. */
	children?: Slot;
	class?: Reactive<string>;
}

/** "Ran 5 tests, 1 failed". */
export const TestResultsSummary = component<TestResultsTextProps>((props) => {
	const run = inject(TestResultsContext);
	return TraceTitle({
		class: props.class,
		children:
			props.children ??
			(() => {
				const summary = run.summary();
				return summary === undefined ? "" : formatTestCounts(summary);
			}),
	});
});

/** How long the run took, after the title. Nothing without a duration. */
export const TestResultsDuration = component<TestResultsTextProps>((props) => {
	const run = inject(TestResultsContext);
	return html`${() => {
		const duration = run.summary()?.duration;
		if (duration === undefined) return null;
		return TraceDescription({
			class: props.class,
			children: props.children ?? formatTestDuration(duration),
		});
	}}`;
});

export interface TestResultsProgressProps {
	/** Replaces the "4/5 tests passed" line under the bar. */
	children?: Slot;
	class?: Reactive<string>;
}

/**
 * A bar of the passed and failed shares, and the counts under it.
 *
 * Drawn in an SVG, as Progress is, so no `style` attribute carries the
 * widths: a strict CSP refuses one.
 */
export const TestResultsProgress = component<TestResultsProgressProps>(
	(props) => {
		const run = inject(TestResultsContext);
		const share = (key: "passed" | "failed"): number => {
			const summary = run.summary();
			if (summary === undefined || summary.total <= 0) return 0;
			return Math.min(Math.max((summary[key] / summary.total) * 100, 0), 100);
		};
		return html`<div
			data-slot="test-results-progress"
			class="${() => cn("flex flex-col gap-2", read(props.class))}"
		><svg
				aria-hidden="true"
				focusable="false"
				viewBox="0 0 100 1"
				preserveAspectRatio="none"
				class="block h-2 w-full overflow-hidden rounded-full bg-muted"
			><rect
					data-slot="test-results-progress-passed"
					height="1"
					width="${() => share("passed")}"
					class="fill-primary transition-all"
				/><rect
					data-slot="test-results-progress-failed"
					height="1"
					x="${() => share("passed")}"
					width="${() => share("failed")}"
					class="fill-destructive transition-all"
				/></svg><div class="flex justify-between text-xs text-muted-foreground">${
					props.children === undefined
						? html`<span>${() => {
								const summary = run.summary();
								return summary === undefined
									? ""
									: `${summary.passed}/${summary.total} tests passed`;
							}}</span><span>${() => `${share("passed").toFixed(0)}%`}</span>`
						: slot(props.children)
				}</div></div>`;
	},
);

export interface TestResultsContentProps {
	/** The suites. */
	children?: Slot;
	/** On the inner box, which carries the rule and the indent. */
	class?: Reactive<string>;
}

export const TestResultsContent = component<TestResultsContentProps>((props) =>
	TraceCollapsibleContent({
		class: props.class,
		children: Trace({ children: props.children }),
	}),
);

interface TestSuiteApi {
	readonly name: () => string;
	readonly status: () => TestResultStatus;
}

const TestSuiteContext = createContext<TestSuiteApi>("TestSuite");

type TestSuiteBase = OpenProps & {
	name: Reactive<string>;
	status: Reactive<TestResultStatus>;
	class?: Reactive<string>;
	/** The name and the content, built in `() =>`. */
	children?: Parts;
};

export type TestSuiteProps = TestSuiteBase & OpenState;

/** One file of tests. Open by default when it failed. */
export const TestSuite = component<TestSuiteProps>((props) => {
	const status = (): TestResultStatus => read(props.status);
	const state = controllable<boolean>({
		value: props.open,
		initial: props.defaultOpen ?? status() === "failed",
		onChange: props.onOpenChange,
	});
	provide<TestSuiteApi>(TestSuiteContext, {
		name: () => read(props.name),
		status,
	});
	return TraceCollapsible({
		open: () => state.current(),
		onOpenChange: (open) => state.set(open),
		class: props.class,
		children: props.children,
	});
});

export interface TestSuiteNameProps {
	/** The title. The suite's name by default. */
	children?: Slot;
	/** The glyph before the title. A code file by default. */
	icon?: Slot;
	class?: Reactive<string>;
}

/** The line that opens the suite. */
export const TestSuiteName = component<TestSuiteNameProps>((props) => {
	const suite = inject(TestSuiteContext);
	return TraceCollapsibleTrigger({
		class: props.class,
		children: TraceLine({
			status: () => lineStatus(suite.status()),
			children: html`${TraceIcon({
				children: props.icon ?? FileCodeIcon(),
			})}${TraceTitle({ children: props.children ?? (() => suite.name()) })}`,
		}),
	});
});

export interface TestSuiteStatsProps {
	passed?: Reactive<number>;
	failed?: Reactive<number>;
	skipped?: Reactive<number>;
	/** Replaces "3 passed, 1 failed". */
	children?: Slot;
	class?: Reactive<string>;
}

/** The suite's counts, after its name: "3 passed, 1 failed". */
export const TestSuiteStats = component<TestSuiteStatsProps>((props) =>
	TraceDescription({
		class: props.class,
		children:
			props.children ??
			(() =>
				[
					[read(props.passed) ?? 0, "passed"] as const,
					[read(props.failed) ?? 0, "failed"] as const,
					[read(props.skipped) ?? 0, "skipped"] as const,
				]
					.filter(([count]) => count > 0)
					.map(([count, word]) => `${count} ${word}`)
					.join(", ")),
	}),
);

export interface TestSuiteContentProps {
	/** The tests. */
	children?: Slot;
	/** On the inner box, which carries the rule and the indent. */
	class?: Reactive<string>;
}

export const TestSuiteContent = component<TestSuiteContentProps>((props) =>
	TraceCollapsibleContent({
		class: props.class,
		children: Trace({ children: props.children }),
	}),
);

interface TestApi {
	readonly name: () => string;
	readonly status: () => TestResultStatus;
	readonly duration: () => number | undefined;
	readonly statusLabel: () => string;
}

const STATUS_LABELS: Record<TestResultStatus, string> = {
	passed: "Passed: ",
	failed: "Failed: ",
	skipped: "Skipped: ",
	running: "Running: ",
};

const TestContext = createContext<TestApi>("Test");

export interface TestProps extends OpenProps {
	name: Reactive<string>;
	status: Reactive<TestResultStatus>;
	/** In milliseconds. */
	duration?: Reactive<number | undefined>;
	/**
	 * What the line shows, built in `() =>`. `TestStatus`, `TestName` and
	 * `TestDuration` by default.
	 */
	row?: Parts;
	/**
	 * What a screen reader hears before the name, by status: the glyph and the
	 * colour say it only to the eye. "Failed: " and so on by default.
	 */
	statusLabels?: Partial<Record<TestResultStatus, string>>;
	/**
	 * Details under the line, usually a `TestError`. Given, the test unfolds
	 * to show them.
	 */
	children?: Slot;
	class?: Reactive<string>;
}

/**
 * One test: a line with its status, its name and its duration.
 *
 * NAMED DEVIATION — Vercel's `Test` draws its `children` instead of the line,
 * so a failed test with a `TestError` loses its name. Here the line is the
 * `row` prop and the children are details the test unfolds to, as shadcn's
 * recipe draws a failed test.
 */
export const Test = component<TestProps>((props) => {
	const status = (): TestResultStatus => read(props.status);
	provide<TestApi>(TestContext, {
		name: () => read(props.name),
		status,
		duration: () => read(props.duration),
		statusLabel: () =>
			props.statusLabels?.[status()] ?? STATUS_LABELS[status()],
	});
	const row = (): ReturnType<typeof TraceLine> =>
		TraceLine({
			status: () => lineStatus(status()),
			class: props.children === undefined ? props.class : undefined,
			children:
				props.row?.() ??
				html`${TestStatus({})}${TestName({})}${TestDuration({})}`,
		});
	if (props.children === undefined) return row();
	return TraceCollapsible({
		defaultOpen: props.defaultOpen ?? status() === "failed",
		class: props.class,
		children: () =>
			html`${TraceCollapsibleTrigger({ children: row() })}${TraceCollapsibleContent(
				{ children: props.children },
			)}`,
	});
});

/** The status glyph: a check, a cross, a dashed circle, a spinner. */
function statusIcon(status: TestResultStatus): ReturnType<typeof CheckIcon> {
	if (status === "failed") return CircleXIcon();
	if (status === "skipped") return CircleDashedIcon();
	if (status === "running") return LoaderCircleIcon({ class: "animate-spin" });
	return CheckIcon();
}

export interface TestPartProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** The test's status: a glyph, and its word for a screen reader. */
export const TestStatus = component<TestPartProps>((props) => {
	const test = inject(TestContext);
	return html`${TraceIcon({
		class: props.class,
		children: props.children ?? (() => statusIcon(test.status())),
	})}<span data-slot="test-status-label" class="sr-only">${() => test.statusLabel()}</span>`;
});

/** The test's name. */
export const TestName = component<TestPartProps>((props) => {
	const test = inject(TestContext);
	return TraceTitle({
		class: props.class,
		children: props.children ?? (() => test.name()),
	});
});

/** "45ms", after the name. Nothing without a duration. */
export const TestDuration = component<TestPartProps>((props) => {
	const test = inject(TestContext);
	return html`${() => {
		const duration = test.duration();
		if (duration === undefined) return null;
		return TraceDescription({
			class: props.class,
			children: props.children ?? `${duration}ms`,
		});
	}}`;
});

/**
 * Why the test failed, in a small code block. Its children are a
 * `TestErrorMessage` and a `TestErrorStack`, or the text as is. Write them
 * with no space between: the block keeps whitespace as written.
 */
export const TestError = component<TestPartProps>((props) =>
	CodeBlock({
		size: "sm",
		class: props.class,
		children: CodeBlockContent({
			wrap: true,
			class: "max-h-64",
			children: props.children,
		}),
	}),
);

/** The assertion that failed. */
export const TestErrorMessage = component<TestPartProps>(
	(props) =>
		html`<span
			data-slot="test-error-message"
			class="${() => cn("block", read(props.class))}"
		>${slot(props.children)}</span>`,
);

/** The frames under the message. */
export const TestErrorStack = component<TestPartProps>(
	(props) =>
		html`<span
			data-slot="test-error-stack"
			class="${() => cn("mt-3 block", read(props.class))}"
		>${slot(props.children)}</span>`,
);

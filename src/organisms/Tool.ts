/**
 * Tool — one call an agent makes, such as running a command or reading a
 * file, followed from its input to its output.
 *
 *   Trace({ children: html`
 *     ${Tool({ state, children: () => html`
 *       ${ToolHeader({ title: "pnpm --version", icon: TerminalIcon() })}
 *       ${ToolContent({ children: ToolOutput({ output, errorText }) })}
 *     ` })}
 *   ` })
 *
 * The parts and their props follow Vercel's AI Elements `tool.tsx`
 * (https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc.,
 * Apache License 2.0). This file is a rewrite: it renders them with nebula's
 * Trace and CodeBlock, as shadcn's AI Elements page does.
 *
 * What the call shows follows its `state`, as shadcn's table maps it:
 *
 * - waiting for its input or its result: a running line, "Running …". Once the
 *   chat has stopped (`streaming: false`) the call never finished: an error
 *   line, "Failed to run …";
 * - waiting for approval: nothing. The question is a `Confirmation`, outside
 *   the Trace;
 * - approved: running again; denied: "Denied …";
 * - with a result or an error: a step that unfolds on its `ToolContent`,
 *   "Ran …" or "Failed to run …". Without a `ToolContent`, a plain line.
 *
 * NAMED DEVIATION — `state` is a prop of `Tool`, not of `ToolHeader` as in
 * Vercel's file. The row decides whether it can unfold and whether it shows at
 * all, and `ToolContent` reads it too, so it lives where all three can read
 * it.
 *
 * NAMED DEVIATION — a `Tool` is one row, not a bordered box: shadcn rebuilt it
 * as a Trace line, and the calls of one turn sit in one `Trace`. Vercel's
 * `getStatusBadge` is left out with the box: the line's colour and verb are
 * the status.
 *
 * A screen reader hears the title change ("Running …" then "Ran …") through a
 * polite live region. It speaks the changes only: the row itself is read when
 * it appears, by a `MessageScroller` log or by the reader moving to it.
 */

import {
	component,
	createContext,
	effect,
	html,
	inject,
	memo,
	onMount,
	provide,
	type ReadSignal,
	signal,
} from "@c9up/aurora";
import { type Parts, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { TerminalIcon } from "../lib/icons.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { CodeBlock, CodeBlockContent } from "../molecules/CodeBlock.js";
import { Collapsible } from "../molecules/Collapsible.js";
import {
	TraceCollapsibleContent,
	TraceCollapsibleTrigger,
	TraceIcon,
	TraceLine,
	type TraceStatus,
	TraceTitle,
} from "../molecules/Trace.js";

/** The states of an AI SDK tool part, as `ToolUIPart["state"]` names them. */
export type ToolState =
	| "input-streaming"
	| "input-available"
	| "approval-requested"
	| "approval-responded"
	| "output-available"
	| "output-error"
	| "output-denied";

/** The approval of a call that needs one, as the AI SDK writes it. */
export interface ToolApproval {
	readonly id: string;
	/** Left out while the person has not answered. */
	readonly approved?: boolean;
	readonly reason?: string;
}

/** What a call shows, from its state. */
export type ToolPhase = "running" | "done" | "error" | "denied" | "approval";

/**
 * Map a state to what the line shows, as shadcn's table does. `streaming` is
 * whether the chat is still answering: a call still waiting once it stopped
 * never finished.
 */
export function toolPhase(
	state: ToolState,
	streaming = true,
	approval?: ToolApproval,
): ToolPhase {
	switch (state) {
		case "input-streaming":
		case "input-available":
			return streaming ? "running" : "error";
		case "approval-requested":
			return "approval";
		case "approval-responded":
			return approval?.approved === false ? "denied" : "running";
		case "output-available":
			return "done";
		case "output-error":
			return "error";
		case "output-denied":
			return "denied";
	}
}

/** The verb before the title, per phase. */
export interface ToolLabels {
	/** Default `"Running"`. */
	running: string;
	/** Default `"Ran"`. */
	done: string;
	/** Default `"Failed to run"`. */
	error: string;
	/** Default `"Denied"`. */
	denied: string;
}

const DEFAULT_LABELS: ToolLabels = {
	running: "Running",
	done: "Ran",
	error: "Failed to run",
	denied: "Denied",
};

interface ToolApi {
	readonly phase: ReadSignal<ToolPhase>;
	/** A result or an error arrived, and a `ToolContent` shows it. */
	readonly collapsible: ReadSignal<boolean>;
	/** Called by `ToolContent`: without one there is nothing to unfold. */
	withContent(): void;
}

const ToolContext = createContext<ToolApi>("Tool");

interface ToolBase {
	state: Reactive<ToolState>;
	/**
	 * Whether the chat is still answering. Default `true`. Pass `false` once it
	 * stopped, so a call left without a result reads as failed. A call that
	 * runs on the client waits for your result: keep `true` until you give it.
	 */
	streaming?: Reactive<boolean>;
	/** The call's approval: a denied one reads "Denied …". */
	approval?: Reactive<ToolApproval | undefined>;
	defaultOpen?: boolean;
	class?: Reactive<string>;
	/** `ToolHeader` and `ToolContent`, built in `() =>`. */
	children?: Parts;
}

/**
 * As `TraceCollapsible`, a controlled `open` comes with its `onOpenChange`:
 * without it the trigger could not close the row.
 */
export type ToolProps = ToolBase &
	(
		| { open?: undefined; onOpenChange?: (open: boolean) => void }
		| { open: Reactive<boolean>; onOpenChange: (open: boolean) => void }
	);

export const Tool = component<ToolProps>((props) => {
	const phase = memo(() =>
		toolPhase(
			read(props.state),
			readOr(props.streaming, true),
			read(props.approval),
		),
	);
	const hasContent = signal(false);
	const collapsible = memo(() => {
		const state = read(props.state);
		return (
			hasContent() && (state === "output-available" || state === "output-error")
		);
	});
	const waiting = memo(() => phase() === "approval");
	provide<ToolApi>(ToolContext, {
		phase,
		collapsible,
		withContent: () => hasContent(true),
	});

	return html`${() =>
		waiting()
			? null
			: Collapsible({
					dataSlot: "tool",
					open: props.open,
					defaultOpen: props.defaultOpen,
					onOpenChange: props.onOpenChange,
					class: () => cn("flex w-full min-w-0 flex-col", read(props.class)),
					children: props.children,
				})}`;
});

const STATUS: Record<ToolPhase, TraceStatus | undefined> = {
	running: "running",
	done: undefined,
	error: "error",
	denied: undefined,
	approval: undefined,
};

export interface ToolHeaderProps {
	/**
	 * What the call did, after the verb: the command, the file. Left out, the
	 * tool's name, from `type` (`"tool-runCommand"` reads `runCommand`) or
	 * `toolName`.
	 */
	title?: Reactive<string>;
	/** The AI SDK part's `type`. */
	type?: string;
	/** A dynamic tool's name, when `type` is `"dynamic-tool"`. */
	toolName?: string;
	/** The verbs, for another language. */
	labels?: Partial<ToolLabels>;
	/** The glyph. Default a terminal. */
	icon?: Slot;
	/** On the line. */
	class?: Reactive<string>;
}

/** The tool's name from the part, as Vercel's header derives it. */
function toolNameOf(props: ToolHeaderProps): string {
	if (props.type === "dynamic-tool") return props.toolName ?? "";
	return props.type?.split("-").slice(1).join("-") ?? props.toolName ?? "";
}

/**
 * The line: the glyph and "<verb> <title>". It turns into the trigger once
 * there is an output to unfold.
 */
export const ToolHeader = component<ToolHeaderProps>((props) => {
	const tool = inject(ToolContext);
	const labels: ToolLabels = { ...DEFAULT_LABELS, ...props.labels };
	const name = toolNameOf(props);
	const text = memo(() => {
		const current = tool.phase();
		const verb = current === "approval" ? "" : labels[current];
		return `${verb} ${read(props.title) ?? name}`.trim();
	});
	// Empty at first, so the row is not read twice when it appears.
	const announced = signal("");
	onMount(() => {
		let first = true;
		return effect(() => {
			const current = text();
			if (first) {
				first = false;
				return;
			}
			announced(current);
		});
	});

	const icon = props.icon ?? (() => TerminalIcon());
	const line = () =>
		TraceLine({
			status: () => STATUS[tool.phase()],
			class: props.class,
			children: html`${TraceIcon({ children: slot(icon) })}${TraceTitle({
				children: text,
			})}`,
		});

	return html`${() =>
		tool.collapsible()
			? TraceCollapsibleTrigger({ children: line() })
			: line()}<span
		data-slot="tool-status"
		class="sr-only"
		aria-live="polite"
	>${announced}</span>`;
});

export interface ToolContentProps {
	children?: Slot;
	/** On the inner box, which carries the rule and the indent. */
	class?: Reactive<string>;
}

/** What unfolds under the line. Nothing until a result or an error arrives. */
export const ToolContent = component<ToolContentProps>((props) => {
	const tool = inject(ToolContext);
	tool.withContent();
	return html`${() =>
		tool.collapsible()
			? TraceCollapsibleContent({
					class: props.class,
					children: props.children,
				})
			: null}`;
});

/** A value as text: a string as written, anything else as indented JSON. */
function asText(value: unknown): string {
	if (value === undefined || value === null) return "";
	if (typeof value === "string") return value;
	if (
		typeof value === "number" ||
		typeof value === "boolean" ||
		typeof value === "bigint"
	) {
		return String(value);
	}
	return JSON.stringify(value, null, 2) ?? "";
}

export interface ToolInputProps {
	/** The call's input. A string is shown as written, anything else as JSON. */
	input: Reactive<unknown>;
	/** On the code block. */
	class?: Reactive<string>;
}

/** The parameters the call was made with. */
export const ToolInput = component<ToolInputProps>((props) =>
	CodeBlock({
		size: "sm",
		class: props.class,
		children: CodeBlockContent({
			wrap: true,
			class: "max-h-64",
			children: () => asText(read(props.input)),
		}),
	}),
);

export interface ToolOutputProps {
	/** The result. A string is shown as written, anything else as JSON. */
	output?: Reactive<unknown>;
	/** The error. Shown instead of the result, in red. */
	errorText?: Reactive<string | undefined>;
	/** Your own rendering of the result, in place of the text. */
	children?: Slot;
	/** On the code block. */
	class?: Reactive<string>;
}

/** The result or the error. Nothing while there is neither. */
export const ToolOutput = component<ToolOutputProps>((props) => {
	const error = () => read(props.errorText) ?? "";
	const empty = memo(
		() =>
			props.children === undefined &&
			error() === "" &&
			asText(read(props.output)) === "",
	);
	const content: Slot =
		props.children ?? (() => error() || asText(read(props.output)));
	return html`${() =>
		empty()
			? null
			: CodeBlock({
					size: "sm",
					variant: () => (error() === "" ? "default" : "destructive"),
					class: props.class,
					children: CodeBlockContent({
						wrap: true,
						class: "max-h-64",
						children: content,
					}),
				})}`;
});

/**
 * StackTrace — an error and its frames, folded under one red line.
 *
 *   StackTrace({ trace: error.stack, defaultOpen: true, children: () => html`
 *     ${StackTraceHeader({ children: html`
 *       ${StackTraceError({})}
 *       ${StackTraceActions({ children: StackTraceCopyButton({}) })}
 *     ` })}
 *     ${StackTraceContent({ children: StackTraceFrames({}) })}
 *   ` })
 *
 * The part names and props follow Vercel's AI Elements (`stack-trace.tsx`,
 * Copyright 2023 Vercel, Inc., Apache License 2.0,
 * http://www.apache.org/licenses/LICENSE-2.0), parsing included. This file
 * changes how each part renders: it is built on nebula's Trace, as shadcn's
 * recipe is.
 *
 * A button cannot sit inside the trigger, which is a button itself. So the
 * header is the row, `StackTraceError` is the trigger, and the actions sit
 * next to it.
 */

import {
	component,
	createContext,
	html,
	inject,
	memo,
	onUnmount,
	provide,
	signal,
} from "@c9up/aurora";
import { Button } from "../atoms/Button.js";
import type { Child, Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { CheckIcon, CircleXIcon, CopyIcon } from "../lib/icons.js";
import { type Reactive, read } from "../lib/props.js";
import {
	Trace,
	TraceCollapsible,
	TraceCollapsibleContent,
	TraceCollapsibleTrigger,
	TraceIcon,
	TraceLine,
	TraceTitle,
} from "../molecules/Trace.js";
import { controllable } from "../primitives/controllable.js";

const FRAME_WITH_FUNCTION = /^at\s+(.+?)\s+\((.+):(\d+):(\d+)\)$/;
const FRAME_WITHOUT_FUNCTION = /^at\s+(.+):(\d+):(\d+)$/;
const ERROR_TYPE = /^(\w+Error|Error):\s*(.*)$/;

export interface StackFrame {
	/** The line as written, trimmed. */
	readonly raw: string;
	readonly functionName: string | null;
	readonly filePath: string | null;
	readonly lineNumber: number | null;
	readonly columnNumber: number | null;
	/** From `node_modules` or Node's own modules. */
	readonly isInternal: boolean;
}

export interface ParsedStackTrace {
	/** `TypeError`, or `null` when the first line names no error type. */
	readonly errorType: string | null;
	readonly errorMessage: string;
	/** The first line, whole. */
	readonly error: string;
	readonly frames: readonly StackFrame[];
	readonly raw: string;
}

function internalPath(path: string): boolean {
	return (
		path.includes("node_modules") ||
		path.startsWith("node:") ||
		path.includes("internal/")
	);
}

function toNumber(value: string | undefined): number | null {
	return value === undefined ? null : Number.parseInt(value, 10);
}

/** One `at …` line. */
export function parseStackFrame(line: string): StackFrame {
	const raw = line.trim();
	const named = raw.match(FRAME_WITH_FUNCTION);
	if (named !== null) {
		const [, functionName, filePath = "", lineNumber, columnNumber] = named;
		return {
			raw,
			functionName: functionName ?? null,
			filePath,
			lineNumber: toNumber(lineNumber),
			columnNumber: toNumber(columnNumber),
			isInternal: internalPath(filePath),
		};
	}
	const anonymous = raw.match(FRAME_WITHOUT_FUNCTION);
	if (anonymous !== null) {
		const [, filePath = "", lineNumber, columnNumber] = anonymous;
		return {
			raw,
			functionName: null,
			filePath,
			lineNumber: toNumber(lineNumber),
			columnNumber: toNumber(columnNumber),
			isInternal: internalPath(filePath),
		};
	}
	return {
		raw,
		functionName: null,
		filePath: null,
		lineNumber: null,
		columnNumber: null,
		isInternal: raw.includes("node_modules") || raw.includes("node:"),
	};
}

/** An `Error.stack` text: the error line, then its `at …` frames. */
export function parseStackTrace(trace: string): ParsedStackTrace {
	const lines = trace.split("\n").filter((line) => line.trim() !== "");
	const first = lines[0]?.trim();
	if (first === undefined) {
		return {
			errorType: null,
			errorMessage: trace,
			error: trace,
			frames: [],
			raw: trace,
		};
	}
	const typed = first.match(ERROR_TYPE);
	return {
		errorType: typed?.[1] ?? null,
		errorMessage: typed === null ? first : (typed[2] ?? ""),
		error: first,
		frames: lines
			.slice(1)
			.filter((line) => line.trim().startsWith("at "))
			.map(parseStackFrame),
		raw: trace,
	};
}

export type FilePathClick = (
	filePath: string,
	line?: number,
	column?: number,
) => void;

interface StackTraceApi {
	readonly trace: () => ParsedStackTrace;
	readonly open: () => boolean;
	readonly onFilePathClick?: FilePathClick;
}

const StackTraceContext = createContext<StackTraceApi>("StackTrace");

interface StackTraceBase {
	/** The stack, as `Error.stack` writes it. */
	trace: Reactive<string>;
	defaultOpen?: boolean;
	/** Turns each frame's file path into a button that calls it. */
	onFilePathClick?: FilePathClick;
	class?: Reactive<string>;
	/** The header and the content, built in `() =>`. */
	children?: Parts;
}

/** As TraceCollapsible, a controlled `open` comes with its `onOpenChange`. */
export type StackTraceProps = StackTraceBase &
	(
		| { open?: undefined; onOpenChange?: (open: boolean) => void }
		| { open: Reactive<boolean>; onOpenChange: (open: boolean) => void }
	);

export const StackTrace = component<StackTraceProps>((props) => {
	const state = controllable<boolean>({
		value: props.open,
		initial: props.defaultOpen ?? false,
		onChange: props.onOpenChange,
	});
	const trace = memo(() => parseStackTrace(read(props.trace)));
	provide<StackTraceApi>(StackTraceContext, {
		trace: () => trace(),
		open: () => state.current(),
		onFilePathClick: props.onFilePathClick,
	});
	return Trace({
		class: () => cn(read(props.class)),
		children: TraceCollapsible({
			open: () => state.current(),
			onOpenChange: (open) => state.set(open),
			children: props.children,
		}),
	});
});

export interface StackTraceHeaderProps {
	/** A `StackTraceError`, then the `StackTraceActions`. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The row: the line that opens the frames, and the actions after it. */
export const StackTraceHeader = component<StackTraceHeaderProps>(
	(props) =>
		html`<div
			data-slot="stack-trace-header"
			class="${() => cn("flex w-full min-w-0 items-center gap-1", read(props.class))}"
		>${props.children === undefined ? StackTraceError({}) : slot(props.children)}</div>`,
);

export interface StackTraceErrorProps {
	/** The title after the prefix. The error type and message by default. */
	children?: Slot;
	/** Before the error. "Failed: " by default. */
	prefix?: Slot;
	/** The glyph before the title. A circled "!" by default. */
	icon?: Slot;
	class?: Reactive<string>;
}

/** The red line that opens the frames: "Failed: TypeError: …". */
export const StackTraceError = component<StackTraceErrorProps>((props) =>
	TraceCollapsibleTrigger({
		class: props.class,
		children: TraceLine({
			status: "error",
			children: html`${TraceIcon({
				children: props.icon ?? CircleXIcon(),
			})}${TraceTitle({
				children: html`${slot(props.prefix ?? "Failed: ")}${
					props.children === undefined
						? html`${StackTraceErrorType({})}${StackTraceErrorMessage({})}`
						: slot(props.children)
				}`,
			})}`,
		}),
	}),
);

export interface StackTraceTextProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** "TypeError: ", colon included. Empty when the error names no type. */
export const StackTraceErrorType = component<StackTraceTextProps>((props) => {
	const stack = inject(StackTraceContext);
	return html`<span
		data-slot="stack-trace-error-type"
		class="${() => cn(read(props.class))}"
	>${
		props.children === undefined
			? () => {
					const type = stack.trace().errorType;
					return type === null ? "" : `${type}: `;
				}
			: slot(props.children)
	}</span>`;
});

/** The error's message, after its type. */
export const StackTraceErrorMessage = component<StackTraceTextProps>(
	(props) => {
		const stack = inject(StackTraceContext);
		return html`<span
			data-slot="stack-trace-error-message"
			class="${() => cn(read(props.class))}"
		>${props.children === undefined ? () => stack.trace().errorMessage : slot(props.children)}</span>`;
	},
);

/** Buttons beside the line. Outside the trigger, so they do not toggle it. */
export const StackTraceActions = component<StackTraceTextProps>(
	(props) =>
		html`<div
			data-slot="stack-trace-actions"
			role="group"
			class="${() => cn("flex shrink-0 items-center gap-1", read(props.class))}"
		>${slot(props.children)}</div>`,
);

export interface StackTraceCopyButtonProps {
	onCopy?: () => void;
	onError?: (error: Error) => void;
	/** Milliseconds the check mark stays after a copy. */
	timeout?: number;
	/** The button's name. "Copy stack trace" by default. */
	label?: string;
	/** Announced after a copy. "Copied" by default. */
	copiedLabel?: string;
	children?: Slot;
	class?: Reactive<string>;
}

/** Copies the whole stack, as written. */
export const StackTraceCopyButton = component<StackTraceCopyButtonProps>(
	(props) => {
		const stack = inject(StackTraceContext);
		const copied = signal(false);
		const copiedLabel = props.copiedLabel ?? "Copied";
		let timer: ReturnType<typeof setTimeout> | undefined;
		onUnmount(() => clearTimeout(timer));

		async function copy(): Promise<void> {
			const clipboard =
				typeof navigator === "undefined" ? undefined : navigator.clipboard;
			if (clipboard === undefined) {
				props.onError?.(new Error("Clipboard API not available"));
				return;
			}
			try {
				await clipboard.writeText(stack.trace().raw);
			} catch (error) {
				props.onError?.(
					error instanceof Error ? error : new Error(String(error)),
				);
				return;
			}
			copied(true);
			props.onCopy?.();
			clearTimeout(timer);
			timer = setTimeout(() => copied(false), props.timeout ?? 2000);
		}

		return html`${Button({
			variant: "ghost",
			size: "icon-xs",
			label: () =>
				copied() ? copiedLabel : (props.label ?? "Copy stack trace"),
			class: props.class,
			onClick: () => {
				void copy();
			},
			children: props.children ?? (() => (copied() ? CheckIcon() : CopyIcon())),
		})}<span aria-live="polite" class="sr-only">${() => (copied() ? copiedLabel : "")}</span>`;
	},
);

/**
 * Kept for Vercel's API, and draws nothing: the whole line opens the frames,
 * and its chevron already turns.
 */
export const StackTraceExpandButton = component<{ class?: Reactive<string> }>(
	() => html``,
);

export interface StackTraceContentProps {
	children?: Slot;
	/** On the inner box, which carries the rule and the indent. */
	class?: Reactive<string>;
}

/**
 * The frames, under the line.
 *
 * NAMED DEVIATION — Vercel's takes a `maxHeight` in pixels, written to a
 * `style` attribute, which a strict CSP refuses. Give a `max-h-*` class.
 */
export const StackTraceContent = component<StackTraceContentProps>((props) =>
	TraceCollapsibleContent({
		class: () => cn("flex flex-col gap-2", read(props.class)),
		children: props.children,
	}),
);

export interface StackTraceFramesProps {
	/** Lists the frames from `node_modules` and Node. On by default. */
	showInternalFrames?: Reactive<boolean>;
	/** Lists your own frames. On by default; off lists only the framework's. */
	showAppFrames?: Reactive<boolean>;
	/** Shown when no frame is listed. "No stack frames" by default. */
	emptyLabel?: string;
	class?: Reactive<string>;
}

function frameLocation(frame: StackFrame): string {
	return `${frame.filePath ?? ""}${frame.lineNumber === null ? "" : `:${frame.lineNumber}`}${frame.columnNumber === null ? "" : `:${frame.columnNumber}`}`;
}

/**
 * The frames, one per line, in a muted monospace block. The framework's
 * frames stay dim, so yours stand out.
 */
export const StackTraceFrames = component<StackTraceFramesProps>((props) => {
	const stack = inject(StackTraceContext);
	const onFilePathClick = stack.onFilePathClick;

	const path = (frame: StackFrame): Child => {
		const filePath = frame.filePath;
		if (filePath === null) return null;
		const location = frameLocation(frame);
		const target =
			onFilePathClick === undefined
				? html`<span data-slot="stack-trace-file-path">${location}</span>`
				: html`<button
						type="button"
						data-slot="stack-trace-file-path"
						class="cursor-pointer rounded-sm underline decoration-dotted underline-offset-2 outline-none hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50"
						@click="${() =>
							onFilePathClick(
								filePath,
								frame.lineNumber ?? undefined,
								frame.columnNumber ?? undefined,
							)}"
					>${location}</button>`;
		return html`(${target})`;
	};

	const frames = (): readonly StackFrame[] => {
		const internal = read(props.showInternalFrames) ?? true;
		const app = read(props.showAppFrames) ?? true;
		return stack
			.trace()
			.frames.filter((frame) => (frame.isInternal ? internal : app));
	};

	return html`<ol
		data-slot="stack-trace-frames"
		class="${() =>
			cn(
				"flex flex-col gap-1 overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs",
				read(props.class),
			)}"
	>${() =>
		frames().map(
			(frame) => html`<li
				data-slot="stack-trace-frame"
				data-internal="${frame.isInternal ? "" : undefined}"
				class="whitespace-nowrap text-foreground data-internal:text-muted-foreground"
			>${
				frame.filePath === null && frame.functionName === null
					? frame.raw
					: html`at ${frame.functionName === null ? "" : `${frame.functionName} `}${path(frame)}`
			}</li>`,
		)}${() => (frames().length === 0 ? html`<li class="text-muted-foreground">${props.emptyLabel ?? "No stack frames"}</li>` : null)}</ol>`;
});

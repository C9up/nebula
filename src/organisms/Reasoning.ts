/**
 * Reasoning — the model's thinking, folded under one line.
 *
 *   Reasoning({ isStreaming: thinking, children: () => html`
 *     ${ReasoningTrigger()}
 *     ${ReasoningContent({ children: text })}
 *   ` })
 *
 * Built on Trace, as shadcn's recipe. The line reads "Thinking" and shimmers
 * while `isStreaming` is true, then "Thought for 5s". It opens when the model
 * starts thinking and closes a second after it stops. Once the reader opens or
 * closes it, their choice wins and the line stops moving on its own.
 *
 * Until the text has a first character the line is not a button: there is
 * nothing to open yet.
 *
 * The part names and props follow Vercel's AI Elements
 * (https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc.,
 * Apache License 2.0). Changed: the parts render nebula's Trace, and a toggle
 * by the reader stops the automatic opening and closing.
 *
 * The text is Markdown, as Vercel's (Streamdown there, nebula's Markdown
 * here). `plain: true` shows it as written instead, line breaks kept, as
 * shadcn's recipe does.
 */

import {
	component,
	createContext,
	effect,
	html,
	inject,
	memo,
	onMount,
	onUnmount,
	provide,
	signal,
	untrack,
} from "@c9up/aurora";
import type { Child, Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { Markdown, type MarkdownUrlOptions } from "../molecules/Markdown.js";
import {
	Trace,
	TraceCollapsible,
	TraceCollapsibleContent,
	TraceCollapsibleTrigger,
	TraceLine,
	TraceTitle,
} from "../molecules/Trace.js";
import { controllable } from "../primitives/controllable.js";

/** How long the line stays open after the model stops, as Vercel's. */
const AUTO_CLOSE_DELAY = 1000;

/** What the parts of a Reasoning can read. */
export interface ReasoningState {
	readonly isStreaming: () => boolean;
	readonly isOpen: () => boolean;
	/** Seconds spent thinking: the `duration` prop, or what was measured. */
	readonly duration: () => number | undefined;
}

interface ReasoningApi extends ReasoningState {
	/** True once a ReasoningContent with no text yet is registered. */
	readonly empty: () => boolean;
	setText(text: () => string): void;
}

const ReasoningContext = createContext<ReasoningApi>("Reasoning");

/** The state of the Reasoning around, for a part written by the app. */
export function useReasoning(): ReasoningState {
	const api = inject(ReasoningContext);
	return {
		isStreaming: api.isStreaming,
		isOpen: api.isOpen,
		duration: api.duration,
	};
}

export interface ReasoningProps {
	/** True while the model thinks. */
	isStreaming?: Reactive<boolean>;
	/** Controlled state. Comes with `onOpenChange`. */
	open?: Reactive<boolean>;
	/**
	 * Starting state. Default: open when it starts streaming. `false` also
	 * keeps it from opening on its own.
	 */
	defaultOpen?: boolean;
	/** Called on every change, the automatic ones included. */
	onOpenChange?: (open: boolean) => void;
	/** Seconds spent thinking, when the server measured it. Measured here otherwise. */
	duration?: Reactive<number | undefined>;
	class?: Reactive<string>;
	/** The trigger and the content, built in `() =>`. */
	children?: Parts;
}

export const Reasoning = component<ReasoningProps>((props) => {
	const streaming = (): boolean => readOr(props.isStreaming, false);
	const explicitlyClosed = props.defaultOpen === false;
	const state = controllable({
		value: props.open,
		initial: props.defaultOpen ?? untrack(streaming),
		onChange: props.onOpenChange,
	});
	const measured = signal<number | undefined>(undefined);
	const registered = signal(false);
	let text: () => string = () => "";

	// The reader toggled: from then on, the line only moves when they move it.
	let chose = false;
	let everStreamed = false;
	let autoClosed = false;
	let started: number | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let stop: (() => void) | undefined;

	onMount(() => {
		stop = effect(() => {
			const now = streaming();
			untrack(() => {
				if (now) {
					everStreamed = true;
					started ??= Date.now();
					clearTimeout(timer);
					if (!chose && !explicitlyClosed && !state.current()) state.set(true);
					return;
				}
				if (started !== null) {
					measured(Math.ceil((Date.now() - started) / 1000));
					started = null;
				}
				if (everStreamed && !chose && !autoClosed && state.current()) {
					timer = setTimeout(() => {
						autoClosed = true;
						if (!chose) state.set(false);
					}, AUTO_CLOSE_DELAY);
				}
			});
		});
	});
	onUnmount(() => {
		stop?.();
		clearTimeout(timer);
	});

	provide<ReasoningApi>(ReasoningContext, {
		isStreaming: streaming,
		isOpen: () => state.current(),
		duration: () => read(props.duration) ?? measured(),
		empty: () => registered() && text().length === 0,
		setText(next) {
			text = next;
			registered(true);
		},
	});

	return Trace({
		class: props.class,
		children: TraceCollapsible({
			open: state.current,
			onOpenChange: (open) => {
				chose = true;
				clearTimeout(timer);
				state.set(open);
			},
			children: props.children,
		}),
	});
});

/** The default line: "Thinking" while it streams, then how long it took. */
function defaultThinkingMessage(
	isStreaming: boolean,
	duration?: number,
): Child {
	if (isStreaming || duration === 0) return "Thinking";
	if (duration === undefined) return "Thought for a few seconds";
	return `Thought for ${duration}s`;
}

export interface ReasoningTriggerProps {
	/**
	 * The title for a state. Default "Thinking", then "Thought for 5s". Write
	 * your own for another language.
	 */
	getThinkingMessage?: (isStreaming: boolean, duration?: number) => Child;
	/** Replaces the whole line inside the button. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The line, the button that opens the text. */
export const ReasoningTrigger = component<ReasoningTriggerProps>((props) => {
	const api = inject(ReasoningContext);
	const message = props.getThinkingMessage ?? defaultThinkingMessage;
	const line = () =>
		TraceLine({
			status: () => (api.isStreaming() ? "running" : undefined),
			children:
				props.children ??
				TraceTitle({
					children: () => message(api.isStreaming(), api.duration()),
				}),
		});
	// Rebuilt only when the text goes from empty to written.
	const empty = memo(() => api.empty());
	return html`${() =>
		empty()
			? line()
			: TraceCollapsibleTrigger({ class: props.class, children: line() })}`;
});

export interface ReasoningContentProps extends MarkdownUrlOptions {
	/** The reasoning, as it streams. Markdown, unless `plain`. */
	children: Reactive<string>;
	/** Shows the text as written, line breaks kept, instead of as Markdown. */
	plain?: boolean;
	/** On the indented box. */
	class?: Reactive<string>;
}

/** The text under the line. Nothing while it is empty. */
export const ReasoningContent = component<ReasoningContentProps>((props) => {
	const api = inject(ReasoningContext);
	const text = (): string => read(props.children);
	api.setText(text);
	const empty = memo(() => api.empty());
	const plain = props.plain === true;
	return html`${() =>
		empty()
			? null
			: TraceCollapsibleContent({
					class: () =>
						cn(plain ? "whitespace-pre-wrap" : undefined, read(props.class)),
					children: plain
						? slot(text)
						: Markdown({
								children: text,
								allowedImagePrefixes: props.allowedImagePrefixes,
								allowedLinkPrefixes: props.allowedLinkPrefixes,
								defaultOrigin: props.defaultOrigin,
							}),
				})}`;
});

/**
 * Terminal — a shell command the agent runs, its output streaming in under
 * the line while it runs.
 *
 *   Trace({ children: html`
 *     ${Terminal({ output, isStreaming, exitCode, children: () => html`
 *       ${TerminalHeader({ children: html`
 *         ${TerminalTitle({ children: () => (isStreaming() ? "Running pnpm build" : "Ran pnpm build") })}
 *         ${TerminalActions({ children: TerminalCopyButton({}) })}
 *       ` })}
 *       ${TerminalContent({})}
 *     ` })}
 *   ` })
 *
 * The parts and their props follow Vercel's AI Elements `terminal.tsx`
 * (https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc.,
 * Apache License 2.0). This file is a rewrite: it renders them with nebula's
 * Trace and CodeBlock, as shadcn's AI Elements page does.
 *
 * The line is a step that unfolds on the output. Left to itself, it opens
 * once the first output arrives while the command runs, and closes when the
 * command ends. Once the reader opens or closes it, it stays as they left it.
 * A command that exits with any code but `0` failed: the line turns red.
 *
 * NAMED DEVIATION — `TerminalTitle` is the trigger, and `TerminalHeader` is
 * the row that holds it beside the actions. shadcn's rebuild makes the header
 * the trigger, but a button cannot hold the copy and clear buttons, and
 * Vercel writes them inside the header.
 *
 * NAMED DEVIATION — no ANSI colours. Vercel's file draws them through
 * `ansi-to-react`; shadcn's rebuild drops it, and nebula takes no dependency.
 * The output is shown as text.
 *
 * The line sits in a polite live region, so a screen reader hears "Running …"
 * turn into "Ran …". The output itself is not live: read as it streams, it
 * would drown everything else.
 */

import {
	component,
	createContext,
	effect,
	html,
	inject,
	onMount,
	onUnmount,
	provide,
	signal,
} from "@c9up/aurora";
import { type ButtonVariants, buttonVariants } from "../atoms/Button.js";
import { type Parts, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { CheckIcon, CopyIcon, TerminalIcon, Trash2Icon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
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

interface TerminalApi {
	readonly output: () => string;
	readonly streaming: () => boolean;
	readonly status: () => TraceStatus | undefined;
	readonly open: () => boolean;
	readonly autoScroll: boolean;
	readonly onClear?: () => void;
	readonly codeId: string;
}

const TerminalContext = createContext<TerminalApi>("Terminal");

export interface TerminalProps {
	/** What the command printed so far. */
	output: Reactive<string>;
	/** While `true`, the line runs and opens on the first output. */
	isStreaming?: Reactive<boolean>;
	/** Anything but `0` turns the line red. Left out, the command did not fail. */
	exitCode?: Reactive<number | undefined>;
	/** Keep the end of the output in view as it grows. Default `true`. */
	autoScroll?: boolean;
	/** Shows `TerminalClearButton`, which calls it. */
	onClear?: () => void;
	/** Controlled state. Left out, the line follows the output as above. */
	open?: Reactive<boolean | undefined>;
	/** Starting state, as if the reader had chosen it. */
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	class?: Reactive<string>;
	/**
	 * The parts, built in `() =>`. Left out, a header with the title, a copy
	 * button and the clear button, then the output.
	 */
	children?: Parts;
}

export const Terminal = component<TerminalProps>((props) => {
	const output = (): string => readOr(props.output, "");
	const streaming = (): boolean => readOr(props.isStreaming, false);
	// What the reader chose; until then the line follows the output.
	const chosen = signal<boolean | undefined>(props.defaultOpen);
	const open = (): boolean =>
		read(props.open) ?? chosen() ?? (streaming() && output() !== "");
	const status = (): TraceStatus | undefined => {
		if (streaming()) return "running";
		const code = read(props.exitCode);
		return code === undefined || code === 0 ? undefined : "error";
	};

	provide<TerminalApi>(TerminalContext, {
		output,
		streaming,
		status,
		open,
		autoScroll: props.autoScroll ?? true,
		onClear: props.onClear,
		codeId: uid("terminal-code"),
	});

	const parts: Parts =
		props.children ??
		(() =>
			html`${TerminalHeader({
				children: html`${TerminalTitle({})}${TerminalActions({
					children: html`${TerminalCopyButton({})}${TerminalClearButton({})}`,
				})}`,
			})}${TerminalContent({})}`);

	return Collapsible({
		dataSlot: "terminal",
		open,
		onOpenChange: (next) => {
			chosen(next);
			props.onOpenChange?.(next);
		},
		class: () => cn("flex w-full min-w-0 flex-col", read(props.class)),
		children: parts,
	});
});

export interface TerminalHeaderProps {
	/** A `TerminalTitle`, then the status and the actions. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The row: the line that unfolds, and the buttons beside it. */
export const TerminalHeader = component<TerminalHeaderProps>(
	(props) => html`<div
		data-slot="terminal-header"
		class="${() =>
			cn("flex w-full min-w-0 items-center gap-2", read(props.class))}"
	>${slot(props.children)}</div>`,
);

export interface TerminalTitleProps {
	/** What the command did: "Ran pnpm build". Default `"Terminal"`. */
	children?: Slot;
	/** The glyph. Default a terminal. */
	icon?: Slot;
	/** On the line. */
	class?: Reactive<string>;
}

/** The line, and the trigger that unfolds the output. */
export const TerminalTitle = component<TerminalTitleProps>((props) => {
	const terminal = inject(TerminalContext);
	return TraceCollapsibleTrigger({
		children: html`<span
			data-slot="terminal-title"
			aria-live="polite"
			class="flex min-w-0"
		>${TraceLine({
			status: terminal.status,
			class: props.class,
			children: html`${TraceIcon({
				children: slot(props.icon ?? (() => TerminalIcon())),
			})}${TraceTitle({ children: props.children ?? "Terminal" })}`,
		})}</span>`,
	});
});

export interface TerminalStatusProps {
	/** A spinner, a duration. Shown while the command runs. */
	children?: Slot;
	class?: Reactive<string>;
}

export const TerminalStatus = component<TerminalStatusProps>((props) => {
	const terminal = inject(TerminalContext);
	return html`${() =>
		terminal.streaming()
			? html`<div
					data-slot="terminal-status"
					class="${() =>
						cn(
							"flex shrink-0 items-center gap-2 text-xs text-muted-foreground",
							read(props.class),
						)}"
				>${slot(props.children)}</div>`
			: null}`;
});

export interface TerminalActionsProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const TerminalActions = component<TerminalActionsProps>(
	(props) => html`<div
		data-slot="terminal-actions"
		class="${() => cn("flex shrink-0 items-center gap-1", read(props.class))}"
	>${slot(props.children)}</div>`,
);

export interface TerminalCopyButtonProps {
	onCopy?: () => void;
	/** Called when the clipboard is missing or refuses. */
	onError?: (error: Error) => void;
	/** How long the button shows "copied", in ms. Default `2000`. */
	timeout?: number;
	/** The button's name. Default `"Copy output"`. */
	label?: string;
	/** Its name once copied, also announced. Default `"Copied"`. */
	copiedLabel?: string;
	/** Default `"ghost"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"icon-xs"`. */
	size?: ButtonVariants["size"];
	/** In place of the copy and check glyphs. */
	children?: Slot;
	class?: Reactive<string>;
}

/** Puts the output on the clipboard. */
export const TerminalCopyButton = component<TerminalCopyButtonProps>(
	(props) => {
		const terminal = inject(TerminalContext);
		const copied = signal(false);
		let timer: ReturnType<typeof setTimeout> | undefined;
		const copiedLabel = props.copiedLabel ?? "Copied";

		function onClick(): void {
			const clipboard = globalThis.navigator?.clipboard;
			if (clipboard === undefined) {
				props.onError?.(new Error("Clipboard API not available"));
				return;
			}
			clipboard
				.writeText(terminal.output())
				.then(() => {
					copied(true);
					props.onCopy?.();
					if (timer !== undefined) clearTimeout(timer);
					timer = setTimeout(() => copied(false), props.timeout ?? 2000);
				})
				.catch((reason: unknown) => {
					props.onError?.(
						reason instanceof Error ? reason : new Error(String(reason)),
					);
				});
		}
		onUnmount(() => {
			if (timer !== undefined) clearTimeout(timer);
		});

		const variant = props.variant ?? "ghost";
		const size = props.size ?? "icon-xs";
		return html`<button
			type="button"
			data-slot="terminal-copy-button"
			data-variant="${variant}"
			data-size="${size}"
			data-copied="${() => (copied() ? "" : undefined)}"
			aria-label="${() => (copied() ? copiedLabel : (props.label ?? "Copy output"))}"
			class="${() => buttonVariants({ variant, size, class: read(props.class) })}"
			@click="${onClick}"
		>${props.children === undefined ? () => (copied() ? CheckIcon() : CopyIcon()) : slot(props.children)}</button><span
			aria-live="polite"
			class="sr-only"
		>${() => (copied() ? copiedLabel : "")}</span>`;
	},
);

export interface TerminalClearButtonProps {
	/** The button's name. Default `"Clear output"`. */
	label?: string;
	/** Default `"ghost"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"icon-xs"`. */
	size?: ButtonVariants["size"];
	children?: Slot;
	class?: Reactive<string>;
}

/** Calls the terminal's `onClear`. Nothing without one. */
export const TerminalClearButton = component<TerminalClearButtonProps>(
	(props) => {
		const terminal = inject(TerminalContext);
		const onClear = terminal.onClear;
		if (onClear === undefined) return html``;
		const variant = props.variant ?? "ghost";
		const size = props.size ?? "icon-xs";
		return html`<button
			type="button"
			data-slot="terminal-clear-button"
			data-variant="${variant}"
			data-size="${size}"
			aria-label="${props.label ?? "Clear output"}"
			class="${() => buttonVariants({ variant, size, class: read(props.class) })}"
			@click="${() => onClear()}"
		>${props.children === undefined ? Trash2Icon() : slot(props.children)}</button>`;
	},
);

export interface TerminalContentProps {
	/** In place of the output text: lines your own highlighter coloured. */
	children?: Slot;
	/** On the code, which scrolls past `max-h-64`. */
	class?: Reactive<string>;
}

/** The output, unfolded under the line. */
export const TerminalContent = component<TerminalContentProps>((props) => {
	const terminal = inject(TerminalContext);

	if (terminal.autoScroll) {
		onMount(() =>
			effect(() => {
				terminal.output();
				if (!terminal.open()) return;
				// After the bindings: the new text and the shown panel.
				queueMicrotask(() => {
					const code = document
						.getElementById(terminal.codeId)
						?.querySelector("pre");
					if (code) code.scrollTop = code.scrollHeight;
				});
			}),
		);
	}

	return TraceCollapsibleContent({
		children: CodeBlock({
			id: terminal.codeId,
			size: "sm",
			children: CodeBlockContent({
				wrap: true,
				class: () => cn("max-h-64", read(props.class)),
				children: props.children ?? terminal.output,
			}),
		}),
	});
});

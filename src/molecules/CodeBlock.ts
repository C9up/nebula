/**
 * CodeBlock — a framed piece of code, with a header, actions and line
 * numbers.
 *
 *   CodeBlock({ children: html`
 *     ${CodeBlockHeader({ children: html`
 *       ${CodeBlockTitle({ children: "route.ts" })}
 *       ${CodeBlockActions({ children: CodeBlockCopyButton({ value: code }) })}
 *     ` })}
 *     ${CodeBlockContent({ lineNumbers: true, children: code })}
 *   ` })
 *
 * There is no syntax highlighting here. shadcn's comes from a separate hook
 * built on shiki, and nebula takes no dependency. An app that highlights
 * passes the lines it already coloured, one `Child` per line, through
 * `lines`: a template or a node from its own highlighter, never an HTML
 * string, which would be a way in for markup the code happened to contain.
 *
 * NAMED DEVIATION — shadcn numbers the lines with a CSS counter and starts it
 * at `startLine` through a `style` attribute (`counter-reset`), which a strict
 * CSP blocks. Lines the content builds itself carry their number in
 * `data-line` instead, which `before:content-[attr(data-line)]` prints. Lines
 * written by hand keep the counter, which starts at 1 with no reset, or take a
 * `number` of their own.
 */

import { component, effect, html, signal, timeout } from "@c9up/aurora";
import { type ButtonVariants, buttonVariants } from "../atoms/Button.js";
import { type Child, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { cva, type VariantProps } from "../lib/cva.js";
import { CheckIcon, CopyIcon } from "../lib/icons.js";
import { accessor, type Reactive, read, readOr } from "../lib/props.js";
import { styledDiv } from "../lib/styled.js";

export const codeBlockVariants = cva(
	"group/code-block relative flex w-full min-w-0 flex-col overflow-hidden rounded-lg text-sm has-[>[data-slot=code-block-content]:focus-visible]:ring-3 has-[>[data-slot=code-block-content]:focus-visible]:ring-ring/50 data-[size=sm]:text-xs",
	{
		variants: {
			variant: {
				default:
					"border border-input text-foreground has-[>[data-slot=code-block-content]:focus-visible]:border-ring dark:bg-input/30",
				destructive:
					"border border-destructive/30 text-destructive dark:border-destructive/40",
			},
		},
		defaultVariants: { variant: "default" },
	},
);

export type CodeBlockVariants = VariantProps<typeof codeBlockVariants>;

export interface CodeBlockProps {
	children?: Slot;
	/** `"destructive"` draws an error output. Default `"default"`. */
	variant?: Reactive<CodeBlockVariants["variant"]>;
	/** `"sm"` tightens the padding and the text. Default `"default"`. */
	size?: Reactive<"default" | "sm">;
	class?: Reactive<string>;
	id?: string;
}

export const CodeBlock = component<CodeBlockProps>(
	(props) => html`<div
		data-slot="code-block"
		data-variant="${() => readOr(props.variant, "default")}"
		data-size="${() => readOr(props.size, "default")}"
		id="${props.id}"
		class="${() =>
			codeBlockVariants({
				variant: read(props.variant),
				class: read(props.class),
			})}"
	>${slot(props.children)}</div>`,
);

export const CodeBlockHeader = styledDiv(
	"code-block-header",
	"flex min-w-0 shrink-0 items-center gap-2 px-3 pt-3 text-muted-foreground group-data-[size=sm]/code-block:px-2.5 group-data-[size=sm]/code-block:pt-2.5 group-data-[variant=destructive]/code-block:text-destructive *:has-[>[data-slot=code-block-title]]:min-w-0",
);

/** The file name, or a label for the output. An icon may lead it. */
export const CodeBlockTitle = styledDiv(
	"code-block-title",
	"min-w-0 truncate font-sans text-sm font-medium text-foreground group-data-[size=sm]/code-block:text-xs group-data-[variant=destructive]/code-block:text-destructive [&_svg]:pointer-events-none [&_svg]:inline-block [&_svg]:align-middle [&_svg:not([class*='size-'])]:size-3.5 *:[svg]:me-1.5",
);

/**
 * The buttons. In a header they sit at its end; placed straight in the
 * `CodeBlock`, they float over the code's corner and show on hover or focus,
 * always on a touch screen.
 */
export const CodeBlockActions = styledDiv(
	"code-block-actions",
	"-my-1 ms-auto -me-1.5 flex shrink-0 items-center gap-1 [[data-slot=code-block]>&]:absolute [[data-slot=code-block]>&]:end-2 [[data-slot=code-block]>&]:top-2 [[data-slot=code-block]>&]:z-10 [[data-slot=code-block]>&]:m-0 [[data-slot=code-block]>&]:opacity-0 [[data-slot=code-block]>&]:transition-opacity [[data-slot=code-block]>&]:group-focus-within/code-block:opacity-100 [[data-slot=code-block]>&]:group-hover/code-block:opacity-100 group-data-[size=sm]/code-block:[[data-slot=code-block]>&]:end-1.5 group-data-[size=sm]/code-block:[[data-slot=code-block]>&]:top-1.5 [[data-slot=code-block]>&]:pointer-coarse:opacity-100 [[data-slot=code-block]>&]:*:[button]:bg-background [[data-slot=code-block]>&]:*:[button]:ring-1 [[data-slot=code-block]>&]:*:[button]:ring-foreground/10",
);

export const CodeBlockFooter = styledDiv(
	"code-block-footer",
	"flex min-w-0 shrink-0 items-center gap-2 px-3 pb-3 text-muted-foreground group-data-[size=sm]/code-block:px-2.5 group-data-[size=sm]/code-block:pb-2.5",
);

/** How long the button shows "copied" by default, as shadcn's. */
const COPIED_FOR_MS = 2000;

export interface CodeBlockCopyButtonProps {
	/** The text put on the clipboard: the code as written, not as highlighted. */
	value: Reactive<string>;
	/** Default `"ghost"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"icon-xs"`. */
	size?: ButtonVariants["size"];
	/** The button's name. Default `"Copy"`. */
	label?: string;
	/** Its name once copied, also announced. Default `"Copied"`. */
	copiedLabel?: string;
	/** Called once the text is on the clipboard. */
	onCopy?: () => void;
	/** Called when the clipboard is missing or refuses. */
	onError?: (error: Error) => void;
	/** How long the button shows "copied", in ms. Default `2000`. */
	timeout?: number;
	onClick?: (event: MouseEvent) => void;
	/** In place of the copy and check glyphs. */
	children?: Slot;
	/** `data-slot`, `code-block-copy-button` by default. A part built on it renames it. */
	dataSlot?: string;
	/** While true, the button is disabled: a code still streaming is not copied. */
	disabled?: Reactive<boolean>;
	class?: Reactive<string>;
}

/**
 * Copies `value` through `navigator.clipboard`. The button turns into a check
 * for two seconds, and a polite live region says so: a screen reader does not
 * announce a name that changes on the focused button.
 */
export const CodeBlockCopyButton = component<CodeBlockCopyButtonProps>(
	(props) => {
		const copied = signal(false);
		/** Bumped by each copy, so the wait starts again from the last one. */
		const copies = signal(0);
		const copiedLabel = props.copiedLabel ?? "Copied";

		function onClick(event: MouseEvent): void {
			props.onClick?.(event);
			const clipboard = globalThis.navigator?.clipboard;
			if (clipboard === undefined) {
				props.onError?.(new Error("Clipboard API not available"));
				return;
			}
			clipboard
				.writeText(read(props.value))
				.then(() => {
					copied(true);
					copies((count) => count + 1);
					props.onCopy?.();
				})
				// Refused (no permission, no secure context): nothing was copied, so
				// nothing is claimed.
				.catch((reason: unknown) => {
					props.onError?.(
						reason instanceof Error ? reason : new Error(String(reason)),
					);
				});
		}
		// In an effect of the component's: its run ends the previous wait, and
		// the unmount ends the last one.
		effect(() => {
			if (copies() === 0) return;
			timeout(() => copied(false), props.timeout ?? COPIED_FOR_MS);
		});

		const variant = props.variant ?? "ghost";
		const size = props.size ?? "icon-xs";
		return html`<button
			type="button"
			data-slot="${props.dataSlot ?? "code-block-copy-button"}"
			data-variant="${variant}"
			data-size="${size}"
			data-copied="${() => (copied() ? "" : undefined)}"
			aria-label="${() => (copied() ? copiedLabel : (props.label ?? "Copy"))}"
			?disabled="${accessor(props.disabled, false)}"
			class="${() => buttonVariants({ variant, size, class: read(props.class) })}"
			@click="${onClick}"
		>${props.children === undefined ? () => (copied() ? CheckIcon() : CopyIcon()) : slot(props.children)}</button><span
			aria-live="polite"
			class="sr-only"
		>${() => (copied() ? copiedLabel : "")}</span>`;
	},
);

export const codeBlockLineVariants = cva(
	"relative -mx-3 block min-h-lh px-3 group-data-[size=sm]/code-block:-mx-2.5 group-data-[size=sm]/code-block:px-2.5 before:min-w-6 before:text-end before:text-muted-foreground after:absolute after:start-1 after:top-0 after:text-muted-foreground after:select-none in-data-numbered:col-span-2 in-data-numbered:grid in-data-numbered:grid-cols-subgrid in-data-numbered:gap-x-3 in-data-numbered:[counter-increment:line] in-data-numbered:before:content-[counter(line)] in-data-numbered:before:select-none in-data-numbered:supports-[content:counter(line)_/_'']:before:content-[counter(line)_/_''] in-data-numbered:data-line:before:content-[attr(data-line)] in-data-numbered:data-line:supports-[content:attr(data-line)_/_'']:before:content-[attr(data-line)_/_'']",
	{
		variants: {
			variant: {
				default: "",
				added: "bg-muted after:content-['+']",
				removed: "bg-destructive/10 after:text-destructive after:content-['−']",
				highlighted: "bg-muted",
			},
		},
		defaultVariants: { variant: "default" },
	},
);

export type CodeBlockLineVariant = NonNullable<
	VariantProps<typeof codeBlockLineVariants>["variant"]
>;

export interface CodeBlockLineProps {
	children?: Slot;
	/** `"added"` and `"removed"` mark a diff, `"highlighted"` a line to read. */
	variant?: Reactive<CodeBlockLineVariant>;
	/** The number shown, when the lines do not start at 1. */
	number?: number;
	class?: Reactive<string>;
}

function isEmpty(content: Child): boolean {
	return (
		content === undefined ||
		content === null ||
		content === "" ||
		(Array.isArray(content) && content.length === 0)
	);
}

export const CodeBlockLine = component<CodeBlockLineProps>((props) => {
	const content = slot(props.children);
	return html`<span
		data-slot="code-block-line"
		data-variant="${() => readOr(props.variant, "default")}"
		data-line="${props.number}"
		class="${() =>
			codeBlockLineVariants({
				variant: read(props.variant),
				class: read(props.class),
			})}"
	><span data-slot="code-block-line-content" class="min-w-0">${() => {
		// An empty line holds a newline so copying a selection keeps blank lines.
		const value = content();
		return isEmpty(value) ? "\n" : value;
	}}</span></span>`;
});

export interface CodeBlockContentProps {
	/**
	 * The code. A string is shown as written, split into numbered lines when
	 * `lineNumbers` is on. Or `CodeBlockLine`s written by hand.
	 */
	children?: Slot;
	/**
	 * The code as lines already highlighted, one `Child` per line: what an app
	 * plugs its highlighter into. Wins over `children`.
	 */
	lines?: Reactive<readonly Child[]>;
	/** The variant of each line built from `lines`, by its index. */
	lineVariant?: (index: number) => CodeBlockLineVariant;
	/** Wraps long lines instead of scrolling. */
	wrap?: Reactive<boolean>;
	lineNumbers?: boolean;
	/** The number of the first line. Default `1`. */
	startLine?: number;
	class?: Reactive<string>;
}

export const CodeBlockContent = component<CodeBlockContentProps>((props) => {
	const start = props.startLine ?? 1;
	const numbered = props.lineNumbers === true;

	function line(content: Child, index: number): Child {
		return CodeBlockLine({
			number: numbered ? start + index : undefined,
			variant: props.lineVariant?.(index),
			children: content,
		});
	}

	const body = (): Child => {
		if (props.lines !== undefined) return read(props.lines).map(line);
		const content = slot(props.children)();
		if (numbered && typeof content === "string") {
			return content.replace(/\n$/, "").split("\n").map(line);
		}
		return content;
	};

	return html`<pre
		data-slot="code-block-content"
		data-wrap="${() => (readOr(props.wrap, false) ? "" : undefined)}"
		data-numbered="${numbered ? "" : undefined}"
		dir="ltr"
		tabindex="0"
		class="${() =>
			cn(
				"min-h-0 min-w-0 scroll-fade-x scrollbar-thin overflow-auto px-3 py-3 text-start font-mono leading-relaxed outline-none group-has-data-[slot=code-block-footer]/code-block:pb-2 group-has-data-[slot=code-block-header]/code-block:pt-2 group-data-[size=sm]/code-block:px-2.5 group-data-[size=sm]/code-block:py-2.5 group-data-[size=sm]/code-block:group-has-data-[slot=code-block-header]/code-block:pt-1.5 data-wrap:scroll-fade-y data-wrap:wrap-anywhere data-wrap:whitespace-pre-wrap",
				read(props.class),
			)}"
	><code
			data-slot="code-block-code"
			class="grid min-h-lh min-w-max content-start in-data-numbered:grid-cols-[auto_1fr] in-data-wrap:min-w-0"
		>${body}</code></pre>`;
});

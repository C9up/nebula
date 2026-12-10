/**
 * MessageActions — the row of buttons under an answer: copy it, regenerate
 * it, rate it, share it.
 *
 *   MessageActions({ children: html`
 *     ${MessageAction({ label: "Retry", tooltip: "Regenerate", onClick: regenerate, children: RefreshCcwIcon() })}
 *     ${MessageAction({ label: "Copy", copy: () => answer() })}
 *   ` })
 *
 * The part names and props follow Vercel's AI Elements (`message.tsx`,
 * https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc.,
 * Apache License 2.0), where `MessageActions` and `MessageAction` replaced the
 * `Actions` and `Action` of the old `actions.tsx`. This file is a rewrite with
 * nebula's Button and Tooltip, and changes three things:
 *
 * - **The row is a toolbar.** `role="toolbar"`, named, one tab stop: the
 *   arrows move between the buttons, as nebula's `Toolbar`. Under every answer
 *   of a long conversation, five buttons each would be five presses of Tab per
 *   turn for a keyboard user reading on.
 * - **A button always has a name.** `label`, or the tooltip's text when there
 *   is no label, is its `aria-label`. A tooltip describes a control; it never
 *   names one, since it shows only on hover and focus.
 * - **`copy`.** Given the text, the action puts it on the clipboard, turns
 *   into a check for two seconds and says "Copied" in a polite live region: a
 *   screen reader does not read a name that changes on the focused button.
 *
 * `MessageToolbar` is Vercel's row under a message that holds the actions on
 * one side and a `MessageBranchSelector` on the other.
 */

import { component, html, onMount, onUnmount, signal, uid } from "@c9up/aurora";
import { Button, type ButtonVariants } from "../atoms/Button.js";
import { type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { CheckIcon, CopyIcon } from "../lib/icons.js";
import { type Reactive, read } from "../lib/props.js";
import { styledDiv } from "../lib/styled.js";
import { FOCUSABLE_SELECTOR } from "../primitives/focusable.js";
import { type RovingFocus, rovingFocus } from "../primitives/rovingFocus.js";
import { Tooltip, TooltipContent, TooltipTrigger } from "./Tooltip.js";

/** How long a copy action shows its check, as CodeBlock's copy button. */
const COPIED_FOR_MS = 2000;

/**
 * The row under a message: the actions on one side, the branch selector on
 * the other.
 */
export const MessageToolbar = styledDiv(
	"message-toolbar",
	"mt-4 flex w-full items-center justify-between gap-4",
);

export interface MessageActionsProps {
	/** The `MessageAction`s. */
	children?: Slot;
	/** The toolbar's name. Default `"Message actions"`. */
	label?: Reactive<string>;
	/** Wrap from the last button back to the first. Default `true`. */
	loop?: boolean;
	class?: Reactive<string>;
}

/** The row: a toolbar, one tab stop, the arrows moving between the buttons. */
export const MessageActions = component<MessageActionsProps>((props) => {
	const rowId = uid("message-actions");
	let group: RovingFocus | undefined;

	onMount(() => {
		group = rovingFocus({
			container: () => document.getElementById(rowId),
			itemSelector: FOCUSABLE_SELECTOR,
			orientation: "horizontal",
			loop: props.loop !== false,
			// The group takes Enter and Space from the browser; hand them back to
			// the button, or the keyboard could reach an action and not press it.
			onSelect: (item) => item.click(),
		});
		// Until this runs, every button is its own tab stop: a page whose script
		// is late is still usable with Tab.
		group.sync();
	});
	onUnmount(() => group?.destroy());

	return html`<div
		data-slot="message-actions"
		id="${rowId}"
		role="toolbar"
		aria-orientation="horizontal"
		aria-label="${() => read(props.label) ?? "Message actions"}"
		class="${() => cn("flex items-center gap-1", read(props.class))}"
		@focusin="${() => group?.sync()}"
	>${slot(props.children)}</div>`;
});

export interface MessageActionProps {
	/** The glyph. A copy action shows a copy glyph, then a check, by default. */
	children?: Slot;
	/**
	 * The button's name (`aria-label`). Falls back to `tooltip`; one of the two
	 * is required for an icon-only button.
	 */
	label?: Reactive<string | undefined>;
	/** Shown on hover and focus, above the button. */
	tooltip?: string;
	/** Default `"ghost"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"icon-sm"`. */
	size?: ButtonVariants["size"];
	/** A toggle, such as a thumbs up: `aria-pressed`. */
	pressed?: Reactive<boolean | undefined>;
	disabled?: Reactive<boolean>;
	onClick?: (event: MouseEvent) => void;
	/** The text to put on the clipboard. Makes the action a copy action. */
	copy?: Reactive<string>;
	/** A copy action's name once copied, also announced. Default `"Copied"`. */
	copiedLabel?: string;
	/** Called once the text is on the clipboard. */
	onCopy?: () => void;
	/** Called when the clipboard is missing or refuses. */
	onError?: (error: Error) => void;
	/** How long a copy action shows its check, in ms. Default `2000`. */
	timeout?: number;
	class?: Reactive<string>;
}

/** One action: an icon button with a name, a tooltip when given one. */
export const MessageAction = component<MessageActionProps>((props) => {
	const copied = signal(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const copiedLabel = props.copiedLabel ?? "Copied";
	const copyValue = props.copy;
	const name = (): string | undefined => {
		if (copyValue !== undefined && copied()) return copiedLabel;
		return read(props.label) ?? props.tooltip;
	};

	function copy(value: Reactive<string>): void {
		const clipboard = globalThis.navigator?.clipboard;
		if (clipboard === undefined) {
			props.onError?.(new Error("Clipboard API not available"));
			return;
		}
		clipboard
			.writeText(read(value))
			.then(() => {
				copied(true);
				props.onCopy?.();
				if (timer !== undefined) clearTimeout(timer);
				timer = setTimeout(() => copied(false), props.timeout ?? COPIED_FOR_MS);
			})
			// Refused (no permission, no secure context): nothing was copied, so
			// nothing is claimed.
			.catch((reason: unknown) => {
				props.onError?.(
					reason instanceof Error ? reason : new Error(String(reason)),
				);
			});
	}
	onUnmount(() => {
		if (timer !== undefined) clearTimeout(timer);
	});

	const glyph: Slot | undefined =
		props.children ??
		(copyValue === undefined
			? undefined
			: () => (copied() ? CheckIcon() : CopyIcon()));

	const button = Button({
		dataSlot: "message-action",
		variant: props.variant ?? "ghost",
		size: props.size ?? "icon-sm",
		label: name,
		pressed: props.pressed,
		disabled: props.disabled,
		class: props.class,
		onClick: (event) => {
			props.onClick?.(event);
			if (copyValue !== undefined) copy(copyValue);
		},
		children: glyph,
	});
	const status =
		copyValue === undefined
			? null
			: html`<span
					data-slot="message-action-status"
					aria-live="polite"
					class="sr-only"
				>${() => (copied() ? copiedLabel : "")}</span>`;

	const tooltip = props.tooltip;
	if (tooltip === undefined) return html`${button}${status}`;
	return html`${Tooltip({
		children: () =>
			html`${TooltipTrigger({ children: button })}${TooltipContent({
				children: tooltip,
			})}`,
	})}${status}`;
});

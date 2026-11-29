/**
 * Suggestion — a prompt the person sends in one click.
 *
 *   Suggestions({ label: "Suggestions", children: html`${prompts.map((text) =>
 *     Suggestion({ suggestion: text, onClick: send }))}` })
 *
 * A row of outline buttons above the prompt input. The row scrolls sideways
 * when the buttons do not fit: `scroll-fade-x` fades the edge with more to
 * show, `shrink-0` keeps every label on one line, and the scrollbar is hidden
 * because the fade already says there is more.
 *
 * The part names and props follow Vercel's AI Elements (`suggestion.tsx`,
 * Copyright 2023 Vercel, Inc., Apache License 2.0). Changed here: the row is a
 * plain scrolling `<div>` with shadcn's classes instead of a ScrollArea, and
 * the parts are aurora components.
 */

import { component, html } from "@c9up/aurora";
import { Button, type ButtonVariants } from "../atoms/Button.js";
import { type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { type Reactive, read } from "../lib/props.js";

export interface SuggestionsProps {
	children?: Slot;
	/**
	 * The row's accessible name, e.g. `"Suggestions"`. The row is a `group`,
	 * so a screen reader announces the name before the first button.
	 */
	label?: string;
	class?: Reactive<string>;
}

/** The row. It scrolls sideways when the suggestions do not fit. */
export const Suggestions = component<SuggestionsProps>(
	(props) => html`<div
		data-slot="suggestions"
		role="group"
		aria-label="${props.label}"
		class="${() =>
			cn(
				"flex scroll-fade-x scrollbar-none gap-2 overflow-x-auto overscroll-x-contain",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`,
);

export interface SuggestionProps {
	/** The prompt. It is the button's label unless `children` is given. */
	suggestion: string;
	/** Called with the prompt when the button is pressed. */
	onClick?: (suggestion: string) => void;
	/** Replaces the label. The prompt sent stays `suggestion`. */
	children?: Slot;
	/** Default `"outline"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"sm"`. */
	size?: ButtonVariants["size"];
	disabled?: Reactive<boolean>;
	class?: Reactive<string>;
}

/** One prompt, as a button. */
export const Suggestion = component<SuggestionProps>((props) =>
	Button({
		variant: props.variant ?? "outline",
		size: props.size ?? "sm",
		disabled: props.disabled,
		class: () => cn("shrink-0", read(props.class)),
		onClick: () => props.onClick?.(props.suggestion),
		children: props.children ?? props.suggestion,
	}),
);

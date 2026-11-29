/**
 * Checkpoint — a point in the conversation the reader can return to: a
 * marker after a turn, with a Restore button.
 *
 *   Checkpoint({ children: html`
 *     Button renamed
 *     ${CheckpointTrigger({ label: "Restore to Button renamed", onClick: restore, children: "Restore" })}
 *   ` })
 *
 * The parts and their props follow Vercel's AI Elements `checkpoint.tsx`
 * (https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc.,
 * Apache License 2.0). This file is a rewrite: it renders them with nebula's
 * Marker and Button, as shadcn's AI Elements page does.
 *
 * Restoring is yours to do: keep the messages up to that turn and drop the
 * rest. The trigger only calls `onClick`.
 */

import { component, html } from "@c9up/aurora";
import { Button, type ButtonVariants } from "../atoms/Button.js";
import { Marker, MarkerContent, MarkerIcon } from "../atoms/Marker.js";
import type { Child, Slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { BookmarkIcon } from "../lib/icons.js";
import { type Reactive, read } from "../lib/props.js";
import { Tooltip, TooltipContent, TooltipTrigger } from "./Tooltip.js";

export interface CheckpointProps {
	/** The label, a `CheckpointIcon` before it and a `CheckpointTrigger` after. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The line across the conversation, its content centred between two rules. */
export const Checkpoint = component<CheckpointProps>((props) =>
	Marker({
		dataSlot: "checkpoint",
		variant: "separator",
		class: props.class,
		children: MarkerContent({
			dataSlot: "checkpoint-content",
			class: "inline-flex items-center gap-2",
			children: props.children,
		}),
	}),
);

export interface CheckpointIconProps {
	/** In place of the bookmark. */
	children?: Child;
	class?: Reactive<string>;
}

/** The glyph before the label. Decorative: the label says what it is. */
export const CheckpointIcon = component<CheckpointIconProps>((props) =>
	MarkerIcon({
		dataSlot: "checkpoint-icon",
		class: () => cn("flex items-center justify-center", read(props.class)),
		children: props.children ?? BookmarkIcon(),
	}),
);

export interface CheckpointTriggerProps {
	children?: Slot;
	/** Default `"outline"`, as shadcn's. */
	variant?: Reactive<ButtonVariants["variant"]>;
	/** Default `"xs"`, as shadcn's. */
	size?: Reactive<ButtonVariants["size"]>;
	/** A tooltip under the button, aligned to its start. */
	tooltip?: Child;
	/** `aria-label`: name the checkpoint, "Restore to Button renamed". */
	label?: Reactive<string | undefined>;
	disabled?: Reactive<boolean>;
	onClick?: (event: MouseEvent) => void;
	class?: Reactive<string>;
}

/** The button that restores the conversation to this point. */
export const CheckpointTrigger = component<CheckpointTriggerProps>((props) => {
	const button = () =>
		Button({
			variant: props.variant ?? "outline",
			size: props.size ?? "xs",
			label: props.label,
			disabled: props.disabled,
			onClick: props.onClick,
			class: props.class,
			children: props.children,
		});
	const tooltip = props.tooltip;
	if (tooltip === undefined) return button();
	return Tooltip({
		children: () =>
			html`${TooltipTrigger({ children: button() })}${TooltipContent({
				side: "bottom",
				align: "start",
				children: tooltip,
			})}`,
	});
});

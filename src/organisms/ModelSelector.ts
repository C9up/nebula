/**
 * ModelSelector — a menu that picks the model the agent runs.
 *
 *   ModelSelector({ children: () => html`
 *     ${ModelSelectorTrigger({ label: "Model:", children: () => current().name })}
 *     ${ModelSelectorContent({ children: () => ModelSelectorList({
 *       value: model,
 *       onValueChange: model,
 *       children: () => html`
 *         ${ModelSelectorGroup({ heading: "OpenAI", children: html`
 *           ${ModelSelectorItem({ value: "gpt-5", children: "GPT-5" })}
 *         ` })}
 *       `,
 *     }) })}
 *   ` })
 *
 * A Dropdown Menu with radio rows: the trigger shows the current model, the
 * rows are grouped by provider, and picking one closes the menu. The same
 * parts pick anything else of that shape — the reasoning effort, say.
 *
 * The part names and props follow Vercel's AI Elements (`model-selector.tsx`,
 * Copyright 2023 Vercel, Inc., Apache License 2.0). Changed here, as shadcn's
 * page does: the parts render a Dropdown Menu instead of a Command dialog, so
 * there is no search field (`ModelSelectorInput`, `ModelSelectorEmpty` and
 * `ModelSelectorDialog` are not part of it; use `CommandDialog` for a long,
 * searchable list).
 */

import { component, html } from "@c9up/aurora";
import { type ButtonVariants, buttonVariants } from "../atoms/Button.js";
import { type Parts, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { ChevronDownIcon } from "../lib/icons.js";
import { type Reactive, read } from "../lib/props.js";
import { inputGroupButtonVariants } from "../molecules/InputGroup.js";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuShortcut,
	DropdownMenuTrigger,
} from "./DropdownMenu.js";

export interface ModelSelectorProps {
	open?: Reactive<boolean>;
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	/** The trigger and the content, in a `() =>`. */
	children?: Parts;
}

/** The menu's state. Renders no element of its own. */
export const ModelSelector = component<ModelSelectorProps>((props) =>
	DropdownMenu(props),
);

type GroupButtonSize = "xs" | "sm" | "icon-xs" | "icon-sm";

function isGroupButtonSize(size: string): size is GroupButtonSize {
	return (
		size === "xs" || size === "sm" || size === "icon-xs" || size === "icon-sm"
	);
}

export interface ModelSelectorTriggerProps {
	/** What the button shows: the current model's name. */
	children?: Slot;
	/**
	 * Read before the visible text, and hidden: `"Model:"` makes the button's
	 * name "Model: GPT-5" while it shows "GPT-5".
	 */
	label?: Reactive<string | undefined>;
	/** Default `"outline"`. */
	variant?: ButtonVariants["variant"];
	/**
	 * Default `"sm"`. `xs`, `sm`, `icon-xs` and `icon-sm` are Input Group
	 * sizes, for a trigger inside a prompt input; any other Button size is
	 * the Button's own.
	 */
	size?: ButtonVariants["size"];
	/** Hides the chevron after the text. */
	hideChevron?: boolean;
	class?: Reactive<string>;
}

/**
 * The button that opens the menu, styled as an Input Group button so it sits
 * in the prompt input's bottom row.
 */
export const ModelSelectorTrigger = component<ModelSelectorTriggerProps>(
	(props) => {
		const variant = props.variant ?? "outline";
		const size = props.size ?? "sm";
		const groupSize = isGroupButtonSize(size) ? size : undefined;
		return DropdownMenuTrigger({
			class: () =>
				groupSize === undefined
					? cn(buttonVariants({ variant, size }), read(props.class))
					: cn(
							buttonVariants({ variant }),
							inputGroupButtonVariants({ size: groupSize }),
							read(props.class),
						),
			children: html`${() => {
				const label = read(props.label);
				return label === undefined
					? null
					: html`<span class="sr-only">${label} </span>`;
			}}${slot(props.children)}${props.hideChevron === true ? null : ChevronDownIcon()}`,
		});
	},
);

export interface ModelSelectorContentProps {
	children?: Parts;
	/** Default `"start"`, as shadcn's demo. */
	align?: "start" | "center" | "end";
	side?: "top" | "right" | "bottom" | "left";
	sideOffset?: number;
	/** Default `"w-48"`. */
	class?: Reactive<string>;
}

/** The menu panel. */
export const ModelSelectorContent = component<ModelSelectorContentProps>(
	(props) =>
		DropdownMenuContent({
			align: props.align ?? "start",
			side: props.side,
			sideOffset: props.sideOffset,
			class: () => cn("w-48", read(props.class)),
			children: props.children,
		}),
);

export interface ModelSelectorListProps {
	/** The selected model's id. */
	value?: Reactive<string | undefined>;
	onValueChange?: (value: string) => void;
	/** The groups and items, in a `() =>`. */
	children?: Parts;
	class?: Reactive<string>;
}

/** The radio group holding every model; one is checked. */
export const ModelSelectorList = component<ModelSelectorListProps>((props) =>
	DropdownMenuRadioGroup(props),
);

export interface ModelSelectorGroupProps {
	/** The provider's name, as the group's label. */
	heading?: Slot;
	children?: Slot;
	class?: Reactive<string>;
}

/** The models of one provider, under its name. */
export const ModelSelectorGroup = component<ModelSelectorGroupProps>((props) =>
	DropdownMenuGroup({
		class: props.class,
		children: html`${
			props.heading === undefined
				? null
				: DropdownMenuLabel({ children: props.heading })
		}${slot(props.children)}`,
	}),
);

export interface ModelSelectorItemProps {
	/** The model's id, set on the list when it is picked. */
	value: string;
	children?: Slot;
	disabled?: boolean;
	class?: Reactive<string>;
}

/** One model. Picking it checks it and closes the menu. */
export const ModelSelectorItem = component<ModelSelectorItemProps>((props) =>
	DropdownMenuRadioItem(props),
);

/** A line between two providers. */
export const ModelSelectorSeparator = DropdownMenuSeparator;

/** A keyboard hint at the end of an item. */
export const ModelSelectorShortcut = DropdownMenuShortcut;

export interface ModelSelectorLogoProps {
	/** The provider's id, e.g. `"openai"`. Names the image. */
	provider: string;
	/** The logo's URL. */
	src: string;
	class?: Reactive<string>;
}

/**
 * A provider's logo, 12 px.
 *
 * NAMED DEVIATION — Vercel's logo loads `https://models.dev/logos/<id>.svg`
 * on its own. Here `src` is required: a component library should not make the
 * page call a third-party host the app never chose, nor break under a CSP
 * that does not allow it. Serve the logos yourself, or point `src` there.
 */
export const ModelSelectorLogo = component<ModelSelectorLogoProps>(
	(props) => html`<img
		data-slot="model-selector-logo"
		src="${props.src}"
		alt="${`${props.provider} logo`}"
		width="12"
		height="12"
		class="${() => cn("size-3 dark:invert", read(props.class))}"
	/>`,
);

export interface ModelSelectorLogoGroupProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** Several logos, overlapping. */
export const ModelSelectorLogoGroup = component<ModelSelectorLogoGroupProps>(
	(props) => html`<div
		data-slot="model-selector-logo-group"
		class="${() =>
			cn(
				"flex shrink-0 items-center -space-x-1 [&>img]:rounded-full [&>img]:bg-background [&>img]:p-px [&>img]:ring-1 dark:[&>img]:bg-foreground",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`,
);

export interface ModelSelectorNameProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** The model's name in an item, cut with an ellipsis when too long. */
export const ModelSelectorName = component<ModelSelectorNameProps>(
	(props) => html`<span
		data-slot="model-selector-name"
		class="${() => cn("flex-1 truncate text-left", read(props.class))}"
	>${slot(props.children)}</span>`,
);

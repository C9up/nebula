/**
 * InputGroup — an input with something attached to it.
 *
 * A currency prefix, a `.com` suffix, a search icon, a clear button. The group
 * carries the border and the focus ring; the input inside is stripped bare.
 *
 * `has-[[data-slot=input-group-control]:focus-visible]:` is what moves the ring
 * onto the wrapper, so focusing the input lights up the whole control including
 * the addons. Styling the input's own `:focus-visible` would draw a ring around
 * the middle third of a control that visually reads as one box.
 */

import { component, html } from "@c9up/aurora";
import { Button, type ButtonVariants } from "../atoms/Button.js";
import { Input, type InputProps } from "../atoms/Input.js";
import { Textarea, type TextareaProps } from "../atoms/Textarea.js";
import { type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { cva, type VariantProps } from "../lib/cva.js";
import { type Reactive, read } from "../lib/props.js";
import { platform } from "../primitives/platform.js";

export const inputGroupControlClasses =
	"flex-1 rounded-none border-0 bg-transparent shadow-none ring-0 focus-visible:ring-0 disabled:bg-transparent aria-invalid:ring-0 dark:bg-transparent dark:disabled:bg-transparent";

export interface InputGroupProps {
	id?: string;
	children?: Slot;
	invalid?: Reactive<boolean>;
	disabled?: Reactive<boolean>;
	class?: Reactive<string>;
}

/**
 * InputGroup — a control with things attached to it.
 *
 * The border, the ring and the invalid state live on the GROUP, not on the
 * control: an input with its own border inside a bordered group draws two
 * rectangles, and a focus ring around the input alone leaves the addons
 * outside it. So the control gives all of that up — that is the whole of
 * `inputGroupControlClasses` — and the group's
 * `has-[[data-slot=input-group-control]:focus-visible]:` classes draw the ring
 * on the group instead.
 *
 * NAMED DEVIATION — nova greys the group `has-disabled:`, so any disabled
 * element inside it greys the whole field: a send button disabled while the
 * field is empty made the field look disabled too. Here the look keys on a
 * disabled control (`has-[[data-slot=input-group-control]:disabled]:`), and
 * the `disabled` prop still greys the group through `data-disabled`.
 */
export const InputGroup = component<InputGroupProps>(
	(props) => html`<div
		data-slot="input-group"
		id="${props.id}"
		role="group"
		data-disabled="${() => (read(props.disabled) === true ? "true" : undefined)}"
		aria-invalid="${() => (read(props.invalid) === true ? "true" : undefined)}"
		class="${() =>
			cn(
				"group/input-group relative flex h-8 w-full min-w-0 items-center rounded-lg border border-input transition-colors outline-none in-data-[slot=combobox-content]:focus-within:border-inherit in-data-[slot=combobox-content]:focus-within:ring-0 has-[[data-slot=input-group-control]:disabled]:bg-input/50 has-[[data-slot=input-group-control]:disabled]:opacity-50 has-[[data-slot=input-group-control]:focus-visible]:border-ring has-[[data-slot=input-group-control]:focus-visible]:ring-3 has-[[data-slot=input-group-control]:focus-visible]:ring-ring/50 has-[[data-slot][aria-invalid=true]]:border-destructive has-[[data-slot][aria-invalid=true]]:ring-3 has-[[data-slot][aria-invalid=true]]:ring-destructive/20 has-[>[data-align=block-end]]:h-auto has-[>[data-align=block-end]]:flex-col has-[>[data-align=block-start]]:h-auto has-[>[data-align=block-start]]:flex-col has-[>textarea]:h-auto dark:bg-input/30 dark:has-[[data-slot=input-group-control]:disabled]:bg-input/80 dark:has-[[data-slot][aria-invalid=true]]:ring-destructive/40 has-[>[data-align=block-end]]:[&>input]:pt-3 has-[>[data-align=block-start]]:[&>input]:pb-3 has-[>[data-align=inline-end]]:[&>input]:pr-1.5 has-[>[data-align=inline-start]]:[&>input]:pl-1.5",
				// The `invalid` and `disabled` props mark the group itself, which
				// the `has-[…]` rules above cannot see: they only look inside.
				"aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 data-disabled:pointer-events-none data-disabled:bg-input/50 data-disabled:opacity-50 dark:data-disabled:bg-input/80",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`,
);

export const InputGroupInput = component<InputProps>((props) =>
	Input({
		...props,
		dataSlot: "input-group-control",
		class: () => cn(inputGroupControlClasses, read(props.class)),
	}),
);

export const InputGroupTextarea = component<TextareaProps>((props) =>
	Textarea({
		...props,
		dataSlot: "input-group-control",
		class: () =>
			cn(inputGroupControlClasses, "resize-none py-2", read(props.class)),
	}),
);

export const inputGroupAddonVariants = cva(
	"flex h-auto cursor-text items-center justify-center gap-2 py-1.5 text-sm font-medium text-muted-foreground select-none group-data-[disabled=true]/input-group:opacity-50 [&>kbd]:rounded-[calc(var(--radius)-5px)] [&>svg:not([class*='size-'])]:size-4",
	{
		variants: {
			align: {
				"inline-start":
					"order-first pl-2 has-[>button]:ml-[-0.3rem] has-[>kbd]:ml-[-0.15rem]",
				"inline-end":
					"order-last pr-2 has-[>button]:mr-[-0.3rem] has-[>kbd]:mr-[-0.15rem]",
				"block-start":
					"order-first w-full justify-start px-2.5 pt-2 group-has-[>input]/input-group:pt-2 [.border-b]:pb-2",
				"block-end":
					"order-last w-full justify-start px-2.5 pb-2 group-has-[>input]/input-group:pb-2 [.border-t]:pt-2",
			},
		},
		defaultVariants: { align: "inline-start" },
	},
);

export type InputGroupAddonVariants = VariantProps<
	typeof inputGroupAddonVariants
>;

export interface InputGroupAddonProps {
	children?: Slot;
	/** Which end it sits at. `block-*` stacks it above or below the control. */
	align?: "inline-start" | "inline-end" | "block-start" | "block-end";
	class?: Reactive<string>;
}

/**
 * A click on the addon's own surface focuses the control, so a prefix or an
 * icon behaves as part of the field. A click on a button inside it is left
 * to that button.
 *
 * NAMED DEVIATION — nova looks for an `input` only, so an addon above an
 * `InputGroupTextarea` focused nothing. The group's control is looked up by
 * its slot instead, which covers the input and the textarea alike.
 */
function focusGroupInput(event: MouseEvent): void {
	// A press there has no element to look around from.
	if (platform().layers !== null) return;
	const target = event.target;
	if (target instanceof Element && target.closest("button") !== null) return;
	const addon = event.currentTarget;
	if (!(addon instanceof HTMLElement)) return;
	const control = addon.parentElement?.querySelector<HTMLElement>(
		"[data-slot=input-group-control]",
	);
	control?.focus();
}

/** An icon, a unit, a button — anything beside the control. */
export const InputGroupAddon = component<InputGroupAddonProps>((props) => {
	const align = props.align ?? "inline-start";
	return html`<div
		role="group"
		data-slot="input-group-addon"
		data-align="${align}"
		class="${() => inputGroupAddonVariants({ align, class: read(props.class) })}"
		@click="${focusGroupInput}"
	>${slot(props.children)}</div>`;
});

export const inputGroupButtonVariants = cva(
	"flex items-center gap-2 text-sm shadow-none",
	{
		variants: {
			size: {
				xs: "h-6 gap-1 rounded-[calc(var(--radius)-3px)] px-1.5 [&>svg:not([class*='size-'])]:size-3.5",
				sm: "",
				"icon-xs":
					"size-6 rounded-[calc(var(--radius)-3px)] p-0 has-[>svg]:p-0",
				"icon-sm": "size-8 p-0 has-[>svg]:p-0",
			},
		},
		defaultVariants: { size: "xs" },
	},
);

type GroupButtonSize = "xs" | "sm" | "icon-xs" | "icon-sm";

function isGroupButtonSize(size: string): size is GroupButtonSize {
	return (
		size === "xs" || size === "sm" || size === "icon-xs" || size === "icon-sm"
	);
}

export interface InputGroupButtonProps {
	children?: Slot;
	/** Default `"button"`. May change: a send button turns into a stop button. */
	type?: Reactive<"button" | "submit" | "reset">;
	variant?: ButtonVariants["variant"];
	/**
	 * `xs`, `sm`, `icon-xs` and `icon-sm` are sized for the group. Any other
	 * Button size is passed to the Button as it is.
	 */
	size?: ButtonVariants["size"];
	disabled?: Reactive<boolean>;
	/** Sets `aria-label`. Required in practice for the `icon-*` sizes. */
	label?: Reactive<string | undefined>;
	/** Makes it a toggle button, as Button's `pressed`. */
	pressed?: Reactive<boolean | undefined>;
	onClick?: (event: MouseEvent) => void;
	class?: Reactive<string>;
}

/**
 * A button inside the group.
 *
 * `ghost` and the smallest size by default: a filled button the height of the
 * field turns the group into two controls side by side, which is exactly what
 * the group exists to avoid looking like.
 */
export const InputGroupButton = component<InputGroupButtonProps>((props) => {
	const size = props.size ?? "xs";
	const groupSize = isGroupButtonSize(size) ? size : undefined;
	return Button({
		type: props.type ?? "button",
		variant: props.variant ?? "ghost",
		size: groupSize === undefined ? size : undefined,
		// As nova: the Button keeps its default size classes under the group's,
		// and `data-size` names the group size.
		dataSize: groupSize,
		disabled: props.disabled,
		label: props.label,
		pressed: props.pressed,
		onClick: props.onClick,
		class: () =>
			groupSize === undefined
				? cn("shadow-none", read(props.class))
				: inputGroupButtonVariants({
						size: groupSize,
						class: read(props.class),
					}),
		children: props.children,
	});
});

export interface InputGroupTextProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** Static text in the group — a currency symbol, a domain suffix. */
export const InputGroupText = component<InputGroupTextProps>(
	(props) => html`<span
		data-slot="input-group-text"
		class="${() =>
			cn(
				"flex items-center gap-2 text-sm text-muted-foreground [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
				read(props.class),
			)}"
	>${slot(props.children)}</span>`,
);

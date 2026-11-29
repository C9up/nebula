/**
 * ButtonGroup — buttons welded into one control.
 *
 * `role="group"` with a label, so a screen reader announces the set before its
 * members rather than three unrelated buttons in a row.
 *
 * The rounding and border collapsing are done with `:first-child` /
 * `:last-child` selectors on the group rather than props on each button. That
 * is what lets the members stay ordinary `Button` calls — adding one does not
 * mean re-deciding which button is now on the end.
 */

import { component, html } from "@c9up/aurora";
import { type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { cva, type VariantProps } from "../lib/cva.js";
import { type Reactive, read } from "../lib/props.js";
import { styledDiv } from "../lib/styled.js";

/**
 * The joins use physical sides (`rounded-l-none`, `border-l-0`), as shadcn's
 * do, so in a right-to-left page the outer corners and borders land on the
 * wrong ends. RTL mirroring is not handled here, as upstream.
 */
export const buttonGroupVariants = cva(
	"group/button-group flex w-fit items-stretch *:focus-visible:relative *:focus-visible:z-10 has-[>[data-slot=button-group]]:gap-2 has-[select[aria-hidden=true]:last-child]:[&>[data-slot=select-trigger]:last-of-type]:rounded-r-lg [&>[data-slot=select-trigger]:not([class*='w-'])]:w-fit [&>input]:flex-1",
	{
		variants: {
			orientation: {
				horizontal:
					"[&>*:not(:first-child)]:rounded-l-none [&>*:not(:first-child)]:border-l-0 [&>*:not(:last-child)]:rounded-r-none [&>[data-slot]:not(:has(~[data-slot]))]:rounded-r-lg!",
				vertical:
					"flex-col [&>*:not(:first-child)]:rounded-t-none [&>*:not(:first-child)]:border-t-0 [&>*:not(:last-child)]:rounded-b-none [&>[data-slot]:not(:has(~[data-slot]))]:rounded-b-lg!",
			},
		},
		defaultVariants: { orientation: "horizontal" },
	},
);

export type ButtonGroupVariants = VariantProps<typeof buttonGroupVariants>;

export interface ButtonGroupProps {
	children?: Slot;
	orientation?: "horizontal" | "vertical";
	/** Announced before the group's contents. */
	label?: string;
	class?: Reactive<string>;
}

export const ButtonGroup = component<ButtonGroupProps>((props) => {
	const orientation = props.orientation ?? "horizontal";

	return html`<div
		data-slot="button-group"
		role="group"
		aria-label="${props.label}"
		data-orientation="${orientation}"
		class="${() => buttonGroupVariants({ orientation, class: read(props.class) })}"
	>${slot(props.children)}</div>`;
});

export interface ButtonGroupSeparatorProps {
	/** Default `"vertical"`, the line between two buttons in a row. */
	orientation?: "horizontal" | "vertical";
	/** Rendered inside the line; normally left empty. */
	children?: Slot;
	class?: Reactive<string>;
	id?: string;
}

/** A decorative line between members, drawn like a `Separator`. */
export const ButtonGroupSeparator = component<ButtonGroupSeparatorProps>(
	(props) => {
		const orientation = props.orientation ?? "vertical";
		return html`<div
			data-slot="button-group-separator"
			id="${props.id}"
			data-orientation="${orientation}"
			role="none"
			class="${() =>
				cn(
					"shrink-0 bg-border data-horizontal:h-px data-horizontal:w-full data-vertical:w-px data-vertical:self-stretch",
					"relative self-stretch bg-input data-horizontal:mx-px data-horizontal:w-auto data-vertical:my-px data-vertical:h-auto",
					read(props.class),
				)}"
		>${slot(props.children)}</div>`;
	},
);

export const ButtonGroupText = styledDiv(
	"button-group-text",
	"flex items-center gap-2 rounded-lg border bg-muted px-2.5 text-sm font-medium [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
);

/**
 * Empty — the placeholder for a list, table or panel with nothing in it.
 *
 * Worth having as a component rather than ad-hoc markup, because an empty
 * state is where an app most often falls back to a bare "No results" and
 * leaves the user without a next step. The parts push towards the useful
 * shape: an icon, a title, a sentence of explanation, and something to do
 * about it.
 */

import { component, html } from "@c9up/aurora";
import { slot } from "../lib/children.js";
import { cva, type VariantProps } from "../lib/cva.js";
import { read } from "../lib/props.js";
import { type StyledProps, styledDiv } from "../lib/styled.js";

export type { StyledProps as EmptyProps } from "../lib/styled.js";

export const Empty = styledDiv(
	"empty",
	"flex w-full min-w-0 flex-1 flex-col items-center justify-center gap-4 rounded-xl border-dashed p-6 text-center text-balance",
);

export const EmptyHeader = styledDiv(
	"empty-header",
	"flex max-w-sm flex-col items-center gap-2",
);

export const emptyMediaVariants = cva(
	"mb-2 flex shrink-0 items-center justify-center [&_svg]:pointer-events-none [&_svg]:shrink-0",
	{
		variants: {
			variant: {
				default: "bg-transparent",
				icon: "flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground [&_svg:not([class*='size-'])]:size-4",
			},
		},
		defaultVariants: { variant: "default" },
	},
);

export type EmptyMediaVariants = VariantProps<typeof emptyMediaVariants>;

export interface EmptyMediaProps extends StyledProps {
	/** `"icon"` sets the icon on a small tile. Default `"default"`. */
	variant?: EmptyMediaVariants["variant"];
}

export const EmptyMedia = component<EmptyMediaProps>((props) => {
	const variant = props.variant ?? "default";
	return html`<div
		data-slot="empty-media"
		data-variant="${variant}"
		id="${props.id}"
		class="${() => emptyMediaVariants({ variant, class: read(props.class) })}"
	>${slot(props.children)}</div>`;
});

export const EmptyTitle = styledDiv(
	"empty-title",
	"font-heading text-sm font-medium tracking-tight",
);

export const EmptyDescription = styledDiv(
	"empty-description",
	"text-sm/relaxed text-muted-foreground [&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary",
);

export const EmptyContent = styledDiv(
	"empty-content",
	"flex w-full max-w-sm min-w-0 flex-col items-center gap-2.5 text-sm text-balance",
);

/**
 * Badge — a small status or count marker.
 *
 * Exported variants as well as the component, for the same reason as Button:
 * a badge is often a link to the thing it counts, and an anchor needs the
 * classes without the element.
 */

import { component, html } from "@c9up/aurora";
import { type Slot, slot } from "../lib/children.js";
import { cva, type VariantProps } from "../lib/cva.js";
import { type Reactive, read } from "../lib/props.js";

export const badgeVariants = cva(
	"group/badge inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-4xl border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-all focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3!",
	{
		variants: {
			variant: {
				default: "bg-primary text-primary-foreground [a]:hover:bg-primary/80",
				secondary:
					"bg-secondary text-secondary-foreground [a]:hover:bg-secondary/80",
				destructive:
					"bg-destructive/10 text-destructive focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:focus-visible:ring-destructive/40 [a]:hover:bg-destructive/20",
				outline:
					"border-border text-foreground [a]:hover:bg-muted [a]:hover:text-muted-foreground",
				ghost:
					"hover:bg-muted hover:text-muted-foreground dark:hover:bg-muted/50",
				link: "text-primary underline-offset-4 hover:underline",
			},
		},
		defaultVariants: { variant: "default" },
	},
);

export type BadgeVariants = VariantProps<typeof badgeVariants>;

export interface BadgeProps {
	children?: Slot;
	variant?: Reactive<BadgeVariants["variant"]>;
	class?: Reactive<string>;
}

export const Badge = component<BadgeProps>((props) => {
	return html`<span
		data-slot="badge"
		data-variant="${() => read(props.variant) ?? "default"}"
		class="${() => badgeVariants({ variant: read(props.variant), class: read(props.class) })}"
	>${slot(props.children)}</span>`;
});

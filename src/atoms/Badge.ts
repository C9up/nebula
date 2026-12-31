/**
 * Badge — a small status or count marker.
 *
 * Four tones say a state: success, warning, info, neutral, beside
 * `destructive` for a failure. With `dot`, a mark before the text takes a
 * shape of its own for each, so a tone does not rest on colour.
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
				success:
					"bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
				warning:
					"bg-amber-500/10 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
				info: "bg-sky-500/10 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
				neutral:
					"bg-neutral-500/10 text-neutral-700 dark:bg-neutral-500/20 dark:text-neutral-300",
			},
		},
		defaultVariants: { variant: "default" },
	},
);

/**
 * The mark of `dot`, shaped by the badge's variant: a disc, a diamond for a
 * warning, a ring for information, a dash for neutral, a square for a failure.
 */
const DOT =
	"size-1.5 shrink-0 rounded-full bg-current group-data-[variant=destructive]/badge:rounded-none group-data-[variant=warning]/badge:rotate-45 group-data-[variant=warning]/badge:rounded-none group-data-[variant=info]/badge:size-2 group-data-[variant=info]/badge:border-[1.5px] group-data-[variant=info]/badge:border-current group-data-[variant=info]/badge:bg-transparent group-data-[variant=neutral]/badge:h-0.5 group-data-[variant=neutral]/badge:w-2 group-data-[variant=neutral]/badge:rounded-none";

export type BadgeVariants = VariantProps<typeof badgeVariants>;

export interface BadgeProps {
	children?: Slot;
	variant?: Reactive<BadgeVariants["variant"]>;
	/** A mark before the text. Write the state in the text as well. */
	dot?: Reactive<boolean>;
	class?: Reactive<string>;
}

export const Badge = component<BadgeProps>((props) => {
	return html`<span
		data-slot="badge"
		data-variant="${() => read(props.variant) ?? "default"}"
		class="${() => badgeVariants({ variant: read(props.variant), class: read(props.class) })}"
	>${() =>
		read(props.dot)
			? html`<span data-slot="badge-dot" aria-hidden="true" class="${DOT}"></span>`
			: null}${slot(props.children)}</span>`;
});

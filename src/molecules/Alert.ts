/**
 * Alert — an inline message about the surrounding content.
 *
 * NAMED DEVIATION — shadcn gives every alert `role="alert"`; nebula gives it
 * only to the destructive variant, and `role="note"` to the others. The role
 * is a live region: it interrupts a screen reader the moment the element
 * appears. That is right
 * for an error and wrong for the informational variant, which would talk over
 * whatever the user was reading to announce something they did not ask about.
 *
 * The grid layout is what lets an optional leading icon align with the title
 * while the description wraps under both, without either part knowing whether
 * the other is present.
 */

import { component, html } from "@c9up/aurora";
import { type Slot, slot } from "../lib/children.js";
import { cva, type VariantProps } from "../lib/cva.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { styledDiv } from "../lib/styled.js";

export const alertVariants = cva(
	"group/alert relative grid w-full gap-0.5 rounded-lg border px-2.5 py-2 text-left text-sm has-data-[slot=alert-action]:relative has-data-[slot=alert-action]:pr-18 has-[>svg]:grid-cols-[auto_1fr] has-[>svg]:gap-x-2 *:[svg]:row-span-2 *:[svg]:translate-y-0.5 *:[svg]:text-current *:[svg:not([class*='size-'])]:size-4",
	{
		variants: {
			variant: {
				default: "bg-card text-card-foreground",
				destructive:
					"bg-card text-destructive *:data-[slot=alert-description]:text-destructive/90 *:[svg]:text-current",
			},
		},
		defaultVariants: { variant: "default" },
	},
);

export type AlertVariants = VariantProps<typeof alertVariants>;

export interface AlertProps {
	children?: Slot;
	variant?: Reactive<AlertVariants["variant"]>;
	class?: Reactive<string>;
}

export const Alert = component<AlertProps>((props) => {
	return html`<div
		data-slot="alert"
		role="${() => (readOr(props.variant, "default") === "destructive" ? "alert" : "note")}"
		class="${() => alertVariants({ variant: read(props.variant), class: read(props.class) })}"
	>${slot(props.children)}</div>`;
});

export const AlertTitle = styledDiv(
	"alert-title",
	"font-medium group-has-[>svg]/alert:col-start-2 [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground",
);

export const AlertDescription = styledDiv(
	"alert-description",
	"text-sm text-balance text-muted-foreground md:text-pretty [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground [&_p:not(:last-child)]:mb-4",
);

/** A control pinned to the top-right corner, such as a dismiss button. */
export const AlertAction = styledDiv("alert-action", "absolute top-2 right-2");

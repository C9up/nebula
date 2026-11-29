/**
 * Card — a surface holding one unit of content.
 *
 * Seven parts, all presentational. The only one worth explaining is
 * `CardAction`: it is grid-positioned into the header's second column so a
 * button or menu trigger sits opposite the title without the header needing a
 * flex wrapper and a spacer. The header switches to two columns only when an
 * action is present, via `has-data-[slot=card-action]`.
 *
 * Every part pads itself with `--card-spacing`, which the root sets from its
 * `size`. That is how `size: "sm"` tightens the whole card without each part
 * taking a size of its own.
 */

import { component, html } from "@c9up/aurora";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { read } from "../lib/props.js";
import { type StyledProps, styledDiv } from "../lib/styled.js";

export interface CardProps extends StyledProps {
	/** `"sm"` tightens the spacing and the title. Default `"default"`. */
	size?: "default" | "sm";
}

export const Card = component<CardProps>(
	(props) => html`<div
		data-slot="card"
		data-size="${props.size ?? "default"}"
		id="${props.id}"
		class="${() =>
			cn(
				"group/card flex flex-col gap-(--card-spacing) overflow-hidden rounded-xl bg-card py-(--card-spacing) text-sm text-card-foreground ring-1 ring-foreground/10 [--card-spacing:--spacing(4)] has-data-[slot=card-footer]:pb-0 has-[>img:first-child]:pt-0 data-[size=sm]:[--card-spacing:--spacing(3)] data-[size=sm]:has-data-[slot=card-footer]:pb-0 *:[img:first-child]:rounded-t-xl *:[img:last-child]:rounded-b-xl",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`,
);

export const CardHeader = styledDiv(
	"card-header",
	"group/card-header @container/card-header grid auto-rows-min items-start gap-1 rounded-t-xl px-(--card-spacing) has-data-[slot=card-action]:grid-cols-[1fr_auto] has-data-[slot=card-description]:grid-rows-[auto_auto] [.border-b]:pb-(--card-spacing)",
);

export const CardTitle = styledDiv(
	"card-title",
	"font-heading text-base leading-snug font-medium group-data-[size=sm]/card:text-sm",
);

export const CardDescription = styledDiv(
	"card-description",
	"text-sm text-muted-foreground",
);

export const CardAction = styledDiv(
	"card-action",
	"col-start-2 row-span-2 row-start-1 self-start justify-self-end",
);

export const CardContent = styledDiv("card-content", "px-(--card-spacing)");

export const CardFooter = styledDiv(
	"card-footer",
	"flex items-center rounded-b-xl border-t bg-muted/50 p-(--card-spacing)",
);

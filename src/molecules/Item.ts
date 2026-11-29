/**
 * Item — one row in a list of things.
 *
 * The generic list row: a leading media slot, a title and description, and a
 * trailing action. Sidebar entries, settings rows, search results and command
 * results are all this shape, and each of them growing its own version is how
 * a list of things ends up with four different vertical rhythms.
 *
 * `ItemContent` takes `min-w-0` so a long title truncates instead of pushing
 * the trailing action off the row — the single most common bug in a flex row
 * built by hand.
 */

import { component, html } from "@c9up/aurora";
import { type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { cva, type VariantProps } from "../lib/cva.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { type StyledProps, styledDiv } from "../lib/styled.js";

export const itemVariants = cva(
	"group/item flex w-full flex-wrap items-center rounded-lg border text-sm transition-colors duration-100 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 [a]:transition-colors [a]:hover:bg-muted",
	{
		variants: {
			variant: {
				default: "border-transparent",
				outline: "border-border",
				muted: "border-transparent bg-muted/50",
			},
			// `sm` pads like `default`, as nova's: it differs through
			// `data-size`, which shrinks an image to `size-8` and tightens an
			// `ItemGroup`'s gap.
			size: {
				default: "gap-2.5 px-3 py-2.5",
				sm: "gap-2.5 px-3 py-2.5",
				xs: "gap-2 px-2.5 py-2 in-data-[slot=dropdown-menu-content]:p-0",
			},
		},
		defaultVariants: { variant: "default", size: "default" },
	},
);

export type ItemVariants = VariantProps<typeof itemVariants>;

export interface ItemProps {
	children?: Slot;
	variant?: Reactive<ItemVariants["variant"]>;
	size?: Reactive<ItemVariants["size"]>;
	/**
	 * Makes the whole row a link, as shadcn's `asChild` around an `<a>`: the
	 * row is rendered as that `<a>`, and `[a]:hover:bg-muted` lights it.
	 */
	href?: string;
	id?: string;
	/**
	 * The row's role, when it is more than a box: `"alert"` for a question
	 * that interrupts, `"listitem"` inside a `role="list"`.
	 */
	role?: string;
	/** Sets `aria-label`. */
	label?: Reactive<string | undefined>;
	/** Sets `aria-labelledby`: the id of the element that names the row. */
	labelledBy?: Reactive<string | undefined>;
	/** Sets `aria-describedby`. */
	describedBy?: Reactive<string | undefined>;
	/** Sets `aria-live`, for a row whose content changes as it is read. */
	live?: Reactive<"polite" | "assertive" | "off" | undefined>;
	/** `data-slot`, `item` by default. A component built on it renames it. */
	dataSlot?: string;
	class?: Reactive<string>;
}

export const Item = component<ItemProps>((props) => {
	const variant = () => readOr(props.variant, "default");
	const size = () => readOr(props.size, "default");
	const slotName = props.dataSlot ?? "item";
	const label = () => read(props.label);
	const labelledBy = () => read(props.labelledBy);
	const describedBy = () => read(props.describedBy);
	const live = () => read(props.live);
	const classes = (): string =>
		itemVariants({
			variant: read(props.variant),
			size: read(props.size),
			class: read(props.class),
		});
	if (props.href !== undefined) {
		return html`<a
			data-slot="${slotName}"
			data-variant="${variant}"
			data-size="${size}"
			id="${props.id}"
			href="${props.href}"
			role="${props.role}"
			aria-label="${label}"
			aria-labelledby="${labelledBy}"
			aria-describedby="${describedBy}"
			aria-live="${live}"
			class="${classes}"
		>${slot(props.children)}</a>`;
	}
	return html`<div
		data-slot="${slotName}"
		data-variant="${variant}"
		data-size="${size}"
		id="${props.id}"
		role="${props.role}"
		aria-label="${label}"
		aria-labelledby="${labelledBy}"
		aria-describedby="${describedBy}"
		aria-live="${live}"
		class="${classes}"
	>${slot(props.children)}</div>`;
});

export const ItemGroup = styledDiv(
	"item-group",
	"group/item-group flex w-full flex-col gap-4 has-data-[size=sm]:gap-2.5 has-data-[size=xs]:gap-2",
);

export const itemMediaVariants = cva(
	"flex shrink-0 items-center justify-center gap-2 group-has-data-[slot=item-description]/item:translate-y-0.5 group-has-data-[slot=item-description]/item:self-start [&_svg]:pointer-events-none",
	{
		variants: {
			variant: {
				default: "bg-transparent",
				icon: "[&_svg:not([class*='size-'])]:size-4",
				image:
					"size-10 overflow-hidden rounded-sm group-data-[size=sm]/item:size-8 group-data-[size=xs]/item:size-6 [&_img]:size-full [&_img]:object-cover",
			},
		},
		defaultVariants: { variant: "default" },
	},
);

export type ItemMediaVariants = VariantProps<typeof itemMediaVariants>;

export interface ItemMediaProps extends StyledProps {
	/** `"icon"` sizes an icon, `"image"` crops a picture to a square. */
	variant?: ItemMediaVariants["variant"];
}

export const ItemMedia = component<ItemMediaProps>((props) => {
	const variant = props.variant ?? "default";
	return html`<div
		data-slot="item-media"
		data-variant="${variant}"
		id="${props.id}"
		class="${() => itemMediaVariants({ variant, class: read(props.class) })}"
	>${slot(props.children)}</div>`;
});

export const ItemContent = styledDiv(
	"item-content",
	"flex flex-1 flex-col gap-1 group-data-[size=xs]/item:gap-0 [&+[data-slot=item-content]]:flex-none min-w-0",
);

export const ItemTitle = styledDiv(
	"item-title",
	"line-clamp-1 flex w-fit items-center gap-2 text-sm leading-snug font-medium underline-offset-4",
);

export const ItemDescription = styledDiv(
	"item-description",
	"line-clamp-2 text-left text-sm leading-normal font-normal text-muted-foreground group-data-[size=xs]/item:text-xs [&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary",
);

export const ItemActions = styledDiv("item-actions", "flex items-center gap-2");

/** A full-width row above the media and content. */
export const ItemHeader = styledDiv(
	"item-header",
	"flex basis-full items-center justify-between gap-2",
);

/** A full-width row under the media and content. */
export const ItemFooter = styledDiv(
	"item-footer",
	"flex basis-full items-center justify-between gap-2",
);

export interface ItemSeparatorProps {
	/** Rendered inside the line; normally left empty. */
	children?: Slot;
	class?: Reactive<string>;
	id?: string;
}

/** A horizontal rule between items, drawn like a `Separator`. */
export const ItemSeparator = component<ItemSeparatorProps>(
	(props) => html`<div
		data-slot="item-separator"
		id="${props.id}"
		data-orientation="horizontal"
		role="none"
		class="${() =>
			cn(
				"shrink-0 bg-border data-horizontal:h-px data-horizontal:w-full data-vertical:w-px data-vertical:self-stretch",
				"my-2",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`,
);

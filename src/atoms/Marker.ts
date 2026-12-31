/**
 * Marker — an inline annotation in a stream of content.
 *
 * "Yesterday", "3 unread", "Claude joined the conversation", "context
 * truncated". A line that is *about* the conversation rather than part of it.
 *
 * As shadcn's, a marker is a plain left-aligned line by default: an icon and
 * its text. `variant: "separator"` centres the text between two rules,
 * `variant: "border"` underlines it. `rules` and `align` are nebula's own,
 * for span rules on a marker that also takes a colour variant.
 *
 * NAMED DEVIATION: shadcn sets no role and leaves it to the caller; nebula
 * picks one, for accessibility: `role="separator"` when the marker carries no
 * text, `role="status"` when it does.
 * The distinction matters: a bare rule between two days is structure and
 * should be announced as a boundary, while "context truncated" is information
 * the reader needs and would be lost as a separator.
 *
 * The rules on either side are `<span>`s with a border, not a `<hr>` — a
 * horizontal rule cannot sit either side of a label without absolute
 * positioning and a background colour matched to whatever is behind it, which
 * breaks the moment the surface changes.
 */

import { component, html } from "@c9up/aurora";
import { type Child, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { cva, type VariantProps } from "../lib/cva.js";
import { type Reactive, read } from "../lib/props.js";

export const markerVariants = cva(
	"group/marker relative flex min-h-4 w-full items-center gap-2 text-left text-sm text-muted-foreground [&_svg:not([class*='size-'])]:size-4 [a]:underline [a]:underline-offset-3 [a]:hover:text-foreground",
	{
		variants: {
			variant: {
				default: "",
				muted: "text-muted-foreground/70",
				destructive: "text-destructive",
				separator:
					"before:mr-1 before:h-px before:min-w-0 before:flex-1 before:bg-border after:ml-1 after:h-px after:min-w-0 after:flex-1 after:bg-border",
				border: "border-b border-border pb-2",
			},
			align: {
				center: "justify-center",
				start: "justify-start",
			},
		},
		defaultVariants: { variant: "default", align: "start" },
	},
);

export type MarkerVariants = VariantProps<typeof markerVariants>;

type MarkerVariant = NonNullable<MarkerVariants["variant"]>;

export interface MarkerProps {
	/** The annotation. Omit for a plain rule. */
	label?: Child;
	icon?: Child;
	/**
	 * The parts, as shadcn writes them: a `MarkerIcon` and a `MarkerContent`.
	 * In place of `label` and `icon`; the marker counts as labelled.
	 */
	children?: Slot;
	/**
	 * A colour (`muted`, `destructive`) or one of shadcn's layouts:
	 * `separator` draws its rules as pseudo-elements, `border` underlines
	 * the label. Both layouts bring their own lines, so `rules` is ignored.
	 */
	variant?: Reactive<MarkerVariants["variant"]>;
	/** `"center"` centres the content. Default `"start"`, as shadcn's. */
	align?: Reactive<MarkerVariants["align"]>;
	/**
	 * Draw rules either side of the label. Default `false` with a label, as
	 * shadcn's plain marker, and `true` without one: a bare marker is a rule.
	 */
	rules?: boolean;
	class?: Reactive<string>;
	/**
	 * Default `"status"` with text, `"separator"` without. `"none"` when what
	 * holds the marker already says what it is, such as a heading.
	 */
	role?: "status" | "separator" | "none";
	/** On the `MarkerContent` that holds `label`. */
	contentClass?: Reactive<string>;
	/** `data-slot`, `marker` by default. A component built on it renames it. */
	dataSlot?: string;
}

const markerIconClasses =
	"size-4 shrink-0 [&_svg:not([class*='size-'])]:size-4";

const markerContentClasses =
	"min-w-0 wrap-break-word group-data-[variant=separator]/marker:flex-none group-data-[variant=separator]/marker:text-center *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground";

export interface MarkerPartProps {
	children?: Slot;
	class?: Reactive<string>;
	/** `data-slot`; a component built on the part renames it. */
	dataSlot?: string;
}

/** The glyph before the text. Decorative: the text says what it is. */
export const MarkerIcon = component<MarkerPartProps>(
	(props) =>
		html`<span
			data-slot="${props.dataSlot ?? "marker-icon"}"
			aria-hidden="true"
			class="${() => cn(markerIconClasses, read(props.class))}"
		>${slot(props.children)}</span>`,
);

/** The text. Centred between the rules of a `separator` marker. */
export const MarkerContent = component<MarkerPartProps>(
	(props) =>
		html`<span
			data-slot="${props.dataSlot ?? "marker-content"}"
			class="${() => cn(markerContentClasses, read(props.class))}"
		>${slot(props.children)}</span>`,
);

export const Marker = component<MarkerProps>((props) => {
	const parts = props.children;
	const hasLabel = props.label !== undefined || parts !== undefined;
	const variant = (): MarkerVariant => read(props.variant) ?? "default";
	// The span rules would double the pseudo-element ones of `separator`
	// and cross the underline of `border`.
	const withRules = (): boolean => {
		const current = variant();
		return (
			(props.rules ?? !hasLabel) &&
			current !== "separator" &&
			current !== "border"
		);
	};
	const rule = () =>
		html`<span aria-hidden="true" class="h-px flex-1 bg-border"></span>`;
	const label = props.label;
	const content =
		parts !== undefined
			? slot(parts)
			: label === undefined
				? null
				: html`${
						props.icon === undefined
							? null
							: MarkerIcon({ children: props.icon })
					}${MarkerContent({ class: props.contentClass, children: label })}`;

	return html`<div
		data-slot="${props.dataSlot ?? "marker"}"
		data-variant="${variant}"
		role="${props.role ?? (hasLabel ? "status" : "separator")}"
		class="${() =>
			markerVariants({
				variant: read(props.variant),
				align: read(props.align),
				class: read(props.class),
			})}"
	>
		${() => (withRules() ? rule() : null)}
		${content}
		${() => (withRules() ? rule() : null)}
	</div>`;
});

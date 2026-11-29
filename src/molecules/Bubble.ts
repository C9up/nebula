/**
 * Bubble — conversational content in a speech bubble.
 *
 * The look lives on the root and reaches the content through
 * `*:data-[slot=bubble-content]:`, so a caller's class on the root can still
 * restyle the inner box. The side comes from `data-align`: `self-end` in a
 * flex column (a `BubbleGroup` or a `Message`) follows the writing direction,
 * so an outgoing message sits on the right in English and on the left in
 * Arabic without the caller knowing which.
 *
 * The collapse is `line-clamp` plus a toggle rather than a max-height with
 * overflow hidden. `line-clamp` cuts at a line boundary and adds the ellipsis
 * itself; a height cut slices through the middle of a line of text, which is
 * the tell of a hand-rolled version.
 *
 * Reactions are a `<ul>`, and each one is a toggle button with
 * `aria-pressed` — not a decorative span. A reaction the user can add is a
 * control, and a count nobody can operate belongs in the message text.
 *
 * `composed: true` takes the parts as shadcn writes them instead: the
 * children are a `BubbleContent` and, if any, a `BubbleReactions`, and the
 * root adds no content box of its own.
 */

import { component, html, signal } from "@c9up/aurora";
import type { Child } from "../lib/children.js";
import { type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { cva, type VariantProps } from "../lib/cva.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { styledDiv } from "../lib/styled.js";

const primaryLook =
	"*:data-[slot=bubble-content]:bg-primary *:data-[slot=bubble-content]:text-primary-foreground [&>[data-slot=bubble-content]:is(button,a):hover]:bg-primary/80";

export const bubbleVariants = cva(
	"group/bubble relative flex w-fit max-w-[80%] min-w-0 flex-col gap-1 group-data-[align=end]/message:self-end data-[align=end]:self-end data-[variant=ghost]:max-w-full",
	{
		variants: {
			variant: {
				default: primaryLook,
				secondary:
					"*:data-[slot=bubble-content]:bg-secondary *:data-[slot=bubble-content]:text-secondary-foreground [&>[data-slot=bubble-content]:is(button,a):hover]:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)]",
				muted:
					"*:data-[slot=bubble-content]:bg-muted [&>[data-slot=bubble-content]:is(button,a):hover]:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_5%)]",
				tinted:
					"*:data-[slot=bubble-content]:bg-[oklch(from_var(--primary)_0.93_calc(c*0.4)_h)] *:data-[slot=bubble-content]:text-foreground dark:*:data-[slot=bubble-content]:bg-[oklch(from_var(--primary)_0.3_calc(c*0.4)_h)] [&>[data-slot=bubble-content]:is(button,a):hover]:bg-[oklch(from_var(--primary)_0.88_calc(c*0.5)_h)] dark:[&>[data-slot=bubble-content]:is(button,a):hover]:bg-[oklch(from_var(--primary)_0.35_calc(c*0.5)_h)]",
				outline:
					"*:data-[slot=bubble-content]:border-border *:data-[slot=bubble-content]:bg-background [&>[data-slot=bubble-content]:is(button,a):hover]:bg-muted [&>[data-slot=bubble-content]:is(button,a):hover]:text-foreground dark:[&>[data-slot=bubble-content]:is(button,a):hover]:bg-input/30",
				ghost:
					"border-none *:data-[slot=bubble-content]:rounded-none *:data-[slot=bubble-content]:bg-transparent *:data-[slot=bubble-content]:p-0 [&>[data-slot=bubble-content]:is(button,a):hover]:bg-muted [&>[data-slot=bubble-content]:is(button,a):hover]:text-foreground dark:[&>[data-slot=bubble-content]:is(button,a):hover]:bg-muted/50",
				destructive:
					"*:data-[slot=bubble-content]:bg-destructive/10 *:data-[slot=bubble-content]:text-destructive dark:*:data-[slot=bubble-content]:bg-destructive/20 [&>[data-slot=bubble-content]:is(button,a):hover]:bg-destructive/20 dark:[&>[data-slot=bubble-content]:is(button,a):hover]:bg-destructive/30",
				/** The primary colour. Older name of `default`, kept working. */
				accent: primaryLook,
			},
			align: {
				start: "",
				// For a bubble-shaped element of your own, which has no `data-align`.
				end: "self-end",
			},
		},
		defaultVariants: { variant: "default", align: "start" },
	},
);

export type BubbleVariants = VariantProps<typeof bubbleVariants>;

export const bubbleContentClasses =
	"w-fit max-w-full min-w-0 overflow-hidden rounded-xl border border-transparent px-3 py-2 text-sm leading-relaxed wrap-break-word group-data-[align=end]/bubble:self-end [button]:text-left [button,a]:transition-colors [button,a]:outline-none [button,a]:focus-visible:border-ring [button,a]:focus-visible:ring-3 [button,a]:focus-visible:ring-ring/50";

export const bubbleReactionsVariants = cva(
	"absolute z-10 flex w-fit shrink-0 items-center justify-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-sm ring-3 ring-card has-[button]:p-0",
	{
		variants: {
			side: {
				top: "top-0 -translate-y-3/4",
				bottom: "bottom-0 translate-y-3/4",
			},
			align: {
				start: "left-3",
				end: "right-3",
			},
		},
		defaultVariants: { side: "bottom", align: "end" },
	},
);

/** A column of bubbles from one author. */
export const BubbleGroup = styledDiv(
	"bubble-group",
	"flex min-w-0 flex-col gap-2",
);

/** The box itself, for a bubble assembled by hand. */
export const BubbleContent = styledDiv("bubble-content", bubbleContentClasses);

export interface BubbleReactionsProps {
	children?: Slot;
	/**
	 * Names a pill that only shows reactions, as one image
	 * (`role="img"`): "Reactions: thumbs up, fire".
	 */
	label?: string;
	side?: "top" | "bottom";
	align?: "start" | "end";
	class?: Reactive<string>;
}

/** The reaction pill pinned to a corner of the bubble. */
export const BubbleReactions = component<BubbleReactionsProps>((props) => {
	const side = props.side ?? "bottom";
	const align = props.align ?? "end";
	return html`<div
		data-slot="bubble-reactions"
		role="${props.label === undefined ? undefined : "img"}"
		aria-label="${props.label}"
		data-side="${side}"
		data-align="${align}"
		class="${() => bubbleReactionsVariants({ side, align, class: read(props.class) })}"
	>${slot(props.children)}</div>`;
});

export interface BubbleReaction {
	emoji: string;
	count?: number;
	/** The current user has reacted with this one. */
	active?: boolean;
	onToggle?: () => void;
}

export interface BubbleProps {
	children?: Slot;
	variant?: Reactive<BubbleVariants["variant"]>;
	align?: Reactive<BubbleVariants["align"]>;
	reactions?: readonly BubbleReaction[];
	/** Which edge the reaction pill sits on. Default `"bottom"`. */
	reactionsSide?: "top" | "bottom";
	/** Which corner the reaction pill sits in. Default `"end"`. */
	reactionsAlign?: "start" | "end";
	/**
	 * The children are the bubble's parts — `BubbleContent`, `BubbleReactions`
	 * — as in shadcn, and no content box is added. `reactions` and
	 * `collapsible` then do nothing.
	 */
	composed?: boolean;
	/** Clamp long content behind a toggle. */
	collapsible?: boolean;
	/** Lines shown while collapsed, from 1 to 12. Default `6`. */
	collapsedLines?: number;
	/** Label for the expand toggle. Default `"Show more"`. */
	expandLabel?: string;
	collapseLabel?: string;
	class?: Reactive<string>;
}

/**
 * Written out because Tailwind reads the source as text: a class assembled
 * at runtime would never reach the stylesheet.
 */
const LINE_CLAMP = [
	"line-clamp-1",
	"line-clamp-2",
	"line-clamp-3",
	"line-clamp-4",
	"line-clamp-5",
	"line-clamp-6",
	"line-clamp-7",
	"line-clamp-8",
	"line-clamp-9",
	"line-clamp-10",
	"line-clamp-11",
	"line-clamp-12",
] as const;

function clampClass(lines: number): string {
	const index = Math.min(Math.max(Math.round(lines), 1), LINE_CLAMP.length) - 1;
	return LINE_CLAMP[index] ?? "line-clamp-6";
}

export const Bubble = component<BubbleProps>((props) => {
	const expanded = signal(false);
	const clamp = clampClass(props.collapsedLines ?? 6);

	const contentClass = (): string =>
		cn(
			bubbleContentClasses,
			props.collapsible === true && !expanded() ? clamp : undefined,
		);
	const rootClass = (): string =>
		bubbleVariants({
			variant: read(props.variant),
			align: read(props.align),
			class: read(props.class),
		});

	if (props.composed === true) {
		return html`<div
			data-slot="bubble"
			data-variant="${() => readOr(props.variant, "default")}"
			data-align="${() => readOr(props.align, "start")}"
			class="${rootClass}"
		>${slot(props.children)}</div>`;
	}

	return html`<div
		data-slot="bubble"
		data-variant="${() => readOr(props.variant, "default")}"
		data-align="${() => readOr(props.align, "start")}"
		class="${rootClass}"
	>
		<div data-slot="bubble-content" class="${contentClass}">${slot(props.children)}</div>
		${
			props.collapsible !== true
				? null
				: html`<button
					type="button"
					data-slot="bubble-toggle"
					aria-expanded="${() => (expanded() ? "true" : "false")}"
					class="w-fit px-3 text-xs font-medium underline-offset-4 group-data-[align=end]/bubble:self-end hover:underline"
					@click="${() => expanded(!expanded())}"
				>${() =>
					expanded()
						? (props.collapseLabel ?? "Show less")
						: (props.expandLabel ?? "Show more")}</button>`
		}
		${
			props.reactions === undefined || props.reactions.length === 0
				? null
				: html`<ul
					data-slot="bubble-reactions"
					data-side="${props.reactionsSide ?? "bottom"}"
					data-align="${props.reactionsAlign ?? "end"}"
					class="${bubbleReactionsVariants({
						side: props.reactionsSide,
						align: props.reactionsAlign,
					})}"
				>
					${props.reactions.map(renderReaction)}
				</ul>`
		}
	</div>`;
});

function renderReaction(reaction: BubbleReaction): Child {
	return html`<li>
		<button
			type="button"
			data-slot="bubble-reaction"
			aria-pressed="${reaction.active === true ? "true" : "false"}"
			aria-label="${`${reaction.emoji}${reaction.count === undefined ? "" : `, ${reaction.count}`}`}"
			class="hover:bg-background aria-pressed:bg-primary/10 aria-pressed:text-primary flex h-6 items-center gap-1 rounded-full px-1.5 text-xs transition-colors"
			@click="${() => reaction.onToggle?.()}"
		>
			<span aria-hidden="true">${reaction.emoji}</span>
			${
				reaction.count === undefined
					? null
					: html`<span class="tabular-nums">${reaction.count}</span>`
			}
		</button>
	</li>`;
}

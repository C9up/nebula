/**
 * Trace — the steps an agent took, one line each, as shadcn's.
 *
 *   Trace({ children: html`
 *     ${TraceLine({ children: html`
 *       ${TraceIcon({ children: CircleCheckIcon() })}
 *       ${TraceTitle({ children: "Ran pnpm --version" })}
 *     ` })}
 *     ${TraceCollapsible({ children: () => html`
 *       ${TraceCollapsibleTrigger({ children: TraceLine({ … }) })}
 *       ${TraceCollapsibleContent({ children: "…" })}
 *     ` })}
 *   ` })
 *
 * A line can sit inside a link or a button written by the caller
 * (`<a href>${TraceLine(…)}</a>`): the root's `*:has-[>[data-slot=trace-line]]`
 * rules give that wrapper the focus ring, and the line turns into a pointer
 * that brightens on hover.
 *
 * The collapsible parts are nebula's Collapsible, renamed through their slots.
 * The panel animates between 0 and its measured height; the caller's classes
 * sit on the inner box, as upstream.
 */

import { component, html } from "@c9up/aurora";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { ChevronRightIcon } from "../lib/icons.js";
import { type Reactive, read } from "../lib/props.js";
import { styledSpan } from "../lib/styled.js";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "./Collapsible.js";

export interface TraceProps {
	children?: Slot;
	class?: Reactive<string>;
	id?: string;
	/** `data-slot`, `trace` by default. A component built on it renames it. */
	dataSlot?: string;
	/** Sets `aria-busy` while steps are still coming in. */
	busy?: Reactive<boolean>;
}

/** The column of lines. */
export const Trace = component<TraceProps>(
	(props) =>
		html`<div
			data-slot="${props.dataSlot ?? "trace"}"
			id="${props.id}"
			aria-busy="${() => (read(props.busy) === true ? "true" : undefined)}"
			class="${() =>
				cn(
					"flex w-full min-w-0 flex-col gap-2 *:has-[>[data-slot=trace-line]]:flex *:has-[>[data-slot=trace-line]]:w-fit *:has-[>[data-slot=trace-line]]:max-w-full *:has-[>[data-slot=trace-line]]:min-w-0 *:has-[>[data-slot=trace-line]]:rounded-md *:has-[>[data-slot=trace-line]]:text-left *:has-[>[data-slot=trace-line]]:outline-none *:has-[>[data-slot=trace-line]]:focus-visible:ring-3 *:has-[>[data-slot=trace-line]]:focus-visible:ring-ring/50",
					read(props.class),
				)}"
		>${slot(props.children)}</div>`,
);

export type TraceStatus = "running" | "error" | "pending";

export interface TraceLineProps {
	children?: Slot;
	/**
	 * `running` shimmers the title, `error` turns the line red, `pending` dims
	 * it. Left out, the step is done.
	 */
	status?: Reactive<TraceStatus | undefined>;
	class?: Reactive<string>;
}

/** One step: an icon, a title, an optional description. */
export const TraceLine = component<TraceLineProps>(
	(props) =>
		html`<span
			data-slot="trace-line"
			data-status="${() => read(props.status)}"
			class="${() =>
				cn(
					"flex w-fit max-w-full min-w-0 items-center gap-2 text-sm text-muted-foreground transition-colors in-[a,button]:cursor-pointer in-[a:hover,button:hover]:text-foreground data-[status=error]:text-destructive data-[status=error]:in-[a:hover,button:hover]:text-destructive data-[status=pending]:opacity-60 data-[status=running]:*:data-[slot=trace-title]:shimmer",
					read(props.class),
				)}"
		>${slot(props.children)}</span>`,
);

export interface TraceIconProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** The glyph's box. Decorative: the title says what the step is. */
export const TraceIcon = component<TraceIconProps>(
	(props) =>
		html`<span
			data-slot="trace-icon"
			aria-hidden="true"
			class="${() =>
				cn(
					"flex size-4 shrink-0 items-center justify-center [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [[data-slot=trace-title]~&]:-ml-1",
					read(props.class),
				)}"
		>${slot(props.children)}</span>`,
);

/** What the step did, cut to one line. */
export const TraceTitle = styledSpan(
	"trace-title",
	"min-w-0 truncate motion-reduce:shimmer-none",
);

/** A detail after the title: a duration, a count. */
export const TraceDescription = styledSpan(
	"trace-description",
	"shrink-0 text-muted-foreground/70 tabular-nums",
);

interface TraceCollapsibleBase {
	defaultOpen?: boolean;
	disabled?: Reactive<boolean>;
	class?: Reactive<string>;
	/** `data-slot`, `trace-collapsible` by default. */
	dataSlot?: string;
	children?: Parts;
}

/**
 * A step that unfolds. As upstream, a controlled `open` comes with its
 * `onOpenChange`: without it the trigger could not close the step.
 */
export type TraceCollapsibleProps = TraceCollapsibleBase &
	(
		| { open?: undefined; onOpenChange?: (open: boolean) => void }
		| { open: Reactive<boolean>; onOpenChange: (open: boolean) => void }
	);

export const TraceCollapsible = component<TraceCollapsibleProps>((props) =>
	Collapsible({
		dataSlot: props.dataSlot ?? "trace-collapsible",
		open: props.open,
		defaultOpen: props.defaultOpen,
		disabled: props.disabled,
		onOpenChange: props.onOpenChange,
		class: () => cn("flex w-full min-w-0 flex-col", read(props.class)),
		children: props.children,
	}),
);

export interface TraceCollapsibleTriggerProps {
	/** Usually a `TraceLine`. A chevron follows it and turns when open. */
	children?: Slot;
	class?: Reactive<string>;
}

export const TraceCollapsibleTrigger = component<TraceCollapsibleTriggerProps>(
	(props) =>
		CollapsibleTrigger({
			dataSlot: "trace-collapsible-trigger",
			class: () =>
				cn(
					"group/trace-collapsible-trigger flex w-fit max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-md text-left text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 has-[[data-status=error]]:text-destructive",
					read(props.class),
				),
			children: html`${slot(props.children)}${TraceIcon({
				class:
					"transition-transform group-aria-expanded/trace-collapsible-trigger:rotate-90",
				children: ChevronRightIcon(),
			})}`,
		}),
);

export interface TraceCollapsibleContentProps {
	children?: Slot;
	/** On the inner box, which carries the rule and the indent. */
	class?: Reactive<string>;
}

export const TraceCollapsibleContent = component<TraceCollapsibleContentProps>(
	(props) =>
		CollapsibleContent({
			dataSlot: "trace-collapsible-content",
			class:
				"min-w-0 overflow-hidden duration-200 [--radix-accordion-content-height:var(--radix-collapsible-content-height)] data-open:animate-accordion-down data-closed:animate-accordion-up",
			children: html`<div
				data-slot="trace-collapsible-content-inner"
				class="${() =>
					cn(
						"mt-2 mb-1 ml-[calc(--spacing(2)-1px)] min-w-0 border-l pr-1 pl-4 leading-relaxed wrap-break-word text-muted-foreground",
						read(props.class),
					)}"
			>${slot(props.children)}</div>`,
		}),
);

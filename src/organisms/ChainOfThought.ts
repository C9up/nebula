/**
 * ChainOfThought — a summary line that unfolds into the steps an agent took.
 *
 *   ChainOfThought({ defaultOpen: true, children: () => html`
 *     ${ChainOfThoughtHeader({ children: "Researched in 3 steps" })}
 *     ${ChainOfThoughtContent({ children: html`
 *       ${ChainOfThoughtStep({ label: "Read the build log" })}
 *       ${ChainOfThoughtStep({ label: "Searched the web", children: … })}
 *     ` })}
 *   ` })
 *
 * Built on Trace, as shadcn's recipe: the summary is a `TraceCollapsible`,
 * each step a `TraceLine`. A step given children unfolds to show them, so its
 * detail (a log, the search results) stays one click away.
 *
 * The part names and props follow Vercel's AI Elements
 * (https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc.,
 * Apache License 2.0). Changed: the parts render nebula's Trace instead of a
 * Collapsible of their own, a step can fail (`status: "error"`), and an icon is
 * content, not a component.
 */

import { component, html } from "@c9up/aurora";
import { Badge } from "../atoms/Badge.js";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { BrainIcon, DotIcon } from "../lib/icons.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { styledDiv } from "../lib/styled.js";
import {
	Trace,
	TraceCollapsible,
	TraceCollapsibleContent,
	TraceCollapsibleTrigger,
	TraceDescription,
	TraceIcon,
	TraceLine,
	type TraceStatus,
	TraceTitle,
} from "../molecules/Trace.js";
import { controllable } from "../primitives/controllable.js";

export interface ChainOfThoughtProps {
	/** Controlled state. Comes with `onOpenChange`. */
	open?: Reactive<boolean>;
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	class?: Reactive<string>;
	/** The header and the content, built in `() =>`. */
	children?: Parts;
}

/** The root: a Trace holding one step that unfolds. */
export const ChainOfThought = component<ChainOfThoughtProps>((props) => {
	const state = controllable({
		value: props.open,
		initial: props.defaultOpen ?? false,
		onChange: props.onOpenChange,
	});
	return Trace({
		dataSlot: "chain-of-thought",
		class: props.class,
		children: TraceCollapsible({
			open: state.current,
			onOpenChange: (open) => state.set(open),
			children: props.children,
		}),
	});
});

export interface ChainOfThoughtHeaderProps {
	/** The summary. Default `"Chain of Thought"`. */
	children?: Slot;
	/** The glyph before it. Default a sparkles icon. */
	icon?: Slot;
	/** `running` shimmers the summary, `error` turns it red. */
	status?: Reactive<TraceStatus | undefined>;
	class?: Reactive<string>;
}

/** The summary line, the button that opens the steps. */
export const ChainOfThoughtHeader = component<ChainOfThoughtHeaderProps>(
	(props) =>
		TraceCollapsibleTrigger({
			class: props.class,
			children: TraceLine({
				status: props.status,
				children: html`${TraceIcon({ children: props.icon ?? BrainIcon() })}${TraceTitle(
					{ children: props.children ?? "Chain of Thought" },
				)}`,
			}),
		}),
);

export interface ChainOfThoughtContentProps {
	/** The steps. */
	children?: Slot;
	/** On the indented box. */
	class?: Reactive<string>;
}

/** The steps, in a Trace of their own under the summary. */
export const ChainOfThoughtContent = component<ChainOfThoughtContentProps>(
	(props) =>
		TraceCollapsibleContent({
			class: props.class,
			children: Trace({ children: props.children }),
		}),
);

/**
 * `active` is the step running now, `pending` one still to come, `error` one
 * that failed. `complete`, the default, is done.
 */
export type ChainOfThoughtStepStatus =
	| "complete"
	| "active"
	| "pending"
	| "error";

const STEP_STATUS: Record<ChainOfThoughtStepStatus, TraceStatus | undefined> = {
	complete: undefined,
	active: "running",
	pending: "pending",
	error: "error",
};

export interface ChainOfThoughtStepProps {
	/** What the step did. */
	label: Slot;
	/** A detail after the label: a duration, a count. */
	description?: Slot;
	/** The glyph before the label. Default a dot. */
	icon?: Slot;
	status?: Reactive<ChainOfThoughtStepStatus>;
	/**
	 * What the step produced. Given, the step unfolds to show it; left out, the
	 * step is a plain line.
	 */
	children?: Slot;
	/** Whether a step with children starts open. */
	defaultOpen?: boolean;
	class?: Reactive<string>;
}

/** One step. */
export const ChainOfThoughtStep = component<ChainOfThoughtStepProps>(
	(props) => {
		const line = (withClass: boolean) =>
			TraceLine({
				status: () => STEP_STATUS[readOr(props.status, "complete")],
				class: withClass ? props.class : undefined,
				children: html`${TraceIcon({ children: props.icon ?? DotIcon() })}${TraceTitle(
					{ children: props.label },
				)}${
					props.description === undefined
						? null
						: TraceDescription({ children: props.description })
				}`,
			});
		if (props.children === undefined) return line(true);
		const detail = props.children;
		return TraceCollapsible({
			defaultOpen: props.defaultOpen,
			class: props.class,
			children: () =>
				html`${TraceCollapsibleTrigger({ children: line(false) })}${TraceCollapsibleContent(
					{ children: detail },
				)}`,
		});
	},
);

/** The results of a web search, side by side. */
export const ChainOfThoughtSearchResults = styledDiv(
	"chain-of-thought-search-results",
	"flex flex-wrap items-center gap-2",
);

export interface ChainOfThoughtSearchResultProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** One result: a secondary Badge, usually the site's hostname. */
export const ChainOfThoughtSearchResult =
	component<ChainOfThoughtSearchResultProps>((props) =>
		Badge({
			variant: "secondary",
			class: props.class,
			children: props.children,
		}),
	);

export interface ChainOfThoughtImageProps {
	/** The image, or a chart. */
	children?: Slot;
	caption?: Reactive<string | undefined>;
	class?: Reactive<string>;
}

/** An image a step produced, with its caption. */
export const ChainOfThoughtImage = component<ChainOfThoughtImageProps>(
	(props) =>
		html`<figure
			data-slot="chain-of-thought-image"
			class="${() => cn("mt-2 flex flex-col gap-2", read(props.class))}"
		><div
				class="relative flex max-h-[22rem] items-center justify-center overflow-hidden rounded-lg bg-muted p-3"
			>${slot(props.children)}</div>${() => {
				const caption = read(props.caption);
				return caption === undefined
					? null
					: html`<figcaption class="text-xs text-muted-foreground">${caption}</figcaption>`;
			}}</figure>`,
);

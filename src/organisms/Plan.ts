/**
 * Plan — the steps an agent means to take, under a title that unfolds.
 *
 *   Plan({ isStreaming: working, defaultOpen: true, children: () => html`
 *     ${PlanHeader({ children: html`
 *       ${TraceIcon({ children: MapIcon() })}
 *       ${PlanTitle({ children: "Plan: migrate to Base UI" })}
 *       ${PlanDescription({ children: "2 of 4 done" })}
 *     ` })}
 *     ${PlanContent({ children: steps })}
 *   ` })
 *
 * Built on Trace, as shadcn's recipe: the header is the line of a
 * `TraceCollapsible`, and it shimmers while `isStreaming` is true. The steps
 * are `TraceLine`s in the content.
 *
 * The part names and props follow Vercel's AI Elements
 * (https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc.,
 * Apache License 2.0). Changed: the parts render nebula's Trace instead of a
 * Card, the shimmer is the line's `running` status, and the actions sit beside
 * the header's button through its `action` prop.
 *
 * NAMED DEVIATION — no `PlanTrigger`. Vercel's is a chevron button in the
 * header. Here the whole header line is the button, so a second one would
 * only repeat it; shadcn's recipe drops it the same way.
 */

import { component, createContext, html, inject, provide } from "@c9up/aurora";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { styledDiv } from "../lib/styled.js";
import {
	Trace,
	TraceCollapsible,
	TraceCollapsibleContent,
	TraceCollapsibleTrigger,
	TraceDescription,
	TraceLine,
	TraceTitle,
} from "../molecules/Trace.js";
import { controllable } from "../primitives/controllable.js";

interface PlanApi {
	readonly isStreaming: () => boolean;
}

const PlanContext = createContext<PlanApi>("Plan");

export interface PlanProps {
	/** True while the agent writes or works the plan: the header shimmers. */
	isStreaming?: Reactive<boolean>;
	/** Controlled state. Comes with `onOpenChange`. */
	open?: Reactive<boolean>;
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	class?: Reactive<string>;
	/** The header, the content and the footer, built in `() =>`. */
	children?: Parts;
}

export const Plan = component<PlanProps>((props) => {
	const state = controllable({
		value: props.open,
		initial: props.defaultOpen ?? false,
		onChange: props.onOpenChange,
	});
	provide<PlanApi>(PlanContext, {
		isStreaming: () => readOr(props.isStreaming, false),
	});
	return Trace({
		dataSlot: "plan",
		busy: () => readOr(props.isStreaming, false),
		class: props.class,
		children: TraceCollapsible({
			open: state.current,
			onOpenChange: (open) => state.set(open),
			children: props.children,
		}),
	});
});

export interface PlanHeaderProps {
	/** The line: a `TraceIcon`, a `PlanTitle`, a `PlanDescription`. */
	children?: Slot;
	/**
	 * Beside the button, not in it: a `PlanAction`. A button cannot hold
	 * another one.
	 */
	action?: Slot;
	class?: Reactive<string>;
}

/** The header line, the button that opens the steps. */
export const PlanHeader = component<PlanHeaderProps>((props) => {
	const plan = inject(PlanContext);
	return html`<div
		data-slot="plan-header"
		class="${() => cn("flex w-full min-w-0 items-center gap-2", read(props.class))}"
	>${TraceCollapsibleTrigger({
		children: TraceLine({
			status: () => (plan.isStreaming() ? "running" : undefined),
			children: props.children,
		}),
	})}${slot(props.action)}</div>`;
});

/** The plan's name, cut to one line. */
export const PlanTitle = TraceTitle;

/** A detail after the title, such as "2 of 4 done". */
export const PlanDescription = TraceDescription;

/** Buttons at the end of the header. */
export const PlanAction = styledDiv(
	"plan-action",
	"ml-auto flex shrink-0 items-center gap-1",
);

export interface PlanContentProps {
	/** The steps, usually `TraceLine`s. */
	children?: Slot;
	/** On the indented box. */
	class?: Reactive<string>;
}

/** The steps, in a Trace of their own. */
export const PlanContent = component<PlanContentProps>((props) =>
	TraceCollapsibleContent({
		class: props.class,
		children: Trace({ children: props.children }),
	}),
);

/** A row after the steps, shown open or closed. */
export const PlanFooter = styledDiv("plan-footer", "flex items-center gap-2");

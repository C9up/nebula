/**
 * Task — a piece of work and its steps, under one line that unfolds.
 *
 *   Task({ children: () => html`
 *     ${TaskTrigger({ title: "Found the project files" })}
 *     ${TaskContent({ children: html`
 *       ${TaskItem({ children: "Searched for generateMetadata" })}
 *       ${TaskItem({ children: html`Read ${TaskItemFile({ children: "app/page.tsx" })}` })}
 *     ` })}
 *   ` })
 *
 * Built on Trace, as shadcn's recipe. Write the title in the present tense
 * with `status: "running"` while a step runs, in the past tense once every
 * step is done, and as a failure with `status: "error"`. Several tasks sit one
 * after the other.
 *
 * The part names and props follow Vercel's AI Elements
 * (https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc.,
 * Apache License 2.0). Changed: the parts render nebula's Trace, and the
 * trigger and the steps take a `status` and an optional `icon`.
 */

import { component, html } from "@c9up/aurora";
import type { Parts, Slot } from "../lib/children.js";
import type { Reactive } from "../lib/props.js";
import { styledSpan } from "../lib/styled.js";
import {
	Trace,
	TraceCollapsible,
	TraceCollapsibleContent,
	TraceCollapsibleTrigger,
	TraceIcon,
	TraceLine,
	type TraceStatus,
	TraceTitle,
} from "../molecules/Trace.js";
import { controllable } from "../primitives/controllable.js";

export interface TaskProps {
	/** Controlled state. Comes with `onOpenChange`. */
	open?: Reactive<boolean>;
	/** Default `true`, as Vercel's: a task shows its steps. */
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	class?: Reactive<string>;
	/** The trigger and the content, built in `() =>`. */
	children?: Parts;
}

export const Task = component<TaskProps>((props) => {
	const state = controllable({
		value: props.open,
		initial: props.defaultOpen ?? true,
		onChange: props.onOpenChange,
	});
	return Trace({
		dataSlot: "task",
		class: props.class,
		children: TraceCollapsible({
			open: state.current,
			onOpenChange: (open) => state.set(open),
			children: props.children,
		}),
	});
});

/** The glyph and the title, as the line of a trigger or a step. */
function lineContent(icon: Slot | undefined, title: Slot | undefined) {
	return html`${icon === undefined ? null : TraceIcon({ children: icon })}${TraceTitle(
		{ children: title },
	)}`;
}

export interface TaskTriggerProps {
	/** What the task does or did. */
	title: Reactive<string>;
	/** `running` shimmers the title, `error` turns it red. */
	status?: Reactive<TraceStatus | undefined>;
	/** A glyph before the title. */
	icon?: Slot;
	/** Replaces the icon and the title inside the line. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The task's line, the button that opens its steps. */
export const TaskTrigger = component<TaskTriggerProps>((props) =>
	TraceCollapsibleTrigger({
		class: props.class,
		children: TraceLine({
			status: props.status,
			children: props.children ?? lineContent(props.icon, props.title),
		}),
	}),
);

export interface TaskContentProps {
	/** The steps: `TaskItem`s. */
	children?: Slot;
	/** On the indented box. */
	class?: Reactive<string>;
}

/** The steps, in a Trace of their own. */
export const TaskContent = component<TaskContentProps>((props) =>
	TraceCollapsibleContent({
		class: props.class,
		children: Trace({ children: props.children }),
	}),
);

export interface TaskItemProps {
	/** What the step did. */
	children?: Slot;
	status?: Reactive<TraceStatus | undefined>;
	icon?: Slot;
	class?: Reactive<string>;
}

/** One step. */
export const TaskItem = component<TaskItemProps>((props) =>
	TraceLine({
		status: props.status,
		class: props.class,
		children: lineContent(props.icon, props.children),
	}),
);

/** A file name inside a step's title. */
export const TaskItemFile = styledSpan(
	"task-item-file",
	"inline-flex items-center gap-1 rounded-md border bg-secondary px-1.5 py-0.5 text-xs text-foreground",
);

/**
 * Subagent — work the agent handed to a subagent: one line for the run, its
 * tool calls and what it found inside.
 *
 *   Subagent({ children: () => html`
 *     ${SubagentHeader({ name: "Ran the research agent", model: "gpt-5" })}
 *     ${SubagentContent({ children: html`
 *       ${SubagentTools({ children: SubagentTool({ title: "Ran grep -rn cacheKey scripts" }) })}
 *       <p>The cache is keyed on the commit SHA.</p>
 *     ` })}
 *   ` })
 *
 * Built on Trace, as shadcn's recipe: the run is a `TraceCollapsible`, its
 * tool calls a nested Trace. A tool call given children unfolds to show its
 * output.
 *
 * The part names and props follow Vercel's AI Elements `Agent`
 * (https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc.,
 * Apache License 2.0). Changed: named Subagent, as shadcn's page; the parts
 * render nebula's Trace; a tool call is a line with a status instead of an
 * accordion item describing an AI SDK `Tool`.
 */

import { component, html } from "@c9up/aurora";
import { Badge } from "../atoms/Badge.js";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import {
	BotIcon,
	CircleAlertIcon,
	CircleCheckIcon,
	LoaderCircleIcon,
} from "../lib/icons.js";
import { type Reactive, read } from "../lib/props.js";
import { CodeBlock, CodeBlockContent } from "../molecules/CodeBlock.js";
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

export interface SubagentProps {
	/** Controlled state. Comes with `onOpenChange`. */
	open?: Reactive<boolean>;
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	class?: Reactive<string>;
	/** The header and the content, built in `() =>`. */
	children?: Parts;
}

/** The root: a Trace holding the run, which unfolds. */
export const Subagent = component<SubagentProps>((props) => {
	const state = controllable({
		value: props.open,
		initial: props.defaultOpen ?? false,
		onChange: props.onOpenChange,
	});
	return Trace({
		dataSlot: "subagent",
		class: props.class,
		children: TraceCollapsible({
			open: state.current,
			onOpenChange: (open) => state.set(open),
			children: props.children,
		}),
	});
});

export interface SubagentHeaderProps {
	/** The run, in the tense of its state: "Running the research agent". */
	name: Reactive<string>;
	/** Shown in a Badge after the name. */
	model?: Reactive<string | undefined>;
	/** `running` shimmers the name, `error` turns it red. */
	status?: Reactive<TraceStatus | undefined>;
	/** The glyph before the name. Default a bot. */
	icon?: Slot;
	/** After the name and the model: a `TraceDescription` with how long it ran. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The run's line, the button that opens it. */
export const SubagentHeader = component<SubagentHeaderProps>((props) =>
	TraceCollapsibleTrigger({
		class: props.class,
		children: TraceLine({
			status: props.status,
			children: html`${TraceIcon({ children: props.icon ?? BotIcon() })}${TraceTitle(
				{ children: () => read(props.name) },
			)}${() => {
				const model = read(props.model);
				return model === undefined
					? null
					: Badge({
							variant: "secondary",
							class: "font-mono",
							children: model,
						});
			}}${slot(props.children)}`,
		}),
	}),
);

export interface SubagentContentProps {
	/** The instructions, the tool calls, the result. */
	children?: Slot;
	/** On the indented box. */
	class?: Reactive<string>;
}

export const SubagentContent = component<SubagentContentProps>((props) =>
	TraceCollapsibleContent({ class: props.class, children: props.children }),
);

/** A label over a block, as Vercel's "Instructions" and "Output Schema". */
function labelled(
	name: string,
	label: Slot,
	body: Slot,
	classes: Reactive<string> | undefined,
) {
	return html`<div
		data-slot="${name}"
		class="${() => cn("flex flex-col gap-2", read(classes))}"
	><span
			class="text-sm font-medium text-muted-foreground"
		>${slot(label)}</span>${slot(body)}</div>`;
}

export interface SubagentInstructionsProps {
	/** The task the subagent was given. */
	children?: Slot;
	/** Default `"Instructions"`. */
	label?: Slot;
	class?: Reactive<string>;
}

/** The task the subagent was given, at the top of the content. */
export const SubagentInstructions = component<SubagentInstructionsProps>(
	(props) =>
		labelled(
			"subagent-instructions",
			props.label ?? "Instructions",
			html`<div class="rounded-md bg-muted/50 p-3 text-sm text-muted-foreground"><p>${slot(
				props.children,
			)}</p></div>`,
			props.class,
		),
);

export interface SubagentToolsProps {
	/** The `SubagentTool`s. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The tool calls the subagent made, in a Trace of their own. */
export const SubagentTools = component<SubagentToolsProps>((props) =>
	Trace({
		dataSlot: "subagent-tools",
		class: props.class,
		children: props.children,
	}),
);

export interface SubagentToolProps {
	/** The call, in the tense of its state: "Ran ls public/images". */
	title: Slot;
	/** A detail after the title. */
	description?: Slot;
	/** Left out, done. */
	status?: Reactive<TraceStatus | undefined>;
	/**
	 * The glyph. Default from the status: a spinner while it runs, an alert
	 * when it failed, a check when done.
	 */
	icon?: Slot;
	/** The call's output. Given, the line unfolds to show it. */
	children?: Slot;
	defaultOpen?: boolean;
	class?: Reactive<string>;
}

/** One tool call. */
export const SubagentTool = component<SubagentToolProps>((props) => {
	const icon =
		props.icon ??
		(() => {
			const status = read(props.status);
			if (status === "running")
				return LoaderCircleIcon({ class: "animate-spin" });
			return status === "error" ? CircleAlertIcon() : CircleCheckIcon();
		});
	const line = (withClass: boolean) =>
		TraceLine({
			status: props.status,
			class: withClass ? props.class : undefined,
			children: html`${TraceIcon({ children: icon })}${TraceTitle({
				children: props.title,
			})}${
				props.description === undefined
					? null
					: TraceDescription({ children: props.description })
			}`,
		});
	if (props.children === undefined) return line(true);
	const output = props.children;
	return TraceCollapsible({
		defaultOpen: props.defaultOpen,
		class: props.class,
		children: () =>
			html`${TraceCollapsibleTrigger({ children: line(false) })}${TraceCollapsibleContent(
				{ children: output },
			)}`,
	});
});

export interface SubagentOutputProps {
	/** The shape of what the subagent returns, as code. */
	schema: Reactive<string>;
	/** Default `"Output Schema"`. */
	label?: Slot;
	class?: Reactive<string>;
}

/** The subagent's output schema, in a CodeBlock. */
export const SubagentOutput = component<SubagentOutputProps>((props) =>
	labelled(
		"subagent-output",
		props.label ?? "Output Schema",
		CodeBlock({
			size: "sm",
			children: CodeBlockContent({ children: () => read(props.schema) }),
		}),
		props.class,
	),
);

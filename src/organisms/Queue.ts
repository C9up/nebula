/**
 * Queue — an agent's todo list, in sections that unfold.
 *
 *   Queue({ children: QueueSection({ children: () => html`
 *     ${QueueSectionTrigger({ children: QueueSectionLabel({ count: 2, label: "to do" }) })}
 *     ${QueueSectionContent({ children: QueueList({ children: html`
 *       ${QueueItem({ children: html`
 *         ${QueueItemIndicator()}
 *         ${QueueItemContent({ children: "Add a dark variant" })}
 *       ` })}
 *     ` }) })}
 *   ` }) })
 *
 * Built on Trace, as shadcn's recipe: a section is a `TraceCollapsible`, a
 * todo a `TraceLine`. The todos stay a list (`<ul>`, `<li>`), so a screen
 * reader says how many there are.
 *
 * The part names and props follow Vercel's AI Elements
 * (https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc.,
 * Apache License 2.0). Changed: the parts render nebula's Trace, the list does
 * not scroll on its own (put it in a ScrollArea if it must), a todo takes a
 * `status`, and its actions also show on focus and on touch screens.
 */

import { component, html } from "@c9up/aurora";
import { Button } from "../atoms/Button.js";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { CircleCheckIcon, CircleIcon, PaperclipIcon } from "../lib/icons.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { styledSpan } from "../lib/styled.js";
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

export interface QueueProps {
	/** The `QueueSection`s. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The root: a Trace of sections. */
export const Queue = component<QueueProps>((props) =>
	Trace({ dataSlot: "queue", class: props.class, children: props.children }),
);

export interface QueueSectionProps {
	/** Controlled state. Comes with `onOpenChange`. */
	open?: Reactive<boolean>;
	/** Default `true`, as Vercel's. */
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	class?: Reactive<string>;
	/** The trigger and the content, built in `() =>`. */
	children?: Parts;
}

/** A group of todos, such as "to do" or "completed". */
export const QueueSection = component<QueueSectionProps>((props) => {
	const state = controllable({
		value: props.open,
		initial: props.defaultOpen ?? true,
		onChange: props.onOpenChange,
	});
	return TraceCollapsible({
		open: state.current,
		onOpenChange: (open) => state.set(open),
		class: props.class,
		children: props.children,
	});
});

export interface QueueSectionTriggerProps {
	/** A `QueueSectionLabel`. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The section's line, the button that opens it. */
export const QueueSectionTrigger = component<QueueSectionTriggerProps>(
	(props) =>
		TraceCollapsibleTrigger({ class: props.class, children: props.children }),
);

export interface QueueSectionLabelProps {
	/** Written before the label: "2 to do". */
	count?: Reactive<number | undefined>;
	label: Reactive<string>;
	icon?: Slot;
	class?: Reactive<string>;
}

/** The section's title, with its count. */
export const QueueSectionLabel = component<QueueSectionLabelProps>((props) =>
	TraceLine({
		class: props.class,
		children: html`${props.icon === undefined ? null : TraceIcon({ children: props.icon })}${TraceTitle(
			{
				children: () => {
					const count = read(props.count);
					const label = read(props.label);
					return count === undefined ? label : `${count} ${label}`;
				},
			},
		)}`,
	}),
);

export interface QueueSectionContentProps {
	/** A `QueueList`. */
	children?: Slot;
	/** On the indented box. */
	class?: Reactive<string>;
}

export const QueueSectionContent = component<QueueSectionContentProps>(
	(props) =>
		TraceCollapsibleContent({ class: props.class, children: props.children }),
);

export interface QueueListProps {
	/** The `QueueItem`s. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The todos, as a list spaced like a Trace. */
export const QueueList = component<QueueListProps>(
	(props) =>
		html`<ul
			data-slot="queue-list"
			class="${() => cn("flex w-full min-w-0 flex-col gap-2", read(props.class))}"
		>${slot(props.children)}</ul>`,
);

export interface QueueItemProps {
	/** The line: an indicator, the content, a description, actions. */
	children?: Slot;
	/** `running` shimmers the todo being done, `pending` dims it. */
	status?: Reactive<TraceStatus | undefined>;
	/** Under the line: a `QueueItemAttachment`. */
	attachment?: Slot;
	class?: Reactive<string>;
}

/** One todo. */
export const QueueItem = component<QueueItemProps>(
	(props) =>
		html`<li
			data-slot="queue-item"
			class="${() => cn("group/queue-item flex min-w-0 flex-col gap-1", read(props.class))}"
		>${TraceLine({ status: props.status, class: "w-full", children: props.children })}${slot(
			props.attachment,
		)}</li>`,
);

export interface QueueItemIndicatorProps {
	/** Picks the glyph: a check when done, an empty circle otherwise. */
	completed?: Reactive<boolean>;
	/** Another glyph, such as one for the todo in progress. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The todo's glyph. */
export const QueueItemIndicator = component<QueueItemIndicatorProps>((props) =>
	TraceIcon({
		class: props.class,
		children:
			props.children ??
			(() =>
				readOr(props.completed, false) ? CircleCheckIcon() : CircleIcon()),
	}),
);

export interface QueueItemTextProps {
	children?: Slot;
	/** Strikes the text through, as Vercel's does for a todo that is done. */
	completed?: Reactive<boolean>;
	class?: Reactive<string>;
}

/** What the todo is, cut to one line. */
export const QueueItemContent = component<QueueItemTextProps>((props) =>
	TraceTitle({
		class: () =>
			cn(readOr(props.completed, false) && "line-through", read(props.class)),
		children: props.children,
	}),
);

/** A detail after the todo. */
export const QueueItemDescription = component<QueueItemTextProps>((props) =>
	TraceDescription({
		class: () =>
			cn(readOr(props.completed, false) && "line-through", read(props.class)),
		children: props.children,
	}),
);

/** The todo's buttons, at the end of its line. */
export const QueueItemActions = styledSpan(
	"queue-item-actions",
	"ml-auto flex shrink-0 items-center gap-1",
);

export interface QueueItemActionProps {
	/** The glyph. */
	children?: Slot;
	/** The button's name, read by a screen reader. */
	label: Reactive<string>;
	onClick?: (event: MouseEvent) => void;
	disabled?: Reactive<boolean>;
	class?: Reactive<string>;
}

/**
 * One button. It shows when the todo is hovered or holds the focus, and
 * always on a touch screen, which cannot hover.
 */
export const QueueItemAction = component<QueueItemActionProps>((props) =>
	Button({
		variant: "ghost",
		size: "icon-xs",
		label: props.label,
		onClick: props.onClick,
		disabled: props.disabled,
		class: () =>
			cn(
				"text-muted-foreground opacity-0 transition-opacity group-focus-within/queue-item:opacity-100 group-hover/queue-item:opacity-100 pointer-coarse:opacity-100",
				read(props.class),
			),
		children: props.children,
	}),
);

export interface QueueItemAttachmentProps {
	/** `QueueItemImage`s and `QueueItemFile`s. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The files and images attached to a todo, under its line. */
export const QueueItemAttachment = component<QueueItemAttachmentProps>(
	(props) =>
		html`<div
			data-slot="queue-item-attachment"
			class="${() => cn("ml-6 flex flex-wrap gap-2", read(props.class))}"
		>${slot(props.children)}</div>`,
);

export interface QueueItemImageProps {
	src: Reactive<string>;
	/** Empty by default: the todo's text says what it is. */
	alt?: Reactive<string>;
	class?: Reactive<string>;
}

/** An attached image, as a thumbnail. */
export const QueueItemImage = component<QueueItemImageProps>(
	(props) =>
		html`<img
			data-slot="queue-item-image"
			src="${() => read(props.src)}"
			alt="${() => readOr(props.alt, "")}"
			width="32"
			height="32"
			class="${() => cn("size-8 rounded border object-cover", read(props.class))}"
		/>`,
);

export interface QueueItemFileProps {
	/** The file name, cut when long. */
	children?: Slot;
	class?: Reactive<string>;
}

/** An attached file, by name. */
export const QueueItemFile = component<QueueItemFileProps>(
	(props) =>
		html`<span
			data-slot="queue-item-file"
			class="${() => cn("flex items-center gap-1 rounded border bg-muted px-2 py-1 text-xs", read(props.class))}"
		>${PaperclipIcon({ class: "size-3" })}<span class="max-w-[100px] truncate">${slot(
			props.children,
		)}</span></span>`,
);

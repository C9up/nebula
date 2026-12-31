/**
 * Timeline — dated events along a line, one node per event.
 *
 *   Timeline({ children: html`
 *     ${TimelineGroup({ label: "Today", children: html`
 *       ${TimelineItem({ state: "current", children: html`
 *         ${TimelineIndicator()}${TimelineSeparator()}
 *         ${TimelineHeader({ children: html`
 *           ${TimelineTitle({ children: "Outage" })}
 *           ${TimelineTime({ dateTime: "2026-12-20T14:05", children: "14:05" })}
 *         ` })}
 *         ${TimelineContent({ children: "…" })}
 *       ` })}
 *     ` })}
 *   ` })
 *
 * The parts and their names are origin-ui's, the date being `TimelineTime`;
 * `TimelineGroup`, one day and its heading, is nebula's. The root is an `<ol>`
 * and a group is one of its `<li>`, holding the day's own `<ol>`.
 *
 * Nothing is shared through context: orientation and the place of the time are
 * data attributes on the root, and the layout is CSS. So the parts can be
 * written as values or in functions, and the server's page is already the
 * final one.
 *
 * Vertical, the root is a grid whose columns (time, rail, body) the groups and
 * items take by subgrid: the longest time sets the width of the column for
 * every event, across days.
 *
 * The line is drawn by each item's `TimelineSeparator`, from the centre of its
 * node to the centre of the next: the last item's is hidden, so the line never
 * passes the first node or the last. A group after the first bridges the
 * height of its own heading.
 */

import { component, html } from "@c9up/aurora";
import { Marker, MarkerContent } from "../atoms/Marker.js";
import type { Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { type Reactive, read, readOr } from "../lib/props.js";

/** Where an event stands: past, happening now, to come, or set aside. */
export type TimelineState = "completed" | "current" | "upcoming" | "muted";

export type TimelineOrientation = "vertical" | "horizontal";

/** The time beside the line, or under the title. */
export type TimelineTimePosition = "left" | "below";

export interface TimelinePartProps {
	children?: Slot;
	class?: Reactive<string>;
}

export interface TimelineProps extends TimelinePartProps {
	/** Default `"vertical"`. */
	orientation?: Reactive<TimelineOrientation>;
	/**
	 * `"left"` of the line (above it when horizontal), or `"below"` the title,
	 * for a time written in the header. Default `"left"`.
	 */
	timePosition?: Reactive<TimelineTimePosition>;
	/** The list's accessible name. */
	label?: Reactive<string>;
}

export const Timeline = component<TimelineProps>(
	(props) =>
		html`<ol
			data-slot="timeline"
			data-orientation="${() => readOr(props.orientation, "vertical")}"
			data-time-position="${() => readOr(props.timePosition, "left")}"
			aria-label="${() => read(props.label)}"
			class="${() =>
				cn(
					"group/timeline m-0 w-full list-none p-0",
					"data-[orientation=vertical]:grid data-[orientation=vertical]:content-start data-[orientation=vertical]:gap-x-3",
					"data-[orientation=vertical]:data-[time-position=left]:grid-cols-[[time]_max-content_[rail]_2rem_[body]_minmax(0,1fr)]",
					"data-[orientation=vertical]:data-[time-position=below]:grid-cols-[[rail]_2rem_[body]_minmax(0,1fr)]",
					"data-[orientation=horizontal]:flex data-[orientation=horizontal]:flex-row data-[orientation=horizontal]:overflow-x-auto",
					// Nothing to join above the first node, or below the last.
					"[&>li[data-slot=timeline-group]:first-child>[data-slot=timeline-group-line]]:hidden",
					"[&>li:last-child>[data-slot=timeline-separator]]:hidden",
					"[&>li:last-child>ol>li:last-child>[data-slot=timeline-separator]]:hidden",
					"[&>li[data-slot=timeline-item]:last-child]:pb-0",
					"[&>li:last-child>ol>li[data-slot=timeline-item]:last-child]:pb-0",
					read(props.class),
				)}"
		>${slot(props.children)}</ol>`,
);

export interface TimelineGroupProps extends TimelinePartProps {
	/** The heading, a day most often. */
	label: Slot;
	/** The heading's level. Default `2`, above the titles' `<h3>`. */
	level?: number;
}

/** One day: a heading drawn as a `Marker`, and the list it names. */
export const TimelineGroup = component<TimelineGroupProps>((props) => {
	const id = uid("timeline-group");
	return html`<li
		data-slot="timeline-group"
		class="${() =>
			cn(
				"relative min-w-0 group-data-[orientation=vertical]/timeline:col-span-full group-data-[orientation=vertical]/timeline:grid group-data-[orientation=vertical]/timeline:grid-cols-subgrid group-data-[orientation=horizontal]/timeline:flex group-data-[orientation=horizontal]/timeline:shrink-0 group-data-[orientation=horizontal]/timeline:flex-col",
				read(props.class),
			)}"
	><span
			data-slot="timeline-group-line"
			aria-hidden="true"
			class="pointer-events-none absolute inset-x-0 top-0 -bottom-4 mx-auto hidden w-px bg-border group-data-[orientation=vertical]/timeline:col-[rail/span_1] group-data-[orientation=vertical]/timeline:row-[1/2] group-data-[orientation=vertical]/timeline:block"
		></span><div
			data-slot="timeline-group-heading"
			id="${id}"
			role="heading"
			aria-level="${String(props.level ?? 2)}"
			class="pb-4 group-data-[orientation=horizontal]/timeline:pe-6 group-data-[orientation=vertical]/timeline:col-[body/-1] group-data-[orientation=vertical]/timeline:row-start-1"
		>${Marker({
			variant: "separator",
			// In a heading: a live region would announce each day.
			role: "none",
			children: MarkerContent({ children: props.label }),
		})}</div><ol
			data-slot="timeline-list"
			aria-labelledby="${id}"
			class="m-0 list-none p-0 group-data-[orientation=horizontal]/timeline:flex group-data-[orientation=horizontal]/timeline:flex-row group-data-[orientation=vertical]/timeline:col-span-full group-data-[orientation=vertical]/timeline:grid group-data-[orientation=vertical]/timeline:grid-cols-subgrid"
		>${slot(props.children)}</ol></li>`;
});

export interface TimelineItemProps extends TimelinePartProps {
	/** Written to `data-state`. Default `"completed"`. */
	state?: Reactive<TimelineState>;
	/**
	 * Read before the event by a screen reader. Default `"Upcoming"` for an
	 * upcoming one and nothing otherwise; the current one has `aria-current`.
	 */
	stateLabel?: Reactive<string>;
}

export const TimelineItem = component<TimelineItemProps>((props) => {
	const state = (): TimelineState => readOr(props.state, "completed");
	const stateLabel = (): string =>
		read(props.stateLabel) ?? (state() === "upcoming" ? "Upcoming" : "");

	return html`<li
		data-slot="timeline-item"
		data-state="${state}"
		aria-current="${() => (state() === "current" ? "true" : undefined)}"
		class="${() =>
			cn(
				"group/timeline-item relative min-w-0 data-[state=muted]:text-muted-foreground data-[state=upcoming]:text-muted-foreground",
				"group-data-[orientation=vertical]/timeline:col-span-full group-data-[orientation=vertical]/timeline:grid group-data-[orientation=vertical]/timeline:grid-cols-subgrid group-data-[orientation=vertical]/timeline:content-start group-data-[orientation=vertical]/timeline:pb-8",
				"group-data-[orientation=horizontal]/timeline:flex group-data-[orientation=horizontal]/timeline:w-48 group-data-[orientation=horizontal]/timeline:shrink-0 group-data-[orientation=horizontal]/timeline:flex-col group-data-[orientation=horizontal]/timeline:items-start group-data-[orientation=horizontal]/timeline:pe-6",
				// Room for the time above the line.
				"group-data-[orientation=horizontal]/timeline:group-data-[time-position=left]/timeline:pt-6",
				read(props.class),
			)}"
	><span data-slot="timeline-state" class="sr-only">${stateLabel}</span> ${slot(props.children)}</li>`;
});

/**
 * The node: a dot shaped by the item's state, or the icon or avatar given.
 * Decorative: who and what belong in the title.
 */
export const TimelineIndicator = component<TimelinePartProps>((props) => {
	// Each state has its own shape, so none rests on colour alone.
	const mark =
		props.children === undefined
			? cn(
					"block size-3 rounded-full border-2 border-primary bg-primary",
					"group-data-[state=current]/timeline-item:size-4 group-data-[state=current]/timeline-item:bg-background group-data-[state=current]/timeline-item:ring-4 group-data-[state=current]/timeline-item:ring-primary/25",
					"group-data-[state=upcoming]/timeline-item:border-dashed group-data-[state=upcoming]/timeline-item:border-muted-foreground group-data-[state=upcoming]/timeline-item:bg-background",
					"group-data-[state=muted]/timeline-item:size-2 group-data-[state=muted]/timeline-item:border-muted-foreground group-data-[state=muted]/timeline-item:bg-muted-foreground",
				)
			: cn(
					"flex size-8 items-center justify-center overflow-hidden rounded-full border-2 border-primary bg-background text-foreground *:data-[slot=avatar]:size-full [&_svg:not([class*='size-'])]:size-4",
					"group-data-[state=current]/timeline-item:ring-4 group-data-[state=current]/timeline-item:ring-primary/25",
					"group-data-[state=upcoming]/timeline-item:border-dashed group-data-[state=upcoming]/timeline-item:border-muted-foreground group-data-[state=upcoming]/timeline-item:text-muted-foreground",
					"group-data-[state=muted]/timeline-item:border-transparent group-data-[state=muted]/timeline-item:bg-muted group-data-[state=muted]/timeline-item:text-muted-foreground group-data-[state=muted]/timeline-item:grayscale",
				);

	return html`<span
		data-slot="timeline-indicator"
		aria-hidden="true"
		class="${() =>
			cn(
				"relative z-10 flex size-8 shrink-0 items-center justify-center group-data-[orientation=horizontal]/timeline:order-first group-data-[orientation=vertical]/timeline:col-[rail/span_1] group-data-[orientation=vertical]/timeline:row-start-1",
				read(props.class),
			)}"
	><span data-slot="timeline-mark" class="${mark}">${slot(props.children)}</span></span>`;
});

/** The line from this item's node to the next one's. */
export const TimelineSeparator = component<{ class?: Reactive<string> }>(
	(props) =>
		html`<span
			data-slot="timeline-separator"
			aria-hidden="true"
			class="${() =>
				cn(
					"pointer-events-none absolute bg-border",
					"group-data-[orientation=vertical]/timeline:col-[rail/span_1] group-data-[orientation=vertical]/timeline:inset-x-0 group-data-[orientation=vertical]/timeline:top-4 group-data-[orientation=vertical]/timeline:-bottom-4 group-data-[orientation=vertical]/timeline:mx-auto group-data-[orientation=vertical]/timeline:w-px",
					"group-data-[orientation=horizontal]/timeline:start-4 group-data-[orientation=horizontal]/timeline:-end-4 group-data-[orientation=horizontal]/timeline:top-4 group-data-[orientation=horizontal]/timeline:h-px",
					"group-data-[orientation=horizontal]/timeline:group-data-[time-position=left]/timeline:top-10",
					read(props.class),
				)}"
		></span>`,
);

/** The title, and the time written with it. */
export const TimelineHeader = component<TimelinePartProps>(
	(props) =>
		html`<div
			data-slot="timeline-header"
			class="${() =>
				cn(
					"flex min-w-0 flex-col items-start",
					"group-data-[orientation=vertical]/timeline:col-[body/-1] group-data-[orientation=vertical]/timeline:row-start-1",
					"group-data-[time-position=below]/timeline:*:data-[slot=timeline-time]:order-last",
					// Beside the line: the header spans the columns, so that the time in
					// it reaches the time column.
					"group-data-[orientation=vertical]/timeline:group-data-[time-position=left]/timeline:col-span-full group-data-[orientation=vertical]/timeline:group-data-[time-position=left]/timeline:grid group-data-[orientation=vertical]/timeline:group-data-[time-position=left]/timeline:grid-cols-subgrid",
					"group-data-[orientation=vertical]/timeline:group-data-[time-position=left]/timeline:[&>:not([data-slot=timeline-time])]:col-[body/-1]",
					read(props.class),
				)}"
		>${slot(props.children)}</div>`,
);

export interface TimelineTimeProps extends TimelinePartProps {
	/** The machine-readable moment, for `<time datetime>`. */
	dateTime: Reactive<string>;
}

export const TimelineTime = component<TimelineTimeProps>(
	(props) =>
		html`<time
			data-slot="timeline-time"
			datetime="${() => read(props.dateTime)}"
			class="${() =>
				cn(
					"block text-xs leading-5 text-muted-foreground tabular-nums",
					"group-data-[orientation=vertical]/timeline:group-data-[time-position=left]/timeline:col-[time/span_1] group-data-[orientation=vertical]/timeline:group-data-[time-position=left]/timeline:row-start-1 group-data-[orientation=vertical]/timeline:group-data-[time-position=left]/timeline:justify-self-end group-data-[orientation=vertical]/timeline:group-data-[time-position=left]/timeline:pt-1.5 group-data-[orientation=vertical]/timeline:group-data-[time-position=left]/timeline:whitespace-nowrap",
					"group-data-[orientation=vertical]/timeline:group-data-[time-position=below]/timeline:col-[body/-1]",
					"group-data-[orientation=horizontal]/timeline:group-data-[time-position=left]/timeline:absolute group-data-[orientation=horizontal]/timeline:group-data-[time-position=left]/timeline:start-0 group-data-[orientation=horizontal]/timeline:group-data-[time-position=left]/timeline:top-0 group-data-[orientation=horizontal]/timeline:group-data-[time-position=left]/timeline:whitespace-nowrap",
					read(props.class),
				)}"
		>${slot(props.children)}</time> `,
);

export interface TimelineTitleProps extends TimelinePartProps {
	/** A heading level other than the `<h3>`'s own. */
	level?: number;
}

export const TimelineTitle = component<TimelineTitleProps>(
	(props) =>
		html`<h3
			data-slot="timeline-title"
			aria-level="${props.level === undefined ? undefined : String(props.level)}"
			class="${() =>
				cn(
					"m-0 pt-1.5 text-sm leading-5 font-medium group-data-[orientation=vertical]/timeline:col-[body/-1]",
					read(props.class),
				)}"
		>${slot(props.children)}</h3> `,
);

export const TimelineContent = component<TimelinePartProps>(
	(props) =>
		html`<div
			data-slot="timeline-content"
			class="${() =>
				cn(
					"min-w-0 pt-1 text-sm text-muted-foreground group-data-[orientation=vertical]/timeline:col-[body/-1]",
					read(props.class),
				)}"
		>${slot(props.children)}</div>`,
);

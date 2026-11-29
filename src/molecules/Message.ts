/**
 * Message — one turn in a conversation.
 *
 * Avatar, author, timestamp and a `Bubble`, laid out in reading order and
 * mirrored for an outgoing turn. `align: "end"` uses `flex-row-reverse`, so
 * the avatar moves to the inline end and the whole row follows the writing
 * direction — the same logical treatment as the bubble itself.
 *
 * The timestamp is a `<time datetime>`, always. The visible text is formatted
 * for the reader and may be relative ("2 min ago"), which a machine cannot
 * parse; `datetime` carries the ISO instant alongside it so a screen reader,
 * a scraper or a copy-paste keeps the real value.
 *
 * `role="article"` groups the parts, so a screen reader announces the author
 * once rather than reading a loose avatar, a name, a time and a paragraph as
 * four unrelated things.
 *
 * Or the children ARE the parts, as shadcn writes them — `MessageAvatar`,
 * `MessageContent` holding `Bubble`s, `MessageFooter` — and the root lays out
 * only what it is given. That is the reading whenever none of the shorthand's
 * own props is set and the children are not plain text; `composed` forces
 * either reading.
 */

import { component, html } from "@c9up/aurora";
import { Avatar, AvatarFallback, AvatarImage } from "../atoms/Avatar.js";
import type { Child } from "../lib/children.js";
import { type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { type Reactive, read } from "../lib/props.js";
import { styledDiv } from "../lib/styled.js";
import { Bubble, type BubbleProps, type BubbleReaction } from "./Bubble.js";

/** A run of messages, stacked. */
export const MessageGroup = styledDiv(
	"message-group",
	"flex min-w-0 flex-col gap-2",
);

/** The avatar's frame; it rises to the bubble when a footer sits under it. */
export const MessageAvatar = styledDiv(
	"message-avatar",
	"flex w-fit min-w-8 shrink-0 items-center justify-center self-end overflow-hidden rounded-full bg-muted group-has-data-[slot=message-footer]/message:-translate-y-8",
);

/** The column holding the header, the bubble and the footer. */
export const MessageContent = styledDiv(
	"message-content",
	"flex w-full min-w-0 flex-col gap-2.5 wrap-break-word group-data-[align=end]/message:*:data-slot:self-end",
);

/** The line above the bubble: the author's name. */
export const MessageHeader = styledDiv(
	"message-header",
	"flex max-w-full min-w-0 items-center px-3 text-xs font-medium text-muted-foreground group-has-data-[variant=ghost]/message:px-0",
);

/** The line under the bubble: the time or a status. */
export const MessageFooter = styledDiv(
	"message-footer",
	"flex max-w-full min-w-0 items-center px-3 text-xs font-medium text-muted-foreground group-has-data-[variant=ghost]/message:px-0 group-data-[align=end]/message:justify-end",
);

export interface MessageProps {
	/** The turn's content. Rendered inside a `Bubble`, unless `composed`. */
	children?: Slot;
	/**
	 * `true`: the children are the message's parts, as in shadcn, and nothing
	 * is built from the other props but `align` and `class`. `false`: the
	 * shorthand, always. Left out, the parts reading applies when no shorthand
	 * prop is set and the children are not plain text.
	 */
	composed?: boolean;
	author?: Child;
	avatarSrc?: string;
	/** Initials, when there is no picture. */
	avatarFallback?: Child;
	/** A `Date`, or an ISO string. Rendered as `<time datetime>`. */
	timestamp?: Date | string;
	/** How the timestamp reads. Defaults to a short local time. */
	formatTime?: (date: Date) => string;
	/** `"end"` for the current user's own turn. */
	align?: BubbleProps["align"];
	variant?: BubbleProps["variant"];
	reactions?: readonly BubbleReaction[];
	/** `Attachment`s, under the bubble. */
	attachments?: Slot;
	/** Shown under the bubble in place of a timestamp — "Sending…", "Failed". */
	status?: Child;
	class?: Reactive<string>;
}

/** Accept both shapes without making every caller construct a `Date`. */
/** No shorthand prop set, and children that are more than text. */
function readsAsParts(props: MessageProps): boolean {
	const shorthand =
		props.author !== undefined ||
		props.avatarSrc !== undefined ||
		props.avatarFallback !== undefined ||
		props.timestamp !== undefined ||
		props.status !== undefined ||
		props.reactions !== undefined ||
		props.attachments !== undefined ||
		props.variant !== undefined;
	if (shorthand) return false;
	const content = props.children;
	return (
		content !== undefined &&
		typeof content !== "string" &&
		typeof content !== "number" &&
		typeof content !== "function"
	);
}

function asDate(value: Date | string): Date | undefined {
	const date = value instanceof Date ? value : new Date(value);
	return Number.isNaN(date.getTime()) ? undefined : date;
}

export const Message = component<MessageProps>((props) => {
	const outgoing = props.align === "end";
	const rootClass = (): string =>
		cn(
			"group/message relative flex w-full min-w-0 gap-2 text-sm data-[align=end]:flex-row-reverse",
			read(props.class),
		);
	if (props.composed ?? readsAsParts(props)) {
		return html`<div
			data-slot="message"
			role="article"
			data-align="${outgoing ? "end" : "start"}"
			class="${rootClass}"
		>${slot(props.children)}</div>`;
	}
	const time =
		props.timestamp === undefined ? undefined : asDate(props.timestamp);
	const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

	const hasAvatar =
		props.avatarSrc !== undefined || props.avatarFallback !== undefined;

	return html`<div
		data-slot="message"
		role="article"
		data-align="${outgoing ? "end" : "start"}"
		class="${rootClass}"
	>
		${
			hasAvatar
				? MessageAvatar({
						children: Avatar({
							children: () =>
								html`${AvatarImage({
									src: props.avatarSrc,
									alt: typeof props.author === "string" ? props.author : "",
								})}${AvatarFallback({ children: props.avatarFallback })}`,
						}),
					})
				: null
		}
		${MessageContent({
			children: html`${
				props.author === undefined
					? null
					: MessageHeader({
							children: html`<span data-slot="message-author">${props.author}</span>`,
						})
			}
			${Bubble({
				variant: props.variant,
				align: props.align,
				reactions: props.reactions,
				children: props.children,
			})}
			${
				props.attachments === undefined
					? null
					: html`<div data-slot="message-attachments" class="flex flex-wrap gap-2">
						${slot(props.attachments)}
					</div>`
			}
			${renderFooter(props, time, timeFormat)}`,
		})}
	</div>`;
});

function renderFooter(
	props: MessageProps,
	time: Date | undefined,
	timeFormat: Intl.DateTimeFormat,
): Child {
	if (props.status !== undefined) {
		return MessageFooter({
			children: html`<span data-slot="message-status">${props.status}</span>`,
		});
	}
	if (time === undefined) return null;
	return MessageFooter({
		children: html`<time
			data-slot="message-time"
			datetime="${time.toISOString()}"
			class="tabular-nums"
		>${(props.formatTime ?? ((date: Date) => timeFormat.format(date)))(time)}</time>`,
	});
}

/**
 * Conversation — the thread of a chat with an agent, on Message Scroller.
 *
 *   Conversation({ children: () => html`
 *     ${ConversationContent({ busy, children: each(messages, (m) => m.id, (m) =>
 *       MessageScrollerItem({ messageId: m().id, scrollAnchor: m().role === "user", children: … })) })}
 *     ${ConversationScrollButton({})}
 *   ` })
 *
 * The person's turn is the scroll anchor: a new question settles near the
 * top of the view and the reply streams in under it, instead of the view
 * chasing the bottom. While the reader stays at the live edge, `autoScroll`
 * follows the reply; scrolling up stops that, and the scroll button brings
 * them back.
 *
 * The part names and props follow Vercel's AI Elements (`conversation.tsx`,
 * Copyright 2023 Vercel, Inc., Apache License 2.0). Changed here, as shadcn's
 * page does: the parts render nebula's Message Scroller instead of
 * `use-stick-to-bottom`, and the empty state is nebula's Empty.
 */

import { component, html } from "@c9up/aurora";
import { Button, type ButtonVariants } from "../atoms/Button.js";
import { type Child, type Parts, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { DownloadIcon } from "../lib/icons.js";
import { type Reactive, read } from "../lib/props.js";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "../molecules/Empty.js";
import {
	MessageScroller,
	MessageScrollerButton,
	type MessageScrollerButtonProps,
	MessageScrollerContent,
	type MessageScrollerDefaultScrollPosition,
	MessageScrollerProvider,
	MessageScrollerViewport,
} from "./MessageScroller.js";

export interface ConversationProps {
	/** Follow the reply while the reader is at the end. Default `true`. */
	autoScroll?: boolean;
	/** Where a thread opened with messages starts. Default `"end"`. */
	defaultScrollPosition?: MessageScrollerDefaultScrollPosition;
	/** How much of the turn before an anchor stays in view, in px. Default `64`. */
	scrollPreviousItemPeek?: number;
	/** The content and the buttons, in a `() =>`. */
	children?: Parts;
	class?: Reactive<string>;
}

/** The scroller and its state. Fills its parent's height. */
export const Conversation = component<ConversationProps>((props) =>
	MessageScrollerProvider({
		autoScroll: props.autoScroll ?? true,
		defaultScrollPosition: props.defaultScrollPosition,
		scrollPreviousItemPeek: props.scrollPreviousItemPeek,
		children: () =>
			MessageScroller({
				class: () => cn("flex-1", read(props.class)),
				children: props.children?.(),
			}),
	}),
);

export interface ConversationContentProps {
	/** The messages, each in a `MessageScrollerItem`. */
	children?: Slot;
	/** The scrolling region's name. Default `"Messages"`. */
	label?: string;
	/** `aria-busy` on the log while a reply streams. */
	busy?: Reactive<boolean>;
	/** The log's classes: the gap between turns and the padding. */
	class?: Reactive<string>;
}

/** The scrolling region and the log of messages inside it. */
export const ConversationContent = component<ConversationContentProps>(
	(props) =>
		MessageScrollerViewport({
			label: props.label,
			children: MessageScrollerContent({
				busy: props.busy,
				class: props.class,
				children: props.children,
			}),
		}),
);

export interface ConversationEmptyStateProps {
	/** Default `"No messages yet"`. */
	title?: Slot;
	/** Default `"Start a conversation to see messages here"`. */
	description?: Slot;
	/** An icon, in Empty's icon tile. */
	icon?: Child;
	/** Replaces the title, the description and the icon. */
	children?: Slot;
	class?: Reactive<string>;
}

/** What the thread shows before the first message. */
export const ConversationEmptyState = component<ConversationEmptyStateProps>(
	(props) =>
		Empty({
			class: () => cn("h-full", read(props.class)),
			children:
				props.children ??
				EmptyHeader({
					children: html`
						${
							props.icon === undefined
								? null
								: EmptyMedia({ variant: "icon", children: props.icon })
						}
						${EmptyTitle({ children: props.title ?? "No messages yet" })}
						${
							props.description === null
								? null
								: EmptyDescription({
										children:
											props.description ??
											"Start a conversation to see messages here",
									})
						}
					`,
				}),
		}),
);

/** Back to the newest message, shown while there is more below. */
export const ConversationScrollButton = component<MessageScrollerButtonProps>(
	(props) => MessageScrollerButton(props),
);

/** A message, in the shape of the AI SDK's `UIMessage`, or plain text. */
export interface ConversationMessage {
	readonly role: string;
	readonly text?: string;
	readonly parts?: readonly { readonly type: string; readonly text?: string }[];
}

/** The text of a message: its `text` parts joined, or its `text`. */
function getMessageText(message: ConversationMessage): string {
	if (message.parts === undefined) return message.text ?? "";
	return message.parts
		.filter((part) => part.type === "text")
		.map((part) => part.text ?? "")
		.join("");
}

function defaultFormatMessage(message: ConversationMessage): string {
	const role = message.role.charAt(0).toUpperCase() + message.role.slice(1);
	return `**${role}:** ${getMessageText(message)}`;
}

/** The conversation as Markdown, one paragraph per message. */
export function messagesToMarkdown(
	messages: readonly ConversationMessage[],
	formatMessage: (
		message: ConversationMessage,
		index: number,
	) => string = defaultFormatMessage,
): string {
	return messages
		.map((message, index) => formatMessage(message, index))
		.join("\n\n");
}

export interface ConversationDownloadProps {
	messages: Reactive<readonly ConversationMessage[]>;
	/** Default `"conversation.md"`. */
	filename?: string;
	formatMessage?: (message: ConversationMessage, index: number) => string;
	/** The button's hidden name. Default `"Download conversation"`. */
	label?: string;
	/** Replaces the download icon. */
	children?: Slot;
	/** Default `"outline"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"icon"`. */
	size?: ButtonVariants["size"];
	class?: Reactive<string>;
}

/** Saves the conversation as a Markdown file. Sits in the top corner. */
export const ConversationDownload = component<ConversationDownloadProps>(
	(props) => {
		function download(): void {
			const markdown = messagesToMarkdown(
				read(props.messages),
				props.formatMessage,
			);
			const blob = new Blob([markdown], { type: "text/markdown" });
			const url = URL.createObjectURL(blob);
			const link = document.createElement("a");
			link.href = url;
			link.download = props.filename ?? "conversation.md";
			document.body.append(link);
			link.click();
			link.remove();
			URL.revokeObjectURL(url);
		}
		return Button({
			variant: props.variant ?? "outline",
			size: props.size ?? "icon",
			label: props.label ?? "Download conversation",
			class: () =>
				cn(
					"absolute top-4 right-4 rounded-full dark:bg-background dark:hover:bg-muted",
					read(props.class),
				),
			onClick: download,
			children:
				props.children === undefined ? DownloadIcon() : slot(props.children),
		});
	},
);

/**
 * MessageQueue — the messages that wait for a reply to end.
 *
 *   MessageQueue({ label: "Waiting messages", returnFocus: () => field, children: html`
 *     ${MessageQueueHeader({ children: "Sent after this reply" })}
 *     ${MessageQueueList({ children: each(messages, (m) => m.id, (message) => MessageQueueItem({
 *       children: () => html`
 *         ${MessageQueueItemContent({ children: () => message().text })}
 *         ${MessageQueueItemActions({ children: html`
 *           ${MessageQueueItemSend({ onClick: () => send(message().id) })}
 *           ${MessageQueueItemEdit({ onClick: () => edit(message().id) })}
 *           ${MessageQueueItemRemove({ onClick: () => remove(message().id) })}
 *         ` })}
 *       `,
 *     })) })}
 *   ` })
 *
 * Not a `Queue`: that one is an agent's todo list, done or not, in sections,
 * with actions that wait for a hover. Here the actions are the point and
 * always show. `QueueItemFile` and `QueueItemImage` draw what is attached.
 *
 * - **The application owns the list.** A button only calls back; the message
 *   leaves when the application takes it out, at once or after a server.
 * - **Focus.** When the button that holds it goes (its message is removed or
 *   locked), the focus goes to the same button of the next message, else of
 *   the previous one, else to `returnFocus()`. A person who went elsewhere
 *   meanwhile is left there.
 * - **Busy.** The buttons are `aria-disabled`, not `disabled`: a disabled
 *   button drops the focus it holds.
 */

import {
	component,
	createContext,
	html,
	inject,
	memo,
	on,
	onMount,
	onUnmount,
	provide,
	ref,
	untrack,
} from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import { type Parts, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { ArrowUpIcon, PencilIcon, XIcon } from "../lib/icons.js";
import { type Reactive, read, readOr } from "../lib/props.js";

const ITEM = '[data-slot="message-queue-item"]';
const ACTION = "[data-message-queue-action]";

const isElement = (value: unknown): value is HTMLElement =>
	value instanceof HTMLElement;

/** The focused button, and where its message stood among the others. */
interface Held {
	readonly item: HTMLElement;
	readonly button: HTMLElement;
	/** The messages of its list, as last seen with it. */
	items: readonly HTMLElement[];
	/** Which button it is: its action, and its rank among those. */
	readonly action: string;
	readonly rank: number;
}

const actionsOf = (item: Element, action: string): HTMLElement[] =>
	[...item.querySelectorAll(ACTION)]
		.filter(isElement)
		.filter((button) => button.dataset.messageQueueAction === action);

const itemsBeside = (item: Element): HTMLElement[] =>
	[...(item.parentElement?.children ?? [])]
		.filter(isElement)
		.filter((other) => other.matches(ITEM));

/** The same button of the next message, else of the previous one. */
function successor(held: Held): HTMLElement | undefined {
	const at = held.items.indexOf(held.item);
	const near = [
		...held.items.slice(at + 1),
		...held.items.slice(0, at).reverse(),
	];
	// A locked message stays without its buttons: the loop passes it.
	for (const item of near) {
		if (!item.isConnected) continue;
		const found = actionsOf(item, held.action)[held.rank];
		if (found !== undefined) return found;
	}
	return undefined;
}

export interface MessageQueueProps {
	/** The section's name. Default `"Queued messages"`. */
	label?: Reactive<string>;
	/**
	 * Where the focus goes when the last message leaves with it, usually the
	 * message field.
	 */
	returnFocus?: () => HTMLElement | null | undefined;
	/** The header, the list, the footer. */
	children?: Slot;
	class?: Reactive<string>;
}

export const MessageQueue = component<MessageQueueProps>((props) => {
	const root = ref<HTMLElement>();
	let held: Held | null = null;

	const isLost = (): boolean => {
		const active = document.activeElement;
		return active === null || active === document.body || !active.isConnected;
	};

	function land(to: HTMLElement | null | undefined): void {
		if (to?.isConnected === true) to.focus();
	}

	/** Runs once the page has changed: is the held button still there? */
	function follow(): void {
		if (held === null) return;
		if (held.button.isConnected) {
			if (held.item.isConnected) held.items = itemsBeside(held.item);
			return;
		}
		const gone = held;
		held = null;
		// A reader who went on to something else is left there.
		if (!isLost()) return;
		// The application may have drawn the message's buttons anew.
		const redrawn = gone.item.isConnected
			? actionsOf(gone.item, gone.action)[gone.rank]
			: undefined;
		land(redrawn ?? successor(gone) ?? props.returnFocus?.());
	}

	function onFocusIn(event: FocusEvent): void {
		const button = event.target;
		if (!isElement(button)) return;
		const item = button.closest<HTMLElement>(ITEM);
		const action = button.dataset.messageQueueAction;
		if (item === null || action === undefined) {
			held = null;
			return;
		}
		const rank = actionsOf(item, action).indexOf(button);
		held = { item, button, items: itemsBeside(item), action, rank };
	}

	// Moving on: the focus lands elsewhere, or a press lands outside the message
	// (on text, which takes no focus).
	on("document", "focusin", (event) => {
		const target = event.target;
		if (target instanceof Node && untrack(root)?.contains(target) !== true)
			held = null;
	});
	on(
		"document",
		"pointerdown",
		(event) => {
			const target = event.target;
			if (target instanceof Node && held?.item.contains(target) !== true)
				held = null;
		},
		{ capture: true },
	);

	onMount(() => {
		const section = untrack(root);
		if (section === null) return;
		const observer = new MutationObserver(follow);
		observer.observe(section, { childList: true, subtree: true });
		return () => observer.disconnect();
	});
	// The application may take the whole queue away with its last message.
	onUnmount(() => {
		if (held === null) return;
		const returnFocus = props.returnFocus;
		held = null;
		queueMicrotask(() => {
			if (isLost()) land(returnFocus?.());
		});
	});

	return html`<section
		ref=${root}
		data-slot="message-queue"
		aria-label="${() => readOr(props.label, "Queued messages")}"
		class="${() =>
			cn(
				"flex w-full min-w-0 flex-col gap-2 rounded-xl bg-card p-3 text-sm text-card-foreground ring-1 ring-foreground/10",
				read(props.class),
			)}"
		@focusin="${onFocusIn}"
	>${slot(props.children)}</section>`;
});

export interface MessageQueuePartProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** What the messages wait for. A change is announced. */
export const MessageQueueHeader = component<MessageQueuePartProps>(
	(props) => html`<p
		data-slot="message-queue-header"
		aria-live="polite"
		class="${() => cn("text-xs text-muted-foreground", read(props.class))}"
	>${slot(props.children)}</p>`,
);

/** The messages. It scrolls past `max-h-48`. */
export const MessageQueueList = component<MessageQueuePartProps>(
	(props) => html`<ul
		data-slot="message-queue-list"
		class="${() => cn("flex max-h-48 min-w-0 flex-col gap-2 overflow-y-auto p-0.5", read(props.class))}"
	>${slot(props.children)}</ul>`,
);

interface ItemState {
	readonly busy: () => boolean;
	readonly locked: () => boolean;
}

const ItemContext = createContext<ItemState | undefined>(
	"MessageQueueItem",
	undefined,
);

function useItem(part: string): ItemState {
	const item = inject(ItemContext);
	if (item === undefined) {
		throw new Error(`${part} must be used within MessageQueueItem.`);
	}
	return item;
}

export interface MessageQueueItemProps {
	/** Something is being done with it: its buttons are disabled. */
	busy?: Reactive<boolean>;
	/** Already handed to the agent: it has no buttons. */
	locked?: Reactive<boolean>;
	/** The content, the description, the attachments, the actions, in `() =>`. */
	children?: Parts;
	class?: Reactive<string>;
}

/** One waiting message. */
export const MessageQueueItem = component<MessageQueueItemProps>((props) => {
	const state: ItemState = {
		busy: () => readOr(props.busy, false),
		// Quiet when unchanged: the buttons are not drawn anew, under the focus,
		// each time the message changes.
		locked: memo(() => readOr(props.locked, false)),
	};
	provide<ItemState | undefined>(ItemContext, state);
	return html`<li
		data-slot="message-queue-item"
		aria-busy="${() => (state.busy() ? "true" : undefined)}"
		data-locked="${() => (state.locked() ? "" : undefined)}"
		class="${() =>
			cn(
				"grid min-w-0 shrink-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-1",
				read(props.class),
			)}"
	>${props.children?.()}</li>`;
});

/** The message, cut after two lines. */
export const MessageQueueItemContent = component<MessageQueuePartProps>(
	(props) => html`<p
		data-slot="message-queue-item-content"
		class="${() => cn("col-start-1 line-clamp-2 wrap-anywhere", read(props.class))}"
	>${slot(props.children)}</p>`,
);

export interface MessageQueueItemDescriptionProps
	extends MessageQueuePartProps {
	/** Default `"muted"`; `"destructive"` for an error. */
	tone?: Reactive<"muted" | "destructive">;
}

/** A line under the message, such as why it was not sent. */
export const MessageQueueItemDescription =
	component<MessageQueueItemDescriptionProps>((props) => {
		const tone = () => readOr(props.tone, "muted");
		return html`<p
			data-slot="message-queue-item-description"
			data-tone="${tone}"
			class="${() =>
				cn(
					"col-start-1 text-xs wrap-anywhere",
					tone() === "destructive"
						? "text-destructive"
						: "text-muted-foreground",
					read(props.class),
				)}"
		>${slot(props.children)}</p>`;
	});

/** `QueueItemFile`s and `QueueItemImage`s. */
export const MessageQueueItemAttachments = component<MessageQueuePartProps>(
	(props) => html`<div
		data-slot="message-queue-item-attachments"
		class="${() => cn("col-start-1 flex min-w-0 flex-wrap gap-2", read(props.class))}"
	>${slot(props.children)}</div>`,
);

/** The message's buttons, beside it. A locked message has none. */
export const MessageQueueItemActions = component<MessageQueuePartProps>(
	(props) => {
		const item = useItem("MessageQueueItemActions");
		const box = () => html`<div
			data-slot="message-queue-item-actions"
			class="${() => cn("col-start-2 row-span-3 row-start-1 flex items-center gap-1", read(props.class))}"
		>${slot(props.children)}</div>`;
		return html`${() => (item.locked() ? null : untrack(box))}`;
	},
);

export interface MessageQueueItemActionProps {
	/** The button's name. */
	label: Reactive<string>;
	/** The glyph. */
	children?: Slot;
	/** Not called while the message is busy. */
	onClick?: (event: MouseEvent) => void;
	class?: Reactive<string>;
}

function actionButton(
	action: string,
	item: ItemState,
	props: MessageQueueItemActionProps,
) {
	return html`<button
		type="button"
		data-slot="message-queue-item-${action}"
		data-message-queue-action="${action}"
		aria-label="${() => read(props.label)}"
		aria-disabled="${() => (item.busy() ? "true" : undefined)}"
		class="${() =>
			buttonVariants({
				variant: "ghost",
				size: "icon-sm",
				class: cn(
					"text-muted-foreground aria-disabled:cursor-default aria-disabled:opacity-50 pointer-coarse:size-9",
					read(props.class),
				),
			})}"
		@click="${(event: MouseEvent) => {
			if (!untrack(item.busy)) props.onClick?.(event);
		}}"
	>${slot(props.children)}</button>`;
}

/** A button of the application's own. */
export const MessageQueueItemAction = component<MessageQueueItemActionProps>(
	(props) => actionButton("action", useItem("MessageQueueItemAction"), props),
);

export type MessageQueueItemButtonProps = Omit<
	MessageQueueItemActionProps,
	"label"
> & {
	/** Replaces the default name. */
	label?: Reactive<string>;
};

/** Sends the message now. Named `"Send now"`. */
export const MessageQueueItemSend = component<MessageQueueItemButtonProps>(
	(props) =>
		actionButton("send", useItem("MessageQueueItemSend"), {
			...props,
			label: props.label ?? "Send now",
			children: props.children ?? (() => ArrowUpIcon()),
		}),
);

/** Takes the message back to be changed. Named `"Edit"`. */
export const MessageQueueItemEdit = component<MessageQueueItemButtonProps>(
	(props) =>
		actionButton("edit", useItem("MessageQueueItemEdit"), {
			...props,
			label: props.label ?? "Edit",
			children: props.children ?? (() => PencilIcon()),
		}),
);

/** Removes the message. Named `"Remove"`. */
export const MessageQueueItemRemove = component<MessageQueueItemButtonProps>(
	(props) =>
		actionButton("remove", useItem("MessageQueueItemRemove"), {
			...props,
			label: props.label ?? "Remove",
			children: props.children ?? (() => XIcon()),
		}),
);

/** Buttons for the whole queue. Empty, it takes no room. */
export const MessageQueueFooter = component<MessageQueuePartProps>(
	(props) => html`<div
		data-slot="message-queue-footer"
		class="${() => cn("flex flex-wrap gap-2 empty:hidden", read(props.class))}"
	>${slot(props.children)}</div>`,
);

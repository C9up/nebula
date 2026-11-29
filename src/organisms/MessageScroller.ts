/**
 * MessageScroller — a conversation that stays pinned to the newest message.
 *
 * The whole component is one rule and its exception: **follow the bottom, but
 * never yank the reader.**
 *
 * A chat log that always scrolls to the end is unusable the moment you scroll
 * up to re-read something and a new message arrives. One that never scrolls is
 * unusable in the ordinary case. So the container remembers whether the reader
 * was already at the bottom when the content grew: if they were, it follows; if
 * they had scrolled away, it holds position and offers a button instead.
 *
 * Growth is detected with a `ResizeObserver` on the inner wrapper rather than
 * by counting children. An image finishing its load, a code block wrapping, a
 * streamed reply growing token by token — none of those change the child count,
 * and all of them move the bottom.
 *
 * `atBottom` carries a tolerance because a scroll position is fractional on a
 * scaled display: `scrollTop + clientHeight` lands a fraction short of
 * `scrollHeight` at the true bottom, and an exact comparison would decide the
 * reader had scrolled away when they had not.
 *
 * `role="log"` with `aria-live="polite"`: new turns are announced as they
 * arrive, without interrupting whatever is being read.
 */

import { component, html, onMount, onUnmount, signal } from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import { type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { ChevronDownIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";

/** How far from the true bottom still counts as "at the bottom", in px. */
const BOTTOM_TOLERANCE = 24;

export interface MessageScrollerProps {
	children?: Slot;
	/** Announced as the log's name. */
	label?: string;
	/** The catch-up button's accessible name. Default `"Jump to latest"`. */
	jumpLabel?: string;
	class?: Reactive<string>;
}

export const MessageScroller = component<MessageScrollerProps>((props) => {
	const viewportId = uid("message-scroller");
	const contentId = uid("message-scroller-content");
	const pinned = signal(true);
	/** True while a smooth scroll to the end runs, to fade the scrollbar. */
	const autoscrolling = signal(false);

	function viewport(): HTMLElement | null {
		return document.getElementById(viewportId);
	}

	function isAtBottom(element: HTMLElement): boolean {
		const distance =
			element.scrollHeight - element.scrollTop - element.clientHeight;
		return distance <= BOTTOM_TOLERANCE;
	}

	function scrollToBottom(smooth: boolean): void {
		const element = viewport();
		if (element === null) return;
		element.scrollTo({
			top: element.scrollHeight,
			behavior: smooth ? "smooth" : "auto",
		});
		pinned(true);
		if (smooth && !isAtBottom(element)) autoscrolling(true);
	}

	function onScroll(): void {
		const element = viewport();
		if (element === null) return;
		const atBottom = isAtBottom(element);
		pinned(atBottom);
		if (atBottom) autoscrolling(false);
	}

	function onScrollEnd(): void {
		autoscrolling(false);
	}

	/**
	 * Follow the bottom only if we were already there.
	 *
	 * Read from the `pinned` signal rather than re-measuring: by the time the
	 * observer fires, the content has already grown and the viewport is no
	 * longer at the bottom by definition. The answer has to come from before.
	 */
	function onContentResize(): void {
		if (!pinned()) return;
		scrollToBottom(false);
	}

	let observer: ResizeObserver | undefined;

	onMount(() => {
		const element = viewport();
		if (element === null) return;

		element.addEventListener("scroll", onScroll, { passive: true });
		// A smooth scroll the reader interrupts never reaches the bottom.
		element.addEventListener("scrollend", onScrollEnd, { passive: true });
		// Start at the newest message, without animating there.
		scrollToBottom(false);

		if (typeof ResizeObserver !== "function") return;
		const content = document.getElementById(contentId);
		if (content === null) return;
		observer = new ResizeObserver(onContentResize);
		observer.observe(content);
	});

	onUnmount(() => {
		viewport()?.removeEventListener("scroll", onScroll);
		viewport()?.removeEventListener("scrollend", onScrollEnd);
		observer?.disconnect();
	});

	return html`<div
		data-slot="message-scroller"
		class="${() =>
			cn(
				"group/message-scroller relative flex size-full min-h-0 flex-col overflow-hidden",
				read(props.class),
			)}"
	>
		<div
			data-slot="message-scroller-viewport"
			id="${viewportId}"
			role="log"
			aria-live="polite"
			aria-label="${props.label ?? "Conversation"}"
			tabindex="0"
			data-autoscrolling="${() => (autoscrolling() ? "" : undefined)}"
			class="size-full min-h-0 min-w-0 scroll-fade-b scrollbar-thin scrollbar-gutter-stable overflow-y-auto overscroll-contain contain-content data-autoscrolling:scrollbar-thumb-transparent data-autoscrolling:scrollbar-track-transparent data-pending-scroll:invisible"
		>
			<div
				data-slot="message-scroller-content"
				id="${contentId}"
				class="flex h-max min-h-full flex-col gap-6"
			>${slot(props.children)}</div>
		</div>
		<button
			type="button"
			data-slot="message-scroller-jump"
			data-direction="end"
			data-variant="secondary"
			data-size="icon-sm"
			data-active="${() => (pinned() ? "false" : "true")}"
			?hidden="${() => pinned()}"
			class="${cn(
				buttonVariants({ variant: "secondary", size: "icon-sm" }),
				"absolute inset-s-1/2 -translate-x-1/2 border-border bg-background text-foreground transition-[translate,scale,opacity] duration-200 hover:bg-muted hover:text-foreground data-[active=false]:pointer-events-none data-[active=false]:scale-95 data-[active=false]:opacity-0 data-[active=false]:duration-400 data-[active=false]:ease-[cubic-bezier(0.7,0,0.84,0)] data-[active=true]:translate-y-0 data-[active=true]:scale-100 data-[active=true]:opacity-100 data-[active=true]:ease-[cubic-bezier(0.23,1,0.32,1)] data-[direction=end]:bottom-4 data-[direction=end]:data-[active=false]:translate-y-full data-[direction=start]:top-4 data-[direction=start]:data-[active=false]:-translate-y-full rtl:translate-x-1/2 data-[direction=start]:[&_svg]:rotate-180",
			)}"
			@click="${() => scrollToBottom(true)}"
		>
			${ChevronDownIcon()}
			<span class="sr-only">${props.jumpLabel ?? "Jump to latest"}</span>
		</button>
	</div>`;
});

export interface MessageScrollerItemProps {
	children?: Slot;
	class?: Reactive<string>;
}

/**
 * One turn in the log. `content-visibility: auto` lets the browser skip
 * laying out turns far off screen, which keeps a long conversation cheap.
 */
export const MessageScrollerItem = component<MessageScrollerItemProps>(
	(props) => html`<div
		data-slot="message-scroller-item"
		class="${() =>
			cn(
				"min-w-0 shrink-0 [contain-intrinsic-size:auto_10rem] [content-visibility:auto]",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`,
);

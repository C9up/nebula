/**
 * HoverCard — a preview that appears when the pointer rests on a link.
 *
 *   HoverCard({ children: () => html`
 *     ${HoverCardTrigger({ children: "@nebula" })}
 *     ${HoverCardContent({ children: "…" })}
 *   ` })
 *
 * Longer delays than a Tooltip, in both directions, and for different reasons.
 * Opening is slow because a hover card is a heavier interruption than a label
 * — it covers content, so it should appear only on a deliberate rest. Closing
 * is slow because the card is meant to be entered: it holds links.
 *
 * `role="dialog"`, not `role="tooltip"`. A tooltip is a label and must contain
 * nothing interactive; a hover card is a small window that may.
 *
 * NAMED DEVIATION — Radix's hover card is for sighted mouse users: it sets
 * `tabindex="-1"` on everything inside the content, so a link in the card is
 * out of reach from the keyboard. Here, while the card is open and its
 * trigger has focus, Tab moves into the card as if it sat right after the
 * trigger: Tab past its last control goes on to what follows the trigger,
 * Shift+Tab before its first goes back to the trigger, Escape closes it and
 * returns to the trigger, and focus leaving both closes it (accessibility).
 * Nothing changes for the pointer.
 */

import {
	component,
	createContext,
	html,
	inject,
	onUnmount,
	provide,
	type TemplateResult,
} from "@c9up/aurora";
import type { Child, Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { slideInFromSide, zoomInOut } from "../lib/motion.js";
import { type Reactive, read } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import type { DismissReason } from "../primitives/dismissable.js";
import type { Align, Placement, Side } from "../primitives/floating.js";
import { floatingSurface } from "../primitives/floatingSurface.js";
import {
	firstFocusable,
	focusableWithin,
	focusSilently,
	isFocusable,
} from "../primitives/focusable.js";
import {
	closeOutside,
	followOpen,
	layerState,
	showBeside,
} from "../primitives/layerSurface.js";
import { platform } from "../primitives/platform.js";

const OPEN_DELAY_MS = 700;
const CLOSE_DELAY_MS = 300;

interface RegisteredContent {
	readonly body: Child;
	readonly side: Side;
	readonly align: Align;
	readonly sideOffset: number;
	readonly class?: Reactive<string>;
}

interface HoverCardApi {
	readonly triggerId: string;
	readonly contentId: string;
	readonly open: () => boolean;
	scheduleOpen(): void;
	scheduleClose(): void;
	register(content: RegisteredContent): void;
	triggerFocusIn(event: FocusEvent): void;
	focusOut(event: FocusEvent): void;
	triggerKeyDown(event: KeyboardEvent): void;
}

const HoverCardContext = createContext<HoverCardApi>("HoverCard");

export interface HoverCardProps {
	open?: Reactive<boolean>;
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	openDelay?: number;
	closeDelay?: number;
	children?: Parts;
}

export const HoverCard = component<HoverCardProps>((props) => {
	const triggerId = uid("hover-card-trigger");
	const contentId = uid("hover-card-content");
	let content: RegisteredContent | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const state = controllable<boolean>({
		value: props.open,
		initial: props.defaultOpen ?? false,
		onChange: props.onOpenChange,
	});

	function cancelPending(): void {
		if (timer !== undefined) clearTimeout(timer);
		timer = undefined;
	}

	function schedule(next: boolean, delay: number): void {
		cancelPending();
		timer = setTimeout(() => state.set(next), delay);
	}

	onUnmount(cancelPending);

	const { layers } = platform();
	/** Without a DOM: the focus comes back from a card Escape closed. */
	let returning = false;

	const scheduleOpen = (): void =>
		schedule(true, props.openDelay ?? OPEN_DELAY_MS);
	const scheduleClose = (): void =>
		schedule(false, props.closeDelay ?? CLOSE_DELAY_MS);

	function triggerElement(): HTMLElement | null {
		return document.getElementById(triggerId);
	}

	/** The card, while it is open (not while it fades out). */
	function openContent(): HTMLElement | null {
		const element = document.getElementById(contentId);
		return state.current() && element?.dataset.state === "open"
			? element
			: null;
	}

	/** What takes focus for the trigger: itself, or the control it wraps. */
	function triggerFocusTarget(): HTMLElement | null {
		const trigger = triggerElement();
		if (trigger === null) return null;
		return isFocusable(trigger) ? trigger : firstFocusable(trigger);
	}

	function within(node: EventTarget | null, id: string): boolean {
		return (
			node instanceof Node &&
			(document.getElementById(id)?.contains(node) ?? false)
		);
	}

	/**
	 * Focus coming back from the card (Shift+Tab, Escape) keeps the card as it
	 * is: open stays open, and a card Escape just closed does not reopen.
	 */
	function triggerFocusIn(event: FocusEvent): void {
		if (layers !== null) {
			if (returning) cancelPending();
			else scheduleOpen();
			returning = false;
			return;
		}
		if (within(event.relatedTarget, contentId)) {
			cancelPending();
			return;
		}
		scheduleOpen();
	}

	/** Focus moving between the trigger and the card is not leaving. */
	function focusOut(event: FocusEvent): void {
		if (layers !== null) {
			// What takes the focus says so next, and undoes this.
			returning = false;
			scheduleClose();
			return;
		}
		const next = event.relatedTarget;
		if (within(next, triggerId) || within(next, contentId)) {
			cancelPending();
			return;
		}
		scheduleClose();
	}

	/** Tab from the trigger enters the open card. */
	function triggerKeyDown(event: KeyboardEvent): void {
		if (layers !== null) {
			if (!state.current()) return;
			if (event.key === "Escape") {
				event.preventDefault();
				event.stopPropagation();
				close("escape");
			} else if (isPlainTab(event) && !event.shiftKey) {
				event.preventDefault();
				layers.focusIn(contentId);
			}
			return;
		}
		if (!isPlainTab(event) || event.shiftKey) return;
		const card = openContent();
		const first = card === null ? null : firstFocusable(card);
		if (first === null) return;
		event.preventDefault();
		focusSilently(first);
	}

	/**
	 * Tab off either end of the card, back into the page around the trigger:
	 * before it is the trigger, after it what follows the trigger.
	 */
	function contentKeyDown(event: KeyboardEvent): void {
		if (layers !== null) {
			const back = isPlainTab(event) && event.shiftKey;
			if (event.key !== "Escape" && !back) return;
			event.preventDefault();
			event.stopPropagation();
			returning = true;
			layers.focusIn(triggerId);
			if (!back) close("escape");
			return;
		}
		if (!isPlainTab(event)) return;
		const card = openContent();
		if (card === null) return;
		const inside = focusableWithin(card);
		const active = document.activeElement;
		if (event.shiftKey) {
			if (active !== inside[0]) return;
			const target = triggerFocusTarget();
			if (target === null) return;
			event.preventDefault();
			focusSilently(target);
			return;
		}
		if (active !== inside[inside.length - 1]) return;
		const trigger = triggerElement();
		const after = trigger === null ? null : followingFocusable(trigger, card);
		if (after === null) return;
		event.preventDefault();
		focusSilently(after);
	}

	/**
	 * Escape from inside the card hands focus to the trigger first. The
	 * surface would return it to the trigger's element, which is a bare
	 * `<span>` around a button when there is no `href`.
	 */
	function close(reason: DismissReason): void {
		cancelPending();
		if (
			layers === null &&
			reason === "escape" &&
			within(document.activeElement, contentId)
		) {
			focusSilently(triggerFocusTarget());
		}
		state.set(false);
	}

	provide<HoverCardApi>(HoverCardContext, {
		triggerId,
		contentId,
		open: () => state.current(),
		scheduleOpen,
		scheduleClose,
		register(registered) {
			content = registered;
		},
		triggerFocusIn,
		focusOut,
		triggerKeyDown,
	});

	const parts = props.children?.();

	if (content !== undefined) {
		const registered = content;
		const placement: Placement =
			registered.align === "center"
				? registered.side
				: `${registered.side}-${registered.align}`;
		const offset = registered.sideOffset;
		const panel = () =>
			renderContent(registered, {
				contentId,
				triggerId,
				enter: cancelPending,
				leave: scheduleClose,
				focusOut,
				keyDown: contentKeyDown,
			});
		if (layers !== null) {
			followOpen(
				() => state.current(),
				() => {
					const release = closeOutside(layers, contentId, triggerId, () =>
						close("outside-pointer"),
					);
					const hide = showBeside(layers, {
						anchor: triggerId,
						panelId: contentId,
						placement,
						offset,
						content: panel,
						onShown: () => {},
					});
					return () => {
						release();
						hide();
					};
				},
			);
			return html`${parts}`;
		}
		floatingSurface({
			anchor: () => document.getElementById(triggerId),
			open: () => state.current(),
			onClose: close,
			placement,
			offset,
			content: panel,
		});
	}

	return html`${parts}`;
});

export interface HoverCardTriggerProps {
	children?: Slot;
	href?: string;
	class?: Reactive<string>;
}

/**
 * What the pointer rests on.
 *
 * An `<a>` when given an `href`, a `<span>` otherwise — upstream is used with
 * `asChild` around a link, and a `<span>` wrapping one would put the hover
 * target and the link in different elements.
 */
export const HoverCardTrigger = component<HoverCardTriggerProps>((props) => {
	const card = inject(HoverCardContext);
	const shared = {
		id: card.triggerId,
		open: () => card.open(),
	};
	if (props.href !== undefined) {
		return html`<a
			data-slot="hover-card-trigger"
			id="${shared.id}"
			href="${props.href}"
			data-state="${() => (shared.open() ? "open" : "closed")}"
			class="${() => cn(read(props.class))}"
			@pointerenter="${() => card.scheduleOpen()}"
			@pointerleave="${() => card.scheduleClose()}"
			@focusin="${card.triggerFocusIn}"
			@focusout="${card.focusOut}"
			@keydown="${card.triggerKeyDown}"
		>${slot(props.children)}</a>`;
	}
	return html`<span
		data-slot="hover-card-trigger"
		id="${shared.id}"
		data-state="${() => (shared.open() ? "open" : "closed")}"
		class="${() => cn("inline-flex", read(props.class))}"
		@pointerenter="${() => card.scheduleOpen()}"
		@pointerleave="${() => card.scheduleClose()}"
		@focusin="${card.triggerFocusIn}"
		@focusout="${card.focusOut}"
		@keydown="${card.triggerKeyDown}"
	>${slot(props.children)}</span>`;
});

export interface HoverCardContentProps {
	children?: Slot;
	side?: Side;
	align?: Align;
	sideOffset?: number;
	class?: Reactive<string>;
}

export const HoverCardContent = component<HoverCardContentProps>((props) => {
	const card = inject(HoverCardContext);
	card.register({
		body: slot(props.children)(),
		side: props.side ?? "bottom",
		align: props.align ?? "center",
		// nova's default: the card sits 4px off its trigger.
		sideOffset: props.sideOffset ?? 4,
		class: props.class,
	});
	return html``;
});

interface ContentHandlers {
	readonly contentId: string;
	readonly triggerId: string;
	enter(): void;
	leave(): void;
	focusOut(event: FocusEvent): void;
	keyDown(event: KeyboardEvent): void;
}

function renderContent(
	registered: RegisteredContent,
	handlers: ContentHandlers,
): TemplateResult {
	// The card stays open while the pointer is inside it, which is the only way
	// to reach the links it exists to show.
	return html`<div
		data-slot="hover-card-content"
		data-state="${layerState()}"
		id="${handlers.contentId}"
		role="dialog"
		aria-labelledby="${handlers.triggerId}"
		class="${cn(
			"z-50 w-64 origin-(--nebula-transform-origin) rounded-lg bg-popover p-2.5 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden duration-100",
			zoomInOut,
			slideInFromSide,
			read(registered.class),
		)}"
		@pointerenter="${() => handlers.enter()}"
		@pointerleave="${() => handlers.leave()}"
		@focusin="${() => handlers.enter()}"
		@focusout="${handlers.focusOut}"
		@keydown="${handlers.keyDown}"
	>${registered.body}</div>`;
}

/** Tab or Shift+Tab, with no other modifier. */
function isPlainTab(event: KeyboardEvent): boolean {
	return (
		event.key === "Tab" && !event.altKey && !event.ctrlKey && !event.metaKey
	);
}

/**
 * The first focusable element after `trigger` in the page, past its own
 * descendants and outside the portalled card.
 */
function followingFocusable(
	trigger: HTMLElement,
	card: HTMLElement,
): HTMLElement | null {
	for (const candidate of focusableWithin(document.body)) {
		if (trigger.contains(candidate) || card.contains(candidate)) continue;
		if (
			trigger.compareDocumentPosition(candidate) &
			Node.DOCUMENT_POSITION_FOLLOWING
		) {
			return candidate;
		}
	}
	return null;
}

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
	debounce,
	html,
	inject,
	provide,
	type Ref,
	ref,
	type TemplateResult,
	untrack,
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
	declareTrigger(element: Ref<HTMLElement>): void;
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
	let trigger: Ref<HTMLElement> | undefined;
	const card = ref<HTMLElement>();

	const state = controllable<boolean>({
		value: props.open,
		initial: props.defaultOpen ?? false,
		onChange: props.onOpenChange,
	});

	const openLater = debounce(
		() => state.set(true),
		props.openDelay ?? OPEN_DELAY_MS,
	);
	const closeLater = debounce(
		() => state.set(false),
		props.closeDelay ?? CLOSE_DELAY_MS,
	);

	function cancelPending(): void {
		openLater.cancel();
		closeLater.cancel();
	}

	function scheduleOpen(): void {
		cancelPending();
		openLater();
	}

	function scheduleClose(): void {
		cancelPending();
		closeLater();
	}

	/** Untracked: the surface's effect follows `open` alone. */
	const triggerElement = (): HTMLElement | null =>
		untrack(() => trigger?.() ?? null);
	const cardElement = (): HTMLElement | null => untrack(() => card());

	/** The card, while it is open (not while it fades out). */
	function openContent(): HTMLElement | null {
		const element = cardElement();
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

	function within(node: EventTarget | null, element: Element | null): boolean {
		return node instanceof Node && (element?.contains(node) ?? false);
	}

	/**
	 * Focus coming back from the card (Shift+Tab, Escape) keeps the card as it
	 * is: open stays open, and a card Escape just closed does not reopen.
	 */
	function triggerFocusIn(event: FocusEvent): void {
		if (within(event.relatedTarget, cardElement())) {
			cancelPending();
			return;
		}
		scheduleOpen();
	}

	/** Focus moving between the trigger and the card is not leaving. */
	function focusOut(event: FocusEvent): void {
		const next = event.relatedTarget;
		if (within(next, triggerElement()) || within(next, cardElement())) {
			cancelPending();
			return;
		}
		scheduleClose();
	}

	/** Tab from the trigger enters the open card. */
	function triggerKeyDown(event: KeyboardEvent): void {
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
		if (reason === "escape" && within(document.activeElement, cardElement())) {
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
		declareTrigger(element) {
			trigger = element;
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
		floatingSurface({
			anchor: triggerElement,
			open: () => state.current(),
			onClose: close,
			placement,
			offset: registered.sideOffset,
			content: () =>
				renderContent(registered, {
					card,
					contentId,
					triggerId,
					enter: cancelPending,
					leave: scheduleClose,
					focusOut,
					keyDown: contentKeyDown,
				}),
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
	const trigger = ref<HTMLElement>();
	card.declareTrigger(trigger);
	const shared = {
		id: card.triggerId,
		open: () => card.open(),
	};
	if (props.href !== undefined) {
		return html`<a
			ref=${trigger}
			data-slot="hover-card-trigger"
			id="${shared.id}"
			href="${props.href}"
			data-state="${() => (shared.open() ? "open" : "closed")}"
			class="${() => cn(read(props.class))}"
			@pointerenter="${() => card.scheduleOpen()}"
			@pointerleave="${() => card.scheduleClose()}"
			@focusin="${card.triggerFocusIn}"
			@focusout="${card.focusOut}"
			@keydown.tab="${card.triggerKeyDown}"
		>${slot(props.children)}</a>`;
	}
	return html`<span
		ref=${trigger}
		data-slot="hover-card-trigger"
		id="${shared.id}"
		data-state="${() => (shared.open() ? "open" : "closed")}"
		class="${() => cn("inline-flex", read(props.class))}"
		@pointerenter="${() => card.scheduleOpen()}"
		@pointerleave="${() => card.scheduleClose()}"
		@focusin="${card.triggerFocusIn}"
		@focusout="${card.focusOut}"
		@keydown.tab="${card.triggerKeyDown}"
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
	readonly card: Ref<HTMLElement>;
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
		ref=${handlers.card}
		data-slot="hover-card-content"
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
		@keydown.tab="${handlers.keyDown}"
	>${registered.body}</div>`;
}

/**
 * No modifier but Shift. The key itself is filtered by `@keydown.tab`, which
 * cannot say "not Alt".
 */
function isPlainTab(event: KeyboardEvent): boolean {
	return !event.altKey && !event.ctrlKey && !event.metaKey;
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

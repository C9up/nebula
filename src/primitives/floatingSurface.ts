/// <reference lib="dom" />
/**
 * Floating surface — the whole lifecycle of a popover-shaped overlay.
 *
 * Popover, Tooltip, HoverCard, DropdownMenu, ContextMenu, Menubar, Select and
 * Combobox are the same machine with different contents and different opening
 * gestures. That machine is: portal out of the tree, position against an
 * anchor, register as a dismissable layer, optionally trap focus, and on close
 * let the exit animation finish before removing anything.
 *
 * Five primitives in a fixed order, and the order is the part that is easy to
 * get wrong. The layer must register *after* the content exists, or its
 * containment check has nothing to test against and the opening click closes
 * it again. The focus trap must run after the first position pass, or it
 * focuses a surface still sitting at (0,0) and the browser scrolls to it.
 *
 * Written once here so eight components cannot each get that order slightly
 * different.
 */

import { effect, onMount, type TemplateResult, untrack } from "@c9up/aurora";
import {
	type DismissableLayer,
	type DismissReason,
	dismissable,
} from "./dismissable.js";
import { type AutoPosition, autoPosition, type Placement } from "./floating.js";
import { firstFocusable, focusSilently } from "./focusable.js";
import { allowFocusIn, type FocusTrap, focusTrap } from "./focusTrap.js";
import { type Portal, portal } from "./portal.js";
import { onExitFinished } from "./presence.js";

export interface FloatingSurfaceOptions {
	/**
	 * The trigger: what focus returns to, what an outside click ignores, and
	 * what decides whether an open surface is reused or rebuilt.
	 */
	anchor: () => HTMLElement | null;
	/**
	 * What the surface is positioned against, when it is not the trigger.
	 * NavigationMenu's panels sit under the whole bar, as Radix's viewport does.
	 */
	positionAnchor?: () => HTMLElement | null;
	/**
	 * What focus returns to, when it is not the trigger. ContextMenu's anchor is
	 * a point under the pointer, which cannot hold focus.
	 */
	returnFocus?: () => HTMLElement | null;
	/**
	 * Place the surface yourself instead of against a side of the anchor.
	 * Select's item-aligned position lays the chosen option over its trigger,
	 * which no side/align pair expresses. `wrapper` is the bare portal host;
	 * the returned handle is updated and stopped like `autoPosition`'s.
	 */
	position?: (
		anchor: HTMLElement,
		content: HTMLElement,
		wrapper: HTMLElement,
	) => AutoPosition;
	/** Should the surface be showing? Read reactively. */
	open: () => boolean;
	/** The surface wants to close. Flip whatever drives `open`. */
	onClose: (reason: DismissReason) => void;
	/** The surface's markup. Built fresh on each open. */
	content: () => TemplateResult;

	placement?: Placement;
	offset?: number;
	/** Slide along the cross axis, away from the aligned edge. Radix's `alignOffset`. */
	alignOffset?: number;
	/** Size the surface to the anchor. Select and Combobox want this. */
	matchWidth?: boolean;
	/**
	 * The arrow inside the surface, looked up once the content exists.
	 *
	 * Positioned along the CROSS axis only — centred on the anchor and pulled
	 * off the corners — so a surface that `shift` slid sideways still points at
	 * its trigger. Which edge it sits on is left to CSS, because that is where
	 * the surface's own padding and radius are known.
	 */
	arrow?: (content: HTMLElement) => Element | null;
	/** The arrow's width in pixels. Required for `arrow` to be positioned. */
	arrowSize?: number;

	/** Keep keyboard focus inside while open. */
	trapFocus?: boolean;
	/** Move focus into the surface on open. Implied by `trapFocus`. */
	autoFocus?: boolean;
	/** Where focus goes first. Defaults to the first focusable element. */
	initialFocus?: (content: HTMLElement) => HTMLElement | null;

	escapeKey?: boolean;
	outsidePointer?: boolean;
	/** Default `false` — a surface that opened on hover should not steal focus. */
	outsideFocus?: boolean;

	/** The surface is live and positioned. Wire item handlers here. */
	onOpened?: (content: HTMLElement) => void;
	/** The surface is about to be removed. */
	onClosed?: () => void;
}

interface Live {
	readonly mount: Portal;
	/**
	 * The anchor this surface actually opened against.
	 *
	 * Held rather than re-read on close, because the accessor is often derived
	 * from the open state — Menubar and NavigationMenu resolve theirs from the
	 * index of the open menu, which is already cleared by the time the surface
	 * tears down. Asking again at that point returns null and the focus
	 * restoration silently does nothing.
	 */
	readonly anchor: HTMLElement;
	readonly element: HTMLElement;
	/**
	 * What makes it behave as an open surface: `null` from the moment it
	 * closes, through its exit animation. A surface reopened mid-exit is armed
	 * again — reusing the node without this brought it back with no dismiss
	 * layer, no repositioning and no focus trap.
	 */
	armed: Armed | null;
	cancelExit: (() => void) | null;
}

interface Armed {
	readonly position: AutoPosition;
	readonly layer: DismissableLayer;
	readonly trap: FocusTrap | null;
	/** Ends the surface's exemption from the trap it opened over. */
	readonly disallowFocus: (() => void) | null;
}

/**
 * Wire a floating surface into the surrounding component.
 *
 * Call from a component setup. It registers its own mount and unmount hooks,
 * so there is nothing to dispose by hand.
 */
export function floatingSurface(options: FloatingSurfaceOptions): void {
	let live: Live | null = null;

	/**
	 * Position, dismissal and focus, in that order: the layer registers once
	 * the content exists, the trap focuses a surface already positioned.
	 *
	 * The portal's host is the bare wrapper that carries the position, as
	 * Radix's popper wrapper does: the content's `duration-100` would otherwise
	 * transition the `left`/`top` written on it.
	 */
	function arm(
		anchor: HTMLElement,
		element: HTMLElement,
		host: HTMLElement,
	): Armed {
		const position =
			options.position?.(anchor, element, host) ??
			autoPosition(options.positionAnchor?.() ?? anchor, element, {
				wrapper: host,
				placement: options.placement,
				offset: options.offset,
				alignOffset: options.alignOffset,
				matchWidth: options.matchWidth,
				arrowSize: options.arrowSize,
				arrow: () => {
					// Narrowed rather than asserted: `querySelector` answers `Element`,
					// and an arrow that turned out to be an SVG node has no `style` to
					// position.
					const found = options.arrow?.(element) ?? null;
					return found instanceof HTMLElement ? found : null;
				},
			});

		const layer = dismissable({
			element: () => element,
			exclude: () => [anchor],
			onDismiss: options.onClose,
			escapeKey: options.escapeKey,
			outsidePointer: options.outsidePointer,
			outsideFocus: options.outsideFocus ?? false,
		});

		let trap: FocusTrap | null = null;
		// A surface with its own trap is above the one it opened over already.
		const disallowFocus =
			options.trapFocus === true ? null : allowFocusIn(element);
		if (options.trapFocus === true) {
			trap = focusTrap(element, {
				initialFocus: () => options.initialFocus?.(element) ?? null,
			});
		} else if (options.autoFocus === true) {
			focusSilently(options.initialFocus?.(element) ?? firstFocusable(element));
		}
		return { position, layer, trap, disallowFocus };
	}

	/** Detach the open behaviour; false when it was already detached. */
	function disarm(current: Live): boolean {
		const armed = current.armed;
		if (armed === null) return false;
		current.armed = null;
		armed.layer.remove();
		armed.position.stop();
		armed.trap?.release();
		armed.disallowFocus?.();
		return true;
	}

	function show(): void {
		const anchor = options.anchor();
		if (anchor === null) return;

		if (live !== null) {
			if (live.anchor === anchor) {
				// The SAME anchor, already open and possibly mid-exit: cancel
				// the teardown and reuse the node rather than stacking a second
				// copy on top of the one fading out.
				live.cancelExit?.();
				live.cancelExit = null;
				live.element.setAttribute("data-state", "open");
				if (live.armed === null) {
					live.armed = arm(anchor, live.element, live.mount.host);
					// `onClosed` ran when it started closing, so the component
					// unwired its items; it is open again and rewires them.
					options.onOpened?.(live.element);
				}
				return;
			}
			// A DIFFERENT anchor. Content is built once per open, so reusing
			// this node would show the previous anchor's content — one surface
			// shared by the rows of a table showed the first row's entries
			// however many rows were clicked. Its position, dismissal listeners
			// and focus trap all belong to the old anchor too.
			teardown();
		}

		const mount = portal(options.content());
		const element = mount.host.firstElementChild;
		if (!(element instanceof HTMLElement)) {
			mount.close();
			return;
		}

		element.setAttribute("data-state", "open");

		live = {
			mount,
			anchor,
			element,
			armed: arm(anchor, element, mount.host),
			cancelExit: null,
		};
		options.onOpened?.(element);
	}

	function hide(): void {
		const current = live;
		if (current === null || current.armed === null) return;

		// Detach behaviour first, then animate out. A surface that is fading
		// should not still be answering Escape or repositioning itself.
		disarm(current);
		// Before the focus goes back: a menu closes its submenus here, and hands
		// the focus one of them held to the panel.
		options.onClosed?.();
		giveFocusBack(
			current.element,
			options.returnFocus === undefined
				? current.anchor
				: options.returnFocus(),
		);
		current.element.setAttribute("data-state", "closed");

		current.cancelExit = onExitFinished(current.element, () => {
			current.mount.close();
			if (live === current) live = null;
		});
	}

	/**
	 * Hand focus back to `target` when the surface held it.
	 *
	 * Dismissal by keyboard leaves focus inside a subtree that is about to be
	 * removed; without this it falls to `<body>` and the next Tab restarts at
	 * the top of the page. `dismissable` handles Escape from a *captured*
	 * document listener and stops propagation, so a component cannot do this in
	 * its own keydown handler — the event never reaches it.
	 *
	 * Guarded on containment, so a dismissal caused by clicking somewhere else
	 * does not steal focus back from wherever the user just put it. A trapped
	 * surface has already restored focus by the time this runs, and the guard
	 * makes it a no-op there too.
	 */
	function giveFocusBack(
		surface: HTMLElement,
		target: HTMLElement | null,
	): void {
		const active = document.activeElement;
		if (!(active instanceof Node) || !surface.contains(active)) return;
		focusSilently(target);
	}

	/**
	 * Remove the surface now, open or not. A surface still open gets its
	 * `onClosed` too: what the component wired in `onOpened` (a menu's
	 * document keydown listener) held the panel, its items and everything
	 * they close over for the life of the page once the owner was disposed
	 * while open.
	 */
	function teardown(): void {
		const current = live;
		if (current === null) return;
		live = null;
		current.cancelExit?.();
		if (disarm(current)) options.onClosed?.();
		current.mount.close();
	}

	onMount(() => {
		const stop = effect(() => {
			// Follows `open` and, while open, the anchor (Menubar and
			// NavigationMenu move one surface from trigger to trigger). The rest
			// runs untracked: a ref that `content()` or `onOpened` reads, filled
			// by this very opening, would otherwise run the effect again.
			const open = options.open();
			if (open) options.anchor();
			untrack(open ? show : hide);
		});
		// The component is going away, so the exit animation has nobody left to
		// play for — drop the node immediately rather than orphaning it in body.
		return () => {
			stop();
			teardown();
		};
	});
}

/**
 * ContextMenu — the menu a right-click opens.
 *
 *   ContextMenu({ children: () => html`
 *     ${ContextMenuTrigger({ children: "Right-click me" })}
 *     ${ContextMenuContent({ children: () => html`
 *       ${ContextMenuItem({ children: "Cut", onSelect: cut })}
 *     ` })}
 *   ` })
 *
 * The rows come from `createMenuParts`, so a context menu and a dropdown menu
 * cannot drift apart. What is specific here is the anchor: a context menu
 * opens at the POINTER, not against a control, so a zero-size element is moved
 * to the click coordinates and the surface is positioned against that.
 *
 * Touch gets a long press, because there is no right button. It is cancelled
 * by movement, so a scroll that starts on the region does not open a menu
 * under the thumb.
 *
 * Closing gives the focus back to what held it before the menu, since the
 * point the menu is anchored to cannot take it.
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
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import type { Child, Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { floatingSurface } from "../primitives/floatingSurface.js";
import { contextMenuClasses, wireMenu } from "../primitives/menu.js";
import { createMenuParts, type MenuOwner } from "../primitives/menuParts.js";

const LONG_PRESS_MS = 500;

interface RegisteredContent {
	readonly body: Child;
	readonly class?: Reactive<string>;
}

interface ContextMenuApi extends MenuOwner {
	readonly open: () => boolean;
	/** `anchor` is the zero-size element of the region that was asked. */
	openAt(anchor: Ref<HTMLElement>, x: number, y: number): void;
	/** A press on a region: note what holds the focus before it moves. */
	pressed(): void;
	startLongPress(anchor: Ref<HTMLElement>, event: PointerEvent): void;
	cancelLongPress(): void;
	register(content: RegisteredContent): void;
}

const ContextMenuContext = createContext<ContextMenuApi>("ContextMenu");

export interface ContextMenuProps {
	onOpenChange?: (open: boolean) => void;
	children?: Parts;
}

export const ContextMenu = component<ContextMenuProps>((props) => {
	const contentId = uid("context-menu-content");
	const open = signal(false);
	let content: RegisteredContent | undefined;
	let unwire: (() => void) | null = null;
	let anchor: Ref<HTMLElement> | undefined;
	let beforePress: HTMLElement | null = null;
	let returnTo: HTMLElement | null = null;

	function setOpen(next: boolean): void {
		open(next);
		props.onOpenChange?.(next);
	}

	/** Untracked: the surface's effect follows `open` alone. */
	const anchorElement = (): HTMLElement | null =>
		untrack(() => anchor?.() ?? null);

	function openAt(from: Ref<HTMLElement>, x: number, y: number): void {
		anchor = from;
		// Already open when a long press is followed by the browser's own
		// `contextmenu`: the focus is in the menu by then.
		if (!untrack(() => open())) returnTo = focusedElement() ?? beforePress;
		const element = anchorElement();
		if (element !== null) {
			element.style.left = `${x}px`;
			element.style.top = `${y}px`;
		}
		setOpen(true);
	}

	const longPress = debounce(openAt, LONG_PRESS_MS);

	provide<ContextMenuApi>(ContextMenuContext, {
		open: () => open(),
		openAt,
		pressed() {
			beforePress = focusedElement();
		},
		startLongPress(from, event) {
			if (event.pointerType !== "touch") return;
			longPress(from, event.clientX, event.clientY);
		},
		cancelLongPress: () => longPress.cancel(),
		closeAll: () => setOpen(false),
		register(registered) {
			content = registered;
		},
	});

	const parts = props.children?.();

	if (content !== undefined) {
		const registered = content;
		floatingSurface({
			anchor: anchorElement,
			returnFocus: () => returnTo,
			open: () => open(),
			onClose: () => setOpen(false),
			placement: "bottom-start",
			offset: 2,
			content: () => renderPanel(registered, contentId),
			onOpened: (panel) => {
				unwire = wireMenu(panel, { onCloseAll: () => setOpen(false) });
				panel.focus({ preventScroll: true });
			},
			onClosed: () => {
				unwire?.();
				unwire = null;
			},
		});
	}

	return html`${parts}`;
});

export interface ContextMenuTriggerProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** The region that answers to right-click, and the anchor the menu opens at. */
export const ContextMenuTrigger = component<ContextMenuTriggerProps>(
	(props) => {
		const menu = inject(ContextMenuContext);
		const anchor = ref<HTMLElement>();
		return html`<div
			data-slot="context-menu-trigger"
			data-state="${() => (menu.open() ? "open" : "closed")}"
			class="${() => cn("select-none", read(props.class))}"
			@contextmenu.prevent="${(event: MouseEvent) =>
				menu.openAt(anchor, event.clientX, event.clientY)}"
			@pointerdown="${(event: PointerEvent) => {
				menu.pressed();
				menu.startLongPress(anchor, event);
			}}"
			@pointerup="${() => menu.cancelLongPress()}"
			@pointermove="${() => menu.cancelLongPress()}"
			@pointercancel="${() => menu.cancelLongPress()}"
		>${slot(props.children)}<span
				ref=${anchor}
				aria-hidden="true"
				class="pointer-events-none fixed size-0"
			></span></div>`;
	},
);

export interface ContextMenuContentProps {
	children?: Parts;
	class?: Reactive<string>;
}

export const ContextMenuContent = component<ContextMenuContentProps>(
	(props) => {
		const menu = inject(ContextMenuContext);
		menu.register({ body: props.children?.(), class: props.class });
		return html``;
	},
);

const parts = createMenuParts(
	"context-menu",
	ContextMenuContext,
	contextMenuClasses,
);

export const ContextMenuGroup = parts.Group;
export const ContextMenuItem = parts.Item;
export const ContextMenuCheckboxItem = parts.CheckboxItem;
export const ContextMenuRadioGroup = parts.RadioGroup;
export const ContextMenuRadioItem = parts.RadioItem;
export const ContextMenuLabel = parts.Label;
export const ContextMenuSeparator = parts.Separator;
export const ContextMenuShortcut = parts.Shortcut;
export const ContextMenuSub = parts.Sub;
export const ContextMenuSubTrigger = parts.SubTrigger;
export const ContextMenuSubContent = parts.SubContent;
export const ContextMenuPortal = parts.Portal;

export type {
	MenuCheckboxItemProps as ContextMenuCheckboxItemProps,
	MenuGroupProps as ContextMenuGroupProps,
	MenuItemProps as ContextMenuItemProps,
	MenuLabelProps as ContextMenuLabelProps,
	MenuPortalProps as ContextMenuPortalProps,
	MenuRadioGroupProps as ContextMenuRadioGroupProps,
	MenuRadioItemProps as ContextMenuRadioItemProps,
	MenuSeparatorProps as ContextMenuSeparatorProps,
	MenuShortcutProps as ContextMenuShortcutProps,
	MenuSubContentProps as ContextMenuSubContentProps,
	MenuSubProps as ContextMenuSubProps,
	MenuSubTriggerProps as ContextMenuSubTriggerProps,
} from "../primitives/menuParts.js";

/**
 * The element that holds the focus, or null when nothing does.
 *
 * Read at the press as well as at the opening: a right press on something that
 * cannot take the focus drops it to `<body>` before `contextmenu` fires.
 */
function focusedElement(): HTMLElement | null {
	const active = document.activeElement;
	return active instanceof HTMLElement && active !== document.body
		? active
		: null;
}

function renderPanel(
	registered: RegisteredContent,
	contentId: string,
): TemplateResult {
	return html`<div
		data-slot="context-menu-content"
		id="${contentId}"
		role="menu"
		aria-orientation="vertical"
		tabindex="-1"
		class="${cn(contextMenuClasses.panel, read(registered.class))}"
	>${registered.body}</div>`;
}

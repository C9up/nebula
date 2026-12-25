/**
 * NavigationMenu — a site's top-level navigation, with panels.
 *
 *   NavigationMenu({ children: () => NavigationMenuList({ children: html`
 *     ${NavigationMenuItem({ children: () => html`
 *       ${NavigationMenuTrigger({ children: "Products" })}
 *       ${NavigationMenuContent({ children: () => html`
 *         ${NavigationMenuLink({ href: "/a", children: "Analytics" })}
 *       ` })}
 *     ` })}
 *     ${NavigationMenuItem({ children: () =>
 *       NavigationMenuLink({ href: "/pricing", children: "Pricing" })
 *     })}
 *   ` }) })
 *
 * One surface for the whole bar, as in `Menubar`: only one panel is ever open,
 * and moving between triggers is a change of anchor and contents rather than a
 * close and an open.
 *
 * The delays are what make it usable with a pointer. Opening waits, so
 * crossing the bar does not flash every panel on the way; closing waits
 * longer, so travelling diagonally from a trigger into its panel does not
 * dismiss it halfway. A plain link closes an open panel on hover, because the
 * pointer has left that branch of the bar.
 *
 * The bar's triggers and links form one focus group, as Radix's `FocusGroup`:
 * ArrowLeft and ArrowRight move to the previous and next one (mirrored in a
 * right-to-left page), Home and End to the first and last. The arrows stop at
 * the ends, and every entry stays in the tab order, as Radix's.
 */

import {
	component,
	createContext,
	html,
	inject,
	onUnmount,
	provide,
	signal,
	type TemplateResult,
} from "@c9up/aurora";
import type { Child, Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { ChevronDownIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { forward } from "../primitives/direction.js";
import { floatingSurface } from "../primitives/floatingSurface.js";
import { type FocusRow, focusRow } from "../primitives/focusRow.js";
import {
	closeOutside,
	followOpen,
	layerState,
	showBeside,
} from "../primitives/layerSurface.js";
import { platform } from "../primitives/platform.js";

/** Radix's `delayDuration`. */
const OPEN_DELAY_MS = 200;
/** Radix's close timer, on leaving a trigger or the panel. */
const CLOSE_DELAY_MS = 150;
/**
 * Radix's `skipDelayDuration`: while a panel is open, or this soon after one
 * closed, the next trigger opens at once.
 */
const SKIP_DELAY_MS = 300;

/**
 * The trigger's classes: the same list `navigationMenuTriggerStyle()` returns.
 * Prefer that name. This one is kept because 0.2.7 published it.
 */
export const triggerClasses =
	"group/navigation-menu-trigger inline-flex h-9 w-max items-center justify-center rounded-lg px-2.5 py-1.5 text-sm font-medium transition-all outline-none hover:bg-muted focus:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-1 disabled:pointer-events-none disabled:opacity-50 data-popup-open:bg-muted/50 data-popup-open:hover:bg-muted data-open:bg-muted/50 data-open:hover:bg-muted data-open:focus:bg-muted";

/**
 * nova's name for the trigger's look, for a plain link in the bar:
 * `NavigationMenuLink({ class: navigationMenuTriggerStyle(), … })`.
 */
export const navigationMenuTriggerStyle = (): string => triggerClasses;

/**
 * NAMED DEVIATION — the panel is the viewport. Radix draws every panel into
 * one viewport under the bar; here `floatingSurface` portals a single panel,
 * so it takes nova's viewport look and motion (a 90% zoom) together with the
 * content's padding. The content's `data-motion` slides between panels are
 * not reproduced: switching triggers swaps the panel's contents in place.
 */
const panelClasses =
	"z-50 origin-(--nebula-transform-origin) overflow-hidden rounded-lg bg-popover p-1 text-popover-foreground shadow ring-1 ring-foreground/10 duration-100 outline-hidden data-open:animate-in data-open:zoom-in-90 data-closed:animate-out data-closed:zoom-out-90 **:data-[slot=navigation-menu-link]:focus:ring-0 **:data-[slot=navigation-menu-link]:focus:outline-none motion-reduce:animate-none";

interface PanelRegistration {
	readonly triggerId: string;
	body: Child;
	panelClass: Reactive<string> | undefined;
}

interface NavigationMenuApi {
	readonly contentId: string;
	claim(triggerId: string): number;
	describe(index: number, patch: Partial<PanelRegistration>): void;
	readonly openIndex: () => number;
	/** After the open delay, unless `immediate`. */
	scheduleOpen(index: number, immediate: boolean): void;
	scheduleClose(): void;
	cancelPending(): void;
	close(): void;
	/** The bar's entries, where there is no DOM to find them in. */
	readonly row: FocusRow;
}

const NavigationMenuContext =
	createContext<NavigationMenuApi>("NavigationMenu");

/** True for what a panel holds: its links are no entries of the bar. */
const InPanelContext = createContext<boolean>("NavigationMenuContent", false);

interface NavigationMenuItemApi {
	readonly index: number;
	readonly triggerId: string;
}

const NavigationMenuItemContext =
	createContext<NavigationMenuItemApi>("NavigationMenuItem");

export interface NavigationMenuProps {
	class?: Reactive<string>;
	children?: Parts;
}

export const NavigationMenu = component<NavigationMenuProps>((props) => {
	const rootId = uid("navigation-menu");
	const contentId = uid("navigation-menu-content");
	const panels: PanelRegistration[] = [];
	const openIndex = signal(-1);
	let timer: ReturnType<typeof setTimeout> | undefined;
	/** When the last panel closed, for the skip delay. */
	let closedAt = Number.NEGATIVE_INFINITY;

	/** The panel shown last: it still shows while the menu closes. */
	const shownIndex = signal(0);

	function setIndex(index: number): void {
		if (index !== -1) shownIndex(index);
		if (index === -1 && openIndex() !== -1) closedAt = Date.now();
		openIndex(index);
	}

	function cancelPending(): void {
		if (timer !== undefined) clearTimeout(timer);
		timer = undefined;
	}

	function schedule(index: number, delay: number): void {
		cancelPending();
		if (delay === 0) {
			setIndex(index);
			return;
		}
		timer = setTimeout(() => setIndex(index), delay);
	}

	function close(): void {
		cancelPending();
		setIndex(-1);
	}

	/** Hover waits, unless a panel is open or has just closed. */
	function hoverDelay(): number {
		if (openIndex() !== -1) return 0;
		return Date.now() - closedAt < SKIP_DELAY_MS ? 0 : OPEN_DELAY_MS;
	}

	onUnmount(cancelPending);

	provide<NavigationMenuApi>(NavigationMenuContext, {
		contentId,
		claim(triggerId) {
			panels.push({ triggerId, body: null, panelClass: undefined });
			return panels.length - 1;
		},
		describe(index, patch) {
			const entry = panels[index];
			if (entry === undefined) return;
			Object.assign(entry, patch);
		},
		openIndex: () => openIndex(),
		scheduleOpen: (index, immediate) => {
			// Back on the trigger whose panel is open: only the close is undone.
			if (openIndex() === index) {
				cancelPending();
				return;
			}
			schedule(index, immediate ? 0 : hoverDelay());
		},
		scheduleClose: () => schedule(-1, CLOSE_DELAY_MS),
		cancelPending,
		close,
		row: focusRow(),
	});

	const parts = props.children?.();

	const { layers } = platform();
	const panel = (index: number, state?: () => string) =>
		renderPanel(panels[index], contentId, {
			state,
			enter: cancelPending,
			leave: () => schedule(-1, CLOSE_DELAY_MS),
			onKeyDown(event) {
				if (layers === null || event.key !== "Escape") return;
				event.preventDefault();
				event.stopPropagation();
				const entry = panels[openIndex()];
				close();
				if (entry !== undefined) platform().focus(entry.triggerId);
			},
		});
	if (layers !== null) {
		followOpen(
			() => openIndex() !== -1,
			() => {
				const release = closeOutside(layers, contentId, rootId, close);
				const hide = showBeside(layers, {
					anchor: rootId,
					panelId: contentId,
					placement: "bottom-start",
					offset: 6,
					content: () => {
						const state = layerState();
						return html`${() => panel(shownIndex(), state)}`;
					},
					onShown: () => {},
				});
				return () => {
					release();
					hide();
				};
			},
		);
	} else
		floatingSurface({
			anchor: () => {
				const entry = panels[openIndex()];
				return entry === undefined
					? null
					: document.getElementById(entry.triggerId);
			},
			// Radix draws every panel in one viewport under the bar, at its start
			// edge, not under the trigger that opened it.
			positionAnchor: () => document.getElementById(rootId),
			open: () => openIndex() !== -1,
			onClose: close,
			placement: "bottom-start",
			offset: 6,
			content: () => panel(openIndex()),
		});

	return html`<nav
		data-slot="navigation-menu"
		id="${rootId}"
		data-viewport="true"
		class="${() =>
			cn(
				"group/navigation-menu relative flex max-w-max flex-1 items-center justify-center",
				read(props.class),
			)}"
	>${parts}</nav>`;
});

export interface NavigationMenuListProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** The bar's own triggers and links, in order, leaving out disabled ones. */
function barEntries(list: HTMLElement): HTMLElement[] {
	return [
		...list.querySelectorAll<HTMLElement>(
			"[data-slot=navigation-menu-trigger], [data-slot=navigation-menu-link]",
		),
	].filter(
		(entry) =>
			entry.closest("[data-slot=navigation-menu-list]") === list &&
			!(entry instanceof HTMLButtonElement && entry.disabled),
	);
}

/**
 * Left/right and Home/End between the bar's entries. On the list, not on
 * each entry: a trigger's own keydown runs first and keeps ArrowDown, and a
 * panel is portalled, so its keys never bubble up here.
 */
function onListKeyDown(event: KeyboardEvent): void {
	const list = event.currentTarget;
	const target = event.target;
	if (!(list instanceof HTMLElement) || !(target instanceof HTMLElement)) {
		return;
	}
	const entries = barEntries(list);
	const index = entries.indexOf(target);
	if (index === -1) return;
	// The candidates in the order they are tried, as Radix's `FocusGroupItem`:
	// past the current entry for an arrow, from either end for Home and End.
	let candidates: HTMLElement[];
	if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
		candidates =
			forward(event.key, list) === 1
				? entries.slice(index + 1)
				: entries.slice(0, index).reverse();
	} else if (event.key === "Home") {
		candidates = entries;
	} else if (event.key === "End") {
		candidates = [...entries].reverse();
	} else {
		return;
	}
	event.preventDefault();
	focusFirst(candidates);
}

/**
 * Focus the first candidate that takes it, as Radix's `focusFirst`. An entry
 * hidden at this width (`hidden md:flex`) refuses focus, and is skipped.
 */
function focusFirst(candidates: readonly HTMLElement[]): void {
	const before = document.activeElement;
	for (const candidate of candidates) {
		if (candidate === before) return;
		candidate.focus();
		if (document.activeElement !== before) return;
	}
}

export const NavigationMenuList = component<NavigationMenuListProps>(
	(props) => {
		const { row } = inject(NavigationMenuContext);
		return html`<ul
		data-slot="navigation-menu-list"
		class="${() =>
			cn(
				"group flex flex-1 list-none items-center justify-center gap-0",
				read(props.class),
			)}"
		@keydown="${(event: KeyboardEvent) => {
			if (!row.answers(event, "horizontal")) onListKeyDown(event);
		}}"
	>${slot(props.children)}</ul>`;
	},
);

export interface NavigationMenuItemProps {
	children?: Parts;
	class?: Reactive<string>;
}

/**
 * One entry in the bar.
 *
 * Claims a panel slot as it is built, whether or not it holds one: the index
 * is what the trigger and the content use to find each other, and an item that
 * is only a link simply never fills its slot.
 */
export const NavigationMenuItem = component<NavigationMenuItemProps>(
	(props) => {
		const menu = inject(NavigationMenuContext);
		const triggerId = uid("navigation-menu-trigger");
		const index = menu.claim(triggerId);
		provide<NavigationMenuItemApi>(NavigationMenuItemContext, {
			index,
			triggerId,
		});
		return html`<li
			data-slot="navigation-menu-item"
			class="${() => cn("relative", read(props.class))}"
		>${props.children?.()}</li>`;
	},
);

export interface NavigationMenuTriggerProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const NavigationMenuTrigger = component<NavigationMenuTriggerProps>(
	(props) => {
		const menu = inject(NavigationMenuContext);
		const item = inject(NavigationMenuItemContext);
		const open = (): boolean => menu.openIndex() === item.index;
		const part = menu.row.part(() => false, item.triggerId);

		function onKeyDown(event: KeyboardEvent): void {
			const { layers } = platform();
			if (layers !== null && open()) {
				if (event.key === "Escape") {
					event.preventDefault();
					menu.close();
					return;
				}
				// Its panel is nowhere after it in the Tab order.
				if (event.key === "ArrowDown") {
					event.preventDefault();
					layers.focusIn(menu.contentId);
					return;
				}
			}
			if (
				event.key === "ArrowDown" ||
				event.key === "Enter" ||
				event.key === " "
			) {
				event.preventDefault();
				menu.scheduleOpen(item.index, true);
			}
		}

		return html`<button
			type="button"
			data-slot="navigation-menu-trigger"
			id="${item.triggerId}"
			aria-expanded="${() => (open() ? "true" : "false")}"
			aria-controls="${() => (open() ? menu.contentId : undefined)}"
			data-state="${() => (open() ? "open" : "closed")}"
			class="${() => cn(triggerClasses, "group", read(props.class))}"
			@click="${() =>
				open() ? menu.close() : menu.scheduleOpen(item.index, true)}"
			@pointerenter="${() => menu.scheduleOpen(item.index, false)}"
			@pointerleave="${() => menu.scheduleClose()}"
			@keydown="${onKeyDown}"
			@focus="${part.focus}"
			@blur="${part.blur}"
		>${slot(props.children)}${ChevronDownIcon({
			class:
				"relative top-px ml-1 size-3 transition duration-300 group-data-popup-open/navigation-menu-trigger:rotate-180 group-data-open/navigation-menu-trigger:rotate-180",
		})}</button>`;
	},
);

export interface NavigationMenuContentProps {
	children?: Parts;
	class?: Reactive<string>;
}

export const NavigationMenuContent = component<NavigationMenuContentProps>(
	(props) => {
		const menu = inject(NavigationMenuContext);
		const item = inject(NavigationMenuItemContext);
		provide(InPanelContext, true);
		menu.describe(item.index, {
			body: props.children?.(),
			panelClass: props.class,
		});
		return html``;
	},
);

export interface NavigationMenuLinkProps {
	children?: Slot;
	href?: string;
	/** The page the user is on. */
	active?: Reactive<boolean>;
	class?: Reactive<string>;
}

export const NavigationMenuLink = component<NavigationMenuLinkProps>(
	(props) => {
		const menu = inject(NavigationMenuContext);
		const part = inject(InPanelContext) ? null : menu.row.part(() => false);
		return html`<a
			data-slot="navigation-menu-link"
			id="${part?.id}"
			@focus="${part?.focus}"
			@blur="${part?.blur}"
			href="${props.href}"
			data-active="${() => (read(props.active) === true ? "true" : undefined)}"
			aria-current="${() => (read(props.active) === true ? "page" : undefined)}"
			class="${() =>
				cn(
					"flex items-center gap-2 rounded-lg p-2 text-sm transition-all outline-none hover:bg-muted focus:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-1 in-data-[slot=navigation-menu-content]:rounded-md data-active:bg-muted/50 data-active:hover:bg-muted data-active:focus:bg-muted [&_svg:not([class*='size-'])]:size-4",
					read(props.class),
				)}"
			@pointerenter="${() => {
				// Hovering a link in the BAR while a panel is open closes it: the
				// pointer has left that branch. A link inside the panel is harmless
				// — the panel's own `pointerenter` has already cancelled the close.
				if (menu.openIndex() !== -1) menu.scheduleClose();
			}}"
		>${slot(props.children)}</a>`;
	},
);

export interface NavigationMenuViewportProps {
	class?: Reactive<string>;
}

/**
 * Where the panel is drawn.
 *
 * NAMED DEVIATION — inert here. Radix renders every panel into one viewport
 * element positioned under the bar, which is what its width and height
 * animations interpolate against. The panel is portalled and positioned by
 * `floatingSurface` instead, so this exists for a layout copied from upstream
 * to keep its shape rather than to hold anything.
 */
export const NavigationMenuViewport = component<NavigationMenuViewportProps>(
	(props) => html`<div
			data-slot="navigation-menu-viewport"
			class="${() =>
				cn(
					"absolute top-full left-0 isolate z-50 flex justify-center",
					read(props.class),
				)}"
		></div>`,
);

export interface NavigationMenuIndicatorProps {
	class?: Reactive<string>;
}

/** The arrow that points at the open trigger. */
export const NavigationMenuIndicator = component<NavigationMenuIndicatorProps>(
	(props) => {
		const menu = inject(NavigationMenuContext);
		return html`<div
			data-slot="navigation-menu-indicator"
			data-state="${() => (menu.openIndex() === -1 ? "hidden" : "visible")}"
			class="${() =>
				cn(
					"top-full z-1 flex h-1.5 items-end justify-center overflow-hidden data-[state=hidden]:animate-out data-[state=hidden]:fade-out data-[state=visible]:animate-in data-[state=visible]:fade-in",
					read(props.class),
				)}"
		><div class="relative top-[60%] h-2 w-2 rotate-45 rounded-tl-sm bg-border shadow-md"></div></div>`;
	},
);

interface PanelHandlers {
	/** Where there is no DOM; the surface writes it in a browser. */
	readonly state: (() => string) | undefined;
	enter(): void;
	leave(): void;
	onKeyDown(event: KeyboardEvent): void;
}

function renderPanel(
	entry: PanelRegistration | undefined,
	contentId: string,
	handlers: PanelHandlers,
): TemplateResult {
	return html`<div
		data-slot="navigation-menu-content"
		data-state="${handlers.state}"
		id="${contentId}"
		class="${cn(panelClasses, read(entry?.panelClass))}"
		@pointerenter="${() => handlers.enter()}"
		@pointerleave="${() => handlers.leave()}"
		@keydown="${(event: KeyboardEvent) => handlers.onKeyDown(event)}"
	>${entry?.body}</div>`;
}

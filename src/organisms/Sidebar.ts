/**
 * Sidebar — the application shell's navigation column.
 *
 *   SidebarProvider({ children: () => html`
 *     ${Sidebar({ children: () => SidebarContent({ children:
 *       SidebarGroup({ children: SidebarMenu({ children:
 *         SidebarMenuItem({ children:
 *           SidebarMenuButton({ href: "/", tooltip: "Home", children: "Home" })
 *         })
 *       }) })
 *     }) })}
 *     ${SidebarInset({ children: page })}
 *   ` })
 *
 * Two presentations from one definition, because a sidebar is not a component
 * so much as a layout decision that changes with the viewport:
 *
 * - On a wide screen it is a column beside the content, collapsible to a strip
 *   of icons or away entirely.
 * - On a narrow one it is a Sheet. A 16rem column on a phone leaves nothing
 *   for the content, and every attempt to keep it visible ends up as a drawer
 *   anyway.
 *
 * The collapsed state is persisted in a cookie rather than `localStorage`. The
 * server renders the shell, and only a cookie is readable there — with
 * `localStorage` the sidebar renders expanded, then snaps shut once the client
 * hydrates, which is visible on every page load.
 *
 * `cmd/ctrl + B` toggles it, the convention from every editor that has one.
 *
 * A second sidebar on the page — an information panel on the right — gets a
 * provider of its own with its own `cookie`, so the two open and close apart,
 * and `shortcut: false`, so the keys toggle only the main one.
 */

import {
	booleanCookie,
	component,
	cookieState,
	createContext,
	effect,
	html,
	inject,
	onMount,
	onUnmount,
	provide,
	type Signal,
	signal,
} from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import { Input } from "../atoms/Input.js";
import { Separator } from "../atoms/Separator.js";
import { Skeleton } from "../atoms/Skeleton.js";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { cva, type VariantProps } from "../lib/cva.js";
import { PanelLeftIcon } from "../lib/icons.js";
import { type Reactive, read } from "../lib/props.js";
import { styledDiv } from "../lib/styled.js";
import { platform } from "../primitives/platform.js";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "./Sheet.js";
import { Tooltip, TooltipContent, TooltipTrigger } from "./Tooltip.js";

/**
 * NAMED DEVIATION — shadcn's cookie is `sidebar_state`, kept 7 days. nebula's
 * is namespaced, so it cannot collide with a `sidebar_state` the app sets
 * itself, and kept a year, because a layout choice is a standing preference
 * a weekly expiry would forget. Both have been nebula's since its first
 * version: renaming the cookie would reset every reader's saved state.
 */
const COOKIE_NAME = "nebula:sidebar";
const COOKIE_MAX_AGE_DAYS = 365;
const MOBILE_BREAKPOINT = 768;

/** One state per cookie name: two sidebars with two cookies stay apart. */
const sharedOpen = new Map<string, Signal<boolean>>();

function openFromCookie(defaultOpen: boolean, name: string): Signal<boolean> {
	return cookieState(name, defaultOpen, booleanCookie, {
		path: "/",
		maxAge: COOKIE_MAX_AGE_DAYS * 24 * 60 * 60,
		sameSite: "lax",
	});
}

/**
 * The cookie-backed open state, shared by every sidebar that uses the same
 * cookie (`name`, default `"nebula:sidebar"`).
 *
 * In the browser, one signal per cookie for the whole module, not one per
 * provider: the shell renders once and the trigger may sit in a header that
 * is not inside the provider's subtree. On the server a module is shared by
 * every request, so each call reads the cookie of the request being rendered
 * instead.
 */
export function sidebarState(
	defaultOpen = true,
	name = COOKIE_NAME,
): Signal<boolean> {
	if (typeof document === "undefined" && platform().layers === null)
		return openFromCookie(defaultOpen, name);
	let open = sharedOpen.get(name);
	if (open === undefined) {
		open = openFromCookie(defaultOpen, name);
		sharedOpen.set(name, open);
	}
	return open;
}

/** Whether the sidebar kept in the cookie `name` is collapsed. */
export function sidebarCollapsed(name = COOKIE_NAME): boolean {
	return !sidebarState(true, name)();
}

export interface SidebarApi {
	/** The column's state: persisted, and what the wide layout shows. */
	readonly open: () => boolean;
	/** The drawer's state on a phone: closed on every load, never persisted. */
	readonly openMobile: () => boolean;
	readonly isMobile: () => boolean;
	/** The width under which the column is a sheet, in px. */
	readonly mobileBreakpoint: number;
	readonly state: () => "expanded" | "collapsed";
	setOpen(next: boolean): void;
	setOpenMobile(next: boolean): void;
	/** The drawer on a phone, the column otherwise. */
	toggleSidebar(): void;
}

const SidebarContext = createContext<SidebarApi>("SidebarProvider");
/** The same provider, for the parts that also work outside one. */
const NearestSidebar = createContext<SidebarApi | null>(
	"SidebarProvider",
	null,
);

/**
 * The sidebar's state, from inside it.
 *
 * Call from a component setup, as upstream's hook is called from a render.
 */
export function useSidebar(): SidebarApi {
	return inject(SidebarContext);
}

export interface SidebarProviderProps {
	/** Starting state. Read from the cookie when there is one. */
	defaultOpen?: boolean;
	open?: Reactive<boolean>;
	onOpenChange?: (open: boolean) => void;
	/**
	 * The window width, in px, under which the column turns into a sheet.
	 * Default `768`, shadcn's `MOBILE_BREAKPOINT`. A nebula addition: shadcn
	 * hard-codes it, and a sidebar shown in a frame narrower than the window
	 * (a docs preview, an embedded app) needs its own threshold.
	 */
	mobileBreakpoint?: number;
	/**
	 * The cookie that keeps the open state. Default `"nebula:sidebar"`. A
	 * second sidebar on the page takes another name, so it opens and closes
	 * on its own.
	 */
	cookie?: string;
	/**
	 * Whether `cmd/ctrl + B` toggles this sidebar. Default `true`. Set `false`
	 * on every provider but one, so the keys toggle one sidebar only.
	 */
	shortcut?: boolean;
	class?: Reactive<string>;
	children?: Parts;
}

export const SidebarProvider = component<SidebarProviderProps>((props) => {
	const open = sidebarState(props.defaultOpen ?? true, props.cookie);
	const mobile = signal(false);
	// Apart from the column's, as upstream: sharing it opened the drawer over
	// the page on every load, since the column is open by default and its
	// state outlives the page in the cookie.
	const openMobile = signal(false);

	function setOpen(next: boolean): void {
		open(next);
		props.onOpenChange?.(next);
	}

	// From the value the column shows, as shadcn's `setOpen((open) => !open)`:
	// a controlled `open` may differ from the cookie, and toggling the cookie
	// would then write back the value already shown.
	function toggleSidebar(): void {
		if (mobile()) openMobile(!openMobile());
		else setOpen(!current());
	}

	function onKeyDown(event: KeyboardEvent): void {
		if (event.key !== "b" && event.key !== "B") return;
		if (!event.metaKey && !event.ctrlKey) return;
		event.preventDefault();
		toggleSidebar();
	}

	const breakpoint = props.mobileBreakpoint ?? MOBILE_BREAKPOINT;

	// `matchMedia` rather than a resize listener: it fires only when the
	// breakpoint is actually crossed, not on every pixel of a window drag.
	let media: MediaQueryList | undefined;
	function syncMobile(): void {
		mobile(media?.matches === true);
	}

	onMount(() => {
		const { layers } = platform();
		if (layers !== null) {
			const stop = effect(() => mobile(layers.windowSize().width < breakpoint));
			const off =
				props.shortcut === false
					? undefined
					: layers.shortcut?.("Mod+B", toggleSidebar);
			return () => {
				stop();
				off?.();
			};
		}
		media = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
		syncMobile();
		media.addEventListener("change", syncMobile);
		if (props.shortcut !== false)
			document.addEventListener("keydown", onKeyDown);
	});

	onUnmount(() => {
		if (platform().layers !== null) return;
		media?.removeEventListener("change", syncMobile);
		document.removeEventListener("keydown", onKeyDown);
	});

	function current(): boolean {
		const controlled = read(props.open);
		return controlled === undefined ? open() : controlled;
	}

	const api = provide<SidebarApi>(SidebarContext, {
		open: current,
		openMobile: () => openMobile(),
		isMobile: () => mobile(),
		mobileBreakpoint: breakpoint,
		state: () => (current() ? "expanded" : "collapsed"),
		setOpen,
		setOpenMobile: (next) => openMobile(next),
		toggleSidebar,
	});
	provide(NearestSidebar, api);

	return html`<div
		data-slot="sidebar-wrapper"
		class="${() =>
			cn(
				// shadcn sets the two widths in a style attribute; a class
				// keeps a strict `style-src` policy possible, and an app's own
				// class still overrides them through `cn`.
				"group/sidebar-wrapper has-data-[variant=inset]:bg-sidebar flex min-h-svh w-full [--sidebar-width-icon:3rem] [--sidebar-width:16rem]",
				read(props.class),
			)}"
	>${props.children?.()}</div>`;
});

export interface SidebarProps {
	children?: Parts;
	/** Which edge. Default `"left"`. */
	side?: "left" | "right";
	/**
	 * What collapsing does: shrink to icons, slide away, or nothing, a plain
	 * column on every screen. Default `"icon"`.
	 *
	 * NAMED DEVIATION — shadcn defaults to `"offcanvas"`. `"icon"` has been
	 * nebula's default since its first version, and apps built on it rely on
	 * it: changing it would make their collapsed sidebars vanish.
	 */
	collapsible?: "icon" | "offcanvas" | "none";
	/**
	 * `sidebar` against the edge, `floating` as a card, `inset` with the page
	 * as a card beside it. Default `"sidebar"`.
	 */
	variant?: "sidebar" | "floating" | "inset";
	/** Announced as the navigation landmark's name. */
	label?: string;
	/** The close cross of the sheet it turns into on mobile. Default `"Close"`. */
	closeLabel?: string;
	class?: Reactive<string>;
}

export const Sidebar = component<SidebarProps>((props) => {
	const sidebar = useSidebar();
	const side = props.side ?? "left";
	const collapsible = props.collapsible ?? "icon";
	const variant = props.variant ?? "sidebar";
	const body = props.children?.();

	// `none` first, before the phone branch, as shadcn: a sidebar that never
	// collapses is a plain column on a phone too, not a drawer.
	return html`<div data-slot="sidebar-root">${() =>
		collapsible === "none"
			? html`<nav
					data-slot="sidebar"
					aria-label="${props.label ?? "Sidebar"}"
					class="${() =>
						cn(
							"bg-sidebar text-sidebar-foreground flex h-full w-(--sidebar-width) flex-col",
							read(props.class),
						)}"
				>${body}</nav>`
			: sidebar.isMobile()
				? Sheet({
						open: () => sidebar.openMobile(),
						onOpenChange: (next) => sidebar.setOpenMobile(next),
						children: () =>
							SheetContent({
								side,
								closeLabel: props.closeLabel,
								// NAMED DEVIATION — nova adds `[&>button]:hidden` to hide the
								// sheet's close cross. nebula keeps it: `closeLabel` names it,
								// and it is the one visible way out on a touch screen.
								class:
									"w-(--sidebar-width) bg-sidebar p-0 text-sidebar-foreground [--sidebar-width:18rem]",
								children: () =>
									html`${SheetHeader({
										class: "sr-only",
										// A VALUE: `SheetHeader` takes a `Slot`, and a part that
										// reads context must be built while the context is still
										// on the stack.
										children: SheetTitle({
											children: props.label ?? "Navigation",
											srOnly: true,
										}),
									})}<div class="flex h-full w-full flex-col">${body}</div>`,
							}),
					})
				: desktop()}</div>`;

	/**
	 * shadcn's two boxes: a gap in the layout that narrows, and the column
	 * itself, fixed to the viewport, that slides off its edge or narrows to
	 * icons beside it. The column keeps its width while it slides, so its
	 * content moves out whole instead of being squeezed and re-wrapped, and it
	 * stays in place while the page scrolls.
	 *
	 * NAMED DEVIATION — the outer box is a `<nav>`, shadcn's a `<div>`: it is
	 * the navigation landmark a reader jumps to.
	 */
	function desktop() {
		const spaced = variant === "floating" || variant === "inset";
		// shadcn's classes hide the column under `md` (768 px), the CSS twin of
		// its JS breakpoint, which covers the markup before hydration. With
		// another `mobileBreakpoint` the two disagree; the column then shows by
		// the JS decision alone (this function runs only off mobile).
		const shown = sidebar.mobileBreakpoint === MOBILE_BREAKPOINT;
		return html`<nav
			data-slot="sidebar"
			data-state="${() => sidebar.state()}"
			data-collapsible="${() =>
				// The mode only once collapsed, as upstream: every
				// `group-data-[collapsible=icon]:` class keys off it, and set
				// while expanded it squeezed the full-width bar to icons.
				sidebar.state() === "collapsed" ? collapsible : ""}"
			data-variant="${variant}"
			data-side="${side}"
			aria-label="${props.label ?? "Sidebar"}"
			class="${shown ? "group peer text-sidebar-foreground hidden md:block" : "group peer text-sidebar-foreground block"}"
		><div
				data-slot="sidebar-gap"
				class="${cn(
					"relative w-(--sidebar-width) bg-transparent transition-[width] duration-200 ease-linear group-data-[collapsible=offcanvas]:w-0 group-data-[side=right]:rotate-180 motion-reduce:transition-none",
					spaced
						? "group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4)))]"
						: "group-data-[collapsible=icon]:w-(--sidebar-width-icon)",
				)}"
			></div><div
				data-slot="sidebar-container"
				data-side="${side}"
				class="${() =>
					cn(
						"fixed inset-y-0 z-10 h-svh w-(--sidebar-width) transition-[left,right,width] duration-200 ease-linear data-[side=left]:left-0 data-[side=left]:group-data-[collapsible=offcanvas]:left-[calc(var(--sidebar-width)*-1)] data-[side=right]:right-0 data-[side=right]:group-data-[collapsible=offcanvas]:right-[calc(var(--sidebar-width)*-1)] motion-reduce:transition-none",
						shown ? "hidden md:flex" : "flex",
						spaced
							? "p-2 group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4))+2px)]"
							: "group-data-[collapsible=icon]:w-(--sidebar-width-icon) group-data-[side=left]:border-r group-data-[side=right]:border-l",
						read(props.class),
					)}"
			><div
					data-slot="sidebar-inner"
					data-sidebar="sidebar"
					class="bg-sidebar flex size-full flex-col group-data-[variant=floating]:rounded-lg group-data-[variant=floating]:shadow-sm group-data-[variant=floating]:ring-1 group-data-[variant=floating]:ring-sidebar-border"
				>${body}</div></div></nav>`;
	}
});

export interface SidebarTriggerProps {
	/** Overrides the provider's toggle — for a trigger outside the shell. */
	onToggle?: () => void;
	/** The button's accessible name. Default `"Toggle sidebar"`. */
	label?: string;
	class?: Reactive<string>;
}

/** The provider's toggle, or the page-wide state's outside a provider. */
function toggleNearest(): () => void {
	const sidebar = inject(NearestSidebar);
	if (sidebar !== null) return () => sidebar.toggleSidebar();
	return () => {
		const open = sidebarState();
		open(!open());
	};
}

export const SidebarTrigger = component<SidebarTriggerProps>((props) => {
	const toggle = toggleNearest();
	return html`<button
		type="button"
		data-slot="sidebar-trigger"
		data-sidebar="trigger"
		data-variant="ghost"
		data-size="icon-sm"
		aria-label="${props.label ?? "Toggle sidebar"}"
		class="${() =>
			cn(
				buttonVariants({ variant: "ghost", size: "icon-sm" }),
				read(props.class),
			)}"
		@click="${() => {
			if (props.onToggle !== undefined) {
				props.onToggle();
				return;
			}
			toggle();
		}}"
	>${PanelLeftIcon({ class: "rtl:rotate-180" })}</button>`;
});

export interface SidebarRailProps {
	/** Accessible name and tooltip. Default `"Toggle sidebar"`. */
	label?: string;
	class?: Reactive<string>;
}

/**
 * The hit area along the sidebar's edge that toggles it.
 *
 * A wider target than the trigger button and always where the eye already is.
 * `title` rather than a visible label, and it stays out of the tab order: the
 * keyboard has `cmd/ctrl + B` and the trigger, so a third stop on every page
 * would be noise.
 */
export const SidebarRail = component<SidebarRailProps>((props) => {
	const toggle = toggleNearest();
	return html`<button
		type="button"
		data-slot="sidebar-rail"
		data-sidebar="rail"
		aria-label="${props.label ?? "Toggle sidebar"}"
		tabindex="-1"
		title="${props.label ?? "Toggle sidebar"}"
		class="${() =>
			cn(
				"absolute inset-y-0 z-20 hidden w-4 transition-all ease-linear group-data-[side=left]:-right-4 group-data-[side=right]:left-0 after:absolute after:inset-y-0 after:start-1/2 after:w-[2px] hover:after:bg-sidebar-border sm:flex ltr:-translate-x-1/2 rtl:-translate-x-1/2",
				"in-data-[side=left]:cursor-w-resize in-data-[side=right]:cursor-e-resize",
				"[[data-side=left][data-state=collapsed]_&]:cursor-e-resize [[data-side=right][data-state=collapsed]_&]:cursor-w-resize",
				"group-data-[collapsible=offcanvas]:translate-x-0 group-data-[collapsible=offcanvas]:after:left-full hover:group-data-[collapsible=offcanvas]:bg-sidebar",
				"[[data-side=left][data-collapsible=offcanvas]_&]:-right-2",
				"[[data-side=right][data-collapsible=offcanvas]_&]:-left-2",
				read(props.class),
			)}"
		@click="${toggle}"
	></button>`;
});

export interface SidebarInsetProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** The page beside the sidebar. */
export const SidebarInset = component<SidebarInsetProps>(
	(props) => html`<main
		data-slot="sidebar-inset"
		class="${() =>
			cn(
				"relative flex w-full flex-1 flex-col bg-background md:peer-data-[variant=inset]:m-2 md:peer-data-[variant=inset]:ml-0 md:peer-data-[variant=inset]:rounded-xl md:peer-data-[variant=inset]:shadow-sm md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-2",
				read(props.class),
			)}"
	>${slot(props.children)}</main>`,
);

export interface SidebarInputProps {
	placeholder?: string;
	value?: Reactive<string>;
	onInput?: (value: string) => void;
	class?: Reactive<string>;
}

/** A search field sized for the column. */
export const SidebarInput = component<SidebarInputProps>((props) =>
	Input({
		placeholder: props.placeholder,
		value: props.value,
		onInput: props.onInput,
		class: () => cn("h-8 w-full bg-background shadow-none", read(props.class)),
	}),
);

export const SidebarHeader = styledDiv(
	"sidebar-header",
	"flex flex-col gap-2 p-2",
);

export const SidebarFooter = styledDiv(
	"sidebar-footer",
	"flex flex-col gap-2 p-2",
);

export const SidebarContent = styledDiv(
	"sidebar-content",
	"no-scrollbar flex min-h-0 flex-1 flex-col gap-0 overflow-auto group-data-[collapsible=icon]:overflow-hidden",
);

export interface SidebarSeparatorProps {
	class?: Reactive<string>;
}

export const SidebarSeparator = component<SidebarSeparatorProps>((props) =>
	Separator({
		class: () => cn("mx-2 w-auto bg-sidebar-border", read(props.class)),
	}),
);

export const SidebarGroup = styledDiv(
	"sidebar-group",
	"relative flex w-full min-w-0 flex-col p-2",
);

export const SidebarGroupLabel = styledDiv(
	"sidebar-group-label",
	"flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-medium text-sidebar-foreground/70 ring-sidebar-ring outline-hidden transition-[margin,opacity] duration-200 ease-linear group-data-[collapsible=icon]:-mt-8 group-data-[collapsible=icon]:opacity-0 focus-visible:ring-2 [&>svg]:size-4 [&>svg]:shrink-0",
);

export const SidebarGroupContent = styledDiv(
	"sidebar-group-content",
	"w-full text-sm",
);

export interface SidebarActionProps {
	children?: Slot;
	label?: string;
	onClick?: () => void;
	class?: Reactive<string>;
}

/** A control in a group's corner — "add", "filter". */
export const SidebarGroupAction = component<SidebarActionProps>(
	(props) => html`<button
		type="button"
		data-slot="sidebar-group-action"
		data-sidebar="group-action"
		aria-label="${props.label}"
		class="${() =>
			cn(
				"absolute top-3.5 right-3 flex aspect-square w-5 items-center justify-center rounded-md p-0 text-sidebar-foreground ring-sidebar-ring outline-hidden transition-transform group-data-[collapsible=icon]:hidden after:absolute after:-inset-2 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 md:after:hidden [&>svg]:size-4 [&>svg]:shrink-0",
				read(props.class),
			)}"
		@click="${props.onClick}"
	>${slot(props.children)}</button>`,
);

export const SidebarMenu = component<{
	children?: Slot;
	class?: Reactive<string>;
}>(
	(props) => html`<ul
		data-slot="sidebar-menu"
		data-sidebar="menu"
		class="${() => cn("flex w-full min-w-0 flex-col gap-0", read(props.class))}"
	>${slot(props.children)}</ul>`,
);

/** One row. Holds a button, and optionally an action and a badge beside it. */
export const SidebarMenuItem = component<{
	children?: Slot;
	class?: Reactive<string>;
}>(
	(props) => html`<li
		data-slot="sidebar-menu-item"
		data-sidebar="menu-item"
		class="${() => cn("group/menu-item relative", read(props.class))}"
	>${slot(props.children)}</li>`,
);

export const sidebarMenuButtonVariants = cva(
	"peer/menu-button group/menu-button flex w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm ring-sidebar-ring outline-hidden transition-[width,height,padding] group-has-data-[sidebar=menu-action]/menu-item:pr-8 group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:p-2! hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-open:hover:bg-sidebar-accent data-open:hover:text-sidebar-accent-foreground data-active:bg-sidebar-accent data-active:font-medium data-active:text-sidebar-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0 [&>span:last-child]:truncate",
	{
		variants: {
			variant: {
				default: "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
				outline:
					"bg-background shadow-[0_0_0_1px_var(--sidebar-border)] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground hover:shadow-[0_0_0_1px_var(--sidebar-accent)]",
			},
			size: {
				default: "h-8 text-sm",
				sm: "h-7 text-xs",
				lg: "h-12 text-sm group-data-[collapsible=icon]:p-0!",
			},
		},
		defaultVariants: { variant: "default", size: "default" },
	},
);

export type SidebarMenuButtonVariants = VariantProps<
	typeof sidebarMenuButtonVariants
>;

export interface SidebarMenuButtonProps extends SidebarMenuButtonVariants {
	children?: Slot;
	href?: string;
	active?: Reactive<boolean>;
	/**
	 * Shown as a tooltip while the sidebar is collapsed to icons.
	 *
	 * Only then: an entry whose label is already on screen does not need the
	 * same words repeated on hover. Without it a collapsed rail is a column of
	 * unlabelled glyphs, so give one to every entry that has an icon.
	 */
	tooltip?: string;
	onClick?: () => void;
	class?: Reactive<string>;
}

export const SidebarMenuButton = component<SidebarMenuButtonProps>((props) => {
	const sidebar = inject(NearestSidebar);
	const collapsed = (): boolean =>
		sidebar === null ? sidebarCollapsed() : sidebar.state() === "collapsed";
	const merged = (): string =>
		cn(
			sidebarMenuButtonVariants({
				variant: props.variant,
				size: props.size,
			}),
			read(props.class),
		);
	// The badge and the action place themselves against the button through
	// `peer-data-[size=…]/menu-button:top-*`, so the size is always written.
	const size = props.size ?? "default";

	const entry =
		props.href !== undefined
			? html`<a
					data-slot="sidebar-menu-button"
					data-sidebar="menu-button"
					data-size="${size}"
					href="${props.href}"
					data-active="${() => (read(props.active) === true ? "true" : undefined)}"
					aria-current="${() => (read(props.active) === true ? "page" : undefined)}"
					class="${merged}"
				>${slot(props.children)}</a>`
			: html`<button
					type="button"
					data-slot="sidebar-menu-button"
					data-sidebar="menu-button"
					data-size="${size}"
					data-active="${() => (read(props.active) === true ? "true" : undefined)}"
					aria-current="${() => (read(props.active) === true ? "page" : undefined)}"
					class="${merged}"
					@click="${props.onClick}"
				>${slot(props.children)}</button>`;

	if (props.tooltip === undefined) return entry;

	// Wrapped once, not toggled: swapping the wrapper on collapse would remount
	// the entry and lose focus mid-keyboard-navigation. The tooltip decides for
	// itself whether to open, which is the cheaper half to make conditional.
	return html`${() =>
		collapsed()
			? Tooltip({
					children: () =>
						html`${TooltipTrigger({
							children: () => entry,
						})}${TooltipContent({ children: props.tooltip, side: "right" })}`,
				})
			: entry}`;
});

export interface SidebarMenuActionProps extends SidebarActionProps {
	/**
	 * Hide the action until the row is hovered or holds focus, on wide
	 * screens. Default `false`.
	 */
	showOnHover?: boolean;
}

/** A second control on a row — a "more" menu, a remove button. */
export const SidebarMenuAction = component<SidebarMenuActionProps>(
	(props) => html`<button
		type="button"
		data-slot="sidebar-menu-action"
		data-sidebar="menu-action"
		aria-label="${props.label}"
		class="${() =>
			cn(
				"absolute top-1.5 right-1 flex aspect-square w-5 items-center justify-center rounded-md p-0 text-sidebar-foreground ring-sidebar-ring outline-hidden transition-transform group-data-[collapsible=icon]:hidden peer-hover/menu-button:text-sidebar-accent-foreground peer-data-[size=default]/menu-button:top-1.5 peer-data-[size=lg]/menu-button:top-2.5 peer-data-[size=sm]/menu-button:top-1 after:absolute after:-inset-2 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 md:after:hidden [&>svg]:size-4 [&>svg]:shrink-0",
				props.showOnHover === true
					? "group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 peer-data-active/menu-button:text-sidebar-accent-foreground aria-expanded:opacity-100 md:opacity-0"
					: "",
				read(props.class),
			)}"
		@click="${props.onClick}"
	>${slot(props.children)}</button>`,
);

/** A count or a status dot at the end of a row. */
export const SidebarMenuBadge = component<{
	children?: Slot;
	class?: Reactive<string>;
}>(
	(props) => html`<div
		data-slot="sidebar-menu-badge"
		data-sidebar="menu-badge"
		class="${() =>
			cn(
				"pointer-events-none absolute right-1 flex h-5 min-w-5 items-center justify-center rounded-md px-1 text-xs font-medium text-sidebar-foreground tabular-nums select-none group-data-[collapsible=icon]:hidden peer-hover/menu-button:text-sidebar-accent-foreground peer-data-[size=default]/menu-button:top-1.5 peer-data-[size=lg]/menu-button:top-2.5 peer-data-[size=sm]/menu-button:top-1 peer-data-active/menu-button:text-sidebar-accent-foreground",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`,
);

export interface SidebarMenuSkeletonProps {
	/** Leave room for an icon, as the real rows have. */
	showIcon?: boolean;
	class?: Reactive<string>;
}

/**
 * A placeholder row while the navigation loads.
 *
 * The widths vary per row, which is what stops a loading column from reading
 * as a bar chart. Seeded from a random draw the moment the row is built, so it
 * does not shift on every re-render. The draw picks a class, not a `style`
 * attribute, which a Content-Security-Policy without `'unsafe-inline'` blocks.
 */
const SKELETON_WIDTHS: readonly string[] = [
	"max-w-[50%]",
	"max-w-[60%]",
	"max-w-[70%]",
	"max-w-[80%]",
	"max-w-[90%]",
];

export const SidebarMenuSkeleton = component<SidebarMenuSkeletonProps>(
	(props) => {
		const width =
			SKELETON_WIDTHS[Math.floor(Math.random() * SKELETON_WIDTHS.length)];
		return html`<div
			data-slot="sidebar-menu-skeleton"
			data-sidebar="menu-skeleton"
			class="${() =>
				cn("flex h-8 items-center gap-2 rounded-md px-2", read(props.class))}"
		>${
			props.showIcon === true ? Skeleton({ class: "size-4 rounded-md" }) : null
		}${Skeleton({ class: cn("h-4 flex-1", width) })}</div>`;
	},
);

export const SidebarMenuSub = component<{
	children?: Slot;
	class?: Reactive<string>;
}>(
	(props) => html`<ul
		data-slot="sidebar-menu-sub"
		data-sidebar="menu-sub"
		class="${() =>
			cn(
				"mx-3.5 flex min-w-0 translate-x-px flex-col gap-1 border-l border-sidebar-border px-2.5 py-0.5 group-data-[collapsible=icon]:hidden",
				read(props.class),
			)}"
	>${slot(props.children)}</ul>`,
);

export const SidebarMenuSubItem = component<{
	children?: Slot;
	class?: Reactive<string>;
}>(
	(props) => html`<li
		data-slot="sidebar-menu-sub-item"
		data-sidebar="menu-sub-item"
		class="${() => cn("group/menu-sub-item relative", read(props.class))}"
	>${slot(props.children)}</li>`,
);

export interface SidebarMenuSubButtonProps {
	children?: Slot;
	href?: string;
	active?: Reactive<boolean>;
	size?: "sm" | "md";
	onClick?: () => void;
	class?: Reactive<string>;
}

export const SidebarMenuSubButton = component<SidebarMenuSubButtonProps>(
	(props) => {
		const size = props.size ?? "md";
		const merged = (): string =>
			cn(
				"flex h-7 min-w-0 -translate-x-px items-center gap-2 overflow-hidden rounded-md px-2 text-sidebar-foreground ring-sidebar-ring outline-hidden group-data-[collapsible=icon]:hidden hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[size=md]:text-sm data-[size=sm]:text-xs data-active:bg-sidebar-accent data-active:text-sidebar-accent-foreground [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-sidebar-accent-foreground",
				read(props.class),
			);
		if (props.href !== undefined) {
			return html`<a
				data-slot="sidebar-menu-sub-button"
				data-sidebar="menu-sub-button"
				data-size="${size}"
				href="${props.href}"
				data-active="${() => (read(props.active) === true ? "true" : undefined)}"
				aria-current="${() => (read(props.active) === true ? "page" : undefined)}"
				class="${merged}"
			>${slot(props.children)}</a>`;
		}
		return html`<button
			type="button"
			data-slot="sidebar-menu-sub-button"
			data-sidebar="menu-sub-button"
			data-size="${size}"
			data-active="${() => (read(props.active) === true ? "true" : undefined)}"
			aria-current="${() => (read(props.active) === true ? "page" : undefined)}"
			class="${merged}"
			@click="${props.onClick}"
		>${slot(props.children)}</button>`;
	},
);

/**
 * OpenIn — a menu that opens the person's question in another assistant.
 *
 *   OpenIn({ query: "How do I center a div?", children: () => html`
 *     ${OpenInTrigger({})}
 *     ${OpenInContent({ children: () => html`
 *       ${OpenInChatGPT({})}${OpenInClaude({})}${OpenInv0({})}
 *       ${OpenInSeparator({})}
 *       ${OpenInItem({ href: (q) => `https://example.com/?q=${encodeURIComponent(q)}`, children: "Open in Example" })}
 *     ` })}
 *   ` })
 *
 * A Dropdown Menu whose rows are links: each opens the service in a new tab
 * with the query in its URL, encoded.
 *
 * The part names and props follow Vercel's AI Elements (`open-in-chat.tsx`,
 * https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc.,
 * Apache License 2.0), and so do the services' URLs. This file is a rewrite
 * on nebula's DropdownMenu, and changes:
 *
 * - **No logos.** Vercel's rows carry each service's brand mark; a logo is
 *   the brand owner's, under its own terms, so the rows here name the service
 *   in text. `icon` takes a logo the app is allowed to use.
 * - **The new tab is said.** Each link reads "Open in ChatGPT (opens in a new
 *   tab)" to a screen reader, and carries `rel="noopener noreferrer"`: the
 *   other site gets neither a handle on this page nor its address.
 * - **The URLs are replaceable** (`createUrl` on a ready row, `href` on
 *   `OpenInItem`), and `openInProviders` exports Vercel's, to build on.
 * - **Only a web URL becomes a link.** A `javascript:` URL from a replaced
 *   `createUrl` would run in this page on a click.
 */

import {
	component,
	createContext,
	html,
	inject,
	provide,
	type TemplateResult,
} from "@c9up/aurora";
import { type ButtonVariants, buttonVariants } from "../atoms/Button.js";
import { type Child, type Parts, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { ArrowUpRightIcon, ChevronDownIcon } from "../lib/icons.js";
import { type Reactive, read } from "../lib/props.js";
import { webHref } from "../lib/url.js";
import { controllable } from "../primitives/controllable.js";
import type { Align, Side } from "../primitives/floating.js";
import { dropdownMenuClasses } from "../primitives/menu.js";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	type DropdownMenuItemProps,
	DropdownMenuLabel,
	type DropdownMenuLabelProps,
	DropdownMenuSeparator,
	type DropdownMenuSeparatorProps,
	DropdownMenuTrigger,
} from "./DropdownMenu.js";

/** One service a question can be opened in. */
export interface OpenInProvider {
	/** The row's text. */
	readonly title: string;
	/** The service's URL with the query in it, encoded. */
	readonly createUrl: (query: string) => string;
}

/** `?name=value`, encoded. */
const search = (params: Record<string, string>): string =>
	new URLSearchParams(params).toString();

/** Vercel's services, their titles and their URLs. */
export const openInProviders = {
	chatgpt: {
		title: "Open in ChatGPT",
		createUrl: (prompt: string) =>
			`https://chatgpt.com/?${search({ hints: "search", prompt })}`,
	},
	claude: {
		title: "Open in Claude",
		createUrl: (q: string) => `https://claude.ai/new?${search({ q })}`,
	},
	t3: {
		title: "Open in T3 Chat",
		createUrl: (q: string) => `https://t3.chat/new?${search({ q })}`,
	},
	scira: {
		title: "Open in Scira",
		createUrl: (q: string) => `https://scira.ai/?${search({ q })}`,
	},
	v0: {
		title: "Open in v0",
		createUrl: (q: string) => `https://v0.app?${search({ q })}`,
	},
	cursor: {
		title: "Open in Cursor",
		createUrl: (text: string) =>
			`https://cursor.com/link/prompt?${search({ text })}`,
	},
} as const satisfies Record<string, OpenInProvider>;

interface OpenInApi {
	readonly query: () => string;
	readonly newTabLabel: string;
	/** A link was followed: the menu closes. */
	close(): void;
}

const OpenInContext = createContext<OpenInApi>("OpenIn");

/** Read after each link's text by a screen reader. */
const NEW_TAB_LABEL = " (opens in a new tab)";

export interface OpenInProps {
	/** The question to open, put in every service's URL. */
	query: Reactive<string>;
	open?: Reactive<boolean>;
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	/** Read after each link's text. Default `" (opens in a new tab)"`. */
	newTabLabel?: string;
	/** The trigger and the content, in a `() =>`. */
	children?: Parts;
}

/** The menu's state and the query. Renders no element of its own. */
export const OpenIn = component<OpenInProps>((props) => {
	const state = controllable<boolean>({
		value: props.open,
		initial: props.defaultOpen ?? false,
		onChange: props.onOpenChange,
	});
	provide<OpenInApi>(OpenInContext, {
		query: () => read(props.query),
		newTabLabel: props.newTabLabel ?? NEW_TAB_LABEL,
		close: () => state.set(false),
	});
	return DropdownMenu({
		open: () => state.current(),
		onOpenChange: (open) => state.set(open),
		children: props.children,
	});
});

export interface OpenInTriggerProps {
	/** The button's text. Default `"Open in chat"`. */
	children?: Slot;
	/** Sets `aria-label`, which replaces the visible text for a screen reader. */
	label?: Reactive<string | undefined>;
	/** Default `"outline"`. */
	variant?: ButtonVariants["variant"];
	size?: ButtonVariants["size"];
	/** Hides the chevron after the text. */
	hideChevron?: boolean;
	class?: Reactive<string>;
}

/** The button that opens the menu. */
export const OpenInTrigger = component<OpenInTriggerProps>((props) => {
	const variant = props.variant ?? "outline";
	return DropdownMenuTrigger({
		label: props.label,
		class: () =>
			cn(buttonVariants({ variant, size: props.size }), read(props.class)),
		children: html`${slot(props.children ?? "Open in chat")}${
			props.hideChevron === true ? null : ChevronDownIcon()
		}`,
	});
});

export interface OpenInContentProps {
	children?: Parts;
	/** Default `"start"`. */
	align?: Align;
	side?: Side;
	sideOffset?: number;
	/** Default `"w-60"`. */
	class?: Reactive<string>;
}

/** The menu panel. */
export const OpenInContent = component<OpenInContentProps>((props) =>
	DropdownMenuContent({
		align: props.align ?? "start",
		side: props.side,
		sideOffset: props.sideOffset,
		class: () => cn("w-60", read(props.class)),
		children: props.children,
	}),
);

export interface OpenInItemProps extends DropdownMenuItemProps {
	/**
	 * Makes the row a link that opens in a new tab: a URL, or one built from
	 * the query (encode it). Left out, the row is a plain menu item.
	 */
	href?: string | ((query: string) => string);
	/** Before the text: a logo the app may use. */
	icon?: Child;
	/** Read after the text. Default: the `OpenIn`'s. */
	newTabLabel?: string;
}

/** A row: a link to another service, or a plain menu item. */
export const OpenInItem = component<OpenInItemProps>((props) => {
	const href = props.href;
	if (href === undefined) return DropdownMenuItem(props);
	const menu = inject(OpenInContext);
	const url = (): string | undefined =>
		webHref(typeof href === "string" ? href : href(menu.query()));
	const newTab = props.newTabLabel ?? menu.newTabLabel;
	return html`<a
		data-slot="open-in-item"
		data-nebula-item
		role="menuitem"
		tabindex="-1"
		href="${url}"
		target="_blank"
		rel="noopener noreferrer"
		data-inset="${props.inset === true ? "" : undefined}"
		data-variant="${props.variant ?? "default"}"
		class="${() => cn(dropdownMenuClasses.item, read(props.class))}"
		@click="${() => {
			props.onSelect?.();
			menu.close();
		}}"
	>${props.icon === undefined ? null : html`<span class="shrink-0">${props.icon}</span>`}<span
			class="flex-1"
		>${slot(props.children)}<span class="sr-only">${newTab}</span></span>${ArrowUpRightIcon(
			{ class: "shrink-0 text-muted-foreground rtl:-scale-x-100" },
		)}</a>`;
});

export interface OpenInProviderProps {
	/** The row's text. Default: the service's title, "Open in ChatGPT". */
	children?: Slot;
	/** Replaces the service's URL; gets the query, to encode. */
	createUrl?: (query: string) => string;
	/** Before the text: a logo the app may use. */
	icon?: Child;
	/** Read after the text. Default: the `OpenIn`'s. */
	newTabLabel?: string;
	onSelect?: () => void;
	class?: Reactive<string>;
}

function providerRow(
	provider: OpenInProvider,
): (props?: OpenInProviderProps) => TemplateResult {
	return component<OpenInProviderProps>((props) =>
		OpenInItem({
			href: props.createUrl ?? provider.createUrl,
			icon: props.icon,
			newTabLabel: props.newTabLabel,
			onSelect: props.onSelect,
			class: props.class,
			children: props.children ?? provider.title,
		}),
	);
}

/** Opens the query in ChatGPT, with web search. */
export const OpenInChatGPT = providerRow(openInProviders.chatgpt);
/** Opens the query in a new Claude chat. */
export const OpenInClaude = providerRow(openInProviders.claude);
/** Opens the query in a new T3 Chat. */
export const OpenInT3 = providerRow(openInProviders.t3);
/** Opens the query in Scira. */
export const OpenInScira = providerRow(openInProviders.scira);
/** Opens the query in v0. */
export const OpenInv0 = providerRow(openInProviders.v0);
/** Opens the query as a prompt in Cursor. */
export const OpenInCursor = providerRow(openInProviders.cursor);

/** A heading in the menu. */
export const OpenInLabel = DropdownMenuLabel;
/** A line between groups of rows. */
export const OpenInSeparator = DropdownMenuSeparator;

export type OpenInLabelProps = DropdownMenuLabelProps;
export type OpenInSeparatorProps = DropdownMenuSeparatorProps;

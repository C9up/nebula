/**
 * TabBar — the main places of an application, at the bottom of a phone.
 *
 * No shadcn equivalent. Links in a navigation, not a `tablist`: each goes to a
 * page, the current one says `aria-current="page"`, and Tab walks them as it
 * does any link. Nothing hides by width: an application that wants the bar on
 * phones only adds `md:hidden`.
 *
 * The bar keeps clear of the screen's safe area (the home indicator, a notch
 * in landscape), which needs `viewport-fit=cover` in the page's viewport meta
 * to be anything but zero.
 */

import { component, html } from "@c9up/aurora";
import { type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { callHandler, type Reactive, read } from "../lib/props.js";

export interface TabBarProps {
	/** `TabBarItem`s. */
	children?: Slot;
	/** Names the navigation. Default `"Main"`. */
	label?: Reactive<string>;
	/** `"fixed"` pins it to the bottom of the screen. Default `"static"`. */
	position?: "static" | "fixed";
	class?: Reactive<string>;
}

export const TabBar = component<TabBarProps>(
	(props) => html`<nav
		data-slot="tab-bar"
		data-position="${props.position ?? "static"}"
		aria-label="${() => read(props.label) ?? "Main"}"
		class="${() =>
			cn(
				"w-full border-t bg-background pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]",
				props.position === "fixed" && "fixed inset-x-0 bottom-0 z-40",
				read(props.class),
			)}"
	><ul data-slot="tab-bar-list" class="flex">${slot(props.children)}</ul></nav>`,
);

export interface TabBarItemProps {
	href: string;
	/** Lets Photon follow the link without a page load, with `data-photon`. */
	photon?: boolean;
	/** Decorative: hidden from screen readers. */
	icon: Slot;
	label: Reactive<string>;
	/** The page the user is on. */
	active?: Reactive<boolean>;
	/** Nothing is drawn for 0 or no count. */
	count?: Reactive<number | undefined>;
	/** What a screen reader hears for the count, with its unit. Default the number. */
	countLabel?: (count: number) => string;
	/** Above it the screen shows `99+`. Default `99`. */
	maxCount?: number;
	/** `"muted"` for a count that asks for nothing. Default `"primary"`. */
	tone?: "primary" | "muted";
	onClick?: (event: MouseEvent) => void;
	class?: Reactive<string>;
}

export const TabBarItem = component<TabBarItemProps>((props) => {
	const active = (): boolean => read(props.active) === true;

	function count() {
		const total = read(props.count);
		if (total === undefined || total <= 0) return null;
		const max = props.maxCount ?? 99;
		return html`<span
			data-slot="tab-bar-count"
			class="${cn(
				"absolute start-1/2 top-1 ms-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[0.65rem] leading-none font-semibold ring-2 ring-background",
				props.tone === "muted"
					? "bg-muted text-foreground"
					: "bg-primary text-primary-foreground",
			)}"
		><span aria-hidden="true">${total > max ? `${max}+` : total}</span><span class="sr-only">${props.countLabel?.(total) ?? String(total)}</span></span>`;
	}

	// The count follows the label in the markup, so a link reads "Inbox 3 unread",
	// and is placed on the icon's corner.
	return html`<li data-slot="tab-bar-item" class="min-w-0 flex-1">
		<a
			data-slot="tab-bar-link"
			href="${props.href}"
			?data-photon="${props.photon === true}"
			aria-current="${() => (active() ? "page" : undefined)}"
			class="${() =>
				cn(
					"relative flex h-14 flex-col items-center justify-center gap-0.5 px-1 text-xs text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset",
					"aria-[current=page]:font-semibold aria-[current=page]:text-foreground aria-[current=page]:before:absolute aria-[current=page]:before:inset-x-3 aria-[current=page]:before:top-0 aria-[current=page]:before:border-t-2 aria-[current=page]:before:border-current",
					read(props.class),
				)}"
			@click="${(event: MouseEvent) => callHandler(props.onClick, event)}"
		><span data-slot="tab-bar-icon" aria-hidden="true" class="[&>svg]:size-5">${slot(props.icon)}</span> <span data-slot="tab-bar-label" class="max-w-full truncate">${() => read(props.label)}</span> ${count}</a>
	</li>`;
});

/**
 * Tabs — one panel visible at a time.
 *
 *   Tabs({ defaultValue: "account", children: () => html`
 *     ${TabsList({ children: html`
 *       ${TabsTrigger({ value: "account", children: "Account" })}
 *       ${TabsTrigger({ value: "password", children: "Password" })}
 *     ` })}
 *     ${TabsContent({ value: "account", children: "…" })}
 *     ${TabsContent({ value: "password", children: "…" })}
 *   ` })
 *
 * The WAI-ARIA tabs pattern in full: the tab list is a single tab stop with
 * arrows moving between tabs, each tab points at its panel with
 * `aria-controls`, and each panel points back with `aria-labelledby`. A
 * trigger and its panel find each other through the shared `value` — the ids
 * are minted once per value by the context, so neither has to know the other
 * exists.
 *
 * Activation is automatic — moving to a tab selects it — which is the right
 * default when panels are already rendered and switching costs nothing. The
 * `activateOnFocus: false` escape hatch exists for panels that fetch on
 * display, where arrowing past three tabs would fire three requests.
 *
 * NAMED DEVIATION — Radix unmounts an inactive panel unless it is
 * force-mounted. Here hidden panels stay mounted, so a form or a scroll
 * position inside one survives a trip to another tab. `hidden` keeps them out
 * of the layout and the accessibility tree, which is the behaviour
 * `display: none` would give without also removing them from the DOM.
 */

import {
	component,
	createContext,
	html,
	inject,
	onMount,
	provide,
	signal,
} from "@c9up/aurora";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { cva, type VariantProps } from "../lib/cva.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { type RovingItems, rovingItems } from "../primitives/rovingFocus.js";

export const tabsListVariants = cva(
	"group/tabs-list inline-flex w-fit items-center justify-center rounded-lg p-[3px] text-muted-foreground group-data-horizontal/tabs:h-8 group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col data-[variant=line]:rounded-none",
	{
		variants: {
			variant: {
				default: "bg-muted",
				line: "gap-1 bg-transparent",
			},
		},
		defaultVariants: { variant: "default" },
	},
);

export type TabsListVariants = VariantProps<typeof tabsListVariants>;

const triggerClasses =
	"relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap text-foreground/60 transition-all group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 dark:text-muted-foreground dark:hover:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-sm group-data-[variant=line]/tabs-list:data-active:shadow-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

/** The line variant drops the surface the active tab otherwise gets. */
const triggerLineClasses =
	"group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-active:bg-transparent dark:group-data-[variant=line]/tabs-list:data-active:border-transparent dark:group-data-[variant=line]/tabs-list:data-active:bg-transparent";

/** The filled look: the active tab gets a surface of its own. */
const triggerSurfaceClasses =
	"data-active:bg-background data-active:text-foreground dark:data-active:border-input dark:data-active:bg-input/30 dark:data-active:text-foreground";

/** The underlined look: a rule along the active tab's edge, faded in. */
const triggerUnderlineClasses =
	"after:absolute after:bg-foreground after:opacity-0 after:transition-opacity group-data-horizontal/tabs:after:inset-x-0 group-data-horizontal/tabs:after:bottom-[-5px] group-data-horizontal/tabs:after:h-0.5 group-data-vertical/tabs:after:inset-y-0 group-data-vertical/tabs:after:-right-1 group-data-vertical/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-active:after:opacity-100";

interface TabIds {
	readonly tab: string;
	readonly panel: string;
}

interface TabsApi {
	readonly orientation: "horizontal" | "vertical";
	/** The `id` of the element that holds the triggers. */
	readonly listId: string;
	/** The arrows between the triggers. */
	readonly keys: RovingItems;
	readonly active: () => string;
	select(value: string): void;
	/**
	 * This Tabs' ids for a value.
	 *
	 * Minted on first ask and kept, so a trigger and its panel — built at
	 * different moments and knowing only the value they share — name the same
	 * pair. Per instance, because ids must be unique on a page.
	 */
	ids(value: string): TabIds;
	/**
	 * A trigger announcing itself, so the first ENABLED one becomes the default
	 * when the caller named none. A disabled tab selected by default shows a
	 * panel nothing can navigate back to.
	 */
	registerTrigger(value: string, disabled: boolean): void;
}

const TabsContext = createContext<TabsApi>("Tabs");

export interface TabsProps {
	/**
	 * Selected at first render. Defaults to the first trigger built.
	 *
	 * NAMED DEVIATION — Radix selects nothing without one, which leaves every
	 * panel hidden and the tab list without a tab stop.
	 */
	defaultValue?: string;
	value?: Reactive<string | undefined>;
	orientation?: "horizontal" | "vertical";
	/** Selecting follows focus. Default `true`. */
	activateOnFocus?: boolean;
	onValueChange?: (value: string) => void;
	class?: Reactive<string>;
	children?: Parts;
}

export const Tabs = component<TabsProps>((props) => {
	const orientation = props.orientation ?? "horizontal";
	const internal = signal(props.defaultValue ?? "");
	const ids = new Map<string, TabIds>();

	function active(): string {
		const external = read(props.value);
		return external === undefined ? internal() : external;
	}

	function select(value: string): void {
		if (active() === value) return;
		internal(value);
		props.onValueChange?.(value);
	}

	function idsOf(value: string): TabIds {
		let found = ids.get(value);
		if (found === undefined) {
			found = { tab: uid("tab"), panel: uid("tab-panel") };
			ids.set(value, found);
		}
		return found;
	}

	function selectTab(id: string): void {
		for (const [value, { tab }] of ids) if (tab === id) select(value);
	}

	const listId = uid("tabs-list");
	provide<TabsApi>(TabsContext, {
		orientation,
		listId,
		keys: rovingItems({
			group: listId,
			orientation,
			entry: () => ids.get(active())?.tab,
			onSelect: selectTab,
			onFocusChange: (id) => {
				if (props.activateOnFocus !== false) selectTab(id);
			},
		}),
		active,
		select,
		ids: idsOf,
		registerTrigger(value, disabled) {
			if (disabled) return;
			if (props.defaultValue !== undefined || internal() !== "") return;
			internal(value);
		},
	});

	return html`<div
		data-slot="tabs"
		data-orientation="${orientation}"
		class="${() =>
			cn("group/tabs flex gap-2 data-horizontal:flex-col", read(props.class))}"
	>${props.children?.()}</div>`;
});

export interface TabsListProps extends TabsListVariants {
	children?: Slot;
	class?: Reactive<string>;
}

/**
 * The row of triggers, and the single tab stop that holds them.
 *
 * It hears the arrows for all of them (see `rovingItems`).
 */
export const TabsList = component<TabsListProps>((props) => {
	const tabs = inject(TabsContext);

	return html`<div
		data-slot="tabs-list"
		id="${tabs.listId}"
		role="tablist"
		data-variant="${props.variant ?? "default"}"
		aria-orientation="${tabs.orientation}"
		class="${() =>
			cn(tabsListVariants({ variant: props.variant }), read(props.class))}"
		@keydown="${tabs.keys.onKeyDown}"
	>${slot(props.children)}</div>`;
});

export interface TabsTriggerProps {
	value: string;
	children?: Slot;
	disabled?: boolean;
	class?: Reactive<string>;
}

export const TabsTrigger = component<TabsTriggerProps>((props) => {
	const tabs = inject(TabsContext);
	const ids = tabs.ids(props.value);
	tabs.registerTrigger(props.value, props.disabled === true);
	const selected = (): boolean => tabs.active() === props.value;
	const disabled = props.disabled === true;
	// Without its script the page has no arrows: Tab has to reach every tab,
	// so none is left out of its way before the mount.
	const mounted = signal(false);
	onMount(() => {
		const remove = tabs.keys.add({ id: ids.tab, disabled });
		mounted(true);
		return remove;
	});

	return html`<button
		type="button"
		data-slot="tabs-trigger"
		id="${ids.tab}"
		role="tab"
		data-value="${props.value}"
		data-state="${() => (selected() ? "active" : "inactive")}"
		data-orientation="${tabs.orientation}"
		data-disabled="${disabled ? "" : undefined}"
		aria-selected="${() => (selected() ? "true" : "false")}"
		aria-controls="${ids.panel}"
		?disabled="${disabled}"
		tabindex="${() => (!mounted() || disabled ? undefined : tabs.keys.isTabStop(ids.tab) ? "0" : "-1")}"
		class="${() =>
			cn(
				triggerClasses,
				triggerLineClasses,
				triggerSurfaceClasses,
				triggerUnderlineClasses,
				read(props.class),
			)}"
		@click="${() => tabs.select(props.value)}"
		@focus="${() => tabs.keys.onFocus(ids.tab)}"
		@blur="${() => tabs.keys.onBlur(ids.tab)}"
	>${slot(props.children)}</button>`;
});

export interface TabsContentProps {
	value: string;
	children?: Slot;
	class?: Reactive<string>;
}

export const TabsContent = component<TabsContentProps>((props) => {
	const tabs = inject(TabsContext);
	const ids = tabs.ids(props.value);
	return html`<div
		data-slot="tabs-content"
		id="${ids.panel}"
		role="tabpanel"
		aria-labelledby="${ids.tab}"
		data-state="${() => (tabs.active() === props.value ? "active" : "inactive")}"
		data-orientation="${tabs.orientation}"
		tabindex="0"
		?hidden="${() => tabs.active() !== props.value}"
		class="${() => cn("flex-1 text-sm outline-none", read(props.class))}"
	>${slot(props.children)}</div>`;
});

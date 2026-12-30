/// <reference lib="dom" />
/**
 * The menu panel, shared by every menu-shaped surface.
 *
 * DropdownMenu, ContextMenu and Menubar differ only in what opens them — a
 * button, a right-click, a bar of buttons. The panel itself, its entries, its
 * keyboard model and its submenus are identical, and live here.
 *
 * **Entries are data.** A menu is a list, and describing it as one is what
 * lets the panel enforce things no individual item can see: which radio in a
 * group is selected, where the separators fall, and — the one that matters
 * most — that activating any item closes the whole stack, submenus included.
 *
 * **Submenus are imperative.** `floatingSurface` registers mount and unmount
 * hooks, so it can only be called from a component setup. A submenu opens from
 * inside portalled content, long after setup has run, so it wires `portal`,
 * `autoPosition` and `dismissable` directly. The stack of open submenus is
 * held here and unwound together.
 *
 * The keyboard model is the WAI-ARIA menu pattern: arrows move, Home and End
 * jump, typing seeks, ArrowRight opens a submenu, ArrowLeft closes it, and
 * Escape or activating an item closes everything. Escape closes the whole
 * menu even from a submenu, as Radix's `MenuSubContent` does: its
 * `onEscapeKeyDown` calls the root's `onClose`.
 */

import { component, html, onMount, type TemplateResult } from "@c9up/aurora";
import type { Child } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { CheckIcon, ChevronRightIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { dismissable } from "./dismissable.js";
import { autoPosition } from "./floating.js";
import { focusSilently } from "./focusable.js";
import { portal } from "./portal.js";
import { rovingFocus } from "./rovingFocus.js";
import { typeahead } from "./typeahead.js";

// ─── entries ─────────────────────────────────────────────────────────

export interface MenuAction {
	type?: "item";
	label: Child;
	icon?: Child;
	/** Rendered right-aligned. Display only — bind the real shortcut yourself. */
	shortcut?: string;
	disabled?: boolean;
	/** Styles the entry as a destructive action. */
	destructive?: boolean;
	onSelect?: () => void;
}

export interface MenuCheckbox {
	type: "checkbox";
	label: Child;
	checked: boolean;
	disabled?: boolean;
	onCheckedChange?: (checked: boolean) => void;
}

export interface MenuRadioGroup {
	type: "radio-group";
	value: string;
	options: ReadonlyArray<{ value: string; label: Child; disabled?: boolean }>;
	onValueChange?: (value: string) => void;
}

export interface MenuLabel {
	type: "label";
	label: Child;
}

export interface MenuSeparator {
	type: "separator";
}

export interface MenuSubmenu {
	type: "submenu";
	label: Child;
	icon?: Child;
	disabled?: boolean;
	entries: readonly MenuEntry[];
}

export type MenuEntry =
	| MenuAction
	| MenuCheckbox
	| MenuRadioGroup
	| MenuLabel
	| MenuSeparator
	| MenuSubmenu;

// ─── classes ─────────────────────────────────────────────────────────

/**
 * Upstream's class strings for one kind of menu.
 *
 * shadcn's three menu files differ in small ways (the menubar's marks sit on
 * the left, its label is not muted, a context submenu has a border), and each
 * row's `group/<kind>-item` name has to match its shortcut's `group-focus/…`.
 * So each kind gets its own literal set rather than one shared string.
 *
 * `--nebula-available-height`, `--nebula-anchor-width` and
 * `--nebula-transform-origin` stand in for Radix's per-component custom
 * properties; `autoPosition` writes all three. `outline-none` on the panels
 * and `motion-reduce:animate-none` are ours: the panel takes focus, and
 * reduced motion closes at once.
 */
export interface MenuClasses {
	readonly panel: string;
	readonly subPanel: string;
	readonly item: string;
	readonly checkboxItem: string;
	readonly radioItem: string;
	readonly indicator: string;
	readonly label: string;
	readonly separator: string;
	readonly shortcut: string;
	readonly subTrigger: string;
	readonly subTriggerIcon: string;
}

export const dropdownMenuClasses: MenuClasses = {
	panel:
		"z-50 max-h-(--nebula-available-height) w-(--nebula-anchor-width) min-w-32 origin-(--nebula-transform-origin) overflow-x-hidden overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:overflow-hidden data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 outline-none motion-reduce:animate-none",
	subPanel:
		"z-50 min-w-[96px] origin-(--nebula-transform-origin) overflow-hidden rounded-lg bg-popover p-1 text-popover-foreground shadow-lg ring-1 ring-foreground/10 duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 outline-none motion-reduce:animate-none",
	item: "group/dropdown-menu-item relative flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground data-inset:pl-7 data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 data-[variant=destructive]:focus:text-destructive dark:data-[variant=destructive]:focus:bg-destructive/20 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 data-[variant=destructive]:*:[svg]:text-destructive",
	checkboxItem:
		"relative flex cursor-default items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground focus:**:text-accent-foreground data-inset:pl-7 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
	radioItem:
		"relative flex cursor-default items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground focus:**:text-accent-foreground data-inset:pl-7 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
	indicator:
		"pointer-events-none absolute right-2 flex items-center justify-center",
	label:
		"px-1.5 py-1 text-xs font-medium text-muted-foreground data-inset:pl-7",
	separator: "-mx-1 my-1 h-px bg-border",
	shortcut:
		"ml-auto text-xs tracking-widest text-muted-foreground group-focus/dropdown-menu-item:text-accent-foreground",
	subTrigger:
		"flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground data-inset:pl-7 data-open:bg-accent data-open:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
	subTriggerIcon: "rtl:rotate-180 ml-auto",
};

export const contextMenuClasses: MenuClasses = {
	panel:
		"z-50 max-h-(--nebula-available-height) min-w-36 origin-(--nebula-transform-origin) overflow-x-hidden overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 outline-none motion-reduce:animate-none",
	subPanel:
		"z-50 min-w-32 origin-(--nebula-transform-origin) overflow-hidden rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 outline-none motion-reduce:animate-none",
	item: "group/context-menu-item relative flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-inset:pl-7 data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 data-[variant=destructive]:focus:text-destructive dark:data-[variant=destructive]:focus:bg-destructive/20 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 focus:*:[svg]:text-accent-foreground data-[variant=destructive]:*:[svg]:text-destructive",
	checkboxItem:
		"relative flex cursor-default items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-inset:pl-7 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
	radioItem:
		"relative flex cursor-default items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-inset:pl-7 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
	indicator: "pointer-events-none absolute right-2",
	label:
		"px-1.5 py-1 text-xs font-medium text-muted-foreground data-inset:pl-7",
	separator: "-mx-1 my-1 h-px bg-border",
	shortcut:
		"ml-auto text-xs tracking-widest text-muted-foreground group-focus/context-menu-item:text-accent-foreground",
	subTrigger:
		"flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-inset:pl-7 data-open:bg-accent data-open:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
	subTriggerIcon: "rtl:rotate-180 ml-auto",
};

/**
 * nova's menubar panel has no exit classes: it closes at once, which
 * `floatingSurface` handles as a part with no animation.
 */
export const menubarClasses: MenuClasses = {
	panel:
		"z-50 min-w-36 origin-(--nebula-transform-origin) overflow-hidden rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 outline-none motion-reduce:animate-none",
	subPanel:
		"z-50 min-w-32 origin-(--nebula-transform-origin) overflow-hidden rounded-lg bg-popover p-1 text-popover-foreground shadow-lg ring-1 ring-foreground/10 duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 outline-none motion-reduce:animate-none",
	item: "group/menubar-item relative flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground data-inset:pl-7 data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 data-[variant=destructive]:focus:text-destructive dark:data-[variant=destructive]:focus:bg-destructive/20 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 data-[variant=destructive]:*:[svg]:text-destructive!",
	checkboxItem:
		"relative flex cursor-default items-center gap-1.5 rounded-md py-1 pr-1.5 pl-7 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground focus:**:text-accent-foreground data-inset:pl-7 data-disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0",
	radioItem:
		"relative flex cursor-default items-center gap-1.5 rounded-md py-1 pr-1.5 pl-7 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground focus:**:text-accent-foreground data-inset:pl-7 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
	indicator:
		"pointer-events-none absolute left-1.5 flex size-4 items-center justify-center [&_svg:not([class*='size-'])]:size-4",
	label: "px-1.5 py-1 text-sm font-medium data-inset:pl-7",
	separator: "-mx-1 my-1 h-px bg-border",
	shortcut:
		"ml-auto text-xs tracking-widest text-muted-foreground group-focus/menubar-item:text-accent-foreground",
	subTrigger:
		"flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-none select-none focus:bg-accent focus:text-accent-foreground data-inset:pl-7 data-open:bg-accent data-open:text-accent-foreground [&_svg:not([class*='size-'])]:size-4",
	subTriggerIcon: "rtl:rotate-180 ml-auto size-4",
};

/** The dropdown's panel, which the entries-based `menuPanel` also uses. */
export const menuPanelClasses = dropdownMenuClasses.panel;

/** The entries-based panel's rows take the dropdown's look. */
const entryClasses = dropdownMenuClasses;

// ─── rendering ───────────────────────────────────────────────────────

export interface MenuPanelOptions {
	id: string;
	entries: readonly MenuEntry[];
	/** Close the whole menu stack — called after an item is activated. */
	onCloseAll: () => void;
	labelledBy?: string;
	class?: string;
}

/** The panel's markup. Behaviour is attached separately by `wireMenu`. */
export function menuPanel(options: MenuPanelOptions): TemplateResult {
	return html`<div
		data-slot="menu-content"
		id="${options.id}"
		role="menu"
		aria-labelledby="${options.labelledBy}"
		aria-orientation="vertical"
		tabindex="-1"
		class="${cn(menuPanelClasses, options.class)}"
	>${options.entries.map((entry) => renderEntry(entry, options.onCloseAll))}</div>`;
}

function renderEntry(entry: MenuEntry, closeAll: () => void): Child {
	if (isSeparator(entry)) {
		return html`<div role="separator" class="${entryClasses.separator}"></div>`;
	}
	if (isLabel(entry)) {
		return html`<div
			role="presentation"
			class="${entryClasses.label}"
		>${entry.label}</div>`;
	}
	if (isCheckbox(entry)) return renderCheckbox(entry, closeAll);
	if (isRadioGroup(entry)) return renderRadioGroup(entry, closeAll);
	if (isSubmenu(entry)) return renderSubmenuTrigger(entry, closeAll);
	return renderAction(entry, closeAll);
}

function renderAction(entry: MenuAction, closeAll: () => void): Child {
	return html`<div
		role="menuitem"
		data-nebula-item
		data-variant="${entry.destructive === true ? "destructive" : "default"}"
		data-disabled="${entry.disabled === true ? "" : undefined}"
		aria-disabled="${entry.disabled === true ? "true" : undefined}"
		tabindex="-1"
		class="${entryClasses.item}"
		@click="${() => activate(entry.disabled, entry.onSelect, closeAll)}"
	>
		${entry.icon}
		<span class="flex-1 truncate">${entry.label}</span>
		${
			entry.shortcut === undefined
				? null
				: html`<span class="${entryClasses.shortcut}">${entry.shortcut}</span>`
		}
	</div>`;
}

function renderCheckbox(entry: MenuCheckbox, closeAll: () => void): Child {
	return html`<div
		role="menuitemcheckbox"
		data-nebula-item
		aria-checked="${entry.checked ? "true" : "false"}"
		data-disabled="${entry.disabled === true ? "" : undefined}"
		tabindex="-1"
		class="${entryClasses.checkboxItem}"
		@click="${() =>
			activate(
				entry.disabled,
				() => entry.onCheckedChange?.(!entry.checked),
				closeAll,
			)}"
	>
		<span class="${entryClasses.indicator}">
			${entry.checked ? CheckIcon() : null}
		</span>
		${entry.label}
	</div>`;
}

function renderRadioGroup(entry: MenuRadioGroup, closeAll: () => void): Child {
	return html`<div role="group">
		${entry.options.map(
			(option) => html`<div
				role="menuitemradio"
				data-nebula-item
				aria-checked="${option.value === entry.value ? "true" : "false"}"
				data-disabled="${option.disabled === true ? "" : undefined}"
				tabindex="-1"
				class="${entryClasses.radioItem}"
				@click="${() =>
					activate(
						option.disabled,
						() => entry.onValueChange?.(option.value),
						closeAll,
					)}"
			>
				<span class="${entryClasses.indicator}">
					${option.value === entry.value ? CheckIcon() : null}
				</span>
				${option.label}
			</div>`,
		)}
	</div>`;
}

/**
 * How a submenu's panel is produced when the row is opened.
 *
 * A factory rather than the panel itself, because a submenu is built fresh on
 * each open: a panel kept from a previous open would carry the DOM state
 * `wireMenu` left on it, and reusing a node that has already been torn down is
 * how a menu ends up showing the previous row's entries.
 *
 * The entries-based API supplies one that calls `menuPanel`; the composed
 * parts supply one that returns the markup they were given. `wireMenu` cannot
 * tell the two apart, which is the point — the keyboard model works on the
 * rendered DOM, never on the description that produced it.
 */
export type SubmenuPanel = (options: { id: string }) => TemplateResult;

function renderSubmenuTrigger(entry: MenuSubmenu, closeAll: () => void): Child {
	return SubmenuTriggerRow({ entry, closeAll });
}

/**
 * A submenu's trigger row: a component, so the panel factory it registers
 * lives exactly as long as the row is mounted.
 */
const SubmenuTriggerRow = component<{
	entry: MenuSubmenu;
	closeAll: () => void;
}>(({ entry, closeAll }) => {
	const id = uid("menu-sub-trigger");
	const row = html`<div
		role="menuitem"
		data-nebula-item
		data-submenu="${id}"
		data-disabled="${entry.disabled === true ? "" : undefined}"
		aria-haspopup="menu"
		aria-expanded="false"
		data-state="closed"
		tabindex="-1"
		class="${entryClasses.subTrigger}"
	>
		${entry.icon}
		<span class="flex-1 truncate">${entry.label}</span>
		${ChevronRightIcon({ class: entryClasses.subTriggerIcon })}
	</div>`;

	const entries = entry.entries;
	registerSubmenu(id, ({ id: panelId }) =>
		menuPanel({ id: panelId, entries, onCloseAll: closeAll }),
	);
	return row;
});

/**
 * The panel factory of each submenu trigger mounted in the document, by the
 * trigger's `data-submenu` id.
 *
 * The factory holds callbacks and nested markup, which cannot be serialised
 * into an attribute. It is known while the template is built, and the row
 * only exists once mounted: an entry is added when the trigger mounts and
 * removed when it unmounts. A template built on the server is never mounted,
 * so nothing is kept there — a factory registered while building it stayed
 * here for the life of the process, with everything its items close over.
 */
const mountedSubmenus = new Map<string, SubmenuPanel>();

function activate(
	disabled: boolean | undefined,
	onSelect: (() => void) | undefined,
	closeAll: () => void,
): void {
	if (disabled === true) return;
	onSelect?.();
	closeAll();
}

// ─── behaviour ───────────────────────────────────────────────────────

export interface WireMenuOptions {
	/** Close the whole stack, back to the original trigger. */
	onCloseAll: () => void;
	/** Focus the first item as soon as the panel opens. */
	autoFocusFirst?: boolean;
	/**
	 * Close *this* panel and return focus to whatever opened it.
	 *
	 * Supplied only when wiring a submenu, and it is what makes ArrowLeft work
	 * inside one. A submenu is portalled, so its keydowns never bubble to the
	 * parent panel's listener — the parent hands down a way to be called
	 * instead. Without it ArrowLeft does nothing at all. Escape is not handled
	 * here: `dismissable` sees it first, at the document.
	 */
	onCloseSelf?: () => void;
}

/**
 * Attach the keyboard model and submenu handling to a live panel.
 *
 * Returns a teardown that also closes any submenus still open, which is what
 * keeps a stack of three from leaving two behind when the root closes.
 */
export function wireMenu(
	panel: HTMLElement,
	options: WireMenuOptions,
): () => void {
	const open: Array<{ readonly trigger: HTMLElement; close(): void }> = [];

	function closeSubmenusFrom(depth: number): void {
		while (open.length > depth) open.pop()?.close();
	}

	const group = rovingFocus({
		container: () => panel,
		itemSelector: "[data-nebula-item]",
		orientation: "vertical",
		// Moving off a submenu's trigger closes it, so the pointer travelling
		// down a menu does not leave a trail of open panels behind it.
		onFocusChange: (item) => {
			if (item.getAttribute("data-submenu") === null) closeSubmenusFrom(0);
		},
		onSelect: (item) => {
			if (item.getAttribute("data-submenu") !== null) openSubmenu(item);
			else item.click();
		},
	});
	group.sync();

	const seek = typeahead({
		items: () => group.items(),
		onMatch: (item) => focusSilently(item),
	});

	function openSubmenu(trigger: HTMLElement): void {
		const triggerId = trigger.getAttribute("data-submenu");
		const build =
			triggerId === null ? undefined : mountedSubmenus.get(triggerId);
		if (build === undefined) return;
		closeSubmenusFrom(0);

		const panelId = uid("menu-sub");
		const mount = portal(build({ id: panelId }));
		const element = mount.host.firstElementChild;
		if (!(element instanceof HTMLElement)) {
			mount.close();
			return;
		}

		element.setAttribute("data-state", "open");
		// Radix marks the open submenu's row too; `data-open:bg-accent` keeps it
		// lit while focus is in the submenu.
		trigger.setAttribute("data-state", "open");
		trigger.setAttribute("aria-expanded", "true");
		trigger.setAttribute("aria-controls", panelId);

		// Submenus sit beside their parent, overlapping it slightly, which is what
		// lets the pointer travel diagonally into them without crossing a gap.
		const position = autoPosition(trigger, element, {
			wrapper: mount.host,
			placement: "right-start",
			offset: -4,
		});

		const layer = dismissable({
			element: () => element,
			exclude: () => [trigger, panel],
			onDismiss: () => closeSubmenusFrom(0),
			// Escape in a submenu closes the whole menu, as Radix's does: this
			// layer hands Escape to the root menu's layer below it. That listener
			// captures at the document, so the panel's own keydown never sees it.
			escapeKey: "passthrough",
		});

		const inner = wireMenu(element, {
			...options,
			onCloseSelf: () => {
				closeSubmenusFrom(0);
				focusSilently(trigger);
			},
		});
		// A lookup inside the panel held here: its rows come from the app.
		const firstItem = element.querySelector("[data-nebula-item]");
		if (firstItem instanceof HTMLElement) focusSilently(firstItem);

		open.push({
			trigger,
			close(): void {
				inner();
				layer.remove();
				position.stop();
				// Back to its row, or the focus falls to `<body>` with the panel
				// and the menu closing behind it has none to give back.
				if (element.contains(document.activeElement)) focusSilently(trigger);
				mount.close();
				trigger.setAttribute("aria-expanded", "false");
				trigger.setAttribute("data-state", "closed");
				trigger.removeAttribute("aria-controls");
			},
		});
	}

	// One listener by hand rather than event modifiers: the panel may not come
	// from a template of ours, and what each of the three keys does depends on
	// what is open, with everything else going to the type-ahead.
	function onKeyDown(event: KeyboardEvent): void {
		const active = document.activeElement;
		const inside = active instanceof Node && panel.contains(active);

		if (event.key === "ArrowRight" && inside) {
			if (!(active instanceof HTMLElement)) return;
			if (active.getAttribute("data-submenu") === null) return;
			event.preventDefault();
			event.stopPropagation();
			openSubmenu(active);
			return;
		}

		// One level per ArrowLeft, as Radix's `SUB_CLOSE_KEYS`: a submenu three
		// deep takes three presses. Closing a child we opened comes first; with
		// none open, this panel is itself the child and asks its parent to close
		// it. Escape never gets here with a menu open: `dismissable` captures it
		// at the document and closes the whole menu.
		if (event.key === "ArrowLeft") {
			if (open.length > 0) {
				event.preventDefault();
				event.stopPropagation();
				closeSubmenusFrom(open.length - 1);
				return;
			}
			if (options.onCloseSelf !== undefined) {
				event.preventDefault();
				event.stopPropagation();
				options.onCloseSelf();
				return;
			}
			// A root menu ignores ArrowLeft.
			return;
		}

		if (event.key === "Tab") {
			// Tab out of a menu means "I am done here", not "next item".
			options.onCloseAll();
			return;
		}

		if (inside) seek.handleKey(event);
	}

	/**
	 * Radix's `onItemLeave`: the pointer leaving a row, or resting on a
	 * disabled one, hands focus back to the panel, so no row stays lit under
	 * a pointer that is no longer on it. Keyboard focus is untouched: this only
	 * runs when focus is already on one of this panel's rows.
	 */
	function leaveItem(): void {
		const active = document.activeElement;
		if (active === panel || !(active instanceof Node)) return;
		if (!panel.contains(active)) return;
		focusSilently(panel);
	}

	function onPointerOver(event: Event): void {
		if (!fromMouse(event)) return;
		const target = event.target;
		if (!(target instanceof Element)) return;
		const item = target.closest("[data-nebula-item]");
		if (!(item instanceof HTMLElement)) return;
		if (item.hasAttribute("data-disabled")) {
			leaveItem();
			return;
		}

		focusSilently(item);
		// Hover focuses the row directly rather than going through rovingFocus,
		// so its `onFocusChange` never runs — the close has to be explicit here
		// or the pointer leaves a trail of open panels behind it.
		if (item.getAttribute("data-submenu") !== null) openSubmenu(item);
		else closeSubmenusFrom(0);
	}

	/**
	 * A click on a submenu's row opens it, as Radix's `onClick` does. Hover
	 * opens it for a mouse first; a tap has no hover, so without this a touch
	 * screen could never reach a submenu.
	 */
	function onClick(event: Event): void {
		const target = event.target;
		if (!(target instanceof Element)) return;
		const item = target.closest("[data-submenu]");
		if (!(item instanceof HTMLElement) || !panel.contains(item)) return;
		if (item.hasAttribute("data-disabled")) return;
		focusSilently(item);
		if (open[0]?.trigger === item) return;
		openSubmenu(item);
	}

	function onPointerOut(event: Event): void {
		if (!fromMouse(event) || !(event instanceof MouseEvent)) return;
		const target = event.target;
		if (!(target instanceof Element)) return;
		const item = target.closest("[data-nebula-item]");
		if (!(item instanceof HTMLElement) || !panel.contains(item)) return;
		const next = event.relatedTarget;
		// Still on the same row, or already on another one, which focuses itself.
		if (next instanceof Node && item.contains(next)) return;
		if (next instanceof Element) {
			const other = next.closest("[data-nebula-item]");
			if (other !== null && panel.contains(other)) return;
		}
		// Off a submenu's row into its open submenu: that row stays lit, as
		// Radix's grace area keeps it.
		if (item.getAttribute("data-submenu") !== null && open.length > 0) return;
		leaveItem();
	}

	// By hand, not `on`: they last until the returned teardown. The panel is
	// wired from inside the effect that opens it, and `on` would drop them when
	// that effect runs again, leaving an open menu deaf.
	panel.addEventListener("keydown", onKeyDown);
	panel.addEventListener("pointerover", onPointerOver);
	panel.addEventListener("pointerout", onPointerOut);
	panel.addEventListener("click", onClick);

	if (options.autoFocusFirst === true) {
		const first = group.items()[0];
		if (first !== undefined) focusSilently(first);
	}

	return (): void => {
		closeSubmenusFrom(0);
		panel.removeEventListener("keydown", onKeyDown);
		panel.removeEventListener("pointerover", onPointerOver);
		panel.removeEventListener("pointerout", onPointerOut);
		panel.removeEventListener("click", onClick);
		seek.reset();
		group.destroy();
	};
}

/**
 * Radix's `whenMouse`: hover moves focus for a mouse only. A touch or pen
 * "hover" is the start of a tap, and focusing on it fights the tap. An event
 * with no `pointerType` (a plain `MouseEvent`) counts as a mouse.
 */
function fromMouse(event: Event): boolean {
	if (typeof PointerEvent === "function" && event instanceof PointerEvent) {
		return event.pointerType === "mouse" || event.pointerType === "";
	}
	return true;
}

/**
 * Register a submenu's panel factory against its trigger id, for as long as
 * the component whose setup calls this is mounted. Call it from a setup.
 *
 * The parts in `DropdownMenu` and friends build their own markup, so they hand
 * the factory over directly instead of going through `MenuEntry`.
 */
export function registerSubmenu(id: string, build: SubmenuPanel): void {
	onMount(() => {
		mountedSubmenus.set(id, build);
		return () => {
			if (mountedSubmenus.get(id) === build) mountedSubmenus.delete(id);
		};
	});
}

// ─── entry guards ────────────────────────────────────────────────────
//
// Discriminating on an optional `type` needs real guards: `entry.type ===
// "item"` is false for a plain action, which leaves it undiscriminated. Each
// guard names the shape it accepts so the renderer narrows without a cast.

function isSeparator(entry: MenuEntry): entry is MenuSeparator {
	return entry.type === "separator";
}

function isLabel(entry: MenuEntry): entry is MenuLabel {
	return entry.type === "label";
}

function isCheckbox(entry: MenuEntry): entry is MenuCheckbox {
	return entry.type === "checkbox";
}

function isRadioGroup(entry: MenuEntry): entry is MenuRadioGroup {
	return entry.type === "radio-group";
}

function isSubmenu(entry: MenuEntry): entry is MenuSubmenu {
	return entry.type === "submenu";
}

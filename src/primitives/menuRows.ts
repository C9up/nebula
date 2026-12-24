/// <reference lib="dom" />
/**
 * A menu's behaviour where there is no DOM (an app drawn by orbit): the
 * arrows, type-ahead, hover and submenus that `wireMenu` reads off a live
 * panel in a browser. Here the rows announce themselves instead, through a
 * context, and the `platform` shows the panels.
 *
 * In a browser `menuRows` is inert: its handlers do nothing and its rows get
 * no `id`, so the markup and the behaviour stay `wireMenu`'s.
 */
import {
	createContext,
	onMount,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import { uid } from "../lib/id.js";
import type { Placement, Rect } from "./floating.js";
import {
	insideOpenLayers,
	layerSurface,
	showBeside,
	slidUnderMouse,
} from "./layerSurface.js";
import { type Layers, platform } from "./platform.js";
import { rovingItems } from "./rovingFocus.js";
import { typeaheadOver } from "./typeahead.js";

/** What a row's template binds. */
export interface MenuRow {
	readonly id: string | undefined;
	readonly focus: () => void;
	readonly blur: () => void;
	readonly enter: (event: unknown) => void;
	readonly leave: (event: unknown) => void;
}

export interface MenuRowOptions {
	disabled?: boolean;
	/** Enter, Space: what a click does. */
	select: () => void;
	/** The submenu the row opens. */
	submenu?: Submenu;
}

export interface Submenu {
	readonly rows: MenuRows;
	/** The `id` of the row that opens it. */
	readonly triggerId: string;
	/** Whether it shows (reactive); always false in a browser. */
	readonly isOpen: () => boolean;
	/** Show it; nothing in a browser, where `wireMenu` does. */
	open(): void;
	close(): void;
}

/** One panel's rows. */
export interface MenuRows {
	/** False in a browser, where `wireMenu` does all of this. */
	readonly live: boolean;
	/** The panel's `id`. */
	readonly panelId: string;
	/** Announce a row, from its component's setup. */
	row(options: MenuRowOptions): MenuRow;
	/** A submenu of this panel. `panel` builds it, fresh on each open. */
	submenu(
		triggerId: string,
		panel: (rows: MenuRows) => TemplateResult,
	): Submenu;
	/** The panel's `@keydown`; whether a submenu opened or closed on it. */
	onKeyDown(event: KeyboardEvent): boolean;
	focusFirst(): void;
	/** Close the submenu open from this panel. */
	closeSubmenu(): void;
}

const nothing = (): void => {};
const INERT_ROW: MenuRow = {
	id: undefined,
	focus: nothing,
	blur: nothing,
	enter: nothing,
	leave: nothing,
};
const INERT: MenuRows = {
	live: false,
	panelId: "",
	row: () => INERT_ROW,
	submenu: (triggerId) => ({
		rows: INERT,
		triggerId,
		isOpen: () => false,
		open: nothing,
		close: nothing,
	}),
	onKeyDown: () => false,
	focusFirst: nothing,
	closeSubmenu: nothing,
};

/** The panel the rows are in. A menu that provides none is a browser's. */
export const MenuRowsContext = createContext<MenuRows>("MenuRows", INERT);

/** What the panels of one menu share, the submenus included. */
interface Shared {
	readonly layers: Layers;
	/** Escape, Tab: the whole menu closes. */
	closeAll(): void;
}

function panelRows(
	panelId: string,
	shared: Shared,
	/** ArrowLeft: back to the row that opened this panel. */
	closeSelf?: () => void,
): MenuRows {
	const rows = new Map<string, MenuRowOptions>();
	let opened: Submenu | null = null;

	function closeSubmenu(): void {
		opened?.close();
		opened = null;
	}

	function openSubmenu(submenu: Submenu): void {
		if (opened === submenu && untrack(submenu.isOpen)) return;
		closeSubmenu();
		opened = submenu;
		submenu.open();
	}

	function select(id: string): void {
		const row = rows.get(id);
		if (row?.submenu) openSubmenu(row.submenu);
		else row?.select();
	}

	const keys = rovingItems({
		group: panelId,
		onSelect: select,
		onFocusChange: closeSubmenu,
	});
	const seek = typeaheadOver<string>({
		items: keys.shown,
		current: keys.current,
		textOf: shared.layers.textOf,
		onMatch: (id) => {
			closeSubmenu();
			platform().focus(id);
		},
	});

	const self: MenuRows = {
		live: true,
		panelId,
		row(options) {
			const id = options.submenu?.triggerId ?? uid("menu-row");
			const disabled = options.disabled === true;
			onMount(() => {
				rows.set(id, options);
				const remove = keys.add({ id, disabled });
				return () => {
					remove();
					rows.delete(id);
				};
			});
			// The pointer leaving a row, or resting on a disabled one, hands the
			// focus back to the panel: no row stays lit under no pointer.
			const leave = (event: unknown) => {
				if (slidUnderMouse(event)) return;
				if (opened !== null && opened === options.submenu) return;
				if (keys.current() === id) platform().focus(panelId);
			};
			return {
				id,
				focus: () => keys.onFocus(id),
				blur: () => keys.onBlur(id),
				enter(event) {
					if (slidUnderMouse(event)) return;
					if (disabled) {
						if (keys.current() !== null) platform().focus(panelId);
						return;
					}
					platform().focus(id);
					if (options.submenu) openSubmenu(options.submenu);
					else closeSubmenu();
				},
				leave,
			};
		},
		submenu(triggerId, panel) {
			const id = uid("menu-sub");
			const isOpen = signal(false);
			let hide: (() => void) | null = null;
			const inner = panelRows(id, shared, () => {
				closeSubmenu();
				platform().focus(triggerId);
			});
			return {
				rows: inner,
				triggerId,
				isOpen: () => isOpen(),
				open() {
					if (hide !== null) return;
					isOpen(true);
					const release = insideOpenLayers(id);
					const remove = showBeside(shared.layers, {
						anchor: triggerId,
						panelId: id,
						// Beside its parent, overlapping it slightly: the pointer
						// crosses no gap on its way in.
						placement: "right-start",
						offset: -4,
						scrolls: true,
						content: () => panel(inner),
						onShown: () => inner.focusFirst(),
					});
					hide = () => {
						release();
						remove();
					};
				},
				close() {
					if (hide === null) return;
					inner.closeSubmenu();
					hide();
					hide = null;
					isOpen(false);
				},
			};
		},
		onKeyDown(event) {
			const at = keys.current();
			const submenu = at === null ? undefined : rows.get(at)?.submenu;
			if (event.key === "Escape" || event.key === "Tab") {
				event.preventDefault();
				event.stopPropagation();
				shared.closeAll();
			} else if (event.key === "ArrowRight" && submenu) {
				event.preventDefault();
				openSubmenu(submenu);
				return true;
			} else if (event.key === "ArrowLeft" && closeSelf) {
				event.preventDefault();
				closeSelf();
				return true;
			} else if (seek.handleKey(event)) event.preventDefault();
			else keys.onKeyDown(event);
			return false;
		},
		focusFirst() {
			const first = keys.shown()[0];
			platform().focus(first ?? panelId);
		},
		closeSubmenu() {
			closeSubmenu();
			seek.reset();
		},
	};
	return self;
}

export interface MenuSurfaceOptions {
	/** The button that opens it, if one does. */
	triggerId: string | null;
	/** What the panel lies beside, instead of that button. */
	anchor?: () => string | Rect;
	panelId: string;
	open: () => boolean;
	onClose: () => void;
	/** Whether the focus goes back to the button (default) as it closes. */
	returns?: () => boolean;
}

export interface MenuSurface {
	/** To provide to the rows (`MenuRowsContext`). */
	readonly rows: MenuRows;
	/**
	 * Show the panel while the menu is open. Call from the setup, once the
	 * content is known; false in a browser, which has `floatingSurface`.
	 */
	wire(options: {
		placement: Placement;
		offset: number;
		alignOffset?: number;
		/** As wide as the button (default). */
		matchWidth?: boolean;
		content: () => TemplateResult;
		/** Whether this opening lands on the first row. */
		enter: () => boolean;
	}): boolean;
}

/** The root panel of a menu. */
export function menuSurface(options: MenuSurfaceOptions): MenuSurface {
	const { layers } = platform();
	if (layers === null) return { rows: INERT, wire: () => false };
	const { triggerId, panelId } = options;
	const rows = panelRows(panelId, { layers, closeAll: options.onClose });
	return {
		rows,
		wire: ({ placement, offset, alignOffset, matchWidth, content, enter }) =>
			layerSurface({
				anchor: options.anchor ?? (() => triggerId ?? panelId),
				triggerId,
				panelId,
				returnTo: () => (options.returns?.() === false ? null : triggerId),
				open: options.open,
				onClose: options.onClose,
				placement,
				offset,
				alignOffset,
				matchWidth: matchWidth ?? triggerId !== null,
				scrolls: true,
				content,
				onShown() {
					if (enter()) rows.focusFirst();
					else platform().focus(panelId);
				},
				onClosed: rows.closeSubmenu,
			}),
	};
}

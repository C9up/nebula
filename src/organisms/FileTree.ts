/**
 * FileTree — folders that open and files to pick, as a tree.
 *
 *   FileTree({
 *     defaultExpanded: new Set(["app"]),
 *     selectedPath,
 *     onSelect: selectedPath,
 *     children: () => html`
 *       ${FileTreeFolder({ path: "app", name: "app", children: () => html`
 *         ${FileTreeFile({ path: "app/page.tsx", name: "page.tsx" })}
 *       ` })}
 *     `,
 *   })
 *
 * The part names and props follow Vercel's AI Elements (`file-tree.tsx`,
 * Copyright 2023 Vercel, Inc., Apache License 2.0,
 * http://www.apache.org/licenses/LICENSE-2.0). This file changes how each part
 * renders: each row looks like shadcn's recipe, a small ghost button, and a
 * folder's children sit in a Collapsible that slides open.
 *
 * NAMED DEVIATION — accessibility. Vercel's puts `role="treeitem"` and
 * `tabIndex={0}` on every row and handles no arrow key; shadcn's is a list of
 * buttons. Here it is the WAI-ARIA tree: one row in the tab order, the arrows
 * move between the shown rows, Right opens a folder or enters it, Left closes
 * it or goes up, Home and End jump, Enter and Space pick a file or toggle a
 * folder. A folder row toggles; it is not picked, as in shadcn's recipe.
 */

import {
	component,
	createContext,
	html,
	inject,
	onUnmount,
	provide,
	signal,
} from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { ChevronRightIcon, FileIcon, FolderIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { styledSpan } from "../lib/styled.js";
import { Collapsible, CollapsibleContent } from "../molecules/Collapsible.js";
import { controllable } from "../primitives/controllable.js";
import { platform } from "../primitives/platform.js";

interface FileTreeApi {
	readonly expanded: () => ReadonlySet<string>;
	toggle(path: string, open?: boolean): void;
	readonly selected: () => string | undefined;
	select(path: string): void;
	/** The row in the tab order. */
	readonly active: () => string | undefined;
	activate(path: string): void;
	/** The first row claims the tab stop until a row is focused. */
	claimFirst(path: string): void;
	/** Without a DOM the rows say what they are; this returns their `id`. */
	row(row: Omit<DrawnRow, "id">): string;
}

/** A row where there is no DOM to look it up in. */
interface DrawnRow {
	readonly id: string;
	readonly path: string;
	/** The folders it is in, outermost first. */
	readonly within: readonly string[];
	readonly folder: boolean;
}

const FileTreeContext = createContext<FileTreeApi>("FileTree");

/** How deep a row sits, for `aria-level`. */
const LevelContext = createContext<number>("FileTreeLevel");

/** The paths of the folders a row is in, outermost first. */
const WithinContext = createContext<readonly string[]>("FileTreeWithin");

export interface FileTreeProps {
	/** The open folders' paths. Controlled. */
	expanded?: Reactive<ReadonlySet<string> | undefined>;
	defaultExpanded?: ReadonlySet<string>;
	onExpandedChange?: (expanded: ReadonlySet<string>) => void;
	/** The picked file's path. Controlled. */
	selectedPath?: Reactive<string | undefined>;
	defaultSelectedPath?: string;
	onSelect?: (path: string) => void;
	/** What a screen reader calls the tree. "Files" by default. */
	label?: string;
	class?: Reactive<string>;
	/** The folders and files, built in `() =>`. */
	children?: Parts;
}

const ROW = "[role=treeitem]";

/** The rows a reader can see: none of their folders is closed. */
function shownRows(tree: HTMLElement): HTMLElement[] {
	return [...tree.querySelectorAll<HTMLElement>(ROW)].filter(
		(row) =>
			row.parentElement?.closest(
				"[data-slot=file-tree-folder-collapsible][data-state=closed]",
			) === null,
	);
}

export const FileTree = component<FileTreeProps>((props) => {
	const id = uid("file-tree");
	const expanded = controllable<ReadonlySet<string>>({
		value: props.expanded,
		initial: props.defaultExpanded ?? new Set(),
		onChange: props.onExpandedChange,
	});
	const selected = controllable<string | undefined>({
		value: props.selectedPath,
		initial: props.defaultSelectedPath,
		onChange: (path) => {
			if (path !== undefined) props.onSelect?.(path);
		},
	});
	const active = signal<string | undefined>(undefined);
	let first: string | undefined;
	const drawn = new Map<string, DrawnRow>();
	const rowId = (path: string): string => `${id}-${path}`;

	function toggle(path: string, open?: boolean): void {
		const next = new Set(expanded.current());
		const opening = open ?? !next.has(path);
		if (opening === next.has(path)) return;
		if (opening) next.add(path);
		else next.delete(path);
		expanded.set(next);
	}

	provide<FileTreeApi>(FileTreeContext, {
		expanded: () => expanded.current(),
		toggle,
		selected: () => selected.current(),
		select: (path) => selected.set(path),
		active: () => active() ?? first,
		activate: (path) => active(path),
		claimFirst(path) {
			first ??= path;
		},
		row(row) {
			drawn.set(row.path, { ...row, id: rowId(row.path) });
			onUnmount(() => drawn.delete(row.path));
			return rowId(row.path);
		},
	});
	provide<number>(LevelContext, 1);
	provide<readonly string[]>(WithinContext, []);

	/** The keys, from the row that has the focus. Enter and Space press it. */
	function onDrawnKey(event: KeyboardEvent): void {
		const open = expanded.current();
		const shown = platform().inOrder(
			[...drawn.values()].flatMap((row) =>
				row.within.every((path) => open.has(path)) ? [row.id] : [],
			),
		);
		const row = drawn.get(active() ?? first ?? "");
		if (row === undefined) return;
		const at = shown.indexOf(row.id);
		let next: string | undefined;
		switch (event.key) {
			case "ArrowDown":
				next = shown[at + 1];
				break;
			case "ArrowUp":
				next = shown[at - 1];
				break;
			case "Home":
				next = shown[0];
				break;
			case "End":
				next = shown.at(-1);
				break;
			case "ArrowRight":
				if (!row.folder) return;
				if (open.has(row.path)) next = shown[at + 1];
				else toggle(row.path, true);
				break;
			case "ArrowLeft": {
				const parent = row.within.at(-1);
				if (row.folder && open.has(row.path)) toggle(row.path, false);
				else if (parent !== undefined) next = rowId(parent);
				break;
			}
			default:
				return;
		}
		event.preventDefault();
		if (next !== undefined) platform().focus(next);
	}

	function onKeyDown(event: KeyboardEvent): void {
		const tree = document.getElementById(id);
		const target = event.target;
		if (tree === null || !(target instanceof HTMLElement)) return;
		const row = target.closest<HTMLElement>(ROW);
		if (row === null || row !== target) return;
		const rows = shownRows(tree);
		const at = rows.indexOf(row);
		const folder = row.dataset.slot === "file-tree-folder";
		const open = row.getAttribute("aria-expanded") === "true";
		let next: HTMLElement | undefined;
		switch (event.key) {
			case "ArrowDown":
				next = rows[at + 1];
				break;
			case "ArrowUp":
				next = rows[at - 1];
				break;
			case "Home":
				next = rows[0];
				break;
			case "End":
				next = rows[rows.length - 1];
				break;
			case "ArrowRight":
				if (!folder) return;
				if (open) next = rows[at + 1];
				else row.click();
				break;
			case "ArrowLeft":
				if (folder && open) row.click();
				else next = row.parentElement?.closest<HTMLElement>(ROW) ?? undefined;
				break;
			case "Enter":
			case " ":
				row.click();
				break;
			default:
				return;
		}
		event.preventDefault();
		next?.focus();
	}

	return html`<div
		data-slot="file-tree"
		id="${id}"
		role="tree"
		aria-label="${props.label ?? "Files"}"
		class="${() => cn("flex w-full flex-col text-sm", read(props.class))}"
		@keydown="${platform().layers === null ? onKeyDown : onDrawnKey}"
	>${props.children?.()}</div>`;
});

/** The row's look: shadcn's small ghost button, full width. */
const rowClasses = buttonVariants({
	variant: "ghost",
	size: "sm",
	class: "w-full justify-start font-normal",
});

/**
 * The tree item itself takes the focus and the row inside shows it: a folder's
 * item also holds its children, which the ring must not surround.
 */
const itemClasses =
	"outline-none focus-visible:*:data-[slot=file-tree-row]:border-ring focus-visible:*:data-[slot=file-tree-row]:ring-3 focus-visible:*:data-[slot=file-tree-row]:ring-ring/50";

export interface FileTreeFolderProps {
	path: string;
	name: Reactive<string>;
	/** Replaces the row's content: the chevron, the folder and the name. */
	row?: Slot;
	class?: Reactive<string>;
	/** The folder's files and folders, built in `() =>`. */
	children?: Parts;
}

/** A folder: a row that opens, and its children under it. */
export const FileTreeFolder = component<FileTreeFolderProps>((props) => {
	const tree = inject(FileTreeContext);
	const level = inject(LevelContext);
	const nameId = uid("file-tree-name");
	tree.claimFirst(props.path);
	provide<number>(LevelContext, level + 1);
	const open = (): boolean => tree.expanded().has(props.path);
	const within = inject(WithinContext);
	provide<readonly string[]>(WithinContext, [...within, props.path]);

	const content = () =>
		props.row === undefined
			? html`${ChevronRightIcon({ class: "transition-transform group-data-[state=open]/file-tree-row:rotate-90" })}${FileTreeIcon(
					{ children: FolderIcon() },
				)}${FileTreeName({ id: nameId, children: props.name })}`
			: html`<span id="${nameId}" class="contents">${slot(props.row)}</span>`;
	const files = () =>
		Collapsible({
			dataSlot: "file-tree-folder-collapsible",
			open,
			onOpenChange: (next) => tree.toggle(props.path, next),
			children: () =>
				CollapsibleContent({
					class:
						"overflow-hidden duration-200 [--radix-accordion-content-height:var(--radix-collapsible-content-height)] data-open:animate-accordion-down data-closed:animate-accordion-up",
					children: html`<div role="group" class="ml-4 flex flex-col">${props.children?.()}</div>`,
				}),
		});

	// Without a DOM the row is the item, and its children stand under it: the
	// platform's focus ring goes around the item whole.
	if (platform().layers !== null) {
		const id = tree.row({ path: props.path, within, folder: true });
		return html`<div
			data-slot="file-tree-folder"
			class="${() => cn("flex flex-col", read(props.class))}"
		><div
				id="${id}"
				data-slot="file-tree-row"
				role="treeitem"
				aria-expanded="${() => (open() ? "true" : "false")}"
				aria-level="${level}"
				aria-labelledby="${nameId}"
				tabindex="${() => (tree.active() === props.path ? "0" : "-1")}"
				data-state="${() => (open() ? "open" : "closed")}"
				class="${cn("group/file-tree-row", rowClasses)}"
				@focus="${() => tree.activate(props.path)}"
				@click="${() => {
					tree.activate(props.path);
					tree.toggle(props.path);
				}}"
			>${content()}</div>${files()}</div>`;
	}
	return html`<div
		data-slot="file-tree-folder"
		role="treeitem"
		aria-expanded="${() => (open() ? "true" : "false")}"
		aria-level="${level}"
		aria-labelledby="${nameId}"
		tabindex="${() => (tree.active() === props.path ? "0" : "-1")}"
		class="${() => cn(itemClasses, read(props.class))}"
		@focus="${() => tree.activate(props.path)}"
		@click="${(event: MouseEvent) => {
			// A click on a row nested inside this folder is that row's.
			if (
				event.target instanceof Element &&
				event.target.closest(ROW) !== event.currentTarget
			)
				return;
			tree.toggle(props.path);
		}}"
	><div
			data-slot="file-tree-row"
			data-state="${() => (open() ? "open" : "closed")}"
			class="${cn("group/file-tree-row", rowClasses)}"
		>${content()}</div>${files()}</div>`;
});

export interface FileTreeFileProps {
	path: string;
	name: Reactive<string>;
	/** The glyph before the name. A code file by default. */
	icon?: Slot;
	/** Replaces the row's content: the icon and the name. */
	children?: Slot;
	class?: Reactive<string>;
}

/** A file: a row that is picked on click, Enter or Space. */
export const FileTreeFile = component<FileTreeFileProps>((props) => {
	const tree = inject(FileTreeContext);
	const level = inject(LevelContext);
	const nameId = uid("file-tree-name");
	tree.claimFirst(props.path);
	const selected = (): boolean => tree.selected() === props.path;
	const within = inject(WithinContext);
	const id =
		platform().layers === null
			? undefined
			: tree.row({ path: props.path, within, folder: false });
	return html`<div
		id="${id}"
		data-slot="file-tree-file"
		role="treeitem"
		aria-selected="${() => (selected() ? "true" : "false")}"
		aria-level="${level}"
		aria-labelledby="${nameId}"
		tabindex="${() => (tree.active() === props.path ? "0" : "-1")}"
		class="${() => cn(itemClasses, read(props.class))}"
		@focus="${() => tree.activate(props.path)}"
		@click="${() => {
			tree.activate(props.path);
			tree.select(props.path);
		}}"
	><div
			data-slot="file-tree-row"
			data-selected="${() => (selected() ? "true" : undefined)}"
			class="${cn(rowClasses, "data-selected:bg-accent data-selected:text-accent-foreground")}"
		>${
			props.children === undefined
				? html`${FileTreeIcon({ children: props.icon ?? FileIcon() })}${FileTreeName(
						{ id: nameId, children: props.name },
					)}`
				: html`<span id="${nameId}" class="contents">${slot(props.children)}</span>`
		}</div></div>`;
});

/** The glyph's box. */
export const FileTreeIcon = component<{
	children?: Slot;
	class?: Reactive<string>;
}>(
	(props) =>
		html`<span
			data-slot="file-tree-icon"
			aria-hidden="true"
			class="${() => cn("flex shrink-0 items-center", read(props.class))}"
		>${slot(props.children)}</span>`,
);

/** The name, cut to one line. */
export const FileTreeName = styledSpan("file-tree-name", "truncate");

/**
 * Buttons at the end of a row. A click or a key in them stays theirs: it does
 * not pick the file or toggle the folder.
 */
export const FileTreeActions = component<{
	children?: Slot;
	class?: Reactive<string>;
}>(
	(props) =>
		html`<div
			data-slot="file-tree-actions"
			role="group"
			class="${() => cn("ml-auto flex items-center gap-1", read(props.class))}"
			@click="${(event: Event) => event.stopPropagation()}"
			@keydown="${(event: Event) => event.stopPropagation()}"
		>${slot(props.children)}</div>`,
);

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
}

const FileTreeContext = createContext<FileTreeApi>("FileTree");

/** How deep a row sits, for `aria-level`. */
const LevelContext = createContext<number>("FileTreeLevel");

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

/**
 * The rows a reader can see: none of their folders is closed. A search inside
 * the tree's own element, whose rows are the app's to build.
 */
function shownRows(tree: HTMLElement): HTMLElement[] {
	return [...tree.querySelectorAll<HTMLElement>(ROW)].filter(
		(row) =>
			row.parentElement?.closest(
				"[data-slot=file-tree-folder-collapsible][data-state=closed]",
			) === null,
	);
}

export const FileTree = component<FileTreeProps>((props) => {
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

	provide<FileTreeApi>(FileTreeContext, {
		expanded: () => expanded.current(),
		toggle(path, open) {
			const next = new Set(expanded.current());
			const opening = open ?? !next.has(path);
			if (opening === next.has(path)) return;
			if (opening) next.add(path);
			else next.delete(path);
			expanded.set(next);
		},
		selected: () => selected.current(),
		select: (path) => selected.set(path),
		active: () => active() ?? first,
		activate: (path) => active(path),
		claimFirst(path) {
			first ??= path;
		},
	});
	provide<number>(LevelContext, 1);

	// Written by hand rather than with key modifiers: every key starts from the
	// focused row, and what it does depends on whether that row is a folder.
	function onKeyDown(event: KeyboardEvent): void {
		const tree = event.currentTarget;
		const target = event.target;
		if (!(tree instanceof HTMLElement) || !(target instanceof HTMLElement))
			return;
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
		role="tree"
		aria-label="${props.label ?? "Files"}"
		class="${() => cn("flex w-full flex-col text-sm", read(props.class))}"
		@keydown="${onKeyDown}"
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
		>${
			props.row === undefined
				? html`${ChevronRightIcon({ class: "transition-transform group-data-[state=open]/file-tree-row:rotate-90" })}${FileTreeIcon(
						{ children: FolderIcon() },
					)}${FileTreeName({ id: nameId, children: props.name })}`
				: html`<span id="${nameId}" class="contents">${slot(props.row)}</span>`
		}</div>${Collapsible({
			dataSlot: "file-tree-folder-collapsible",
			open,
			onOpenChange: (next) => tree.toggle(props.path, next),
			children: () =>
				CollapsibleContent({
					class:
						"overflow-hidden duration-200 [--radix-accordion-content-height:var(--radix-collapsible-content-height)] data-open:animate-accordion-down data-closed:animate-accordion-up",
					children: html`<div role="group" class="ml-4 flex flex-col">${props.children?.()}</div>`,
				}),
		})}</div>`;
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
	return html`<div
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
 * Buttons at the end of a row. A click in them stays theirs: it does not pick
 * the file or toggle the folder. A key needs no stopping: the tree only acts on
 * a key pressed on the row itself, and a page shortcut such as Ctrl+K must
 * still reach the document from here.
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
		>${slot(props.children)}</div>`,
);

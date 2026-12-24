/**
 * Command — the palette: type to filter, arrows to move, Enter to run.
 *
 *   Command({ children: () => html`
 *     ${CommandInput({ placeholder: "Search…" })}
 *     ${CommandList({ children: () => html`
 *       ${CommandEmpty({ children: "Nothing found." })}
 *       ${CommandGroup({ heading: "Actions", children: () => html`
 *         ${CommandItem({ value: "new", children: "New file", onSelect: create })}
 *       ` })}
 *     ` })}
 *   ` })
 *
 * Filtering happens WITHOUT re-rendering. Each item registers itself as it is
 * built and then hides itself when the query stops matching — Aurora never
 * re-runs a component's setup, so a palette that rebuilt its list on every
 * keystroke would lose the DOM the highlight and the scroll position live in.
 * A group hides itself the same way, once none of its own items are showing,
 * so an empty heading never sits over nothing.
 *
 * A long list is given as data instead, through `CommandItems`: the palette
 * filters and walks every option, and the part builds only the ones in view
 * (`primitives/virtualList.ts`). Items written one by one are built, and
 * registered, as they are written; only data can stay unbuilt.
 *
 * `role="combobox"` on the input with `aria-activedescendant`, and focus never
 * leaves it. The list is a `listbox` whose options are named rather than
 * focused, which is what lets a screen reader read each result as the arrows
 * pass over it while typing continues to work.
 */

import {
	component,
	createContext,
	each,
	html,
	inject,
	memo,
	onMount,
	onUnmount,
	provide,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { fieldValue } from "../lib/events.js";
import { CheckIcon, SearchIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { InputGroup, InputGroupAddon } from "../molecules/InputGroup.js";
import { slidUnderMouse } from "../primitives/layerSurface.js";
import { platform } from "../primitives/platform.js";
import {
	stickyFlowMargin,
	type VirtualList,
	virtualList,
} from "../primitives/virtualList.js";

/** What the filter is given. */
export interface CommandCandidate {
	readonly value: string;
	/** The visible text, or `textValue` when the children are markup. */
	readonly textValue: string;
	/** Extra terms that should match this item. */
	readonly keywords: readonly string[];
}

/**
 * NAMED DEVIATION — cmdk scores items with `command-score`, a fuzzy match, and
 * moves the best ones to the top. This filter keeps a plain substring match on
 * the text and the keywords, and the items keep their order: what matches is
 * predictable, and the list is filtered by hiding items, never by moving the
 * DOM the highlight and the scroll position live in.
 */
export function defaultFilter(
	candidate: CommandCandidate,
	query: string,
): boolean {
	if (query === "") return true;
	const needle = query.toLowerCase();
	if (candidate.textValue.toLowerCase().includes(needle)) return true;
	return candidate.keywords.some((keyword) =>
		keyword.toLowerCase().includes(needle),
	);
}

interface RegisteredItem extends CommandCandidate {
	readonly id: string;
	readonly disabled: boolean;
	readonly groupId: string | undefined;
	run(): void;
	/** The `CommandItems` it comes from; none for an item written as a part. */
	readonly source?: CommandSource;
}

/** A `CommandItems`: options the palette knows without their being built. */
interface CommandSource {
	/** Its options the query keeps, in order. */
	matches(): readonly RegisteredItem[];
	/** Scroll so the option is built and in view. */
	reveal(value: string): void;
}

type Entry =
	{ readonly item: RegisteredItem } | { readonly source: CommandSource };

/** One mounted item's registration. */
interface Registration {
	/** Run this item — the mounted one, whatever else shares its value. */
	select(): void;
	/** Mounted: the palette's bindings learn it is there. */
	mounted(): void;
	/** Unmounted: it leaves the palette. */
	unregister(): void;
}

interface CommandApi {
	readonly inputId: string;
	readonly labelId: string;
	readonly listId: string;
	readonly query: () => string;
	readonly active: () => string | undefined;
	setActive(value: string | undefined): void;
	register(item: Omit<RegisteredItem, "id">): Registration;
	/** A `CommandItems`, in its place among the items. */
	registerSource(source: CommandSource): () => void;
	/** Does the query keep this candidate? */
	accepts(candidate: CommandCandidate): boolean;
	/** This palette's element id for a value. Per instance: ids are page-wide. */
	itemId(value: string): string;
	/** Does this item survive the current query? */
	isVisible(value: string): boolean;
	/** Does this group have anything left to show? */
	groupHasMatches(groupId: string): boolean;
	readonly hasMatches: () => boolean;
	run(value: string): void;
	onInput(event: Event): void;
	onKeyDown(event: KeyboardEvent): void;
}

const CommandContext = createContext<CommandApi>("Command");

interface CommandGroupApi {
	readonly groupId: string;
}

/**
 * Which group an item belongs to.
 *
 * Defaulted rather than required: an item outside any group is ordinary, so
 * there is nothing to raise about.
 */
const CommandGroupContext = createContext<CommandGroupApi | undefined>(
	"CommandGroup",
	undefined,
);

export interface CommandProps {
	/** Replace the built-in substring filter. */
	filter?: (candidate: CommandCandidate, query: string) => boolean;
	/**
	 * The arrows wrap from the last item to the first and back. Default
	 * `false`, as cmdk's `loop`.
	 */
	loop?: boolean;
	/**
	 * The search field's accessible name, read by a screen reader and never
	 * shown, as cmdk's `label`. Default `"Command menu"`.
	 */
	label?: Reactive<string | undefined>;
	onSelect?: (value: string) => void;
	/** The search field's `id`, for what gives it the focus. */
	inputId?: string;
	class?: Reactive<string>;
	children?: Parts;
}

export const Command = component<CommandProps>((props) => {
	const inputId = props.inputId ?? uid("command-input");
	const labelId = uid("command-label");
	const listId = uid("command-list");
	/** The items written as parts. */
	const items: RegisteredItem[] = [];
	/** Those items and the `CommandItems` sources, in the order they were built. */
	const entries: Entry[] = [];
	/** Per instance, not per module: two palettes may offer the same value. */
	const itemIds = new Map<string, string>();
	const query = signal("");

	function itemId(value: string): string {
		let id = itemIds.get(value);
		if (id === undefined) {
			id = uid("command-item");
			itemIds.set(value, id);
		}
		return id;
	}

	/**
	 * The highlighted value, or `undefined` for "the first match".
	 *
	 * DERIVED rather than seeded at registration. Writing it while the items
	 * registered would be a signal write during the render that is building
	 * them, and a surface rebuilds its content inside an effect — the write
	 * re-entered that effect and the palette recursed until the stack gave out.
	 * Nothing needs the value stored before the user moves.
	 */
	const explicitActive = signal<string | undefined>(undefined);

	/**
	 * Bumped when items mount or unmount, so the bindings that read the list
	 * — the empty state, the groups, the highlight — follow it. `items` itself
	 * stays a plain array, filled during setup: a signal written while the
	 * items are being built re-entered the effect building them.
	 *
	 * Coalesced to one bump per task, as cmdk schedules its store updates: a
	 * list of a hundred items mounting is one pass over the bindings, not a
	 * hundred.
	 */
	const revision = signal(0);
	let scheduled = false;
	function changed(): void {
		if (scheduled) return;
		scheduled = true;
		queueMicrotask(() => {
			scheduled = false;
			// The highlighted item left: back to "the first match", as cmdk
			// re-selects the first item when the selected one unmounts.
			const chosen = explicitActive();
			if (chosen !== undefined && find(chosen) === undefined) {
				explicitActive(undefined);
			}
			revision(revision() + 1);
		});
	}

	function active(): string | undefined {
		const chosen = explicitActive();
		if (chosen !== undefined) return chosen;
		return firstReachable()?.value;
	}

	function accepts(candidate: CommandCandidate): boolean {
		return (props.filter ?? defaultFilter)(candidate, query());
	}

	/**
	 * The items the query keeps, disabled ones included: cmdk shows a disabled
	 * item that matches, and counts it, so it keeps its group and the empty
	 * state away. A source's options come from the source, which filters them
	 * once per query rather than once per call.
	 */
	function matches(): readonly RegisteredItem[] {
		revision();
		const kept: RegisteredItem[] = [];
		for (const entry of entries) {
			if ("item" in entry) {
				if (accepts(entry.item)) kept.push(entry.item);
			} else {
				for (const item of entry.source.matches()) kept.push(item);
			}
		}
		return kept;
	}

	/** The first match the highlight can land on, without listing them all. */
	function firstReachable(): RegisteredItem | undefined {
		revision();
		for (const entry of entries) {
			if ("item" in entry) {
				if (!entry.item.disabled && accepts(entry.item)) return entry.item;
			} else {
				const found = entry.source.matches().find((item) => !item.disabled);
				if (found !== undefined) return found;
			}
		}
		return undefined;
	}

	/** Any item with this value, matching or not. */
	function find(value: string): RegisteredItem | undefined {
		for (const entry of entries) {
			if ("item" in entry) {
				if (entry.item.value === value) return entry.item;
			} else {
				const found = entry.source
					.matches()
					.find((item) => item.value === value);
				if (found !== undefined) return found;
			}
		}
		return undefined;
	}

	/** The matches the highlight can land on: disabled items are skipped. */
	function reachable(): readonly RegisteredItem[] {
		return matches().filter((item) => !item.disabled);
	}

	function runItem(item: RegisteredItem): void {
		if (item.disabled) return;
		if (item.source === undefined && !items.includes(item)) return;
		item.run();
		props.onSelect?.(item.value);
	}

	function run(value: string): void {
		const item = find(value);
		if (item !== undefined) runItem(item);
	}

	function highlight(target: RegisteredItem | undefined): void {
		if (target === undefined) return;
		explicitActive(target.value);
		// An option of a long list is likely not built: its list scrolls to it,
		// and builds it, before the input names it.
		const { layers } = platform();
		if (target.source !== undefined) target.source.reveal(target.value);
		else if (layers !== null) layers.reveal(target.id);
		else
			document.getElementById(target.id)?.scrollIntoView({ block: "nearest" });
	}

	function move(delta: number): void {
		const list = reachable();
		if (list.length === 0) return;
		const from = list.findIndex((item) => item.value === active());
		const next = from === -1 ? (delta > 0 ? 0 : list.length - 1) : from + delta;
		// Past either end, the highlight stays put unless `loop` is set, as cmdk.
		if (props.loop === true) {
			highlight(list[(next + list.length) % list.length]);
			return;
		}
		highlight(list[next]);
	}

	function firstMatch(): RegisteredItem | undefined {
		revision();
		for (const entry of entries) {
			if ("item" in entry) {
				if (accepts(entry.item)) return entry.item;
			} else {
				const found = entry.source.matches()[0];
				if (found !== undefined) return found;
			}
		}
		return undefined;
	}

	provide<CommandApi>(CommandContext, {
		inputId,
		labelId,
		listId,
		query: () => query(),
		active,
		setActive: (value) => explicitActive(value),
		itemId,
		register(item) {
			const registered: RegisteredItem = { ...item, id: itemId(item.value) };
			const entry: Entry = { item: registered };
			items.push(registered);
			entries.push(entry);
			return {
				select: () => runItem(registered),
				mounted: changed,
				unregister(): void {
					const index = items.indexOf(registered);
					if (index === -1) return;
					items.splice(index, 1);
					entries.splice(entries.indexOf(entry), 1);
					changed();
				},
			};
		},
		registerSource(source) {
			const entry: Entry = { source };
			entries.push(entry);
			changed();
			return () => {
				const index = entries.indexOf(entry);
				if (index === -1) return;
				entries.splice(index, 1);
				changed();
			};
		},
		accepts,
		// The parts' own bindings read only the items written as parts: a
		// mounted item asking about itself does not walk a long list.
		isVisible(value) {
			revision();
			return items.some((item) => item.value === value && accepts(item));
		},
		groupHasMatches(groupId) {
			revision();
			return items.some((item) => item.groupId === groupId && accepts(item));
		},
		hasMatches: () => firstMatch() !== undefined,
		run,
		onInput(event) {
			query(fieldValue(event));
			// Back to "the first match": leaving the highlight on an item the new
			// query filtered out means Enter runs something invisible.
			explicitActive(undefined);
			// A long list scrolled far down would still show a stretch of the
			// new matches, away from the one highlighted: back to it.
			const first = firstReachable();
			if (first?.source !== undefined) first.source.reveal(first.value);
		},
		onKeyDown(event) {
			// A key that is composing a character (an IME) is not a command.
			if (event.isComposing || event.keyCode === 229) return;
			if (event.key === "ArrowDown") {
				event.preventDefault();
				move(1);
			} else if (event.key === "ArrowUp") {
				event.preventDefault();
				move(-1);
			} else if (event.key === "Home") {
				event.preventDefault();
				highlight(reachable()[0]);
			} else if (event.key === "End") {
				event.preventDefault();
				highlight(reachable().at(-1));
			} else if (event.key === "Enter") {
				event.preventDefault();
				const current = active();
				if (
					current !== undefined &&
					reachable().some((i) => i.value === current)
				)
					run(current);
			}
		},
	});

	return html`<div
		data-slot="command"
		class="${() =>
			cn(
				"flex size-full flex-col overflow-hidden rounded-xl! bg-popover p-1 text-popover-foreground",
				read(props.class),
			)}"
	><label
		data-slot="command-label"
		id="${labelId}"
		for="${inputId}"
		class="sr-only"
	>${() => read(props.label) ?? "Command menu"}</label>${props.children?.()}</div>`;
});

export interface CommandInputProps {
	placeholder?: string;
	class?: Reactive<string>;
}

export const CommandInput = component<CommandInputProps>((props) => {
	const command = inject(CommandContext);
	const input = html`<input
			data-slot="command-input"
			id="${command.inputId}"
			type="text"
			role="combobox"
			autocomplete="off"
			autocorrect="off"
			spellcheck="false"
			aria-autocomplete="list"
			aria-expanded="true"
			aria-controls="${command.listId}"
			aria-labelledby="${command.labelId}"
			aria-activedescendant="${() => {
				const current = command.active();
				return current === undefined ? undefined : command.itemId(current);
			}}"
			placeholder="${props.placeholder ?? "Type a command or search…"}"
			class="${() =>
				cn(
					"w-full text-sm outline-hidden disabled:cursor-not-allowed disabled:opacity-50",
					read(props.class),
				)}"
			@input="${(event: Event) => command.onInput(event)}"
			@keydown="${(event: KeyboardEvent) => command.onKeyDown(event)}"
		/>`;
	return html`<div data-slot="command-input-wrapper" class="p-1 pb-0">${InputGroup(
		{
			class:
				"h-8! rounded-lg! border-input/30 bg-input/30 shadow-none! *:data-[slot=input-group-addon]:pl-2!",
			children: html`${input}${InputGroupAddon({
				children: SearchIcon({ class: "size-4 shrink-0 opacity-50" }),
			})}`,
		},
	)}</div>`;
});

export interface CommandListProps {
	children?: Parts;
	/** The list's accessible name, never shown. Default `"Suggestions"`. */
	label?: Reactive<string | undefined>;
	class?: Reactive<string>;
}

export const CommandList = component<CommandListProps>((props) => {
	const command = inject(CommandContext);
	return html`<div
		data-slot="command-list"
		id="${command.listId}"
		role="listbox"
		aria-label="${() => read(props.label) ?? "Suggestions"}"
		class="${() =>
			cn(
				"no-scrollbar max-h-72 scroll-py-1 overflow-x-hidden overflow-y-auto outline-none",
				read(props.class),
			)}"
	>${props.children?.()}</div>`;
});

export interface CommandEmptyProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** Shown when the query matches nothing. Hidden, not removed — see `Command`. */
export const CommandEmpty = component<CommandEmptyProps>((props) => {
	const command = inject(CommandContext);
	return html`<div
		data-slot="command-empty"
		role="presentation"
		?hidden="${() => command.hasMatches()}"
		class="${() => cn("py-6 text-center text-sm", read(props.class))}"
	>${slot(props.children)}</div>`;
});

export interface CommandGroupProps {
	heading?: Slot;
	children?: Parts;
	class?: Reactive<string>;
}

export const CommandGroup = component<CommandGroupProps>((props) => {
	const command = inject(CommandContext);
	const groupId = uid("command-group");
	provide<CommandGroupApi | undefined>(CommandGroupContext, { groupId });
	const rows = props.children?.();
	return html`<div
		data-slot="command-group"
		role="group"
		?hidden="${() => !command.groupHasMatches(groupId)}"
		class="${() =>
			cn(
				"overflow-hidden p-1 text-foreground **:[[cmdk-group-heading]]:px-2 **:[[cmdk-group-heading]]:py-1.5 **:[[cmdk-group-heading]]:text-xs **:[[cmdk-group-heading]]:font-medium **:[[cmdk-group-heading]]:text-muted-foreground",
				read(props.class),
			)}"
	>${
		props.heading === undefined
			? null
			: html`<div
					role="presentation"
					cmdk-group-heading=""
					class="${platform().layers === null ? undefined : headingClasses}"
				>${slot(props.heading)}</div>`
	}${rows}</div>`;
});

export interface CommandItemProps {
	value: string;
	children?: Slot;
	/** What the filter matches, when the children are markup. */
	textValue?: string;
	/** Extra terms that should match this item. */
	keywords?: readonly string[];
	disabled?: boolean;
	/** Shows the trailing check, for an item that stands for a chosen value. */
	checked?: Reactive<boolean>;
	onSelect?: () => void;
	class?: Reactive<string>;
}

export const CommandItem = component<CommandItemProps>((props) => {
	const command = inject(CommandContext);
	const group = inject(CommandGroupContext);
	const children = props.children;

	const id = command.itemId(props.value);
	// Registered during setup, so the first pass over the bindings sees it;
	// gone again when it unmounts, as cmdk's item cleanup.
	const registration = command.register({
		value: props.value,
		textValue:
			props.textValue ??
			(typeof children === "string" ? children : props.value),
		keywords: props.keywords ?? [],
		disabled: props.disabled === true,
		groupId: group?.groupId,
		run: () => props.onSelect?.(),
	});
	onMount(() => registration.mounted());
	onUnmount(() => registration.unregister());

	const chosen = (): boolean => command.active() === props.value;
	// `in-data-[slot=command-dialog]:rounded-lg!` is nova's
	// `in-data-[slot=dialog-content]` rule for nebula's palette, whose panel
	// keeps its own `command-dialog` slot.
	return html`<div
		data-slot="command-item"
		id="${id}"
		role="option"
		?hidden="${() => !command.isVisible(props.value)}"
		aria-selected="${() => (chosen() ? "true" : "false")}"
		aria-disabled="${props.disabled === true ? "true" : undefined}"
		data-active="${() => (chosen() ? "" : undefined)}"
		data-selected="${() => (chosen() ? "true" : "false")}"
		data-disabled="${props.disabled === true ? "true" : undefined}"
		data-checked="${() => (read(props.checked) === true ? "true" : undefined)}"
		class="${() => cn(itemClasses, read(props.class))}"
		@click="${() => registration.select()}"
		@pointermove="${() => {
			if (command.active() !== props.value) command.setActive(props.value);
		}}"
		@mouseenter="${underMouse(command, () => props.value)}"
	>${slot(children)}${checkMark()}</div>`;
});

/** `pointermove` where there is none: undefined in a browser. */
function underMouse(
	command: CommandApi,
	value: () => string,
): ((event: MouseEvent) => void) | undefined {
	if (platform().layers === null) return undefined;
	return (event) => {
		if (!slidUnderMouse(event)) command.setActive(value());
	};
}

/**
 * An option is highlighted on `pointermove`, as in Radix, never on
 * `pointerenter`: the keyboard scrolls the list, and Chromium reports the
 * option that slides under a resting pointer as entered, which would take the
 * highlight back from the keyboard.
 */
const itemClasses =
	"group/command-item relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none in-data-[slot=dialog-content]:rounded-lg! in-data-[slot=command-dialog]:rounded-lg! data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 data-selected:bg-muted data-selected:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 data-selected:*:[svg]:text-foreground";

const headingClasses = "px-2 py-1.5 text-xs font-medium text-muted-foreground";

function checkMark(): TemplateResult {
	return CheckIcon({
		class:
			"ml-auto opacity-0 group-has-data-[slot=command-shortcut]/command-item:hidden group-data-[checked=true]/command-item:opacity-100",
	});
}

export interface CommandSeparatorProps {
	class?: Reactive<string>;
}

export const CommandSeparator = component<CommandSeparatorProps>(
	(props) => html`<div
		data-slot="command-separator"
		role="separator"
		class="${() => cn("-mx-1 h-px bg-border", read(props.class))}"
	></div>`,
);

export interface CommandShortcutProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const CommandShortcut = component<CommandShortcutProps>(
	(props) => html`<span
		data-slot="command-shortcut"
		class="${() =>
			cn(
				"ml-auto text-xs tracking-widest text-muted-foreground group-data-selected/command-item:text-foreground",
				read(props.class),
			)}"
	>${slot(props.children)}</span>`,
);

export interface CommandItemsProps<T> {
	/** The options, as data. An accessor or a signal to follow a list that changes. */
	items: Reactive<readonly T[]>;
	/** The option's value, unique in the palette: what `onSelect` reports. */
	value: (item: T) => string;
	/** What the filter matches and, without `render`, what shows. Default: the value. */
	textValue?: (item: T) => string;
	/** Extra terms that should match the option. */
	keywords?: (item: T) => readonly string[];
	disabled?: (item: T) => boolean;
	/**
	 * The heading the option sits under. Options that follow one another with
	 * the same heading share it, and a heading with no option left is dropped.
	 */
	group?: (item: T) => string | undefined;
	/** The option's content. Default: its `textValue`. */
	render?: (item: T) => Slot;
	/** Shows the trailing check. Signals read here are followed. */
	checked?: (item: T) => boolean;
	onSelect?: (item: T) => void;
	/** An option's height before it is measured, in pixels. Default 32. */
	itemHeight?: number;
	/**
	 * The list's height assumed before it is measured, in pixels: it sets the
	 * options the server renders. Default 288, `CommandList`'s `max-h-72`.
	 */
	initialViewport?: number;
	class?: Reactive<string>;
}

interface HeadingRow {
	readonly kind: "heading";
	readonly key: string;
	readonly text: string;
	readonly first: boolean;
}

interface OptionRow<T> {
	readonly kind: "option";
	readonly key: string;
	readonly data: T;
	readonly item: RegisteredItem;
}

type ItemsRow<T> = HeadingRow | OptionRow<T>;

/** A row built, with its place in the list and, for a heading, its group. */
interface BuiltRow<T> {
	readonly row: ItemsRow<T>;
	readonly index: number;
	/** A heading's group length, and the margin that ends its wrapper. */
	readonly group: { readonly size: number; readonly margin: number };
}

/**
 * A long list of options, given as data: only the ones in view are built.
 *
 * The palette filters and walks every option, built or not; the arrows scroll
 * the list to the next one, which builds it. The options lie in the flow
 * between two empty blocks that hold the height of those not built, inside
 * `CommandList`, which scrolls. Each option is measured once built, so an
 * option on two lines takes its height. A heading stays at the top of the
 * list while its options scroll under it, built even once the window has
 * moved past it.
 *
 * Generic, as `DataTable`: a function around a component, so `T` stays the
 * caller's own type.
 */
export function CommandItems<T>(props: CommandItemsProps<T>): TemplateResult {
	return component(() => commandItems(props))();
}

function commandItems<T>(props: CommandItemsProps<T>): TemplateResult {
	const command = inject(CommandContext);
	const containerId = uid("command-items");
	let container: HTMLElement | null = null;

	// Declared first: each option points back to it. Its methods read the
	// lists below only when called.
	let list: VirtualList | undefined;
	const source: CommandSource = {
		matches: () => keptItems(),
		reveal(value) {
			const { layers } = platform();
			if (layers !== null) {
				const all = rows();
				const at = all.findIndex((row) => row.key === `option:${value}`);
				layers.reveal(containerId, all[at === 1 ? 0 : at]?.key);
				return;
			}
			const index = rows().findIndex(
				(row) => row.kind === "option" && row.item.value === value,
			);
			if (index === -1) return;
			// The first option shows its heading with it.
			list?.scrollToIndex(index === 1 ? 0 : index);
		},
	};
	const options = memo((): readonly OptionRow<T>[] =>
		read(props.items).map((data) => {
			const value = props.value(data);
			return {
				kind: "option",
				key: `option:${value}`,
				data,
				item: {
					value,
					id: command.itemId(value),
					textValue: props.textValue?.(data) ?? value,
					keywords: props.keywords?.(data) ?? [],
					disabled: props.disabled?.(data) === true,
					groupId: undefined,
					run: () => props.onSelect?.(data),
					source,
				},
			};
		}),
	);
	const kept = memo((): readonly OptionRow<T>[] =>
		options().filter((option) => command.accepts(option.item)),
	);
	const keptItems = memo(() => kept().map((option) => option.item));

	/** The headings and the options kept, in the order they show. */
	const rows = memo((): readonly ItemsRow<T>[] => {
		const out: ItemsRow<T>[] = [];
		let heading: string | undefined;
		for (const option of kept()) {
			const group = props.group?.(option.data);
			if (group !== undefined && group !== heading) {
				out.push({
					kind: "heading",
					key: `heading:${option.item.value}`,
					text: group,
					first: out.length === 0,
				});
			}
			heading = group;
			out.push(option);
		}
		return out;
	});
	/** Where each option kept sits, from 1, for `aria-posinset`. */
	const positions = memo(() => {
		const at = new Map<string, number>();
		for (const option of kept()) at.set(option.item.value, at.size + 1);
		return at;
	});

	const windowed = virtualList({
		container: () => container,
		scrollElement: () =>
			container?.closest<HTMLElement>("[data-slot=command-list]") ?? null,
		count: () => rows().length,
		size: (index) =>
			rows()[index]?.kind === "heading" ? 28 : (props.itemHeight ?? 32),
		measure: true,
		overscan: 5,
		initialViewport: props.initialViewport ?? 288,
		getKey: (index) => rows()[index]?.key ?? index,
		// A heading stays at the top while its options scroll under it.
		sticky: (index) => rows()[index]?.kind === "heading",
	});
	list = windowed;

	const unregister = command.registerSource(source);

	onMount(() => {
		if (platform().layers !== null) return;
		container = document.getElementById(containerId);
		windowed.attach();
	});
	onUnmount(() => {
		windowed.destroy();
		unregister();
	});

	const built = memo((): readonly BuiltRow<T>[] => {
		const all = rows();
		const items = windowed.items();
		const out: BuiltRow<T>[] = [];
		items.forEach((item, position) => {
			const row = all[item.index];
			if (row === undefined) return;
			out.push({
				row,
				index: item.index,
				group: {
					size: item.groupSize ?? item.size,
					margin: stickyFlowMargin(items, position),
				},
			});
		});
		return out;
	});
	const above = memo(() => windowed.items()[0]?.start ?? 0);
	const below = memo(() => {
		const last = windowed.items().at(-1);
		return last === undefined
			? 0
			: Math.max(0, windowed.totalSize() - last.start - last.size);
	});

	function renderOption(option: () => OptionRow<T>, index: () => number) {
		const item = (): RegisteredItem => option().item;
		const chosen = (): boolean => command.active() === item().value;
		return html`<div
			data-slot="command-item"
			id="${() => item().id}"
			role="option"
			data-index="${index}"
			aria-setsize="${() => kept().length}"
			aria-posinset="${() => positions().get(item().value)}"
			aria-selected="${() => (chosen() ? "true" : "false")}"
			aria-disabled="${() => (item().disabled ? "true" : undefined)}"
			data-active="${() => (chosen() ? "" : undefined)}"
			data-selected="${() => (chosen() ? "true" : "false")}"
			data-disabled="${() => (item().disabled ? "true" : undefined)}"
			data-checked="${() => (props.checked?.(option().data) === true ? "true" : undefined)}"
			class="${itemClasses}"
			@click="${() => command.run(item().value)}"
			@pointermove="${() => {
				if (command.active() !== item().value) command.setActive(item().value);
			}}"
			@mouseenter="${underMouse(command, () => item().value)}"
		>${() => (props.render === undefined ? item().textValue : slot(props.render(option().data))())}${checkMark()}</div>`;
	}

	/**
	 * The heading, `sticky` in a wrapper as long as its group: it stays at the
	 * top while its options pass under it, and the next heading pushes it out.
	 * Clicks go through the wrapper to the options it lies over.
	 */
	function renderHeading(
		heading: () => HeadingRow,
		index: () => number,
		group: () => BuiltRow<T>["group"],
	) {
		return html`<div
			data-slot="command-items-group"
			role="presentation"
			class="pointer-events-none relative z-10"
			.style="${() => `height:${group().size}px;margin-bottom:${group().margin}px`}"
		><div
			data-slot="command-items-heading"
			role="presentation"
			data-index="${index}"
			class="${() => cn(headingClasses, "pointer-events-auto sticky top-0 bg-popover", !heading().first && "pt-3")}"
		>${() => heading().text}</div></div>`;
	}

	const spacer = (height: () => number) =>
		html`<div aria-hidden="true" .style="${() => `height:${height()}px`}"></div>`;

	if (platform().layers !== null) {
		// The platform builds the rows in view, and tells which they are.
		return html`<div
			data-slot="command-items"
			id="${containerId}"
			role="presentation"
			class="${() => cn("px-1", read(props.class))}"
		>${each(
			rows,
			(row) => row.key,
			(row) => {
				// The key holds the kind, as below.
				const initial = untrack(row);
				if (initial.kind === "heading")
					return html`<div data-slot="command-items-heading" role="presentation" class="${headingClasses}">${() => {
						const now = row();
						return now.kind === "heading" ? now.text : "";
					}}</div>`;
				let last: OptionRow<T> = initial;
				return renderOption(
					() => {
						const now = row();
						if (now.kind === "option") last = now;
						return last;
					},
					() => rows().indexOf(row()),
				);
			},
			{ lazy: { estimate: props.itemHeight ?? 32 } },
		)}</div>`;
	}

	return html`<div
		data-slot="command-items"
		id="${containerId}"
		role="presentation"
		class="${() => cn("px-1", read(props.class))}"
	>${() => (above() > 0 ? spacer(above) : null)}${each(
		built,
		(entry) => entry.row.key,
		(entry) => {
			const index = () => entry().index;
			const row = () => entry().row;
			// The key holds the kind: a row stays a heading or an option, and
			// keeps its last value of that kind.
			const initial = row();
			if (initial.kind === "heading") {
				let last: HeadingRow = initial;
				return renderHeading(
					() => {
						const now = row();
						if (now.kind === "heading") last = now;
						return last;
					},
					index,
					() => entry().group,
				);
			}
			let last: OptionRow<T> = initial;
			return renderOption(() => {
				const now = row();
				if (now.kind === "option") last = now;
				return last;
			}, index);
		},
	)}${() => (below() > 0 ? spacer(below) : null)}</div>`;
}

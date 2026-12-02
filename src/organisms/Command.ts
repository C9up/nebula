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
 * `role="combobox"` on the input with `aria-activedescendant`, and focus never
 * leaves it. The list is a `listbox` whose options are named rather than
 * focused, which is what lets a screen reader read each result as the arrows
 * pass over it while typing continues to work.
 */

import {
	component,
	createContext,
	html,
	inject,
	onMount,
	onUnmount,
	provide,
	signal,
} from "@c9up/aurora";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { CheckIcon, SearchIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { InputGroup, InputGroupAddon } from "../molecules/InputGroup.js";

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
}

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
	class?: Reactive<string>;
	children?: Parts;
}

export const Command = component<CommandProps>((props) => {
	const inputId = uid("command-input");
	const labelId = uid("command-label");
	const listId = uid("command-list");
	const items: RegisteredItem[] = [];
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
			if (chosen !== undefined && !items.some((i) => i.value === chosen)) {
				explicitActive(undefined);
			}
			revision(revision() + 1);
		});
	}

	function active(): string | undefined {
		const chosen = explicitActive();
		if (chosen !== undefined) return chosen;
		return reachable()[0]?.value;
	}

	/**
	 * The items the query keeps, disabled ones included: cmdk shows a disabled
	 * item that matches, and counts it, so it keeps its group and the empty
	 * state away.
	 */
	function matches(): readonly RegisteredItem[] {
		revision();
		const filter = props.filter ?? defaultFilter;
		return items.filter((item) => filter(item, query()));
	}

	/** The matches the highlight can land on: disabled items are skipped. */
	function reachable(): readonly RegisteredItem[] {
		return matches().filter((item) => !item.disabled);
	}

	function runItem(item: RegisteredItem): void {
		if (item.disabled || !items.includes(item)) return;
		item.run();
		props.onSelect?.(item.value);
	}

	function run(value: string): void {
		const item = items.find((entry) => entry.value === value);
		if (item !== undefined) runItem(item);
	}

	function highlight(target: RegisteredItem | undefined): void {
		if (target === undefined) return;
		explicitActive(target.value);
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

	provide<CommandApi>(CommandContext, {
		inputId,
		labelId,
		listId,
		query: () => query(),
		active,
		setActive: (value) => explicitActive(value),
		itemId,
		register(item) {
			const entry: RegisteredItem = { ...item, id: itemId(item.value) };
			items.push(entry);
			return {
				select: () => runItem(entry),
				mounted: changed,
				unregister(): void {
					const index = items.indexOf(entry);
					if (index === -1) return;
					items.splice(index, 1);
					changed();
				},
			};
		},
		isVisible(value) {
			return matches().some((item) => item.value === value);
		},
		groupHasMatches(groupId) {
			return matches().some((item) => item.groupId === groupId);
		},
		hasMatches: () => matches().length > 0,
		run,
		onInput(event) {
			const target = event.target;
			if (!(target instanceof HTMLInputElement)) return;
			query(target.value);
			// Back to "the first match": leaving the highlight on an item the new
			// query filtered out means Enter runs something invisible.
			explicitActive(undefined);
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
		class="${() =>
			cn(
				"group/command-item relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none in-data-[slot=dialog-content]:rounded-lg! in-data-[slot=command-dialog]:rounded-lg! data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 data-selected:bg-muted data-selected:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 data-selected:*:[svg]:text-foreground",
				read(props.class),
			)}"
		@click="${() => registration.select()}"
		@pointerenter="${() => command.setActive(props.value)}"
	>${slot(children)}${CheckIcon({
		class:
			"ml-auto opacity-0 group-has-data-[slot=command-shortcut]/command-item:hidden group-data-[checked=true]/command-item:opacity-100",
	})}</div>`;
});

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

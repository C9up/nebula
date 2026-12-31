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
	effect,
	html,
	inject,
	memo,
	onMount,
	onUnmount,
	provide,
	signal,
	type TemplateResult,
} from "@c9up/aurora";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import {
	matchedIndices,
	prepareScoreText,
	type ScoreText,
	scorePrepared,
} from "../lib/commandScore.js";
import { CheckIcon, SearchIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { InputGroup, InputGroupAddon } from "../molecules/InputGroup.js";
import { selector } from "../primitives/selector.js";
import {
	stableEntries,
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
 * The plain substring match on the text and the keywords: what `Command` uses
 * with `matching="substring"`. By default `Command` scores items with the
 * fuzzy `commandScore` instead, as cmdk, and sorts the best to the top.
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
	/** Is this option in the document? Only those around the view are. */
	builds(value: string): boolean;
	/** Scroll so the option is built and in view. */
	reveal(value: string): void;
	/** The id of the element that holds its options. */
	readonly elementId: string;
}

/** What sorts together: a group, a lone item or a `CommandItems`. */
interface Unit {
	readonly kind: "group" | "item" | "source";
	/** The id of the element the unit shows as. */
	readonly id: string;
	readonly score: number;
	/** Its items the query keeps, in the order they show. */
	readonly items: readonly RegisteredItem[];
}

type Entry =
	| { readonly item: RegisteredItem }
	| { readonly source: CommandSource };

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
	/** The id of the highlighted option, while it is in the document. */
	activeId(): string | undefined;
	/** Is this value the highlighted one? Follows that answer alone. */
	isActive(value: string): boolean;
	setActive(value: string | undefined): void;
	register(item: Omit<RegisteredItem, "id">): Registration;
	/** A `CommandItems`, in its place among the items. */
	registerSource(source: CommandSource): () => void;
	/** Does the query keep this candidate? */
	accepts(candidate: CommandCandidate): boolean;
	/** How well the query matches: 0 keeps nothing, the higher the better. */
	score(candidate: CommandCandidate): number;
	/** Does the query reorder what it keeps? */
	sorting(): boolean;
	/** Mark the letters of this text the query matches. */
	readonly highlight: boolean;
	/** For `ref=${…}` on an item, a group or a list of items, under its id. */
	bind(id: string): (element: HTMLElement) => () => void;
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
	/**
	 * Replace the built-in filter. It is given the candidate and not, as cmdk's,
	 * `(value, search, keywords)`: there `value` is what gets matched, while
	 * here `value` identifies the item and `textValue` is matched.
	 *
	 * It returns a score, as cmdk's `filter`: 0 hides the item and the higher
	 * the better, the items being sorted by it. A boolean keeps or hides the
	 * item and leaves the order alone. `commandScore` is the built-in scorer.
	 */
	filter?: (candidate: CommandCandidate, query: string) => boolean | number;
	/**
	 * Filter and sort by the query. Default `true`; `false` leaves the list as
	 * given, for a palette that filters its own options, as cmdk's
	 * `shouldFilter`.
	 */
	shouldFilter?: boolean;
	/**
	 * Move the best matches to the top. Default `true`; `false` filters only.
	 * Groups sort by their best item.
	 */
	shouldSort?: boolean;
	/**
	 * How the built-in filter matches. `"fuzzy"` (default) is cmdk's: the
	 * letters in order, anywhere, scored. `"substring"` keeps the items whose
	 * text or keywords hold the query, in their order.
	 */
	matching?: "fuzzy" | "substring";
	/**
	 * Mark the letters the query matched in an item's text (a string child, or
	 * `CommandItems`' text). The accessible name stays the item's text.
	 */
	highlight?: boolean;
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
	/** The items written as parts. */
	const items: RegisteredItem[] = [];
	/** Those items and the `CommandItems` sources, in the order they were built. */
	const entries: Entry[] = [];
	/** Per instance, not per module: two palettes may offer the same value. */
	const itemIds = new Map<string, string>();
	const query = signal("");
	/** The items, groups and item lists in the document, by their id. */
	const elements = new Map<string, HTMLElement>();
	const bind =
		(id: string) =>
		(element: HTMLElement): (() => void) => {
			elements.set(id, element);
			return () => {
				if (elements.get(id) === element) elements.delete(id);
			};
		};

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
		queueMicrotask(settle);
	}
	function settle(): void {
		if (!scheduled) return;
		scheduled = false;
		// The highlighted item left: back to "the first match", as cmdk
		// re-selects the first item when the selected one unmounts.
		const chosen = explicitActive();
		if (chosen !== undefined && find(chosen) === undefined) {
			explicitActive(undefined);
		}
		revision(revision() + 1);
	}

	/** The built-in scores of the current query: one pass per query. */
	/** Each candidate's text, lower-cased once rather than once per keystroke. */
	const readied = new WeakMap<object, ScoreText>();
	let scored = { query: "", scores: new WeakMap<object, number>() };

	function score(candidate: CommandCandidate): number {
		const text = query();
		if (props.shouldFilter === false || text === "") return 1;
		if (props.filter !== undefined) {
			const result = props.filter(candidate, text);
			if (typeof result === "number") return result;
			return result ? 1 : 0;
		}
		if (props.matching === "substring")
			return defaultFilter(candidate, text) ? 1 : 0;
		if (scored.query !== text) scored = { query: text, scores: new WeakMap() };
		const known = scored.scores.get(candidate);
		if (known !== undefined) return known;
		const search = text.trim();
		let prepared = readied.get(candidate);
		if (prepared === undefined) {
			prepared = prepareScoreText(candidate.textValue, candidate.keywords);
			readied.set(candidate, prepared);
		}
		const value = search === "" ? 1 : scorePrepared(prepared, search);
		scored.scores.set(candidate, value);
		return value;
	}

	function accepts(candidate: CommandCandidate): boolean {
		return score(candidate) > 0;
	}

	/** A memo: what reads it follows the answer, not each keystroke. */
	const sorting = memo(
		() =>
			props.shouldFilter !== false &&
			props.shouldSort !== false &&
			query() !== "" &&
			(props.filter !== undefined || props.matching !== "substring"),
	);

	/** The items by score, best first, ties in their order. */
	function byScore(list: readonly RegisteredItem[]): RegisteredItem[] {
		return list
			.map((item) => ({ item, score: score(item) }))
			.sort((a, b) => b.score - a.score)
			.map((entry) => entry.item);
	}

	/**
	 * What shows, as units sorted by their best item: a group with its items
	 * sorted inside, a lone item, a `CommandItems`. Only while sorting.
	 */
	const units = memo((): readonly Unit[] => {
		revision();
		if (!sorting()) return [];
		const built: Unit[] = [];
		const groups = new Map<string, RegisteredItem[]>();
		for (const entry of entries) {
			if ("source" in entry) {
				const list = entry.source.matches();
				const first = list[0];
				if (first !== undefined) {
					built.push({
						kind: "source",
						id: entry.source.elementId,
						score: score(first),
						items: list,
					});
				}
				continue;
			}
			const item = entry.item;
			if (!accepts(item)) continue;
			if (item.groupId === undefined) {
				built.push({
					kind: "item",
					id: item.id,
					score: score(item),
					items: [item],
				});
				continue;
			}
			const members = groups.get(item.groupId);
			if (members !== undefined) {
				members.push(item);
				continue;
			}
			const created = [item];
			groups.set(item.groupId, created);
			// The placeholder takes the group's place; filled below.
			built.push({ kind: "group", id: item.groupId, score: 0, items: created });
		}
		const sorted = built.map((unit) => {
			if (unit.kind !== "group") return unit;
			const items = byScore(unit.items);
			const first = items[0];
			return first === undefined
				? unit
				: { ...unit, items, score: score(first) };
		});
		return sorted.sort((a, b) => b.score - a.score);
	});

	/** Every item the query keeps, in the order they show. */
	const ordered = memo((): readonly RegisteredItem[] => {
		revision();
		if (sorting()) return units().flatMap((unit) => unit.items);
		const kept: RegisteredItem[] = [];
		for (const entry of entries) {
			if ("item" in entry) {
				if (accepts(entry.item)) kept.push(entry.item);
			} else {
				for (const item of entry.source.matches()) kept.push(item);
			}
		}
		return kept;
	});

	/** The highlighted value. A memo: most keystrokes leave it where it was. */
	const active = memo((): string | undefined => {
		const chosen = explicitActive();
		if (chosen !== undefined) return chosen;
		return firstReachable()?.value;
	});
	const isActive = selector(active);

	/**
	 * What `aria-activedescendant` names. An option of a long list scrolled out
	 * by hand is no longer built, and the attribute must not name it: it stays
	 * the highlighted one, for Enter and the arrows, which bring it back.
	 */
	function activeId(): string | undefined {
		revision();
		const current = active();
		if (current === undefined) return undefined;
		const built =
			items.some((item) => item.value === current) ||
			entries.some(
				(entry) => "source" in entry && entry.source.builds(current),
			);
		return built ? itemId(current) : undefined;
	}

	// The sorted order is shown by the CSS `order` of the elements, so the DOM
	// the highlight and the scroll position live in is never moved.
	onMount(() =>
		effect(() => {
			const shown = sorting() ? units() : [];
			const next = new Set<HTMLElement>();
			const place = (id: string, order: number): HTMLElement | null => {
				const element = elements.get(id);
				if (element === undefined) return null;
				element.style.order = String(order);
				next.add(element);
				return element;
			};
			// A screen reader counts an option's place from the DOM, which the
			// sort leaves alone: the place shown is given to it by
			// aria-posinset, among the options of its group or the lone ones.
			const ranked = new Set<HTMLElement>();
			const rank = (
				element: HTMLElement | null,
				at: number,
				size: number,
			): void => {
				if (element === null) return;
				element.setAttribute("aria-posinset", String(at));
				element.setAttribute("aria-setsize", String(size));
				ranked.add(element);
			};
			const lone = shown.filter((unit) => unit.kind === "item").length;
			let loneAt = 0;
			shown.forEach((unit, index) => {
				const element = place(unit.id, index + 1);
				if (unit.kind === "item") {
					loneAt += 1;
					rank(element, loneAt, lone);
				}
				if (unit.kind === "group") {
					unit.items.forEach((item, at) => {
						rank(place(item.id, at + 1), at + 1, unit.items.length);
					});
				}
			});
			for (const element of placed) {
				if (!next.has(element)) element.style.order = "";
			}
			for (const element of rankedBefore) {
				if (!ranked.has(element)) {
					element.removeAttribute("aria-posinset");
					element.removeAttribute("aria-setsize");
				}
			}
			placed = next;
			rankedBefore = ranked;
		}),
	);
	let placed = new Set<HTMLElement>();
	let rankedBefore = new Set<HTMLElement>();

	/**
	 * The items the query keeps, disabled ones included: cmdk shows a disabled
	 * item that matches, and counts it, so it keeps its group and the empty
	 * state away. A source's options come from the source, which filters them
	 * once per query rather than once per call.
	 */
	function matches(): readonly RegisteredItem[] {
		return ordered();
	}

	/** The first match the highlight can land on, without listing them all. */
	function firstReachable(): RegisteredItem | undefined {
		return ordered().find((item) => !item.disabled);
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
		if (target.source !== undefined) target.source.reveal(target.value);
		else elements.get(target.id)?.scrollIntoView({ block: "nearest" });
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
		return ordered()[0];
	}

	provide<CommandApi>(CommandContext, {
		inputId,
		labelId,
		listId,
		query: () => query(),
		active,
		activeId,
		isActive,
		setActive: (value) => explicitActive(value),
		bind,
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
		score,
		sorting,
		highlight: props.highlight === true,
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
			// The memoized lists wait a microtask for items that just mounted:
			// a key pressed before then must see them.
			settle();
			const target = event.target;
			if (!(target instanceof HTMLInputElement)) return;
			query(target.value);
			// Back to "the first match": leaving the highlight on an item the new
			// query filtered out means Enter runs something invisible.
			explicitActive(undefined);
			// A long list scrolled far down would still show a stretch of the
			// new matches, away from the one highlighted: back to it.
			const first = firstReachable();
			if (first?.source !== undefined) first.source.reveal(first.value);
		},
		// Hand-written: one dispatcher for several keys, walking the items shown.
		onKeyDown(event) {
			// A key that is composing a character (an IME) is not a command.
			if (event.isComposing || event.keyCode === 229) return;
			settle();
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
			aria-activedescendant="${() => command.activeId()}"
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

/** What a container needs for its children to be placed by `order`. */
const sortedClasses = "grid grid-cols-[minmax(0,1fr)]";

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
				// A grid, not a flex column, while sorted: the sorted order is the
				// children's CSS `order`, and a grid never shrinks them.
				command.sorting() && sortedClasses,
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
		ref=${command.bind(groupId)}
		data-slot="command-group"
		id="${groupId}"
		role="group"
		?hidden="${() => !command.groupHasMatches(groupId)}"
		class="${() =>
			cn(
				command.sorting() && sortedClasses,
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

	const chosen = (): boolean => command.isActive(props.value);
	const content =
		command.highlight && typeof children === "string"
			? () => highlighted(children, command.query())
			: slot(children);
	// `in-data-[slot=command-dialog]:rounded-lg!` is nova's
	// `in-data-[slot=dialog-content]` rule for nebula's palette, whose panel
	// keeps its own `command-dialog` slot.
	return html`<div
		ref=${command.bind(id)}
		data-slot="command-item"
		id="${
			// A binding, so hydration writes the id the input will name.
			() => id
		}"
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
	>${content}${checkMark()}</div>`;
});

/**
 * An option is highlighted on `pointermove`, as in Radix, never on
 * `pointerenter`: the keyboard scrolls the list, and Chromium reports the
 * option that slides under a resting pointer as entered, which would take the
 * highlight back from the keyboard.
 */
const itemClasses =
	"group/command-item relative flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none in-data-[slot=dialog-content]:rounded-lg! in-data-[slot=command-dialog]:rounded-lg! data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 data-selected:bg-muted data-selected:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 data-selected:*:[svg]:text-foreground";

const headingClasses = "px-2 py-1.5 text-xs font-medium text-muted-foreground";

/**
 * The text with the letters the query matched in a span of their own. One
 * wrapper holds the runs, so the item's flex gap never falls between them and
 * the accessible name stays the text.
 */
function highlighted(text: string, search: string): string | TemplateResult {
	const at = matchedIndices(text, search);
	if (at.length === 0) return text;
	const hit = new Set(at);
	const runs: { text: string; hit: boolean }[] = [];
	for (let index = 0; index < text.length; index++) {
		const on = hit.has(index);
		const last = runs.at(-1);
		if (last !== undefined && last.hit === on) last.text += text.charAt(index);
		else runs.push({ text: text.charAt(index), hit: on });
	}
	return html`<span data-slot="command-highlight">${runs.map((run) =>
		run.hit
			? html`<span data-slot="command-match" class="font-semibold text-foreground underline decoration-1 underline-offset-2">${run.text}</span>`
			: run.text,
	)}</span>`;
}

function checkMark(): TemplateResult {
	return CheckIcon({
		class:
			"ml-auto opacity-0 group-has-data-[slot=command-shortcut]/command-item:hidden group-data-[checked=true]/command-item:opacity-100",
	});
}

export interface CommandSeparatorProps {
	/**
	 * Stay during a search, as cmdk's `alwaysRender`. A separator has no rank:
	 * while the items are sorted it stands above them.
	 */
	alwaysRender?: boolean;
	class?: Reactive<string>;
}

/** Hidden while there is a query: what it separated is filtered and sorted. */
export const CommandSeparator = component<CommandSeparatorProps>((props) => {
	const command = inject(CommandContext);
	return html`<div
		data-slot="command-separator"
		role="separator"
		?hidden="${() => props.alwaysRender !== true && command.query() !== ""}"
		class="${() => cn("-mx-1 h-px bg-border", read(props.class))}"
	></div>`;
});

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
	const bindToPalette = command.bind(containerId);
	let container: HTMLElement | null = null;

	// Declared first: each option points back to it. Its methods read the
	// lists below only when called.
	let list: VirtualList | undefined;
	const source: CommandSource = {
		elementId: containerId,
		matches: () => keptItems(),
		builds: (value) =>
			built().some(
				({ row }) => row.kind === "option" && row.item.value === value,
			),
		reveal(value) {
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
	const kept = memo((): readonly OptionRow<T>[] => {
		const scored: { option: OptionRow<T>; score: number }[] = [];
		for (const option of options()) {
			const score = command.score(option.item);
			if (score > 0) scored.push({ option, score });
		}
		if (!command.sorting()) return scored.map((entry) => entry.option);
		// Best first; a group sits where its best option does, its options
		// together, and an option with no group stands alone.
		const buckets = new Map<string, typeof scored>();
		scored.forEach((entry, index) => {
			const group = props.group?.(entry.option.data);
			const key = group === undefined ? `option:${index}` : `group:${group}`;
			const bucket = buckets.get(key);
			if (bucket === undefined) buckets.set(key, [entry]);
			else bucket.push(entry);
		});
		return [...buckets.values()]
			.map((bucket) => bucket.sort((a, b) => b.score - a.score))
			.sort((a, b) => (b[0]?.score ?? 0) - (a[0]?.score ?? 0))
			.flat()
			.map((entry) => entry.option);
	});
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

	/** A memo: an option's bindings follow the count, not the array. */
	const total = memo(() => kept().length);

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
		windowed.attach();
	});
	onUnmount(() => {
		windowed.destroy();
		unregister();
	});

	const built = memo(
		stableEntries((): readonly BuiltRow<T>[] => {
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
		}),
	);
	const above = memo(() => windowed.items()[0]?.start ?? 0);
	const below = memo(() => {
		const last = windowed.items().at(-1);
		return last === undefined
			? 0
			: Math.max(0, windowed.totalSize() - last.start - last.size);
	});

	function renderOption(option: () => OptionRow<T>, index: () => number) {
		const item = (): RegisteredItem => option().item;
		/** A memo: a keystroke rebuilds the places, and moves few options. */
		const place = memo(() => positions().get(item().value));
		const chosen = (): boolean => command.isActive(item().value);
		return html`<div
			data-slot="command-item"
			id="${() => item().id}"
			role="option"
			data-index="${index}"
			aria-setsize="${total}"
			aria-posinset="${place}"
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
		>${() =>
			props.render === undefined
				? command.highlight
					? highlighted(item().textValue, command.query())
					: item().textValue
				: slot(props.render(option().data))()}${checkMark()}</div>`;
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

	// A spacer is built once; its height follows through its own binding.
	const hasAbove = memo(() => above() > 0);
	const hasBelow = memo(() => below() > 0);
	const spacer = (height: () => number) =>
		html`<div aria-hidden="true" .style="${() => `height:${height()}px`}"></div>`;

	return html`<div
		ref=${(element: HTMLDivElement) => {
			// Before `onMount`, which attaches the list to it.
			container = element;
			const unbind = bindToPalette(element);
			return () => {
				if (container === element) container = null;
				unbind();
			};
		}}
		data-slot="command-items"
		id="${containerId}"
		role="presentation"
		class="${() => cn("px-1", read(props.class))}"
	>${() => (hasAbove() ? spacer(above) : null)}${each(
		built,
		(entry) => entry.row.key,
		(entry) => {
			const index = () => entry().index;
			// A memo: a row that only moved keeps what it drew.
			const row = memo(() => entry().row);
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
	)}${() => (hasBelow() ? spacer(below) : null)}</div>`;
}

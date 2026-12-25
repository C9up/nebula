/**
 * Combobox — an input you type into to filter a list, then pick from it.
 *
 * shadcn's radix-nova combobox is Base UI's: the control is a text field
 * (`role="combobox"`), the popup holds a listbox, and focus never leaves the
 * field. Typing filters the list, the arrows move a highlight that only
 * `aria-activedescendant` follows, Enter picks the highlighted item, Escape
 * closes. The field then shows the chosen item's label.
 *
 *   Combobox({ children: () => html`
 *     ${ComboboxInput({ placeholder: "Select a framework" })}
 *     ${ComboboxContent({ children: () => html`
 *       ${ComboboxEmpty({ children: "No items found." })}
 *       ${ComboboxList({ children: frameworks.map((name) =>
 *         ComboboxItem({ value: name, children: name })) })}
 *     ` })}
 *   ` })
 *
 * With no children, `options` builds those same parts: the shorthand nebula
 * had before the parts existed keeps working.
 *
 * Items REGISTER as they are built (their label, keywords, whether they are
 * disabled), as in Select. Filtering hides the items the query does not
 * match; it never moves them, so the order the arrows walk is the order they
 * were written in.
 *
 * A long list goes to `ComboboxItems`, as data: it builds only the options in
 * view, and hands the combobox all of them through a SOURCE, so the filter,
 * the arrows and the chosen label reach the options not built. `options`
 * past {@link VIRTUAL_THRESHOLD} entries is built that way.
 *
 * Two shapes, as in Base UI. The input outside the popup (the default), and
 * the input inside it: a `ComboboxTrigger` button opens a popup whose first
 * part is a `ComboboxInput`. `multiple` keeps several values, drawn as chips
 * with `ComboboxChips`.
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
	render,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import { inputClasses } from "../atoms/Input.js";
import { type Child, type Parts, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { fieldValue } from "../lib/events.js";
import { CheckIcon, ChevronDownIcon, XIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { slideInFromSide, zoomInOut } from "../lib/motion.js";
import { accessor, type Reactive, read, readOr } from "../lib/props.js";
import {
	InputGroup,
	InputGroupAddon,
	inputGroupButtonVariants,
	inputGroupControlClasses,
} from "../molecules/InputGroup.js";
import { controllable } from "../primitives/controllable.js";
import { isRightToLeft } from "../primitives/direction.js";
import type { Align, Placement, Side } from "../primitives/floating.js";
import { floatingSurface } from "../primitives/floatingSurface.js";
import {
	layerState,
	layerSurface,
	slidUnderMouse,
} from "../primitives/layerSurface.js";
import { type Layers, platform } from "../primitives/platform.js";
import {
	stickyFlowMargin,
	type VirtualList,
	virtualList,
} from "../primitives/virtualList.js";

/**
 * NAMED DEVIATION — nova sizes the popup from the bare input:
 * `w-(--anchor-width) min-w-[calc(var(--anchor-width)+--spacing(7))]`, the
 * seven spacing units being the chevron beside it. Here the popup is anchored
 * to the whole input group (or the chips, or the trigger button), so the
 * trigger and the clear button count as inside it for outside clicks, and
 * the popup takes that anchor's width (`matchWidth`) with no allowance.
 * `data-[chips=true]:min-w-(--anchor-width)` says the same thing, so it goes.
 * nebula's positioner publishes no `--available-width` and has no
 * `inline-*` sides; the positioner's `isolate z-50` sits on the popup.
 */
const contentClasses = cn(
	"group/combobox-content relative z-50 max-h-(--nebula-available-height) min-w-(--nebula-anchor-width) origin-(--nebula-transform-origin) overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 *:data-[slot=input-group]:m-1 *:data-[slot=input-group]:mb-0 *:data-[slot=input-group]:h-8 *:data-[slot=input-group]:border-input/30 *:data-[slot=input-group]:bg-input/30 *:data-[slot=input-group]:shadow-none",
	slideInFromSide,
	zoomInOut,
);

const listClasses =
	"no-scrollbar max-h-[min(calc(--spacing(72)---spacing(9)),calc(var(--nebula-available-height)---spacing(9)))] scroll-py-1 overflow-y-auto overscroll-contain p-1 data-empty:p-0";

const itemClasses =
	"relative flex w-full cursor-default items-center gap-2 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground not-data-[variant=destructive]:data-highlighted:**:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

const labelClasses = "px-2 py-1.5 text-xs text-muted-foreground";

/** The check at the end of a chosen item. */
const checkIndicator = (): TemplateResult => html`<span
	data-slot="combobox-item-indicator"
	class="pointer-events-none absolute right-2 flex size-4 items-center justify-center"
>${CheckIcon({ class: "pointer-events-none" })}</span>`;

const chipsClasses =
	"flex min-h-8 flex-wrap items-center gap-1 rounded-lg border border-input bg-transparent bg-clip-padding px-2.5 py-1 text-sm transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 has-aria-invalid:border-destructive has-aria-invalid:ring-3 has-aria-invalid:ring-destructive/20 has-data-[slot=combobox-chip]:px-1 dark:bg-input/30 dark:has-aria-invalid:border-destructive/50 dark:has-aria-invalid:ring-destructive/40";

const chipClasses =
	"flex h-[calc(--spacing(5.25))] w-fit items-center justify-center gap-1 rounded-sm bg-muted px-1.5 text-xs font-medium whitespace-nowrap text-foreground has-disabled:pointer-events-none has-disabled:cursor-not-allowed has-disabled:opacity-50 has-data-[slot=combobox-chip-remove]:pr-0";

/** The chevron and the clear button: an InputGroupButton, ghost, `icon-xs`. */
const groupButtonClasses = buttonVariants({
	variant: "ghost",
	class: inputGroupButtonVariants({ size: "icon-xs" }),
});

/**
 * Base UI's matcher: a substring compared through `Intl.Collator`, so case,
 * accents and punctuation do not count ("cafe" finds "Café").
 */
const collator = new Intl.Collator(undefined, {
	usage: "search",
	sensitivity: "base",
	ignorePunctuation: true,
});

function contains(text: string, query: string): boolean {
	if (query === "") return true;
	for (let i = 0; i <= text.length - query.length; i += 1) {
		if (collator.compare(text.slice(i, i + query.length), query) === 0) {
			return true;
		}
	}
	return false;
}

const NONE: readonly string[] = [];

/** One registered item. Built by `ComboboxItem` as the parts are assembled. */
interface RegisteredItem {
	readonly value: string;
	readonly label: string;
	readonly keywords: readonly string[];
	readonly disabled: boolean;
	readonly groupId: string | undefined;
}

/**
 * The options of a `ComboboxItems`: all of them, built or not. `id` is its
 * container's, which places them among the items written as parts.
 */
interface ComboboxSource {
	readonly id: string;
	/** The options the query keeps, in their order. */
	matches(): readonly RegisteredItem[];
	get(value: string): RegisteredItem | undefined;
	/** Scrolls the list to the option, which builds it. */
	reveal(value: string): void;
}

interface RegisteredContent {
	readonly body: Child;
	readonly side: Side;
	readonly align: Align;
	readonly sideOffset: number;
	readonly class?: Reactive<string>;
}

/** How the popup was asked to open, which decides what it highlights. */
type OpenReason = "pointer" | "first" | "last" | "typing";

interface ComboboxApi {
	readonly multiple: boolean;
	readonly listId: string;
	readonly popupId: string;
	/** The input's id: the one it was given, the root's, or one minted here. */
	claimInputId(id: string | undefined, insidePopup: boolean): string;
	claimTriggerId(id: string | undefined): void;
	readonly triggerId: () => string;
	readonly inputInsidePopup: () => boolean;
	/** The chips container takes the anchor; returns its id. */
	claimChipsAnchor(): string;
	/** The id of the group around the input, which the popup lies beside. */
	readonly groupId: string;
	chipId(value: string): string;
	readonly open: () => boolean;
	readonly disabled: () => boolean;
	readonly invalid: () => boolean;
	readonly naming: Naming;
	readonly selected: () => readonly string[];
	isSelected(value: string): boolean;
	labelOf(value: string): string;
	/** What the input shows: the typed text, or the chosen label. */
	readonly inputValue: () => string;
	readonly active: () => string | undefined;
	readonly empty: () => boolean;
	isVisible(value: string): boolean;
	/** Whether the query matches the item, built or not. */
	accepts(item: RegisteredItem): boolean;
	groupHasMatches(groupId: string): boolean;
	itemId(value: string): string;
	setActive(value: string | undefined): void;
	registerItem(item: RegisteredItem): void;
	attachItem(value: string): () => void;
	registerSource(source: ComboboxSource): () => void;
	/** The labels of options no source holds yet. */
	registerLabels(labelOf: (value: string) => string | undefined): void;
	registerContent(content: RegisteredContent): void;
	toggle(reason: OpenReason): void;
	openWith(reason: OpenReason): void;
	choose(value: string): void;
	clear(): void;
	remove(value: string): void;
	focusInput(): void;
	onInput(event: Event): void;
	onInputKeyDown(event: KeyboardEvent): void;
	/** Write the text typed in the field. */
	setText(text: string): void;
}

/** @internal Shared with TagsInput. */
export const ComboboxContext = createContext<ComboboxApi>("Combobox");
/** True for what `ComboboxContent` builds: an input there is inside the popup. */
const InsidePopupContext = createContext<boolean>("ComboboxContent", false);
const GroupContext = createContext<
	{ readonly groupId: string; readonly labelId: string } | undefined
>("ComboboxGroup", undefined);

/** The naming props the root passes down to the input it names. */
interface Naming {
	readonly id?: string;
	readonly label?: Reactive<string | undefined>;
	readonly labelledBy?: Reactive<string | undefined>;
	readonly describedBy?: Reactive<string | undefined>;
}

export interface ComboboxOption {
	value: string;
	label: string;
	keywords?: readonly string[];
	disabled?: boolean;
	group?: string;
}

interface ComboboxBaseProps {
	/** The parts. Left out, `options` builds them. */
	children?: Parts;
	/** Shorthand: the items, built into an input and a list. */
	options?: readonly ComboboxOption[];
	/**
	 * The input's id (the trigger's, when the input is inside the popup); a
	 * unique one is minted when left out. A `<Label for>` points at it.
	 */
	id?: string;
	/** Accessible name (`aria-label`) of the input, when no label names it. */
	label?: Reactive<string | undefined>;
	/** Id(s) of the element(s) that name the input (`aria-labelledby`). */
	labelledBy?: Reactive<string | undefined>;
	describedBy?: Reactive<string | undefined>;
	/** Posts the chosen value(s) with the form, through hidden inputs. */
	name?: string;
	/** Highlight the first match while typing. */
	autoHighlight?: boolean;
	disabled?: Reactive<boolean>;
	/** Sets `aria-invalid` on the input. */
	invalid?: Reactive<boolean>;
	/** Shorthand: the input's placeholder. */
	placeholder?: string;
	/**
	 * @deprecated The search field is the input now; `placeholder` is its
	 * text. Kept as its fallback.
	 */
	searchPlaceholder?: string;
	/** Shorthand: shown when the query matches nothing. */
	emptyMessage?: string;
	/** Shorthand: a button that clears the choice. */
	showClear?: boolean;
	/** Shorthand: the input group's classes. With parts, the wrapper's. */
	class?: Reactive<string>;
	/** Shorthand: the popup's classes. */
	contentClass?: Reactive<string>;
}

export interface ComboboxSingleProps extends ComboboxBaseProps {
	multiple?: false;
	value?: Reactive<string | undefined>;
	defaultValue?: string;
	/**
	 * Each pick, and `undefined` when the choice is cleared (Escape on a
	 * closed field, the clear button, an emptied field). A method, so a
	 * handler written for a string, from before clearing existed, still fits.
	 */
	onValueChange?(value: string | undefined): void;
}

export interface ComboboxMultipleProps extends ComboboxBaseProps {
	multiple: true;
	value?: Reactive<readonly string[] | undefined>;
	defaultValue?: readonly string[];
	onValueChange?: (value: readonly string[]) => void;
}

export type ComboboxProps = ComboboxSingleProps | ComboboxMultipleProps;

interface Selection {
	readonly current: () => readonly string[];
	set(next: readonly string[]): void;
}

/** One shape for both modes: a single value is a list of zero or one. */
function selectionOf(props: ComboboxProps): Selection {
	if (props.multiple === true) {
		const multiple = props;
		const values = controllable<readonly string[]>({
			value: multiple.value,
			initial: multiple.defaultValue ?? NONE,
			onChange: (next) => multiple.onValueChange?.(next),
		});
		return { current: () => values.current(), set: (next) => values.set(next) };
	}
	const single = props;
	const value = controllable<string | undefined>({
		value: single.value,
		initial: single.defaultValue,
		onChange: (next) => single.onValueChange?.(next),
	});
	const current = memo((): readonly string[] => {
		const chosen = value.current();
		return chosen === undefined ? NONE : [chosen];
	});
	return { current, set: (next) => value.set(next[0]) };
}

export const Combobox = component<ComboboxProps>((props) => {
	const multiple = props.multiple === true;
	const ownInputId = uid("combobox-input");
	const ownTriggerId = uid("combobox-trigger");
	const listId = uid("combobox-list");
	const popupId = uid("combobox-popup");
	const groupId = uid("combobox-group");
	let inputId = props.id ?? ownInputId;
	let triggerIdProp: string | undefined;
	let insidePopup = false;
	let chipsId: string | undefined;

	const registry = new Map<string, RegisteredItem>();
	const attached = new Map<string, number>();
	const sources = new Set<ComboboxSource>();
	/** The latest first. */
	const labels: Array<(value: string) => string | undefined> = [];
	const revision = signal(0);
	const bump = (): void => {
		revision(untrack(() => revision()) + 1);
	};
	const itemIds = new Map<string, string>();
	let content: RegisteredContent | undefined;
	/** The open popup, once it has rendered. */
	let panel: HTMLElement | null = null;
	let pendingOpen: OpenReason = "pointer";
	/** Tab is closing the popup. */
	let tabbing = false;

	const open = signal(false);
	const selection = selectionOf(props);
	const active = signal<string | undefined>(undefined);
	/**
	 * What the user typed since the field last showed the choice. `null` means
	 * the field shows the chosen label (or nothing): Base UI resets it to that
	 * when the popup closes, so a half-typed query never stays behind.
	 */
	const draft = signal<string | null>(null);
	/** The query the list keeps while it fades out, so it does not flash. */
	let closingQuery = "";

	const disabled = (): boolean => readOr(props.disabled, false);

	function query(): string {
		if (!open()) return closingQuery;
		return draft()?.trim() ?? "";
	}

	function matches(item: RegisteredItem): boolean {
		const q = query();
		if (q === "") return true;
		return (
			contains(item.label, q) ||
			item.keywords.some((keyword) => contains(keyword, q))
		);
	}

	function isVisible(value: string): boolean {
		revision();
		const item = registry.get(value);
		return item !== undefined && matches(item);
	}

	/** The source that holds the value, if it is not an item written as a part. */
	function sourceOf(value: string): ComboboxSource | undefined {
		revision();
		if (registry.has(value)) return undefined;
		for (const source of sources) {
			if (source.get(value) !== undefined) return source;
		}
		return undefined;
	}

	function find(value: string): RegisteredItem | undefined {
		revision();
		return registry.get(value) ?? sourceOf(value)?.get(value);
	}

	function labelOf(value: string): string {
		const found = find(value)?.label;
		if (found !== undefined) return found;
		for (const labelOf of labels) {
			const label = labelOf(value);
			if (label !== undefined) return label;
		}
		return value;
	}

	function inputValue(): string {
		const typed = draft();
		if (typed !== null) return typed;
		if (multiple || insidePopup) return "";
		const chosen = selection.current()[0];
		return chosen === undefined ? "" : labelOf(chosen);
	}

	function itemId(value: string): string {
		let id = itemIds.get(value);
		if (id === undefined) {
			id = uid("combobox-item");
			itemIds.set(value, id);
		}
		return id;
	}

	/** `reachable` where there is no DOM, by where the items are laid out. */
	function laidOut(): string[] {
		const byId = new Map<string, readonly RegisteredItem[]>();
		for (const value of attached.keys()) {
			const item = registry.get(value);
			if (item !== undefined && matches(item)) byId.set(itemId(value), [item]);
		}
		for (const source of sources) {
			const kept = source.matches();
			if (kept.length > 0) byId.set(source.id, kept);
		}
		const ids = [...byId.keys()];
		const shown = platform().inOrder(ids);
		// What the last key let back in is not laid out yet.
		return (shown.length === ids.length ? shown : ids)
			.flatMap((id) => byId.get(id) ?? [])
			.filter((item) => !item.disabled)
			.map((item) => item.value);
	}

	/** The items the highlight can land on, in the order the list shows them. */
	function reachable(): string[] {
		if (platform().layers !== null) return laidOut();
		const root = panel;
		if (root === null || !root.isConnected) return [];
		const out: string[] = [];
		for (const element of root.querySelectorAll<HTMLElement>(
			"[data-slot=combobox-item], [data-slot=combobox-items]",
		)) {
			if (element.dataset.slot === "combobox-items") {
				// Every option of the source, built or not, where it is written.
				for (const source of sources) {
					if (source.id !== element.id) continue;
					for (const item of source.matches()) {
						if (!item.disabled) out.push(item.value);
					}
				}
				continue;
			}
			// An option a source built: counted with its source, above.
			if (element.parentElement?.closest("[data-slot=combobox-items]")) {
				continue;
			}
			const value = element.dataset.value;
			if (value === undefined) continue;
			if (registry.get(value)?.disabled !== false) continue;
			if (isVisible(value)) out.push(value);
		}
		return out;
	}

	/** Where there is no DOM: a source scrolls to an option not built. */
	function revealItem(layers: Layers, value: string): void {
		if (sourceOf(value) === undefined) {
			layers.reveal(itemId(value));
			return;
		}
		for (const source of sources) {
			if (source.get(value) !== undefined) source.reveal(value);
		}
	}

	function highlight(value: string | undefined): void {
		active(value);
		if (value === undefined) return;
		const { layers } = platform();
		if (layers !== null) {
			revealItem(layers, value);
			return;
		}
		if (sourceOf(value) !== undefined) {
			// Every source that holds it: as the popup opens, the list built
			// closed, outside the document, is still registered beside the one
			// that shows, and only the one that shows can scroll.
			for (const source of sources) {
				if (source.get(value) !== undefined) source.reveal(value);
			}
			return;
		}
		const id = itemIds.get(value);
		if (id !== undefined) {
			document.getElementById(id)?.scrollIntoView({ block: "nearest" });
		}
	}

	function input(): HTMLElement | null {
		return document.getElementById(inputId);
	}

	function focusInput(): void {
		platform().focus(inputId);
	}

	function triggerId(): string {
		return (
			triggerIdProp ?? (insidePopup ? (props.id ?? ownTriggerId) : ownTriggerId)
		);
	}

	function anchor(): HTMLElement | null {
		if (insidePopup) return document.getElementById(triggerId());
		if (chipsId !== undefined) return document.getElementById(chipsId);
		const field = input();
		const group = field?.closest("[data-slot=input-group]");
		return group instanceof HTMLElement ? group : field;
	}

	function openWith(reason: OpenReason): void {
		if (disabled() || open()) return;
		pendingOpen = reason;
		open(true);
	}

	function close(): void {
		if (!open()) return;
		closingQuery = query();
		active(undefined);
		draft(null);
		open(false);
	}

	/**
	 * What the popup highlights as it opens, as Base UI's list navigation does:
	 * the chosen item whatever opened it, else the first or last item for an
	 * arrow key, else nothing — or the first match with `autoHighlight` while
	 * typing.
	 */
	function highlightOnOpen(reason: OpenReason): void {
		const items = reachable();
		if (reason === "typing") {
			highlight(props.autoHighlight === true ? items[0] : undefined);
			return;
		}
		const chosen = selection.current().find((value) => items.includes(value));
		if (chosen !== undefined) highlight(chosen);
		else if (reason === "first") highlight(items[0]);
		else if (reason === "last") highlight(items[items.length - 1]);
		else highlight(undefined);
	}

	/**
	 * Arrow keys over the visible items. Past either end the highlight goes
	 * back to the input (none highlighted), and the next press wraps: Base
	 * UI's `loopFocus` with the input in the loop, as the ARIA practices ask.
	 * With `autoHighlight` the input leaves the loop.
	 */
	function move(delta: 1 | -1): void {
		const items = reachable();
		if (items.length === 0) return;
		const current = active();
		const from = current === undefined ? -1 : items.indexOf(current);
		const last = items.length - 1;
		let next: number;
		if (from === -1) next = delta > 0 ? 0 : last;
		else if (delta > 0 && from === last) next = -1;
		else if (delta < 0 && from === 0) next = -1;
		else next = from + delta;
		if (next === -1 && props.autoHighlight === true)
			next = delta > 0 ? 0 : last;
		highlight(next === -1 ? undefined : items[next]);
	}

	function choose(value: string): void {
		const item = find(value);
		if (item === undefined || item.disabled || disabled()) return;
		if (multiple) {
			const current = selection.current();
			selection.set(
				current.includes(value)
					? current.filter((entry) => entry !== value)
					: [...current, value],
			);
			// Without a DOM, the press on the item took the focus.
			if (platform().layers !== null) focusInput();
			// Picking from a typed query starts the next search afresh; picking
			// from the whole list leaves it open for the next pick.
			if ((draft() ?? "").trim() === "") return;
			if (insidePopup) draft(null);
			else close();
			return;
		}
		selection.set([value]);
		draft(null);
		close();
		// Without a DOM, `layerSurface` hands the focus back.
		if (!insidePopup && platform().layers === null) focusInput();
	}

	function clear(): void {
		if (disabled()) return;
		selection.set(NONE);
		draft(null);
		active(undefined);
		focusInput();
	}

	function remove(value: string): void {
		if (disabled()) return;
		selection.set(selection.current().filter((entry) => entry !== value));
	}

	function onInput(event: Event): void {
		if (disabled()) return;
		const text = fieldValue(event);
		draft(text);
		// Emptying the field drops a single choice, as Base UI's input does.
		if (text === "" && !multiple && !insidePopup) selection.set(NONE);
		if (!open()) {
			if (text.trim() !== "") openWith("typing");
			return;
		}
		// A new query starts the list from its top, where its first match is.
		const { layers } = platform();
		const [first] = props.autoHighlight || layers ? reachable() : [];
		if (layers === null) {
			const list = document.getElementById(listId);
			if (list !== null) list.scrollTop = 0;
		} else if (first !== undefined) revealItem(layers, first);
		highlight(props.autoHighlight === true ? first : undefined);
	}

	function onInputKeyDown(event: KeyboardEvent): void {
		if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) {
			return;
		}
		// A key that is composing a character (an IME) is not a command.
		if (event.isComposing || event.keyCode === 229 || disabled()) return;

		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			if (!open()) openWith(event.key === "ArrowDown" ? "first" : "last");
			else move(event.key === "ArrowDown" ? 1 : -1);
			return;
		}
		if (event.key === "Enter" && open()) {
			const current = active();
			// Nothing highlighted: close and let the form submit, as Base UI.
			if (current === undefined) {
				close();
				return;
			}
			event.preventDefault();
			choose(current);
			return;
		}
		if (platform().layers !== null && open()) {
			if (event.key === "Escape") {
				event.preventDefault();
				event.stopPropagation();
				close();
			} else if (event.key === "Tab") {
				// On to the next field, which the focus must not come back from.
				tabbing = !insidePopup;
				close();
				tabbing = false;
				if (insidePopup) event.preventDefault();
			}
			return;
		}
		// Open, Escape belongs to the popup's dismiss layer. Closed, it clears.
		if (event.key === "Escape" && !open()) {
			const hadSomething =
				selection.current().length > 0 || (draft() ?? "") !== "";
			draft(null);
			selection.set(NONE);
			if (hadSomething) event.stopPropagation();
		}
	}

	provide<ComboboxApi>(ComboboxContext, {
		multiple,
		listId,
		popupId,
		claimInputId(id, inside) {
			if (inside) insidePopup = true;
			inputId = id ?? (inside ? ownInputId : (props.id ?? ownInputId));
			return inputId;
		},
		claimTriggerId(id) {
			if (id !== undefined) triggerIdProp = id;
		},
		triggerId,
		inputInsidePopup: () => insidePopup,
		claimChipsAnchor() {
			chipsId ??= uid("combobox-chips");
			return chipsId;
		},
		groupId,
		setText: (text) => void draft(text),
		chipId: (value) => `${itemId(value)}-chip`,
		open: () => open(),
		disabled,
		invalid: () => read(props.invalid) === true,
		naming: {
			id: props.id,
			label: props.label,
			labelledBy: props.labelledBy,
			describedBy: props.describedBy,
		},
		selected: () => selection.current(),
		isSelected: (value) => selection.current().includes(value),
		labelOf,
		inputValue,
		active: () => active(),
		empty: emptyNow,
		isVisible,
		accepts: matches,
		groupHasMatches(groupId) {
			revision();
			for (const value of attached.keys()) {
				if (registry.get(value)?.groupId === groupId && isVisible(value)) {
					return true;
				}
			}
			return false;
		},
		itemId,
		setActive: (value) => active(value),
		registerItem(item) {
			registry.set(item.value, item);
			bump();
		},
		attachItem(value) {
			attached.set(value, (attached.get(value) ?? 0) + 1);
			bump();
			return () => {
				const left = (attached.get(value) ?? 1) - 1;
				if (left > 0) attached.set(value, left);
				else attached.delete(value);
				bump();
			};
		},
		registerSource(source) {
			sources.add(source);
			bump();
			return () => {
				sources.delete(source);
				bump();
			};
		},
		registerLabels(labelOf) {
			labels.unshift(labelOf);
		},
		registerContent(registered) {
			content = registered;
		},
		toggle(reason) {
			if (open()) close();
			else openWith(reason);
		},
		openWith,
		choose,
		clear,
		remove,
		focusInput,
		onInput,
		onInputKeyDown,
	});

	const parts = props.children?.() ?? shorthand(props);

	if (content !== undefined) {
		const registered = content;
		const panelTemplate = () => html`<div
			data-slot="combobox-content"
			data-state="${layerState()}"
			id="${popupId}"
			role="${insidePopup ? "dialog" : "presentation"}"
			data-chips="${chipsId === undefined ? "false" : "true"}"
			data-empty="${() => (emptyNow() ? "" : undefined)}"
			class="${() => cn(contentClasses, read(registered.class))}"
		>${registered.body}</div>`;
		const placement: Placement =
			registered.align === "center"
				? registered.side
				: `${registered.side}-${registered.align}`;
		const wired = layerSurface({
			anchor: () => (insidePopup ? triggerId() : (chipsId ?? groupId)),
			triggerId: insidePopup ? triggerId() : (chipsId ?? groupId),
			returnTo: () => {
				if (tabbing) return null;
				return insidePopup ? triggerId() : inputId;
			},
			panelId: popupId,
			open: () => open(),
			onClose: close,
			placement,
			offset: registered.sideOffset,
			matchWidth: true,
			scrolls: true,
			content: panelTemplate,
			onShown() {
				if (insidePopup) platform().focus(inputId);
				highlightOnOpen(pendingOpen);
			},
		});
		if (!wired)
			floatingSurface({
				anchor,
				open: () => open(),
				onClose: close,
				placement,
				offset: registered.sideOffset,
				matchWidth: true,
				// Focus stays in the field, outside the popup, unless the field is
				// inside the popup: then it moves there and comes back to the
				// trigger on close.
				autoFocus: insidePopup,
				initialFocus: (element) => element.querySelector("input"),
				// Tabbing away closes it, as Base UI's focus manager does.
				outsideFocus: true,
				content: panelTemplate,
				onOpened: (element) => {
					panel = element;
					highlightOnOpen(pendingOpen);
				},
			});

		// Closed, the list is still built, outside the document, as Select's:
		// items written in an accessor register, so the field can show the
		// chosen one's label before the popup ever opened.
		if (!wired)
			onMount(() => {
				let unmountClosed: (() => void) | null = null;
				const stop = effect(() => {
					if (open()) {
						unmountClosed?.();
						unmountClosed = null;
						return;
					}
					if (unmountClosed !== null) return;
					const host = document.createElement("div");
					unmountClosed = untrack(() => render(html`${registered.body}`, host));
				});
				return () => {
					stop();
					unmountClosed?.();
				};
			});
	}

	function emptyNow(): boolean {
		revision();
		for (const value of attached.keys()) {
			if (isVisible(value)) return false;
		}
		for (const source of sources) {
			if (source.matches().length > 0) return false;
		}
		return true;
	}

	return html`<div
		data-slot="combobox"
		class="${() => cn("contents", props.children === undefined ? undefined : read(props.class))}"
	>${parts}${() =>
		props.name === undefined
			? null
			: multiple
				? selection
						.current()
						.map(
							(value) =>
								html`<input type="hidden" name="${props.name}" .value="${value}" />`,
						)
				: html`<input
						type="hidden"
						name="${props.name}"
						.value="${() => selection.current()[0] ?? ""}"
					/>`}</div>`;
});

/**
 * Past this many `options`, the shorthand builds its list with
 * `ComboboxItems`, which builds only the options in view.
 */
const VIRTUAL_THRESHOLD = 100;

/**
 * The parts `options` stands for. Consecutive options sharing a `group` are
 * gathered under one label, in the order given; a group that comes back after
 * an interruption gets a second label, because merging them would reorder
 * the list the arrows walk.
 */
function shorthand(props: ComboboxProps): Child {
	const groups: Array<{
		label: string | undefined;
		options: ComboboxOption[];
	}> = [];
	for (const option of props.options ?? []) {
		const last = groups[groups.length - 1];
		if (last !== undefined && last.label === option.group) {
			last.options.push(option);
		} else {
			groups.push({ label: option.group, options: [option] });
		}
	}
	const items = (options: readonly ComboboxOption[]): TemplateResult[] =>
		options.map((option) =>
			ComboboxItem({
				value: option.value,
				children: option.label,
				keywords: option.keywords,
				disabled: option.disabled,
			}),
		);
	return html`${ComboboxInput({
		placeholder: props.placeholder ?? props.searchPlaceholder ?? "Select…",
		showClear: props.showClear,
		class: props.class,
	})}${ComboboxContent({
		class: props.contentClass,
		children: () =>
			html`${ComboboxEmpty({
				children: props.emptyMessage ?? "No results found.",
			})}${ComboboxList({
				children:
					(props.options?.length ?? 0) > VIRTUAL_THRESHOLD
						? ComboboxItems<ComboboxOption>({
								items: props.options ?? [],
								value: (option) => option.value,
								textValue: (option) => option.label,
								keywords: (option) => option.keywords ?? NONE,
								disabled: (option) => option.disabled === true,
								group: (option) => option.group,
							})
						: groups.map((group) =>
								group.label === undefined
									? items(group.options)
									: ComboboxGroup({
											children: () =>
												html`${ComboboxLabel({ children: group.label })}${items(group.options)}`,
										}),
							),
			})}`,
	})}`;
}

export interface ComboboxInputProps {
	/** The input's id. Defaults to the root's `id`, or a minted one. */
	id?: string;
	placeholder?: Reactive<string | undefined>;
	/** Accessible name (`aria-label`), when no label names the input. */
	label?: Reactive<string | undefined>;
	labelledBy?: Reactive<string | undefined>;
	describedBy?: Reactive<string | undefined>;
	invalid?: Reactive<boolean>;
	disabled?: Reactive<boolean>;
	/** The chevron that opens the popup. Default `true`. */
	showTrigger?: boolean;
	/** A button that clears the choice, shown while there is one. */
	showClear?: boolean;
	/** The chevron's accessible name. Default `"Open"`. */
	triggerLabel?: string;
	/** The clear button's accessible name. Default `"Clear"`. */
	clearLabel?: string;
	/** More addons, after the built-in one. */
	children?: Slot;
	/** Merged into the input group's classes. */
	class?: Reactive<string>;
}

/**
 * The field: an InputGroup holding the input, the chevron and the clear
 * button. Written inside `ComboboxContent`, it is the search field of the
 * popup, and a `ComboboxTrigger` opens it.
 */
export const ComboboxInput = component<ComboboxInputProps>((props) => {
	const combobox = inject(ComboboxContext);
	const inside = inject(InsidePopupContext);
	const id = combobox.claimInputId(props.id, inside);
	const isDisabled = (): boolean =>
		combobox.disabled() || readOr(props.disabled, false);
	const showTrigger = props.showTrigger !== false;
	const showClear = props.showClear === true;
	const addon =
		showTrigger || showClear
			? InputGroupAddon({
					align: "inline-end",
					children: html`${
						showTrigger
							? triggerButton(combobox, {
									inGroup: true,
									disabled: isDisabled,
									label: props.triggerLabel ?? "Open",
									class: cn(
										groupButtonClasses,
										"group-has-data-[slot=combobox-clear]/input-group:hidden data-pressed:bg-transparent",
									),
								})
							: null
					}${() =>
						showClear && combobox.selected().length > 0
							? clearButton(combobox, props.clearLabel ?? "Clear", isDisabled)
							: null}`,
				})
			: null;
	return InputGroup({
		id: platform().layers === null ? undefined : combobox.groupId,
		class: () => cn("w-auto", read(props.class)),
		children: html`${comboboxInputElement(combobox, {
			id,
			dataSlot: "input-group-control",
			classes: () => cn(inputClasses, inputGroupControlClasses),
			placeholder: props.placeholder,
			label: props.label ?? (inside ? undefined : combobox.naming.label),
			labelledBy:
				props.labelledBy ?? (inside ? undefined : combobox.naming.labelledBy),
			describedBy:
				props.describedBy ?? (inside ? undefined : combobox.naming.describedBy),
			invalid: () =>
				read(props.invalid) === true || (!inside && combobox.invalid()),
			disabled: isDisabled,
		})}${addon}${slot(props.children)}`,
	});
});

interface InputElementOptions {
	readonly id: string;
	readonly dataSlot: string;
	readonly classes: () => string;
	readonly placeholder?: Reactive<string | undefined>;
	readonly label?: Reactive<string | undefined>;
	readonly labelledBy?: Reactive<string | undefined>;
	readonly describedBy?: Reactive<string | undefined>;
	readonly invalid: () => boolean;
	readonly disabled: () => boolean;
	readonly onKeyDown?: (event: KeyboardEvent) => void;
	readonly onInput?: (event: Event) => void;
	/** Posts the field's own text with the form. */
	readonly name?: Reactive<string | undefined>;
}

/**
 * The `<input role="combobox">` both fields share. Written here rather than
 * through `InputGroupInput`, whose `Input` takes no `role` and no `aria-*`
 * beyond the naming ones.
 */
function comboboxInputElement(
	combobox: ComboboxApi,
	options: InputElementOptions,
): TemplateResult {
	const opened = (): string | undefined => (combobox.open() ? "" : undefined);
	return html`<input
		type="text"
		data-slot="${options.dataSlot}"
		id="${options.id}"
		name="${accessor(options.name, undefined)}"
		role="combobox"
		aria-expanded="${() => (combobox.open() ? "true" : "false")}"
		aria-haspopup="listbox"
		aria-controls="${() => (combobox.open() ? combobox.listId : undefined)}"
		aria-autocomplete="list"
		aria-activedescendant="${() => {
			const current = combobox.active();
			return combobox.open() && current !== undefined
				? combobox.itemId(current)
				: undefined;
		}}"
		aria-invalid="${() => (options.invalid() ? "true" : undefined)}"
		aria-label="${accessor(options.label, undefined)}"
		aria-labelledby="${accessor(options.labelledBy, undefined)}"
		aria-describedby="${accessor(options.describedBy, undefined)}"
		autocomplete="off"
		spellcheck="false"
		autocorrect="off"
		autocapitalize="none"
		placeholder="${accessor(options.placeholder, undefined)}"
		data-popup-open="${opened}"
		data-pressed="${opened}"
		?disabled="${options.disabled}"
		.value="${() => combobox.inputValue()}"
		class="${options.classes}"
		@input="${(event: Event) => {
			combobox.onInput(event);
			options.onInput?.(event);
		}}"
		@keydown="${(event: KeyboardEvent) => {
			options.onKeyDown?.(event);
			if (!event.defaultPrevented) combobox.onInputKeyDown(event);
		}}"
		@click="${() => {
			if (!combobox.inputInsidePopup()) combobox.openWith("pointer");
		}}"
	/>`;
}

interface TriggerOptions {
	readonly inGroup: boolean;
	readonly disabled: () => boolean;
	readonly label?: Reactive<string | undefined>;
	readonly labelledBy?: Reactive<string | undefined>;
	readonly describedBy?: Reactive<string | undefined>;
	readonly class: Reactive<string>;
	readonly children?: Slot;
}

/**
 * The button that opens the popup.
 *
 * Beside an input it is a pointer convenience: `tabindex="-1"`, the field has
 * the keyboard. With the input inside the popup it IS the control —
 * `role="combobox"`, in the tab order, opening a `dialog`.
 *
 * NAMED DEVIATION — Base UI gives the chevron no name; it is labelled here
 * (`Open` by default), so a screen reader browsing to it does not hear an
 * unnamed button.
 */
function triggerButton(
	combobox: ComboboxApi,
	options: TriggerOptions,
): TemplateResult {
	const isControl = (): boolean =>
		!options.inGroup && combobox.inputInsidePopup();
	const opened = (): string | undefined => (combobox.open() ? "" : undefined);
	return html`<button
		type="button"
		data-slot="${options.inGroup ? "input-group-button" : "combobox-trigger"}"
		id="${() => (options.inGroup ? undefined : combobox.triggerId())}"
		tabindex="${() => (isControl() ? undefined : "-1")}"
		role="${() => (isControl() ? "combobox" : undefined)}"
		aria-label="${accessor(options.label, undefined)}"
		aria-labelledby="${accessor(options.labelledBy, undefined)}"
		aria-describedby="${accessor(options.describedBy, undefined)}"
		aria-expanded="${() => (combobox.open() ? "true" : "false")}"
		aria-haspopup="${() => (isControl() ? "dialog" : "listbox")}"
		aria-controls="${() => {
			if (!combobox.open()) return undefined;
			return isControl() ? combobox.popupId : combobox.listId;
		}}"
		data-popup-open="${opened}"
		data-pressed="${opened}"
		data-placeholder="${() => (combobox.selected().length === 0 ? "" : undefined)}"
		?disabled="${options.disabled}"
		class="${() => cn("[&_svg:not([class*='size-'])]:size-4", read(options.class))}"
		@mousedown="${(event: MouseEvent) => {
			// Beside the input, pressing it must not take the focus away from
			// the field the keyboard is in.
			if (!isControl()) event.preventDefault();
		}}"
		@click="${() => {
			combobox.toggle("pointer");
			if (!isControl()) combobox.focusInput();
		}}"
		@keydown="${(event: KeyboardEvent) => {
			if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
			event.preventDefault();
			combobox.openWith(event.key === "ArrowDown" ? "first" : "last");
			if (!isControl()) combobox.focusInput();
		}}"
	>${slot(options.children)}${ChevronDownIcon({
		class: "pointer-events-none size-4 text-muted-foreground",
	})}</button>`;
}

/**
 * NAMED DEVIATION — named (`Clear` by default) where Base UI leaves it
 * unnamed, for the same reason as the chevron.
 */
function clearButton(
	combobox: ComboboxApi,
	label: string,
	disabled: () => boolean,
): TemplateResult {
	return html`<button
		type="button"
		data-slot="combobox-clear"
		tabindex="-1"
		aria-label="${label}"
		?disabled="${disabled}"
		class="${groupButtonClasses}"
		@mousedown="${(event: MouseEvent) => event.preventDefault()}"
		@click="${() => combobox.clear()}"
	>${XIcon({ class: "pointer-events-none" })}</button>`;
}

export interface ComboboxTriggerProps {
	/** Shown before the chevron — a `ComboboxValue`, usually. */
	children?: Slot;
	/** The trigger's id. Defaults to the root's `id` when the input is inside the popup. */
	id?: string;
	label?: Reactive<string | undefined>;
	labelledBy?: Reactive<string | undefined>;
	describedBy?: Reactive<string | undefined>;
	disabled?: Reactive<boolean>;
	/** Its look: `buttonVariants({ variant: "outline" })`, for one. */
	class?: Reactive<string>;
}

/**
 * A button that opens the popup. Its main use is the input-inside-popup
 * shape, where it is the control and shows the choice:
 *
 *   ComboboxTrigger({ class: buttonVariants({ variant: "outline" }),
 *     children: ComboboxValue({ placeholder: "Select country" }) })
 *
 * NAMED DEVIATION — Base UI's closed trigger picks an item by type-ahead;
 * this one does not. Opening it and typing in the search field does the same
 * with the filter.
 */
export const ComboboxTrigger = component<ComboboxTriggerProps>((props) => {
	const combobox = inject(ComboboxContext);
	combobox.claimTriggerId(props.id);
	return triggerButton(combobox, {
		inGroup: false,
		disabled: () => combobox.disabled() || readOr(props.disabled, false),
		label: props.label ?? combobox.naming.label,
		labelledBy: props.labelledBy ?? combobox.naming.labelledBy,
		describedBy: props.describedBy ?? combobox.naming.describedBy,
		class: () => read(props.class) ?? "",
		children: props.children,
	});
});

export interface ComboboxValueProps {
	/** Shown while nothing is chosen. */
	placeholder?: string;
	/** Draw the chosen values yourself — chips, for a `multiple` combobox. */
	children?: (selected: readonly string[]) => Child;
}

/** The choice: its label, the placeholder, or what `children` draws of it. */
export const ComboboxValue = component<ComboboxValueProps>((props) => {
	const combobox = inject(ComboboxContext);
	const draw = props.children;
	if (draw !== undefined) return html`${() => draw(combobox.selected())}`;
	return html`<span data-slot="combobox-value">${() => {
		const chosen = combobox.selected();
		if (chosen.length === 0) return props.placeholder ?? "";
		return chosen.map((value) => combobox.labelOf(value)).join(", ");
	}}</span>`;
});

export interface ComboboxContentProps {
	children?: Parts;
	side?: Side;
	align?: Align;
	/** Gap to the anchor in pixels. Default `6`. */
	sideOffset?: number;
	class?: Reactive<string>;
}

/**
 * The popup. Renders nothing where it is written — the root portals it on
 * open — and builds its parts here, during setup, which is what puts them
 * within reach of the context and fixes their order.
 */
export const ComboboxContent = component<ComboboxContentProps>((props) => {
	const combobox = inject(ComboboxContext);
	provide(InsidePopupContext, true);
	const body = props.children?.();
	combobox.registerContent({
		body,
		side: props.side ?? "bottom",
		align: props.align ?? "start",
		sideOffset: props.sideOffset ?? 6,
		class: props.class,
	});
	return html``;
});

export interface ComboboxListProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** The listbox `aria-controls` points at. */
export const ComboboxList = component<ComboboxListProps>((props) => {
	const combobox = inject(ComboboxContext);
	return html`<div
		data-slot="combobox-list"
		id="${combobox.listId}"
		role="listbox"
		tabindex="-1"
		aria-multiselectable="${combobox.multiple ? "true" : undefined}"
		data-empty="${() => (combobox.empty() ? "" : undefined)}"
		class="${() => cn(listClasses, read(props.class))}"
	>${slot(props.children)}</div>`;
});

export interface ComboboxItemProps {
	value: string;
	children?: Slot;
	/**
	 * What the filter matches and the field shows once chosen. Defaults to the
	 * children when they are a plain string, else to the value.
	 */
	textValue?: string;
	/** Extra terms that match the item. */
	keywords?: readonly string[];
	/**
	 * Shown dimmed and cannot be picked.
	 *
	 * NAMED DEVIATION — Base UI's arrows stop on a disabled item; these skip
	 * it, as Select's do, so Enter never lands on something it cannot pick.
	 */
	disabled?: boolean;
	class?: Reactive<string>;
}

export const ComboboxItem = component<ComboboxItemProps>((props) => {
	const combobox = inject(ComboboxContext);
	const group = inject(GroupContext);
	const id = combobox.itemId(props.value);
	const children = props.children;
	const disabled = props.disabled === true;
	combobox.registerItem({
		value: props.value,
		label:
			props.textValue ??
			(typeof children === "string" ? children : props.value),
		keywords: props.keywords ?? NONE,
		disabled,
		groupId: group?.groupId,
	});
	onMount(() => combobox.attachItem(props.value));

	const chosen = (): boolean => combobox.isSelected(props.value);
	return html`<div
		data-slot="combobox-item"
		id="${id}"
		role="option"
		data-value="${props.value}"
		aria-selected="${() => (chosen() ? "true" : "false")}"
		aria-disabled="${disabled ? "true" : undefined}"
		data-selected="${() => (chosen() ? "true" : undefined)}"
		data-highlighted="${() => (combobox.active() === props.value ? "" : undefined)}"
		data-disabled="${disabled ? "" : undefined}"
		?hidden="${() => !combobox.isVisible(props.value)}"
		class="${() => cn(itemClasses, read(props.class))}"
		@mousedown="${(event: MouseEvent) => event.preventDefault()}"
		@click="${() => combobox.choose(props.value)}"
		@pointermove="${() => {
			if (!disabled && combobox.active() !== props.value) {
				combobox.setActive(props.value);
			}
		}}"
		@pointerleave="${(event: Event) => {
			if (slidUnderMouse(event)) return;
			if (combobox.active() === props.value) combobox.setActive(undefined);
		}}"
		@mouseenter="${underMouse(combobox, () => (disabled ? undefined : props.value))}"
	>${slot(children)}${() => (chosen() ? checkIndicator() : null)}</div>`;
});

/** `pointermove` where there is none: undefined in a browser. */
function underMouse(
	combobox: ComboboxApi,
	value: () => string | undefined,
): ((event: Event) => void) | undefined {
	if (platform().layers === null) return undefined;
	return (event) => {
		const over = value();
		if (over !== undefined && !slidUnderMouse(event)) combobox.setActive(over);
	};
}

export interface ComboboxGroupProps {
	children?: Parts;
	class?: Reactive<string>;
}

/** Items under a `ComboboxLabel`. Hidden while none of them matches. */
export const ComboboxGroup = component<ComboboxGroupProps>((props) => {
	const combobox = inject(ComboboxContext);
	const groupId = uid("combobox-group");
	const labelId = uid("combobox-label");
	provide(GroupContext, { groupId, labelId });
	return html`<div
		data-slot="combobox-group"
		role="group"
		aria-labelledby="${labelId}"
		?hidden="${() => !combobox.groupHasMatches(groupId)}"
		class="${() => cn(read(props.class))}"
	>${props.children?.()}</div>`;
});

export interface ComboboxLabelProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** A group's heading. The group names itself after it. */
export const ComboboxLabel = component<ComboboxLabelProps>((props) => {
	const group = inject(GroupContext);
	return html`<div
		data-slot="combobox-label"
		id="${group?.labelId}"
		aria-hidden="true"
		class="${() => cn(labelClasses, read(props.class))}"
	>${slot(props.children)}</div>`;
});

export interface ComboboxEmptyProps {
	children?: Slot;
	class?: Reactive<string>;
}

/**
 * Shown when the query matches nothing. Always in the popup, as a polite
 * live region whose text appears only then, so the change is announced.
 */
export const ComboboxEmpty = component<ComboboxEmptyProps>((props) => {
	const combobox = inject(ComboboxContext);
	const children = slot(props.children);
	return html`<div
		data-slot="combobox-empty"
		role="status"
		aria-live="polite"
		aria-atomic="true"
		class="${() =>
			cn(
				"hidden w-full justify-center py-2 text-center text-sm text-muted-foreground group-data-empty/combobox-content:flex",
				read(props.class),
			)}"
	>${() => (combobox.empty() ? children() : null)}</div>`;
});

export interface ComboboxSeparatorProps {
	class?: Reactive<string>;
}

export const ComboboxSeparator = component<ComboboxSeparatorProps>(
	(props) => html`<div
		data-slot="combobox-separator"
		role="separator"
		aria-orientation="horizontal"
		class="${() => cn("-mx-1 my-1 h-px bg-border", read(props.class))}"
	></div>`,
);

export interface ComboboxItemsProps<T> {
	/** The options, as data. An accessor or a signal to follow a list that changes. */
	items: Reactive<readonly T[]>;
	/** The option's value, unique in the combobox: what `onValueChange` reports. */
	value: (item: T) => string;
	/**
	 * What the filter matches, the field shows once chosen and, without
	 * `render`, the option shows. Default: the value.
	 */
	textValue?: (item: T) => string;
	/** Extra terms that match the option. */
	keywords?: (item: T) => readonly string[];
	/** Shown dimmed, skipped by the arrows, and cannot be picked. */
	disabled?: (item: T) => boolean;
	/**
	 * The label the option sits under. Options that follow one another with
	 * the same label share it, and a label with no option left is dropped.
	 */
	group?: (item: T) => string | undefined;
	/** The option's content. Default: its `textValue`. */
	render?: (item: T) => Slot;
	/** An option's height before it is measured, in pixels. Default 28. */
	itemHeight?: number;
	/**
	 * The list's height assumed before it is measured, in pixels. Default 252,
	 * the most `ComboboxList` grows to.
	 */
	initialViewport?: number;
	class?: Reactive<string>;
}

interface ItemsLabelRow {
	readonly kind: "label";
	readonly key: string;
	readonly text: string;
}

interface ItemsOptionRow<T> {
	readonly kind: "option";
	readonly key: string;
	readonly data: T;
	readonly item: RegisteredItem;
}

type ItemsRow<T> = ItemsLabelRow | ItemsOptionRow<T>;

/** A row built, with its place in the list and, for a label, its group. */
interface BuiltRow<T> {
	readonly row: ItemsRow<T>;
	readonly index: number;
	/** A label's group length, and the margin that ends its wrapper. */
	readonly group: { readonly size: number; readonly margin: number };
}

/**
 * A long list of options, given as data, inside `ComboboxList`: only the
 * ones in view are built.
 *
 * The combobox filters and walks every option, built or not; the arrows
 * scroll the list to the one they highlight, which builds it. The options lie
 * between two empty blocks that hold the height of those not built, and each
 * is measured once built. A label stays at the top of the list while its
 * options scroll under it.
 *
 * Generic, as `DataTable`: a function around a component, so `T` stays the
 * caller's own type.
 */
export function ComboboxItems<T>(props: ComboboxItemsProps<T>): TemplateResult {
	const combobox = inject(ComboboxContext);
	if (platform().layers !== null) {
		// Nothing is mounted there before the popup opens.
		let cache: { items: readonly T[]; labels: Map<string, T> } | undefined;
		combobox.registerLabels((value) => {
			const items = read(props.items);
			if (cache?.items !== items) {
				const labels = new Map(items.map((item) => [props.value(item), item]));
				cache = { items, labels };
			}
			const item = cache.labels.get(value);
			return item === undefined
				? undefined
				: (props.textValue?.(item) ?? value);
		});
	}
	// Set up again on each mount: what a mount owns ends with it, and the
	// popup mounts the same list each time it opens and closes.
	const mounted = component(() => comboboxItems(props, combobox));
	return html`${() => mounted()}`;
}

function comboboxItems<T>(
	props: ComboboxItemsProps<T>,
	combobox: ComboboxApi,
): TemplateResult {
	const containerId = uid("combobox-items");
	let container: HTMLElement | null = null;

	// Declared first: the combobox reads it as soon as it is registered. Its
	// methods read the lists below only when called.
	let list: VirtualList | undefined;
	/** The option to show once the list is attached, if asked before. */
	let waiting: string | undefined;
	function scrollTo(value: string): boolean {
		const index = rows().findIndex(
			(row) => row.kind === "option" && row.item.value === value,
		);
		if (index === -1 || list === undefined) return false;
		// The first option shows its label with it.
		list.scrollToIndex(index === 1 ? 0 : index);
		return true;
	}
	const source: ComboboxSource = {
		id: containerId,
		matches: () => keptItems(),
		get: (value) => byValue().get(value),
		reveal(value) {
			const { layers } = platform();
			if (layers !== null) {
				const all = rows();
				const at = all.findIndex((row) => row.key === `option:${value}`);
				// The first option shows its label with it.
				layers.reveal(containerId, all[at === 1 ? 0 : at]?.key);
				return;
			}
			waiting = container === null ? value : undefined;
			scrollTo(value);
		},
	};

	const options = memo((): readonly ItemsOptionRow<T>[] =>
		read(props.items).map((data) => {
			const value = props.value(data);
			return {
				kind: "option",
				key: `option:${value}`,
				data,
				item: {
					value,
					label: props.textValue?.(data) ?? value,
					keywords: props.keywords?.(data) ?? NONE,
					disabled: props.disabled?.(data) === true,
					groupId: undefined,
				},
			};
		}),
	);
	const byValue = memo(() => {
		const map = new Map<string, RegisteredItem>();
		for (const option of options()) map.set(option.item.value, option.item);
		return map;
	});
	const kept = memo((): readonly ItemsOptionRow<T>[] =>
		options().filter((option) => combobox.accepts(option.item)),
	);
	const keptItems = memo(() => kept().map((option) => option.item));

	/** The labels and the options kept, in the order they show. */
	const rows = memo((): readonly ItemsRow<T>[] => {
		const out: ItemsRow<T>[] = [];
		let label: string | undefined;
		for (const option of kept()) {
			const group = props.group?.(option.data);
			if (group !== undefined && group !== label) {
				out.push({
					kind: "label",
					key: `label:${option.item.value}`,
					text: group,
				});
			}
			label = group;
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
			container?.closest<HTMLElement>("[data-slot=combobox-list]") ?? null,
		count: () => rows().length,
		size: (index) =>
			rows()[index]?.kind === "label" ? 28 : (props.itemHeight ?? 28),
		measure: true,
		overscan: 5,
		initialViewport: props.initialViewport ?? 252,
		getKey: (index) => rows()[index]?.key ?? index,
		// A label stays at the top while its options scroll under it.
		sticky: (index) => rows()[index]?.kind === "label",
	});
	list = windowed;

	const unregister = combobox.registerSource(source);

	onMount(() => {
		if (platform().layers !== null) return;
		// The popup is portalled: the container may join the document a frame
		// after it is built. Closed, it never does, and the list stays unattached.
		const attach = (): boolean => {
			const element = document.getElementById(containerId);
			if (element === null) return false;
			container = element;
			windowed.attach();
			if (waiting !== undefined) {
				const value = waiting;
				waiting = undefined;
				scrollTo(value);
			}
			return true;
		};
		if (!attach() && typeof requestAnimationFrame !== "undefined") {
			requestAnimationFrame(() => attach());
		}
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

	function renderOption(option: () => ItemsOptionRow<T>, index: () => number) {
		const item = (): RegisteredItem => option().item;
		const chosen = (): boolean => combobox.isSelected(item().value);
		return html`<div
			data-slot="combobox-item"
			id="${() => combobox.itemId(item().value)}"
			role="option"
			data-index="${index}"
			data-value="${() => item().value}"
			aria-setsize="${() => kept().length}"
			aria-posinset="${() => positions().get(item().value)}"
			aria-selected="${() => (chosen() ? "true" : "false")}"
			aria-disabled="${() => (item().disabled ? "true" : undefined)}"
			data-selected="${() => (chosen() ? "true" : undefined)}"
			data-highlighted="${() => (combobox.active() === item().value ? "" : undefined)}"
			data-disabled="${() => (item().disabled ? "" : undefined)}"
			class="${itemClasses}"
			@mousedown="${(event: MouseEvent) => event.preventDefault()}"
			@click="${() => combobox.choose(item().value)}"
			@pointermove="${() => {
				const value = item().value;
				if (!item().disabled && combobox.active() !== value) {
					combobox.setActive(value);
				}
			}}"
			@pointerleave="${(event: Event) => {
				if (slidUnderMouse(event)) return;
				if (combobox.active() === item().value) combobox.setActive(undefined);
			}}"
			@mouseenter="${underMouse(combobox, () => (item().disabled ? undefined : item().value))}"
		>${() => (props.render === undefined ? item().label : slot(props.render(option().data))())}${() =>
			chosen() ? checkIndicator() : null}</div>`;
	}

	/**
	 * The label, `sticky` in a wrapper as long as its group: it stays at the
	 * top while its options pass under it, and the next label pushes it out.
	 * Clicks go through the wrapper to the options it lies over.
	 */
	function renderLabel(
		label: () => ItemsLabelRow,
		index: () => number,
		group: () => BuiltRow<T>["group"],
	) {
		return html`<div
			data-slot="combobox-items-group"
			role="presentation"
			class="pointer-events-none relative z-10"
			.style="${() => `height:${group().size}px;margin-bottom:${group().margin}px`}"
		><div
			data-slot="combobox-items-label"
			role="presentation"
			data-index="${index}"
			class="${cn(labelClasses, "pointer-events-auto sticky top-0 bg-popover")}"
		>${() => label().text}</div></div>`;
	}

	const spacer = (height: () => number) =>
		html`<div aria-hidden="true" .style="${() => `height:${height()}px`}"></div>`;

	const option = (row: () => ItemsRow<T>, index: () => number) => {
		const initial = row();
		if (initial.kind === "label") return null;
		let last: ItemsOptionRow<T> = initial;
		return renderOption(() => {
			const now = row();
			if (now.kind === "option") last = now;
			return last;
		}, index);
	};
	/** The rows in view, where the platform is what tells them. */
	const lazily = () =>
		each(
			rows,
			(row) => row.key,
			(row) =>
				option(row, () => rows().indexOf(row())) ??
				html`<div data-slot="combobox-items-label" role="presentation" class="${labelClasses}">${() => {
					const now = row();
					return now.kind === "label" ? now.text : "";
				}}</div>`,
			{ lazy: { estimate: props.itemHeight ?? 28 } },
		);
	if (platform().layers !== null)
		return html`<div
			data-slot="combobox-items"
			id="${containerId}"
			role="presentation"
			class="${() => cn(read(props.class))}"
		>${lazily()}</div>`;

	return html`<div
		data-slot="combobox-items"
		id="${containerId}"
		role="presentation"
		class="${() => cn(read(props.class))}"
	>${() => (above() > 0 ? spacer(above) : null)}${each(
		built,
		(entry) => entry.row.key,
		(entry) => {
			const index = () => entry().index;
			const row = () => entry().row;
			// The key holds the kind: a row stays a label or an option, and
			// keeps its last value of that kind.
			const initial = row();
			if (initial.kind === "label") {
				let last: ItemsLabelRow = initial;
				return renderLabel(
					() => {
						const now = row();
						if (now.kind === "label") last = now;
						return last;
					},
					index,
					() => entry().group,
				);
			}
			return option(row, index);
		},
	)}${() => (below() > 0 ? spacer(below) : null)}</div>`;
}

export interface ComboboxChipsProps {
	children?: Slot;
	class?: Reactive<string>;
}

/**
 * The field of a `multiple` combobox: the chips and a `ComboboxChipsInput`.
 * The popup anchors to it, which is what nova's `useComboboxAnchor` ref does.
 */
export const ComboboxChips = component<ComboboxChipsProps>((props) => {
	const combobox = inject(ComboboxContext);
	const id = combobox.claimChipsAnchor();
	return html`<div
		data-slot="combobox-chips"
		id="${id}"
		role="${() => (combobox.selected().length > 0 ? "toolbar" : undefined)}"
		class="${() => cn(chipsClasses, read(props.class))}"
		@mousedown="${(event: MouseEvent) => {
			// A press on the box itself, not on a chip or its button, goes to
			// the field and opens it, as Base UI's chips do.
			if (event.target !== event.currentTarget) return;
			event.preventDefault();
			combobox.focusInput();
			combobox.openWith("pointer");
		}}"
	>${slot(props.children)}</div>`;
});

export interface ComboboxChipProps {
	/** The value this chip stands for; its remove button drops it. */
	value: string;
	children?: Slot;
	/** The remove button. Default `true`. */
	showRemove?: boolean;
	/** The remove button's accessible name. Default `"Remove"`. */
	removeLabel?: string;
	class?: Reactive<string>;
}

/** The chips of a container, in order: what the arrow keys walk. */
function chipsOf(from: Element): HTMLElement[] {
	const container = from.closest("[data-slot=combobox-chips]");
	if (container === null) return [];
	return [
		...container.querySelectorAll<HTMLElement>("[data-slot=combobox-chip]"),
	];
}

/**
 * One chosen value. Not in the tab order: ArrowLeft from the start of the
 * field reaches the chips, the arrows walk them, Backspace or Delete removes
 * one, and any other key goes back to the field.
 */
export const ComboboxChip = component<ComboboxChipProps>((props) => {
	const combobox = inject(ComboboxContext);

	/** The same without a DOM: the chips are the values chosen, in order. */
	function onKeyDownByIds(event: KeyboardEvent): void {
		if (combobox.disabled()) return;
		const values = combobox.selected();
		const index = values.indexOf(props.value);
		const go = (to: string | undefined) => {
			if (to === undefined) combobox.focusInput();
			else platform().focus(combobox.chipId(to));
		};
		event.preventDefault();
		event.stopPropagation();
		if (event.key === "ArrowLeft") go(values[index - 1]);
		else if (event.key === "ArrowRight") go(values[index + 1]);
		else if (event.key === "Backspace" || event.key === "Delete") {
			const to = values[index >= values.length - 1 ? index - 1 : index + 1];
			combobox.remove(props.value);
			go(to);
		} else {
			if (event.key === "ArrowDown") combobox.openWith("first");
			if (event.key === "ArrowUp") combobox.openWith("last");
			go(undefined);
		}
	}

	function onKeyDown(event: KeyboardEvent): void {
		if (platform().layers !== null) {
			onKeyDownByIds(event);
			return;
		}
		const chip = event.currentTarget;
		if (!(chip instanceof HTMLElement) || combobox.disabled()) return;
		const chips = chipsOf(chip);
		const index = chips.indexOf(chip);
		const rtl = isRightToLeft(chip);
		const previous = rtl ? "ArrowRight" : "ArrowLeft";
		const next = rtl ? "ArrowLeft" : "ArrowRight";
		if (event.key === previous || event.key === next) {
			event.preventDefault();
			const target = chips[index + (event.key === previous ? -1 : 1)];
			if (target === undefined) combobox.focusInput();
			else target.focus();
			return;
		}
		if (event.key === "Backspace" || event.key === "Delete") {
			event.preventDefault();
			// Focus lands on the chip that takes this one's place, else the one
			// before it, else the field.
			const after = index >= chips.length - 1 ? index - 1 : index + 1;
			const target = chips[after];
			combobox.remove(props.value);
			if (target === undefined) combobox.focusInput();
			else target.focus();
			return;
		}
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			combobox.openWith(event.key === "ArrowDown" ? "first" : "last");
		} else if (event.key === "Enter" || event.key === " ") {
			event.preventDefault();
		}
		combobox.focusInput();
	}

	return html`<div
		data-slot="combobox-chip"
		id="${platform().layers === null ? undefined : combobox.chipId(props.value)}"
		data-value="${props.value}"
		tabindex="-1"
		aria-disabled="${() => (combobox.disabled() ? "true" : undefined)}"
		class="${() => cn(chipClasses, read(props.class))}"
		@keydown="${onKeyDown}"
	>${slot(props.children)}${
		props.showRemove === false
			? null
			: html`<button
					type="button"
					data-slot="combobox-chip-remove"
					tabindex="-1"
					aria-label="${props.removeLabel ?? "Remove"}"
					?disabled="${() => combobox.disabled()}"
					class="${buttonVariants({
						variant: "ghost",
						size: "icon-xs",
						class: "-ml-1 opacity-50 hover:opacity-100",
					})}"
					@mousedown="${(event: MouseEvent) => event.preventDefault()}"
					@click="${(event: MouseEvent) => {
						event.stopPropagation();
						combobox.remove(props.value);
						combobox.focusInput();
					}}"
				>${XIcon({ class: "pointer-events-none" })}</button>`
	}</div>`;
});

export interface ComboboxChipsInputProps {
	id?: string;
	placeholder?: Reactive<string | undefined>;
	label?: Reactive<string | undefined>;
	labelledBy?: Reactive<string | undefined>;
	describedBy?: Reactive<string | undefined>;
	invalid?: Reactive<boolean>;
	/**
	 * Posts the text typed in the field under this name. The chosen values
	 * go through the root's `name`; this one is for a field whose text means
	 * something before a script takes it in (TagsInput's).
	 */
	name?: Reactive<string | undefined>;
	/** Runs after the field took in what was typed in it. */
	onInput?: (event: Event) => void;
	/**
	 * Runs before the field's own keys. Calling `preventDefault()` skips them:
	 * the chips' Backspace and ArrowLeft, and the combobox's.
	 */
	onKeyDown?: (event: KeyboardEvent) => void;
	class?: Reactive<string>;
}

/**
 * The field inside `ComboboxChips`. Backspace in an empty field removes the
 * last chip; ArrowLeft at its start moves onto the chips.
 */
export const ComboboxChipsInput = component<ComboboxChipsInputProps>(
	(props) => {
		const combobox = inject(ComboboxContext);
		const id = combobox.claimInputId(props.id, false);

		function onKeyDown(event: KeyboardEvent): void {
			props.onKeyDown?.(event);
			if (event.defaultPrevented) return;
			if (platform().layers !== null) {
				const value = combobox.selected().at(-1);
				if (value === undefined || combobox.disabled()) return;
				// Where the caret is in a text is not known there: its start,
				// surely, when there is none.
				if (fieldValue(event) !== "") return;
				if (event.key === "ArrowLeft") platform().focus(combobox.chipId(value));
				else if (event.key === "Backspace") combobox.remove(value);
				return;
			}
			const field = event.currentTarget;
			if (!(field instanceof HTMLInputElement) || combobox.disabled()) return;
			const chips = chipsOf(field);
			const last = chips[chips.length - 1];
			if (last === undefined) return;
			const previous = isRightToLeft(field) ? "ArrowRight" : "ArrowLeft";
			if (event.key === previous && (field.selectionStart ?? 0) === 0) {
				event.preventDefault();
				last.focus();
			} else if (event.key === "Backspace" && field.value === "") {
				event.preventDefault();
				const value = last.dataset.value;
				if (value !== undefined) combobox.remove(value);
			}
		}

		return comboboxInputElement(combobox, {
			id,
			dataSlot: "combobox-chip-input",
			classes: () => cn("min-w-16 flex-1 outline-none", read(props.class)),
			placeholder: props.placeholder,
			label: props.label ?? combobox.naming.label,
			labelledBy: props.labelledBy ?? combobox.naming.labelledBy,
			describedBy: props.describedBy ?? combobox.naming.describedBy,
			invalid: () => read(props.invalid) === true || combobox.invalid(),
			disabled: () => combobox.disabled(),
			onKeyDown,
			onInput: props.onInput,
			name: props.name,
		});
	},
);

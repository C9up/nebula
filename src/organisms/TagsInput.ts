/**
 * TagsInput — a field that turns what is typed into a list of tags.
 *
 * Enter, a comma or a paste turns the text into tags; a paste of several
 * values separated by commas or lines gives several. Each tag is a chip with
 * a named remove button. Backspace in an empty field selects the last chip,
 * and a second Backspace removes it. ArrowLeft from the start of the field
 * walks the chips.
 *
 *   TagsInput({ name: "tags", label: "Tags", defaultValue: ["design"] })
 *
 * It is a `multiple` Combobox underneath: the chips, their arrow keys and
 * the suggestion list (`suggestions`, or `loadSuggestions` for a list that
 * comes from a server) are the Combobox's own. A tag is free text, so the
 * combobox holds one stable key per tag, not the text: two equal tags
 * (`allowDuplicates`) stay two chips, and removing one keeps the other's node.
 *
 * Each tag is posted by a hidden input of its own, all named `name`. Before
 * the script runs, the field itself carries that name too, so what is typed
 * there is posted as one comma-separated value: the server splits each value
 * on commas. Once hydrated, the text typed before the script becomes tags.
 *
 * A refused tag (`validate`, `max`, a duplicate) stays in the field, and its
 * message goes to `onError`, for a `FieldError` to show.
 */

import {
	component,
	each,
	effect,
	html,
	inject,
	memo,
	onMount,
	onUnmount,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import { fieldValue } from "../lib/events.js";
import { uid } from "../lib/id.js";
import { accessor, type Reactive, read, readOr } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import { isRightToLeft } from "../primitives/direction.js";
import { platform } from "../primitives/platform.js";
import {
	Combobox,
	ComboboxChip,
	ComboboxChips,
	ComboboxChipsInput,
	ComboboxContent,
	ComboboxContext,
	ComboboxEmpty,
	ComboboxItems,
	ComboboxList,
} from "./Combobox.js";

/** The texts a TagsInput says. `{tag}` and `{max}` are filled in. */
export interface TagsInputLabels {
	/** A chip's remove button. */
	remove: string;
	/** Announced when a tag is added. */
	added: string;
	/** Announced when a tag is removed. */
	removed: string;
	/** A tag already in the list, without `allowDuplicates`. */
	duplicate: string;
	/** A tag past `max`. */
	max: string;
	/** A tag `validate` refused without a message of its own. */
	invalid: string;
	/** The suggestion list when nothing matches. */
	empty: string;
	/** The suggestion list while `loadSuggestions` runs. */
	loading: string;
}

const DEFAULT_LABELS: TagsInputLabels = {
	remove: "Remove {tag}",
	added: "{tag} added.",
	removed: "{tag} removed.",
	duplicate: "{tag} is already in the list.",
	max: "No more than {max} tags.",
	invalid: "{tag} is not valid.",
	empty: "No suggestions.",
	loading: "Loading…",
};

export interface TagsInputProps {
	/** The tags, when the caller owns them. */
	value?: Reactive<readonly string[] | undefined>;
	defaultValue?: readonly string[];
	onValueChange?: (tags: readonly string[]) => void;
	/** Posts each tag with the form, through a hidden input of its own. */
	name?: string;
	/** The field's id; a unique one is minted when left out. */
	id?: string;
	/** Accessible name (`aria-label`) of the field, when no label names it. */
	label?: Reactive<string | undefined>;
	/** Id(s) of the element(s) that name the field (`aria-labelledby`). */
	labelledBy?: Reactive<string | undefined>;
	describedBy?: Reactive<string | undefined>;
	placeholder?: Reactive<string | undefined>;
	disabled?: Reactive<boolean>;
	/** Sets `aria-invalid` on the field; a refused tag sets it too. */
	invalid?: Reactive<boolean>;
	/** The most tags the list holds. */
	max?: Reactive<number | undefined>;
	/** Accept a tag already in the list. Default `false`. */
	allowDuplicates?: boolean;
	/**
	 * Checks a tag before it is added, given the tags already there. `false`
	 * refuses it with `labels.invalid`; a string refuses it with that message;
	 * `true` or `undefined` accepts it.
	 */
	validate?: (
		tag: string,
		tags: readonly string[],
	) => boolean | string | undefined;
	/**
	 * The message of the last refused tag, and `undefined` once a tag is
	 * accepted or the field is typed into again: what a `FieldError` shows.
	 */
	onError?: (message: string | undefined) => void;
	/** What ends a tag as it is typed, besides Enter. Default `[","]`. */
	delimiters?: readonly string[];
	/** Tags offered as the field is typed into, with Combobox's keys. */
	suggestions?: Reactive<readonly string[]>;
	/**
	 * Loads the suggestions for what is typed, from the first focus on. A
	 * slower answer for an older query is dropped.
	 */
	loadSuggestions?: (query: string) => Promise<readonly string[]>;
	/** Turn the text left in the field into tags when focus leaves. Default `true`. */
	addOnBlur?: boolean;
	/** Focus left the field and its chips. */
	onBlur?: (event: FocusEvent) => void;
	labels?: Partial<TagsInputLabels>;
	/** The box's classes. */
	class?: Reactive<string>;
}

/** One tag, with the key the combobox and the chips know it by. */
interface Entry {
	readonly key: string;
	readonly text: string;
}

const NONE: readonly string[] = [];

function fill(
	template: string,
	values: Readonly<Record<string, string>>,
): string {
	return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
		Object.hasOwn(values, name) ? (values[name] ?? whole) : whole,
	);
}

/** The text of a field, read without naming a DOM class the server lacks. */
function textOf(element: Element | null): string {
	if (element === null || element.tagName !== "INPUT") return "";
	const value: unknown = Reflect.get(element, "value");
	return typeof value === "string" ? value : "";
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const fieldClasses =
	"min-w-16 flex-1 bg-transparent outline-none placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50";

const chipFocusClasses =
	"outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

const useCombobox = () => inject(ComboboxContext);

/** Hands the combobox around it to what is outside. */
const reach = component<{
	to: (combobox: ReturnType<typeof useCombobox>) => void;
}>((props) => {
	props.to(useCombobox());
	return html``;
});

export const TagsInput = component<TagsInputProps>((props) => {
	const inputId = props.id ?? uid("tags-input");
	const labels: TagsInputLabels = { ...DEFAULT_LABELS, ...props.labels };
	const delimiters =
		props.delimiters !== undefined && props.delimiters.length > 0
			? props.delimiters
			: [","];
	const hasSuggestions =
		props.suggestions !== undefined || props.loadSuggestions !== undefined;
	const disabled = (): boolean => readOr(props.disabled, false);
	/** There is no DOM: the field's text is `query`, and the events tell it. */
	const drawn = platform().layers !== null;
	let combobox: ReturnType<typeof useCombobox> | undefined;

	// What was typed before the script, read before hydration writes the
	// combobox field's value over it.
	const typedBefore =
		typeof document === "undefined"
			? ""
			: textOf(document.getElementById(inputId));

	const tags = controllable<readonly string[]>({
		value: props.value,
		initial: props.defaultValue ?? NONE,
		onChange: (next) => props.onValueChange?.(next),
	});

	// Keys are counted here, not minted with `uid`: a tag added later must not
	// shift the ids of what renders after it.
	let counter = 0;
	let previous: readonly Entry[] = [];
	const entries = memo((): readonly Entry[] => {
		const pool = new Map<string, string[]>();
		for (const entry of previous) {
			const keys = pool.get(entry.text);
			if (keys === undefined) pool.set(entry.text, [entry.key]);
			else keys.push(entry.key);
		}
		const next = tags.current().map((text): Entry => {
			const key = pool.get(text)?.shift();
			if (key !== undefined) return { key, text };
			counter += 1;
			return { key: `${inputId}-tag-${counter}`, text };
		});
		previous = next;
		return next;
	});
	const keys = memo(() => entries().map((entry) => entry.key));

	const mounted = signal(false);
	const announcement = signal("");
	const error = signal<string | undefined>(undefined);
	const query = signal("");
	const wanted = signal(false);
	const loaded = signal<readonly string[]>(NONE);
	const loading = signal(false);

	const isInvalid = (): boolean =>
		read(props.invalid) === true || error() !== undefined;

	const available = memo((): readonly string[] => {
		const pool =
			props.loadSuggestions === undefined
				? readOr(props.suggestions, NONE)
				: loaded();
		const taken =
			props.allowDuplicates === true ? null : new Set(tags.current());
		const seen = new Set<string>();
		return pool.filter((suggestion) => {
			if (seen.has(suggestion) || taken?.has(suggestion) === true) return false;
			seen.add(suggestion);
			return true;
		});
	});

	function setError(message: string | undefined): void {
		if (untrack(() => error()) === message) return;
		error(message);
		props.onError?.(message);
	}

	function announce(messages: readonly string[]): void {
		if (messages.length === 0) return;
		announcement(messages.join(" "));
	}

	/** Adds what can be added, in order; returns the tags refused. */
	function add(candidates: readonly string[]): string[] {
		const list = [...untrack(() => tags.current())];
		const added: string[] = [];
		const refused: string[] = [];
		let message: string | undefined;
		const max = untrack(() => read(props.max));
		for (const candidate of candidates) {
			const tag = candidate.trim();
			if (tag === "") continue;
			let refusal: string | undefined;
			if (max !== undefined && list.length >= max) {
				refusal = fill(labels.max, { max: String(max) });
			} else if (props.allowDuplicates !== true && list.includes(tag)) {
				refusal = fill(labels.duplicate, { tag });
			} else {
				const verdict = props.validate?.(tag, list);
				if (verdict === false) refusal = fill(labels.invalid, { tag });
				else if (typeof verdict === "string") refusal = verdict;
			}
			if (refusal === undefined) {
				list.push(tag);
				added.push(tag);
			} else {
				refused.push(tag);
				message = refusal;
			}
		}
		if (added.length > 0) tags.set(list);
		if (added.length > 0 || message !== undefined) setError(message);
		const spoken = added.map((tag) => fill(labels.added, { tag }));
		// With `onError`, a FieldError (an alert) says the refusal already.
		if (message !== undefined && props.onError === undefined) {
			spoken.push(message);
		}
		announce(spoken);
		return refused;
	}

	/** What the combobox reports: a chip removed, or a suggestion picked. */
	function onComboboxChange(next: readonly string[]): void {
		const current = untrack(() => entries());
		const kept = new Set(next);
		const known = new Set(current.map((entry) => entry.key));
		const removed = current.filter((entry) => !kept.has(entry.key));
		if (removed.length > 0) {
			tags.set(
				current
					.filter((entry) => kept.has(entry.key))
					.map((entry) => entry.text),
			);
			setError(undefined);
			announce(
				removed.map((entry) => fill(labels.removed, { tag: entry.text })),
			);
		}
		const picked = next.filter((value) => !known.has(value));
		if (picked.length === 0) return;
		add(picked);
		if (drawn) query("");
	}

	function field(): HTMLInputElement | null {
		const found = document.getElementById(inputId);
		return found instanceof HTMLInputElement ? found : null;
	}

	/** Write the field's text, without a DOM. */
	function writeText(text: string): void {
		query(text);
		if (hasSuggestions) combobox?.setText(text);
	}

	/** Set while the field's text is written here, so it is not read as typing. */
	let syncing = false;

	const into =
		(input: HTMLInputElement) =>
		(text: string): void =>
			writeField(input, text);

	function writeField(input: HTMLInputElement, text: string): void {
		query(text);
		if (input.value === text) return;
		syncing = true;
		try {
			input.value = text;
			// The combobox keeps its own copy of the query: let it read this one.
			if (hasSuggestions) {
				input.dispatchEvent(new Event("input", { bubbles: true }));
			}
		} finally {
			syncing = false;
		}
	}

	function split(text: string, lines: boolean): string[] {
		const separators = delimiters.map(escapeRegExp);
		if (lines) separators.push("\\r?\\n", "\\t");
		return text.split(new RegExp(separators.join("|")));
	}

	/**
	 * Turns the text into tags. Unless `final`, the last part is still being
	 * typed and stays in the field; refused tags stay there too.
	 */
	function absorb(
		write: (text: string) => void,
		text: string,
		final: boolean,
	): void {
		const parts = split(text, final);
		const rest = final ? "" : (parts.pop() ?? "");
		const refused = add(parts);
		const left = [...refused, ...(rest.trim() === "" ? [] : [rest])];
		const separator = delimiters[0] ?? ",";
		write(left.length > 0 ? left.join(`${separator} `) : rest);
	}

	function separated(text: string): boolean {
		return /[\r\n\t]/.test(text) || delimiters.some((d) => text.includes(d));
	}

	function lastChip(input: HTMLElement): HTMLElement | null {
		const box = input.closest("[data-slot=combobox-chips]");
		const chips = box?.querySelectorAll<HTMLElement>(
			"[data-slot=combobox-chip]",
		);
		return chips === undefined || chips.length === 0
			? null
			: (chips[chips.length - 1] ?? null);
	}

	/** `onFieldKeyDown` without a DOM. */
	function onDrawnKeyDown(event: KeyboardEvent): void {
		if (disabled() || event.ctrlKey || event.altKey || event.metaKey) return;
		const text = fieldValue(event);
		if (event.key === "Enter") {
			if (combobox?.open() && combobox.active() !== undefined) return;
			if (text.trim() === "") return;
			event.preventDefault();
			absorb(writeText, text, true);
			return;
		}
		// With suggestions, the combobox's own field takes these two.
		if (
			!hasSuggestions &&
			text === "" &&
			(event.key === "Backspace" || event.key === "ArrowLeft")
		) {
			const last = untrack(() => keys()).at(-1);
			if (last === undefined || combobox === undefined) return;
			event.preventDefault();
			platform().focus(combobox.chipId(last));
			return;
		}
		if (event.key === "Escape" && text !== "" && !combobox?.open()) {
			event.preventDefault();
			event.stopPropagation();
			writeText("");
		}
	}

	/** `onInput` without a DOM. */
	function onDrawnInput(event: Event): void {
		if (disabled()) return;
		const text = fieldValue(event);
		wanted(true);
		query(text);
		setError(undefined);
		if (separated(text)) absorb(writeText, text, /[\r\n\t]/.test(text));
	}

	/** From the field to a chip or a suggestion, the focus stays inside. */
	let leaving: ReturnType<typeof setTimeout> | undefined;
	function onDrawnFocusOut(event: FocusEvent): void {
		clearTimeout(leaving);
		leaving = setTimeout(() => {
			if (combobox?.open()) return;
			const text = untrack(() => query());
			if (props.addOnBlur !== false && text.trim() !== "" && !disabled())
				absorb(writeText, text, true);
			props.onBlur?.(event);
		});
	}

	function onFieldKeyDown(event: KeyboardEvent): void {
		if (drawn) {
			onDrawnKeyDown(event);
			return;
		}
		const input = event.currentTarget;
		if (!(input instanceof HTMLInputElement) || disabled()) return;
		if (event.ctrlKey || event.altKey || event.metaKey) return;
		if (event.isComposing || event.keyCode === 229) return;
		const expanded = input.getAttribute("aria-expanded") === "true";

		if (event.key === "Enter") {
			// A highlighted suggestion is the combobox's to pick; an empty
			// field lets the form submit.
			if (input.hasAttribute("aria-activedescendant")) return;
			if (input.value.trim() === "") return;
			event.preventDefault();
			absorb(into(input), input.value, true);
			return;
		}
		if (event.key === "Backspace" && input.value === "") {
			// The first Backspace selects the last chip; the chip's own
			// Backspace removes it.
			const chip = lastChip(input);
			if (chip === null) return;
			event.preventDefault();
			chip.focus();
			return;
		}
		const previousKey = isRightToLeft(input) ? "ArrowRight" : "ArrowLeft";
		if (
			event.key === previousKey &&
			(input.selectionStart ?? 0) === 0 &&
			(input.selectionEnd ?? 0) === 0
		) {
			const chip = lastChip(input);
			if (chip === null) return;
			event.preventDefault();
			chip.focus();
			return;
		}
		if (event.key === "Escape" && !expanded) {
			// Closed, the combobox's Escape clears every value: here it only
			// clears the text.
			event.preventDefault();
			if (input.value !== "") {
				event.stopPropagation();
				writeField(input, "");
			}
		}
	}

	function ownField(target: EventTarget | null): HTMLInputElement | null {
		return target instanceof HTMLInputElement && target.id === inputId
			? target
			: null;
	}

	function onInput(event: Event): void {
		if (syncing) return;
		const input = ownField(event.target);
		if (input === null || disabled()) return;
		wanted(true);
		query(input.value);
		setError(undefined);
		if (delimiters.some((d) => input.value.includes(d))) {
			absorb(into(input), input.value, false);
		}
	}

	function onPaste(event: ClipboardEvent): void {
		const input = ownField(event.target);
		if (input === null || disabled()) return;
		const pasted = event.clipboardData?.getData("text/plain") ?? "";
		if (!separated(pasted)) return;
		event.preventDefault();
		const start = input.selectionStart ?? input.value.length;
		const end = input.selectionEnd ?? start;
		const text = input.value.slice(0, start) + pasted + input.value.slice(end);
		absorb(into(input), text, true);
	}

	function onFocusIn(event: FocusEvent): void {
		if (ownField(event.target) !== null) wanted(true);
	}

	function onFocusOut(event: FocusEvent): void {
		const wrapper = event.currentTarget;
		const next = event.relatedTarget;
		if (
			wrapper instanceof Element &&
			next instanceof Node &&
			wrapper.contains(next)
		) {
			return;
		}
		const input = ownField(event.target) ?? field();
		if (
			props.addOnBlur !== false &&
			input !== null &&
			input.value.trim() !== "" &&
			!disabled()
		) {
			absorb(into(input), input.value, true);
		}
		props.onBlur?.(event);
	}

	onMount(() => {
		mounted(true);
		const input = drawn ? null : field();
		if (input !== null && typedBefore.trim() !== "") {
			absorb(into(input), typedBefore, true);
		}
		const load = props.loadSuggestions;
		if (load === undefined) return;
		let sequence = 0;
		const stop = effect(() => {
			if (!wanted()) return;
			const text = query();
			sequence += 1;
			const mine = sequence;
			loading(true);
			load(text).then(
				(list) => {
					if (mine !== sequence) return;
					loaded(list);
					loading(false);
				},
				() => {
					if (mine !== sequence) return;
					loaded(NONE);
					loading(false);
				},
			);
		});
		return () => {
			sequence += 1;
			stop();
		};
	});
	onUnmount(() => clearTimeout(leaving));

	// Before the script, the field posts its own text; after, the tags do.
	const fieldName = (): string | undefined =>
		mounted() ? undefined : props.name;

	function plainField(): TemplateResult {
		return html`<input
			type="text"
			data-slot="tags-input-field"
			id="${inputId}"
			name="${fieldName}"
			autocomplete="off"
			placeholder="${accessor(props.placeholder, undefined)}"
			aria-label="${accessor(props.label, undefined)}"
			aria-labelledby="${accessor(props.labelledBy, undefined)}"
			aria-describedby="${accessor(props.describedBy, undefined)}"
			aria-invalid="${() => (isInvalid() ? "true" : undefined)}"
			?disabled="${disabled}"
			value="${drawn ? query : undefined}"
			class="${fieldClasses}"
			@input="${drawn ? onDrawnInput : undefined}"
			@keydown="${onFieldKeyDown}"
		/>`;
	}

	function suggestionField(): TemplateResult {
		return html`${ComboboxChipsInput({
			placeholder: props.placeholder,
			name: fieldName,
			invalid: isInvalid,
			onKeyDown: onFieldKeyDown,
			onInput: drawn ? onDrawnInput : undefined,
			class: "bg-transparent placeholder:text-muted-foreground",
		})}${ComboboxContent({
			children: () =>
				html`${ComboboxEmpty({
					children: () => (loading() ? labels.loading : labels.empty),
				})}${ComboboxList({
					children: () =>
						ComboboxItems<string>({
							items: available,
							value: (suggestion) => suggestion,
						}),
				})}`,
		})}`;
	}

	const chip = (entry: () => Entry): TemplateResult => {
		const { key, text } = untrack(entry);
		return html`${ComboboxChip({
			value: key,
			children: text,
			removeLabel: fill(labels.remove, { tag: text }),
			class: chipFocusClasses,
		})} `;
	};

	return html`<div
		data-slot="tags-input"
		class="${drawn ? "w-full" : "contents"}"
		@input="${drawn ? undefined : onInput}"
		@paste="${drawn ? undefined : onPaste}"
		@focusin="${
			drawn
				? () => {
						clearTimeout(leaving);
						wanted(true);
					}
				: onFocusIn
		}"
		@focusout="${drawn ? onDrawnFocusOut : onFocusOut}"
	>${Combobox({
		multiple: true,
		id: inputId,
		value: keys,
		onValueChange: onComboboxChange,
		label: props.label,
		labelledBy: props.labelledBy,
		describedBy: props.describedBy,
		disabled: props.disabled,
		invalid: isInvalid,
		children: () =>
			html`${drawn ? reach({ to: (api) => (combobox = api) }) : null}${ComboboxChips(
				{
					class: props.class,
					children: html`${each(
						entries,
						(entry) => entry.key,
						(entry) => chip(entry),
					)}${hasSuggestions ? suggestionField() : plainField()}`,
				},
			)}`,
	})}${
		props.name === undefined
			? null
			: each(
					entries,
					(entry) => entry.key,
					(entry) =>
						html`<input
							type="hidden"
							name="${props.name}"
							value="${() => entry().text}"
						/>`,
				)
	}<div data-slot="tags-input-status" role="status" aria-live="polite" class="sr-only">${() => announcement()}</div></div>`;
});

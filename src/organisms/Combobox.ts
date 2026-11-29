/**
 * Combobox — a select you can type into.
 *
 * Structurally a Select whose panel holds a search field, which is exactly how
 * shadcn builds it (a Popover wrapping a Command). nebula does the same, so
 * the filtering, the highlight and the keyboard model are `Command`'s and are
 * not written twice.
 *
 * The one addition over Command is selection: a combobox remembers what was
 * picked, shows it on the trigger, and posts it with the form. Command runs an
 * action and forgets.
 *
 * Focus moves into the panel's search field on open — that is the point of the
 * control — and returns to the trigger on close, so the tab order does not
 * jump to the top of the page after choosing.
 */

import { component, html, signal, type TemplateResult } from "@c9up/aurora";
import { cn } from "../lib/cn.js";
import { ChevronDownIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { slideInFromSide, zoomInOut } from "../lib/motion.js";
import { accessor, type Reactive, read, readOr } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import { floatingSurface } from "../primitives/floatingSurface.js";
import { focusSilently } from "../primitives/focusable.js";
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "./Command.js";
import { selectTriggerClasses } from "./Select.js";

export interface ComboboxOption {
	value: string;
	label: string;
	keywords?: readonly string[];
	disabled?: boolean;
	group?: string;
}

/**
 * `id`, `label`, `labelledBy` and `describedBy` name the trigger. Upstream's
 * trigger is a Button that takes every button prop; these are the ones that
 * name it — a `<Label for>` or a `FieldLabel` points at the `id`. Without them
 * the combobox's only name was the value it showed.
 */
export interface ComboboxProps {
	options: readonly ComboboxOption[];
	/** The trigger's id; a unique one is minted when left out. */
	id?: string;
	/** Accessible name (`aria-label`), for a combobox no `<label>` names. */
	label?: Reactive<string | undefined>;
	/** Id(s) of the element(s) that name it (`aria-labelledby`). */
	labelledBy?: Reactive<string | undefined>;
	describedBy?: Reactive<string | undefined>;
	name?: string;
	value?: Reactive<string | undefined>;
	defaultValue?: string;
	/** Trigger text when nothing is chosen. */
	placeholder?: string;
	/** Placeholder inside the search field. */
	searchPlaceholder?: string;
	emptyMessage?: string;
	disabled?: Reactive<boolean>;
	invalid?: Reactive<boolean>;
	class?: Reactive<string>;
	contentClass?: Reactive<string>;
	onValueChange?: (value: string) => void;
}

export const Combobox = component<ComboboxProps>((props) => {
	const triggerId = props.id ?? uid("combobox-trigger");
	const contentId = uid("combobox-content");
	const open = signal(false);

	const selection = controllable<string | undefined>({
		value: props.value,
		initial: props.defaultValue,
		onChange: (next) => {
			if (next !== undefined) props.onValueChange?.(next);
		},
	});

	function labelFor(value: string | undefined): string | undefined {
		return props.options.find((option) => option.value === value)?.label;
	}

	function choose(value: string): void {
		selection.set(value);
		open(false);
		focusSilently(document.getElementById(triggerId));
	}

	/**
	 * The palette inside the popover.
	 *
	 * Built fresh on each open, so the options prop is read at the moment the
	 * surface appears rather than captured once — a combobox whose options load
	 * asynchronously is the common case.
	 *
	 * Consecutive options sharing a `group` are gathered under one heading, in
	 * the order they were given. A group that repeats after an interruption
	 * gets a second heading, because reordering the caller's list to merge them
	 * would change which option the arrows reach next.
	 */
	function renderPalette(): TemplateResult {
		const groups: Array<{
			heading: string | undefined;
			options: ComboboxOption[];
		}> = [];
		for (const option of props.options) {
			const last = groups[groups.length - 1];
			if (last !== undefined && last.heading === option.group) {
				last.options.push(option);
			} else {
				groups.push({ heading: option.group, options: [option] });
			}
		}
		return Command({
			onSelect: choose,
			children: () =>
				html`${CommandInput({
					placeholder: props.searchPlaceholder ?? "Search…",
				})}${CommandList({
					children: () =>
						html`${CommandEmpty({
							children: props.emptyMessage ?? "No results found.",
						})}${groups.map((group) =>
							CommandGroup({
								heading: group.heading,
								children: () =>
									group.options.map((option) =>
										CommandItem({
											value: option.value,
											children: option.label,
											keywords: option.keywords,
											disabled: option.disabled,
											checked: () => selection.current() === option.value,
										}),
									),
							}),
						)}`,
				})}`,
		});
	}

	floatingSurface({
		anchor: () => document.getElementById(triggerId),
		open: () => open(),
		onClose: () => open(false),
		placement: "bottom-start",
		offset: 4,
		matchWidth: true,
		trapFocus: true,
		// Focus the search field, not the first result — the user opened this to
		// type. `firstFocusable` would land on whichever element comes first in
		// the DOM, which is only the input by accident.
		initialFocus: (content) => content.querySelector("input"),
		content: () =>
			html`<div
				data-slot="combobox-content"
				id="${contentId}"
				class="${cn(
					"group/combobox-content relative z-50 min-w-(--nebula-anchor-width) origin-(--nebula-transform-origin) overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100",
					slideInFromSide,
					zoomInOut,
					read(props.contentClass),
				)}"
			>
				${renderPalette()}
			</div>`,
	});

	return html`<div data-slot="combobox" class="${() => cn("inline-flex", read(props.class))}">
		<button
			type="button"
			data-slot="combobox-trigger"
			id="${triggerId}"
			aria-label="${accessor(props.label, undefined)}"
			aria-labelledby="${accessor(props.labelledBy, undefined)}"
			aria-describedby="${accessor(props.describedBy, undefined)}"
			role="combobox"
			aria-haspopup="listbox"
			aria-expanded="${() => (open() ? "true" : "false")}"
			aria-controls="${() => (open() ? contentId : undefined)}"
			aria-invalid="${() => (read(props.invalid) === true ? "true" : undefined)}"
			data-size="default"
			data-placeholder="${() => (selection.current() === undefined ? "" : undefined)}"
			?disabled="${() => readOr(props.disabled, false)}"
			class="${() => cn(selectTriggerClasses, "justify-between")}"
			@click="${() => open(!open())}"
		>
			<span class="truncate"
				>${() => labelFor(selection.current()) ?? props.placeholder ?? "Select…"}</span
			>
			${ChevronDownIcon({ class: "pointer-events-none size-4 text-muted-foreground" })}
		</button>
		<input type="hidden" name="${props.name}" .value="${() => selection.current() ?? ""}" />
	</div>`;
});

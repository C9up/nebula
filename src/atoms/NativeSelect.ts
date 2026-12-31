/**
 * NativeSelect — a real `<select>`, styled.
 *
 * The counterpart to `Select`, and the one to reach for first. `Select` builds
 * a listbox out of divs because the operating system draws a native popup that
 * cannot be styled at all — options take no markup, no colours, no checkmarks.
 * That freedom costs everything the native control does for free, and `Select`
 * has to put it all back by hand: roles, `aria-activedescendant`, type-ahead,
 * arrows, a hidden input.
 *
 * When the options are plain text, none of that is worth paying for. A native
 * select gives you the platform's own picker — the wheel on iOS, the
 * search-as-you-type list on desktop — form participation, and zero JavaScript.
 * `appearance-none` plus a background chevron gets it to match the design
 * system everywhere except the open popup itself.
 *
 * Use `Select` when an option needs an icon, a description, or a swatch. Use
 * this one otherwise.
 */

import {
	component,
	createContext,
	html,
	inject,
	isEach,
	isSignal,
	isTemplateResult,
	onMount,
	provide,
	ref,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import { type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { accessor, type Reactive, read } from "../lib/props.js";

/**
 * One entry of the `options` list. It shares its name with the
 * `NativeSelectOption` part below: a type and a component, as shadcn's names
 * them both.
 */
export interface NativeSelectOption {
	value: string;
	label: string;
	disabled?: boolean;
	/** Groups consecutive options under an `<optgroup>`. */
	group?: string;
}

export const nativeSelectClasses =
	"h-8 w-full min-w-0 appearance-none rounded-lg border border-input bg-transparent py-1 pe-8 ps-2.5 text-sm transition-colors outline-none select-none selection:bg-primary selection:text-primary-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-[size=sm]:h-7 data-[size=sm]:rounded-[min(var(--radius-md),10px)] data-[size=sm]:py-0.5 dark:bg-input/30 dark:hover:bg-input/50 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40";

/** Options and groups take the system's own colours: the popup is drawn by the OS. */
const optionClasses = "bg-[Canvas] text-[CanvasText]";

export interface NativeSelectProps {
	/**
	 * The entries as data. Optional since the parts came: `options` and the
	 * `NativeSelectOption` / `NativeSelectOptGroup` children can be used
	 * together, the options first.
	 */
	options?: readonly NativeSelectOption[];
	/**
	 * shadcn's form: `NativeSelectOption` and `NativeSelectOptGroup` as
	 * children: a template, an array or an accessor. The parts follow the
	 * select's `value` in all three.
	 */
	children?: Slot;
	id?: string;
	name?: string;
	value?: Reactive<string | undefined>;
	/** Shown as a disabled first entry while nothing is chosen. */
	placeholder?: string;
	disabled?: Reactive<boolean>;
	required?: Reactive<boolean>;
	invalid?: Reactive<boolean>;
	describedBy?: Reactive<string | undefined>;
	/** shadcn's spelling of `invalid`, on the `<select>`. */
	"aria-invalid"?: Reactive<boolean | "true" | "false" | undefined>;
	/** The writing direction of the control, its chevron included. */
	dir?: Reactive<"ltr" | "rtl" | "auto" | undefined>;
	/** `"sm"` is a shorter control, for toolbars and table filters. Default `"default"`. */
	size?: Reactive<"sm" | "default">;
	/** Styles the `<select>` itself. To change the control's width, use `wrapperClass`. */
	class?: Reactive<string>;
	/**
	 * Sizes the control: the wrapper the chevron is positioned against.
	 *
	 * A width through `class` narrows the `<select>` and leaves the chevron at
	 * the end of a full-width wrapper, with empty space between the control and
	 * its own indicator. Merged over the wrapper's `w-full`, so `w-40` here
	 * replaces it rather than competing with it.
	 *
	 * Named deviation from shadcn, whose wrapper is `w-fit` and takes the
	 * caller's class: there `className` sizes the control, but the control can never
	 * fill a form row, since a `w-full` select inside a `w-fit` box is only as
	 * wide as its longest option. nebula keeps the full-width default forms
	 * need and gives the width its own prop.
	 */
	wrapperClass?: Reactive<string>;
	onValueChange?: (value: string, event: Event) => void;
}

/** The select's current value, for the parts written as its children. */
const NativeSelectValue = createContext<() => string | undefined>(
	"NativeSelect",
	() => undefined,
);

export interface NativeSelectOptionProps {
	value?: Reactive<string>;
	/** What the option shows when it differs from its text. */
	label?: Reactive<string | undefined>;
	disabled?: Reactive<boolean>;
	/** Marks the option chosen, when the select has no `value` of its own. */
	selected?: Reactive<boolean>;
	class?: Reactive<string>;
	children?: Slot;
}

export interface NativeSelectOptGroupProps {
	label?: Reactive<string | undefined>;
	disabled?: Reactive<boolean>;
	class?: Reactive<string>;
	children?: Slot;
}

/**
 * Each part built, with what builds it again for a given select. Parts passed
 * as a template or an array exist before their select does, so context cannot
 * reach them: the select builds its own copies from what it is handed.
 */
const parts = new WeakMap<
	TemplateResult,
	(chosen: () => string | undefined) => TemplateResult
>();

function part(
	build: (chosen: () => string | undefined) => TemplateResult,
): TemplateResult {
	// The select's value when the part is built inside it, as in `each`.
	const made = build(inject(NativeSelectValue));
	parts.set(made, build);
	return made;
}

/**
 * `content` with its parts tied to `chosen`, wherever they sit: in arrays, in
 * the slots of a template, behind an accessor. `content` is left as it was, so
 * the same children can serve two selects.
 */
function adopt(content: unknown, chosen: () => string | undefined): unknown {
	if (Array.isArray(content))
		return content.map((entry: unknown) => adopt(entry, chosen));
	if (isTemplateResult(content)) {
		const build = parts.get(content);
		if (build !== undefined) return build(chosen);
		return {
			...content,
			values: content.values.map((value) => adopt(value, chosen)),
		};
	}
	// A keyed list builds its rows inside the select: context reaches them.
	if (
		typeof content === "function" &&
		content.length === 0 &&
		!isSignal(content) &&
		!isEach(content)
	)
		return () => adopt(content(), chosen);
	return content;
}

/** An `<option>`, as shadcn's: `value`, `label`, `disabled`, `selected`. */
export const NativeSelectOption = component<NativeSelectOptionProps>((props) =>
	part((chosen) => {
		// The select's own value wins; `selected` is for a select that has none.
		const selected = (): boolean => {
			const current = chosen();
			const value = read(props.value);
			if (current !== undefined && value !== undefined)
				return current === value;
			return read(props.selected) === true;
		};
		return html`<option
			data-slot="native-select-option"
			class="${() => cn(optionClasses, read(props.class))}"
			value="${() => read(props.value)}"
			label="${() => read(props.label)}"
			?disabled="${() => read(props.disabled) === true}"
			?selected="${selected}"
		>${slot(props.children)}</option>`;
	}),
);

/** An `<optgroup>`, as shadcn's: `label`, `disabled`, and options inside. */
export const NativeSelectOptGroup = component<NativeSelectOptGroupProps>(
	(props) =>
		part(
			(chosen) =>
				html`<optgroup
					data-slot="native-select-optgroup"
					class="${() => cn(optionClasses, read(props.class))}"
					label="${() => read(props.label)}"
					?disabled="${() => read(props.disabled) === true}"
				>${adopt(slot(props.children), chosen)}</optgroup>`,
		),
);

function selectedValue(event: Event): string {
	const target = event.target;
	return target instanceof HTMLSelectElement ? target.value : "";
}

/** The option the markup picks on its own, before anyone chooses. */
function startingIndex(select: HTMLSelectElement): number {
	const options = Array.from(select.options);
	let marked = -1;
	for (const [index, option] of options.entries()) {
		if (option.defaultSelected) marked = index;
	}
	return marked !== -1 ? marked : options.findIndex((o) => !o.disabled);
}

export const NativeSelect = component<NativeSelectProps>((props) => {
	const size = (): "sm" | "default" => read(props.size) ?? "default";
	const chosen = () => read(props.value);
	provide(NativeSelectValue, chosen);
	const children = adopt(slot(props.children), chosen);

	/**
	 * Options grouped in source order.
	 *
	 * Consecutive entries sharing a `group` become one `<optgroup>`; a run that
	 * starts again later becomes a second one. Sorting by group instead would
	 * quietly reorder a list the caller arranged deliberately.
	 */
	function runs(): Array<{ group?: string; items: NativeSelectOption[] }> {
		const out: Array<{ group?: string; items: NativeSelectOption[] }> = [];
		for (const option of props.options ?? []) {
			const last = out[out.length - 1];
			if (last !== undefined && last.group === option.group)
				last.items.push(option);
			else out.push({ group: option.group, items: [option] });
		}
		return out;
	}

	/**
	 * `?selected` on each option, NOT `.value` on the select alone.
	 *
	 * A property binding sits on the opening tag, so it is assigned before the
	 * options exist. `select.value = 'x'` against a childless `<select>` is a
	 * no-op the DOM does not report, and nothing re-runs it afterwards: the
	 * control then shows its FIRST option while holding the value it was given.
	 * Nothing throws and nothing logs, so the value the user sees is not the
	 * value the form will submit — in a form that edits money or tax status
	 * that is a wrong record written on save.
	 *
	 * Marking the option is order-independent, and it is also what makes the
	 * choice correct in server-rendered HTML before any script runs.
	 */
	const renderOption = (option: NativeSelectOption) =>
		html`<option
			data-slot="native-select-option"
			class="${optionClasses}"
			value="${option.value}"
			?disabled="${option.disabled === true}"
			?selected="${() => read(props.value) === option.value}"
		>
			${option.label}
		</option>`;

	const placeholderOption =
		props.placeholder === undefined
			? null
			: html`<option
					data-slot="native-select-option"
					class="${optionClasses}"
					value=""
					disabled
					?selected="${() => {
						const current = read(props.value);
						return current === undefined || current === "";
					}}"
				>${props.placeholder}</option>`;
	const options = runs().map((run) =>
		run.group === undefined
			? run.items.map(renderOption)
			: html`<optgroup
					data-slot="native-select-optgroup"
					class="${optionClasses}"
					label="${run.group}"
				>${run.items.map(renderOption)}</optgroup>`,
	);
	const invalid = () => {
		const spelled = read(props["aria-invalid"]);
		return read(props.invalid) === true ||
			spelled === true ||
			spelled === "true"
			? "true"
			: undefined;
	};
	const dir = accessor(props.dir, undefined);
	const describedBy = accessor(props.describedBy, undefined);
	const disabled = accessor(props.disabled, false);
	const required = accessor(props.required, false);
	const classes = () => cn(nativeSelectClasses, read(props.class));
	const onChange = (event: Event) =>
		props.onValueChange?.(selectedValue(event), event);
	const field = ref<HTMLSelectElement>();
	// A choice made before the script ran is kept by hydration: `onValueChange`
	// is told of it here. A select made in the browser never differs.
	onMount(() => {
		const element = untrack(field);
		if (element === null || element.selectedIndex === -1) return;
		if (element.selectedIndex === startingIndex(element)) return;
		if (
			props.value !== undefined &&
			element.value === untrack(() => read(props.value))
		)
			return;
		element.dispatchEvent(new Event("change", { bubbles: true }));
	});

	// With no value the DOM owns the choice: no `.value` slot at all. One bound
	// to "" runs on hydration, when the options already exist, and resets what
	// the person chose before the script ran (to the placeholder, or to no
	// option at all).
	const select =
		props.value === undefined
			? html`<select
					ref=${field}
					data-size="${size}"
					id="${props.id}"
					name="${props.name}"
					dir="${dir}"
					aria-invalid="${invalid}"
					aria-describedby="${describedBy}"
					?disabled="${disabled}"
					?required="${required}"
					class="${classes}"
					@change="${onChange}"
				>${placeholderOption}${options}${children}</select>`
			: html`<select
					ref=${field}
					data-size="${size}"
					id="${props.id}"
					name="${props.name}"
					dir="${dir}"
					aria-invalid="${invalid}"
					aria-describedby="${describedBy}"
					?disabled="${disabled}"
					?required="${required}"
					.value="${accessor(props.value, "")}"
					class="${classes}"
					@change="${onChange}"
				>${placeholderOption}${options}${children}</select>`;

	return html`<div
		data-slot="native-select"
		data-size="${size}"
		dir="${dir}"
		class="${() =>
			cn(
				"group/native-select relative inline-flex w-full items-center has-[select:disabled]:opacity-50",
				read(props.wrapperClass),
			)}"
	>
		${select}
		<svg
			xmlns="http://www.w3.org/2000/svg"
			width="24"
			height="24"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
			data-slot="native-select-icon"
			class="pointer-events-none absolute top-1/2 end-2.5 size-4 -translate-y-1/2 text-muted-foreground select-none"
		><path d="m6 9 6 6 6-6" /></svg>
	</div>`;
});

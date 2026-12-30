/**
 * Input — a single-line text field.
 *
 * The value binding is the part that differs from React and is worth calling
 * out. `.value` is a *property* slot, not an attribute: setting the `value`
 * attribute only seeds the initial value, and after the user types once the
 * attribute and the property diverge. Binding the property is what keeps a
 * signal and the field in step in both directions.
 *
 * There is no controlled/uncontrolled split. Pass a signal and the field is
 * controlled; pass nothing and the DOM owns the value, which is the right
 * default for a form posted the classic way — the shape aurora apps use.
 *
 * "The DOM owns it" means no `.value` binding at all, not one bound to `""`:
 * hydration runs every binding once, and a `.value=""` would erase what the
 * person typed into the server-rendered field before the script arrived.
 */

import { component, html, onMount, ref, untrack } from "@c9up/aurora";
import { cn } from "../lib/cn.js";
import { accessor, type Reactive, read, readOr } from "../lib/props.js";

export const inputClasses =
	"h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40";

export interface InputProps {
	id?: string;
	name?: string;
	type?: Reactive<string>;
	value?: Reactive<string>;
	placeholder?: Reactive<string>;
	autocomplete?: string;
	/**
	 * `false` keeps the browser's spell checker off the field. Some send what is
	 * typed to a remote service: never what a password field should allow.
	 */
	spellcheck?: boolean;
	/** `off` keeps a phone keyboard from capitalising the first letter. */
	autocapitalize?: "off" | "none" | "on" | "sentences" | "words" | "characters";
	disabled?: Reactive<boolean>;
	readonly?: Reactive<boolean>;
	required?: Reactive<boolean>;
	/**
	 * The shortest and longest text accepted (`minlength`, `maxlength`). The
	 * browser checks them before a classic post, as it checks `required`.
	 */
	minlength?: Reactive<number | undefined>;
	maxlength?: Reactive<number | undefined>;
	/** Renders `aria-invalid`, which the focus ring and border both key off. */
	invalid?: Reactive<boolean>;
	/** Names the element describing the error, for screen readers. */
	describedBy?: Reactive<string | undefined>;
	/**
	 * The field's accessible name (`aria-label`), for a field no `<label>`
	 * names. A placeholder is not one: it disappears as soon as the user types.
	 */
	label?: Reactive<string | undefined>;
	class?: Reactive<string>;
	/**
	 * `data-slot`, `input` by default. A group that styles its control through
	 * the slot (InputGroup's `input-group-control`) renames it.
	 */
	dataSlot?: string;
	onInput?: (value: string, event: Event) => void;
	onChange?: (value: string, event: Event) => void;
	onBlur?: (event: FocusEvent) => void;
	onKeyDown?: (event: KeyboardEvent) => void;
}

/**
 * Pull the current text out of an input event.
 *
 * Reads the target rather than trusting the caller to, so a handler receives a
 * plain string. The guard is not defensive padding: `event.target` is typed as
 * the general `EventTarget`, and narrowing it here is what keeps the callback
 * signature honest without a cast at every call site.
 */
function inputValue(event: Event): string {
	const target = event.target;
	return target instanceof HTMLInputElement ? target.value : "";
}

/** Inputs whose `value` is not text a person enters before the script runs. */
const UNTYPED = new Set([
	"range",
	"color",
	"checkbox",
	"radio",
	"button",
	"submit",
	"reset",
	"image",
	"hidden",
]);

export const Input = component<InputProps>((props) => {
	const field = ref<HTMLInputElement>();
	// Hydration keeps what the person typed before the script ran; `onInput` and
	// `onChange` are told of it here. A field made in the browser never differs.
	onMount(() => {
		const input = untrack(field);
		if (input === null || UNTYPED.has(input.type)) return;
		if (input.value === input.defaultValue) return;
		if (props.value !== undefined) {
			// The server writes a controlled value as the attribute.
			const value = untrack(() => readOr(props.value, ""));
			if (!input.hasAttribute("value") || input.value === value) return;
		}
		input.dispatchEvent(new Event("input", { bubbles: true }));
		input.dispatchEvent(new Event("change", { bubbles: true }));
	});

	const slot = props.dataSlot ?? "input";
	const type = accessor(props.type, "text");
	const placeholder = accessor(props.placeholder, undefined);
	const spellcheck =
		props.spellcheck === undefined ? undefined : String(props.spellcheck);
	const invalid = () => (read(props.invalid) === true ? "true" : undefined);
	const describedBy = accessor(props.describedBy, undefined);
	const label = accessor(props.label, undefined);
	const disabled = accessor(props.disabled, false);
	const readonly = accessor(props.readonly, false);
	const required = accessor(props.required, false);
	const minlength = accessor(props.minlength, undefined);
	const maxlength = accessor(props.maxlength, undefined);
	const classes = () => cn(inputClasses, read(props.class));
	const onInput = (event: Event) => props.onInput?.(inputValue(event), event);
	const onChange = (event: Event) => props.onChange?.(inputValue(event), event);

	// Two templates because a binding cannot be left out of one: with no
	// value, the field must carry no `.value` slot at all (see the header).
	if (props.value === undefined)
		return html`<input
			ref=${field}
			data-slot="${slot}"
			id="${props.id}"
			name="${props.name}"
			type="${type}"
			placeholder="${placeholder}"
			autocomplete="${props.autocomplete}"
			spellcheck="${spellcheck}"
			autocapitalize="${props.autocapitalize}"
			aria-invalid="${invalid}"
			aria-describedby="${describedBy}"
			aria-label="${label}"
			?disabled="${disabled}"
			?readonly="${readonly}"
			?required="${required}"
			minlength="${minlength}"
			maxlength="${maxlength}"
			class="${classes}"
			@input="${onInput}"
			@change="${onChange}"
			@blur="${props.onBlur}"
			@keydown="${props.onKeyDown}"
		/>`;

	return html`<input
		ref=${field}
		data-slot="${slot}"
		id="${props.id}"
		name="${props.name}"
		type="${type}"
		placeholder="${placeholder}"
		autocomplete="${props.autocomplete}"
		spellcheck="${spellcheck}"
		autocapitalize="${props.autocapitalize}"
		aria-invalid="${invalid}"
		aria-describedby="${describedBy}"
		aria-label="${label}"
		?disabled="${disabled}"
		?readonly="${readonly}"
		?required="${required}"
		minlength="${minlength}"
		maxlength="${maxlength}"
		.value="${accessor(props.value, "")}"
		class="${classes}"
		@input="${onInput}"
		@change="${onChange}"
		@blur="${props.onBlur}"
		@keydown="${props.onKeyDown}"
	/>`;
});

/**
 * Textarea — a multi-line text field.
 *
 * Mirrors `Input` deliberately, down to the prop names: a form field should
 * not need a different shape because it grew a second line. The `field-sizing-
 * content` utility is the one addition — it lets the browser grow the box with
 * its content, which used to require a resize observer and a scroll-height
 * measurement on every keystroke.
 */

import { component, html, onMount, ref, untrack } from "@c9up/aurora";
import { cn } from "../lib/cn.js";
import { accessor, type Reactive, read, readOr } from "../lib/props.js";

export const textareaClasses =
	"flex field-sizing-content min-h-16 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40";

export interface TextareaProps {
	id?: string;
	name?: string;
	value?: Reactive<string>;
	placeholder?: Reactive<string>;
	rows?: Reactive<number>;
	disabled?: Reactive<boolean>;
	readonly?: Reactive<boolean>;
	required?: Reactive<boolean>;
	invalid?: Reactive<boolean>;
	describedBy?: Reactive<string | undefined>;
	/** `aria-autocomplete`, for a field that opens a list of completions. */
	ariaAutocomplete?: Reactive<"list" | undefined>;
	/** `aria-controls`: the id of that list. */
	controls?: Reactive<string | undefined>;
	/** `aria-activedescendant`: the id of the list's active option. */
	activeDescendant?: Reactive<string | undefined>;
	/**
	 * The field's accessible name (`aria-label`), for a field no `<label>`
	 * names. A placeholder is not one: it disappears as soon as the user types.
	 */
	label?: Reactive<string | undefined>;
	class?: Reactive<string>;
	/** `data-slot`, `textarea` by default; see Input's. */
	dataSlot?: string;
	onInput?: (value: string, event: Event) => void;
	onChange?: (value: string, event: Event) => void;
	onBlur?: (event: FocusEvent) => void;
	onKeyDown?: (event: KeyboardEvent) => void;
	onPaste?: (event: ClipboardEvent) => void;
	/** An input method (Japanese, Chinese…) started composing. */
	onCompositionStart?: (event: CompositionEvent) => void;
	/** The composition ended: the text is committed. */
	onCompositionEnd?: (event: CompositionEvent) => void;
}

function inputValue(event: Event): string {
	const target = event.target;
	return target instanceof HTMLTextAreaElement ? target.value : "";
}

export const Textarea = component<TextareaProps>((props) => {
	const slot = props.dataSlot ?? "textarea";
	const placeholder = accessor(props.placeholder, undefined);
	const rows = accessor(props.rows, undefined);
	const invalid = () => (read(props.invalid) === true ? "true" : undefined);
	const describedBy = accessor(props.describedBy, undefined);
	const label = accessor(props.label, undefined);
	const autocomplete = accessor(props.ariaAutocomplete, undefined);
	const controls = accessor(props.controls, undefined);
	const activeDescendant = accessor(props.activeDescendant, undefined);
	const disabled = accessor(props.disabled, false);
	const readonly = accessor(props.readonly, false);
	const required = accessor(props.required, false);
	const classes = () => cn(textareaClasses, read(props.class));
	const onInput = (event: Event) => props.onInput?.(inputValue(event), event);
	const onChange = (event: Event) => props.onChange?.(inputValue(event), event);

	const field = ref<HTMLTextAreaElement>();
	// Hydration keeps what the person typed before the script ran; `onInput` and
	// `onChange` are told of it here. A field made in the browser never differs.
	onMount(() => {
		const textarea = untrack(field);
		if (textarea === null || textarea.value === textarea.defaultValue) return;
		if (props.value !== undefined) {
			// The browser keeps one kind of line break.
			const value = untrack(() => readOr(props.value, ""));
			if (textarea.value === value.replace(/\r\n?/g, "\n")) return;
		}
		textarea.dispatchEvent(new Event("input", { bubbles: true }));
		textarea.dispatchEvent(new Event("change", { bubbles: true }));
	});

	// As Input: with no value the DOM owns the text, so there is no `.value`
	// slot at all. One bound to "" would erase, on hydration, what the person
	// typed before the script ran.
	if (props.value === undefined)
		return html`<textarea
			ref=${field}
			data-slot="${slot}"
			id="${props.id}"
			name="${props.name}"
			placeholder="${placeholder}"
			rows="${rows}"
			aria-invalid="${invalid}"
			aria-describedby="${describedBy}"
			aria-label="${label}"
			aria-autocomplete="${autocomplete}"
			aria-controls="${controls}"
			aria-activedescendant="${activeDescendant}"
			?disabled="${disabled}"
			?readonly="${readonly}"
			?required="${required}"
			class="${classes}"
			@input="${onInput}"
			@change="${onChange}"
			@blur="${props.onBlur}"
			@keydown="${props.onKeyDown}"
			@paste="${props.onPaste}"
			@compositionstart="${props.onCompositionStart}"
			@compositionend="${props.onCompositionEnd}"
		></textarea>`;

	return html`<textarea
		ref=${field}
		data-slot="${slot}"
		id="${props.id}"
		name="${props.name}"
		placeholder="${placeholder}"
		rows="${rows}"
		aria-invalid="${invalid}"
		aria-describedby="${describedBy}"
		aria-label="${label}"
		aria-autocomplete="${autocomplete}"
		aria-controls="${controls}"
		aria-activedescendant="${activeDescendant}"
		?disabled="${disabled}"
		?readonly="${readonly}"
		?required="${required}"
		.value="${accessor(props.value, "")}"
		class="${classes}"
		@input="${onInput}"
		@change="${onChange}"
		@blur="${props.onBlur}"
		@keydown="${props.onKeyDown}"
		@paste="${props.onPaste}"
		@compositionstart="${props.onCompositionStart}"
		@compositionend="${props.onCompositionEnd}"
	></textarea>`;
});

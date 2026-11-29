/**
 * Textarea — a multi-line text field.
 *
 * Mirrors `Input` deliberately, down to the prop names: a form field should
 * not need a different shape because it grew a second line. The `field-sizing-
 * content` utility is the one addition — it lets the browser grow the box with
 * its content, which used to require a resize observer and a scroll-height
 * measurement on every keystroke.
 */

import { component, html } from "@c9up/aurora";
import { cn } from "../lib/cn.js";
import { accessor, type Reactive, read } from "../lib/props.js";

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
	return html`<textarea
		data-slot="${props.dataSlot ?? "textarea"}"
		id="${props.id}"
		name="${props.name}"
		placeholder="${accessor(props.placeholder, undefined)}"
		rows="${accessor(props.rows, undefined)}"
		aria-invalid="${() => (read(props.invalid) === true ? "true" : undefined)}"
		aria-describedby="${accessor(props.describedBy, undefined)}"
		aria-label="${accessor(props.label, undefined)}"
		?disabled="${accessor(props.disabled, false)}"
		?readonly="${accessor(props.readonly, false)}"
		?required="${accessor(props.required, false)}"
		.value="${accessor(props.value, "")}"
		class="${() => cn(textareaClasses, read(props.class))}"
		@input="${(event: Event) => props.onInput?.(inputValue(event), event)}"
		@change="${(event: Event) => props.onChange?.(inputValue(event), event)}"
		@blur="${props.onBlur}"
		@keydown="${props.onKeyDown}"
		@paste="${props.onPaste}"
		@compositionstart="${props.onCompositionStart}"
		@compositionend="${props.onCompositionEnd}"
	></textarea>`;
});

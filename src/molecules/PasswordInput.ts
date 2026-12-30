/**
 * PasswordInput — a password field with an eye that shows or hides it.
 *
 * shadcn has no such component; this is the pattern its docs build from an
 * InputGroup, made a component because each app that hand-rolls it forgets a
 * different part of what follows.
 *
 * - The button is a toggle: `aria-pressed` and a name that says what a press
 *   does ("Show password", then "Hide password"), both replaceable.
 * - It never submits: `type="button"`.
 * - A mouse press keeps the focus, and the caret, in the field: the button
 *   cancels its `mousedown`. From the keyboard the focus stays on the button,
 *   where the user put it.
 * - Shown, the field is a text field, which a browser may remember in its form
 *   history and a spell checker may send away. So the spell checker and the
 *   phone's capitalisation are always off, and the field is hidden again the
 *   moment its form is submitted, before the browser reads it.
 */

import { component, html, on, ref, signal } from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import type { InputProps } from "../atoms/Input.js";
import { cn } from "../lib/cn.js";
import { EyeIcon, EyeOffIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { accessor, type Reactive, readOr } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
	inputGroupButtonVariants,
} from "./InputGroup.js";

export interface PasswordInputProps
	extends Omit<InputProps, "type" | "autocomplete" | "class"> {
	/**
	 * `current-password` (sign-in) by default; `new-password` on a sign-up or a
	 * change form, which lets the browser offer a generated one.
	 */
	autocomplete?: "current-password" | "new-password";
	/** Shown (`true`) or hidden. Given, the caller owns it. */
	visible?: Reactive<boolean | undefined>;
	/** Shown from the start, when the component owns the state. */
	defaultVisible?: boolean;
	onVisibleChange?: (visible: boolean) => void;
	/** The button's name while the password is hidden. */
	showLabel?: Reactive<string>;
	/** The button's name while the password is shown. */
	hideLabel?: Reactive<string>;
	/** Classes on the group, which draws the border. */
	class?: Reactive<string>;
	/** Classes on the field itself. */
	inputClass?: Reactive<string>;
}

export const PasswordInput = component<PasswordInputProps>((props) => {
	const {
		autocomplete,
		visible: given,
		defaultVisible,
		onVisibleChange,
		showLabel,
		hideLabel,
		class: groupClass,
		inputClass,
		...field
	} = props;
	const id = field.id ?? uid("password-input");
	const visible = controllable({
		value: given,
		initial: defaultVisible ?? false,
		onChange: onVisibleChange,
	});

	const button = ref<HTMLButtonElement>();
	// `Input` hands out no ref, so the field is found from the button: both sit
	// in the group this component built.
	const input = (): HTMLInputElement | null =>
		button()
			?.closest("[data-slot=input-group]")
			?.querySelector<HTMLInputElement>(
				"input[data-slot=input-group-control]",
			) ?? null;

	// The form is known at the first press, the only way the field is ever shown.
	const form = signal<HTMLFormElement | null>(null);
	on(
		() => form(),
		"submit",
		() => {
			// Set on the element as well: the signal's effect may run after the
			// browser has read the form, and that read is what this is for.
			const field = input();
			if (field !== null) field.type = "password";
			if (visible.current()) visible.set(false);
		},
		{ capture: true },
	);

	const toggle = (): void => {
		if (form() === null) form(button()?.form ?? null);
		visible.set(!visible.current());
	};

	return InputGroup({
		invalid: field.invalid,
		disabled: field.disabled,
		class: groupClass,
		children: html`${InputGroupInput({
			...field,
			id,
			type: () => (visible.current() ? "text" : "password"),
			autocomplete: autocomplete ?? "current-password",
			spellcheck: false,
			autocapitalize: "off",
			class: inputClass,
		})}${InputGroupAddon({
			align: "inline-end",
			children: html`<button
				type="button"
				ref=${button}
				data-slot="password-input-toggle"
				aria-controls="${id}"
				aria-pressed="${() => (visible.current() ? "true" : "false")}"
				aria-label="${() =>
					visible.current()
						? readOr(hideLabel, "Hide password")
						: readOr(showLabel, "Show password")}"
				?disabled="${accessor(field.disabled, false)}"
				class="${cn(
					buttonVariants({ variant: "ghost" }),
					inputGroupButtonVariants({ size: "icon-xs" }),
				)}"
				@mousedown="${(event: MouseEvent) => event.preventDefault()}"
				@click="${toggle}"
			>${() => (visible.current() ? EyeOffIcon() : EyeIcon())}</button>`,
		})}`,
	});
});

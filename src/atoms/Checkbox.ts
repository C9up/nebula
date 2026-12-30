/**
 * Checkbox.
 *
 * Radix renders a `<button role="checkbox">` plus a hidden input, because it
 * needs a element it can put arbitrary children in. nebula keeps the native
 * `<input type="checkbox">` and styles it with `appearance-none`.
 *
 * That is not just simpler, it is better behaved: the control participates in
 * form submission and reset on its own, `:checked` and `:indeterminate` drive
 * the visuals with no state to synchronise, and the label association through
 * `for` works without a click forwarder. The tick and dash are siblings shown
 * by `peer-checked:` / `peer-indeterminate:`, so the visuals are declarative:
 * no JavaScript draws the tick.
 *
 * `indeterminate` is bound as a property because there is no attribute for it;
 * it exists only in the DOM.
 *
 * NAMED DEVIATION: the box's own classes say `checked:` where shadcn's say
 * `data-checked:` and `aria-checked:`. The native state is always right: it
 * follows a click, a form reset and an uncontrolled box alike. The input
 * still carries Radix's `data-state`, set from `checked` and again on every
 * change, so a wrapper keyed on it (Field's `has-data-checked:`) lights up.
 *
 * NAMED DEVIATION: a click flips the box even when `checked` is given and the
 * caller does not update it, where Radix would hold it. The native input
 * works before any script runs (SSR) and posts with its form, and holding it
 * would mean undoing the browser's own toggle after the fact. Pass the
 * signal back through `onCheckedChange` to keep the two in step.
 */

import { component, html, onMount, ref, untrack } from "@c9up/aurora";
import { cn } from "../lib/cn.js";
import { CheckIcon, MinusIcon } from "../lib/icons.js";
import { accessor, type Reactive, read, readOr } from "../lib/props.js";

export const checkboxClasses =
	"peer relative flex size-4 shrink-0 appearance-none items-center justify-center rounded-[4px] border border-input transition-colors outline-none group-has-disabled/field:opacity-50 group-has-[:focus-visible]/field-label:ring-0 group-has-[:focus-visible]/field-label:not-checked:border-input after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 aria-invalid:checked:border-primary dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 checked:border-primary checked:bg-primary checked:text-primary-foreground group-has-[:focus-visible]/field-label:checked:border-primary dark:checked:bg-primary indeterminate:border-primary indeterminate:bg-primary indeterminate:text-primary-foreground dark:indeterminate:bg-primary";

export interface CheckboxProps {
	id?: string;
	name?: string;
	value?: string;
	checked?: Reactive<boolean>;
	/** The state a box starts in when `checked` is not given. Default `false`. */
	defaultChecked?: boolean;
	/** The mixed state — a parent box over partially selected children. */
	indeterminate?: Reactive<boolean>;
	disabled?: Reactive<boolean>;
	required?: Reactive<boolean>;
	invalid?: Reactive<boolean>;
	/**
	 * Accessible name, for a checkbox with no visible `<label>`.
	 *
	 * A checkbox in a table row or a toolbar has its meaning from what is beside
	 * it, which a screen reader does not see — it announces "checkbox, unchecked"
	 * and nothing else. Every such use needs this.
	 */
	label?: Reactive<string | undefined>;
	class?: Reactive<string>;
	onCheckedChange?: (checked: boolean, event: Event) => void;
}

type CheckedState = "checked" | "unchecked" | "indeterminate";

function stateOf(checked: boolean, indeterminate: boolean): CheckedState {
	if (indeterminate) return "indeterminate";
	return checked ? "checked" : "unchecked";
}

function inputChecked(event: Event): boolean {
	const target = event.target;
	return target instanceof HTMLInputElement ? target.checked : false;
}

/** A click changes the box without touching any prop, so the attribute follows here. */
function syncState(event: Event): void {
	const target = event.target;
	if (target instanceof HTMLInputElement) {
		target.dataset.state = stateOf(target.checked, target.indeterminate);
	}
}

export const Checkbox = component<CheckboxProps>((props) => {
	const checked = (): boolean =>
		readOr(props.checked, props.defaultChecked ?? false);
	const field = ref<HTMLInputElement>();
	// A tick made before the script ran is kept by hydration: `onCheckedChange`
	// is told of it here, and `data-state` follows.
	onMount(() => {
		const input = untrack(field);
		if (input === null || input.checked === untrack(checked)) return;
		input.dispatchEvent(new Event("change", { bubbles: true }));
	});
	// The indicator's glyph: 14px, centred in the 16px box.
	const marker =
		"pointer-events-none absolute inset-0 m-auto size-3.5 text-primary-foreground opacity-0 transition-none";

	return html`<span data-slot="checkbox" class="relative inline-flex size-4 shrink-0">
		<input
			ref=${field}
			type="checkbox"
			id="${props.id}"
			name="${props.name}"
			value="${props.value}"
			aria-invalid="${() => (read(props.invalid) === true ? "true" : undefined)}"
			aria-label="${accessor(props.label, undefined)}"
			?disabled="${accessor(props.disabled, false)}"
			?required="${accessor(props.required, false)}"
			.checked="${checked}"
			?checked="${checked}"
			.indeterminate="${accessor(props.indeterminate, false)}"
			data-state="${() => stateOf(checked(), readOr(props.indeterminate, false))}"
			class="${() => cn(checkboxClasses, read(props.class))}"
			@change="${(event: Event) => {
				syncState(event);
				props.onCheckedChange?.(inputChecked(event), event);
			}}"
		/>
		${CheckIcon({ class: cn(marker, "peer-checked:opacity-100 peer-indeterminate:opacity-0") })}
		${MinusIcon({ class: cn(marker, "peer-indeterminate:opacity-100") })}
	</span>`;
});

/**
 * Switch — an on/off toggle that applies immediately.
 *
 * Same native-input approach as Checkbox, with `role="switch"` so assistive
 * technology announces "on/off" rather than "checked". The distinction is not
 * cosmetic: a checkbox is a choice you confirm by submitting, a switch is a
 * setting that takes effect the moment you flip it.
 *
 * The thumb is a sibling translated by `peer-checked:`, not a pseudo-element,
 * so the travel distance stays expressible in utility classes and a user can
 * retune the size without leaving the class string.
 */

import { component, html, onMount, ref, untrack } from "@c9up/aurora";
import { cn } from "../lib/cn.js";
import { accessor, type Reactive, read, readOr } from "../lib/props.js";

/**
 * The off fill names the unchecked state, as upstream's `data-unchecked:`
 * does. Left bare, `dark:bg-input/80` weighed as much as `checked:bg-primary`
 * and came later in the stylesheet, so a switch that was on looked off in the
 * dark theme.
 *
 * NAMED DEVIATION: the native input carries the state, so `checked:` and
 * `disabled:` stand where shadcn's classes key on `data-state` and
 * `data-disabled`. The input still carries `data-state`, set from `checked`
 * and again on every change, for a wrapper keyed on it (Field's
 * `has-data-checked:`). Sizing and the `switch` group sit on the wrapper,
 * which also carries `data-size`.
 *
 * NAMED DEVIATION: as Checkbox's, a click flips the switch even when
 * `checked` is given and not updated, where Radix would hold it: the native
 * input works before any script runs and posts with its form.
 */
export const switchTrackClasses =
	"peer absolute inset-0 size-full appearance-none rounded-full border border-transparent transition-all outline-none group-has-[:focus-visible]/field-label:border-transparent group-has-[:focus-visible]/field-label:ring-0 after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 checked:bg-primary not-checked:bg-input dark:not-checked:bg-input/80 disabled:cursor-not-allowed disabled:opacity-50";

export interface SwitchProps {
	id?: string;
	name?: string;
	checked?: Reactive<boolean>;
	/** The state a switch starts in when `checked` is not given. Default `false`. */
	defaultChecked?: boolean;
	disabled?: Reactive<boolean>;
	/** Renders `aria-invalid`, which the ring and border key off. */
	invalid?: Reactive<boolean>;
	/** `"sm"` is a smaller switch, for dense rows. Default `"default"`. */
	size?: Reactive<"sm" | "default">;
	label?: Reactive<string | undefined>;
	class?: Reactive<string>;
	onCheckedChange?: (checked: boolean, event: Event) => void;
}

function inputChecked(event: Event): boolean {
	const target = event.target;
	return target instanceof HTMLInputElement ? target.checked : false;
}

/** A click flips the switch without touching any prop, so the attribute follows here. */
function syncState(event: Event): void {
	const target = event.target;
	if (target instanceof HTMLInputElement) {
		target.dataset.state = target.checked ? "checked" : "unchecked";
	}
}

export const Switch = component<SwitchProps>((props) => {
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
	return html`<span
		data-slot="switch"
		data-size="${() => read(props.size) ?? "default"}"
		class="${() =>
			cn(
				"group/switch relative inline-flex shrink-0 items-center data-[size=default]:h-[18.4px] data-[size=default]:w-[32px] data-[size=sm]:h-[14px] data-[size=sm]:w-[24px]",
				read(props.class),
			)}"
	>
		<input
			ref=${field}
			type="checkbox"
			role="switch"
			id="${props.id}"
			name="${props.name}"
			aria-invalid="${() => (read(props.invalid) === true ? "true" : undefined)}"
			aria-label="${accessor(props.label, undefined)}"
			?disabled="${accessor(props.disabled, false)}"
			.checked="${checked}"
			?checked="${checked}"
			data-state="${() => (checked() ? "checked" : "unchecked")}"
			class="${switchTrackClasses}"
			@change="${(event: Event) => {
				syncState(event);
				props.onCheckedChange?.(inputChecked(event), event);
			}}"
		/>
		<span
			data-slot="switch-thumb"
			class="pointer-events-none ml-px block rounded-full bg-background ring-0 transition-transform group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3 group-data-[size=default]/switch:peer-checked:translate-x-[calc(100%-2px)] group-data-[size=sm]/switch:peer-checked:translate-x-[calc(100%-2px)] dark:peer-checked:bg-primary-foreground group-data-[size=default]/switch:peer-not-checked:translate-x-0 group-data-[size=sm]/switch:peer-not-checked:translate-x-0 dark:peer-not-checked:bg-foreground"
		></span>
	</span>`;
});

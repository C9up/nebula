/**
 * RadioGroup — one choice from a set.
 *
 *   RadioGroup({ name: "plan", children: () => html`
 *     ${RadioGroupItem({ value: "free", children: "Free" })}
 *     ${RadioGroupItem({ value: "pro", children: "Pro", description: "…" })}
 *   ` })
 *
 * A real `<input type="radio">` per item, sharing a `name`. That is what makes
 * the browser treat them as one group: arrow keys move between them, exactly
 * one can be checked, and the control posts with a plain HTML form — none of
 * which a `div` with `role="radio"` gets without reimplementing it.
 *
 * NAMED DEVIATION — upstream renders a `button` with `role="radio"`, because
 * Radix needs one element it fully controls. Everything above is what that
 * costs, so nebula keeps the native input and styles it with `appearance-none`.
 * The `data-slot` names and the indicator are upstream's, and the input
 * carries the `data-state` Radix puts on its button, so the checked styles
 * read the same.
 */

import {
	component,
	createContext,
	html,
	inject,
	onMount,
	provide,
	ref,
	untrack,
} from "@c9up/aurora";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";

const radioClasses =
	"group/radio-group-item peer relative flex aspect-square size-4 shrink-0 rounded-full border border-input outline-none group-has-[:focus-visible]/field-label:ring-0 group-has-[:focus-visible]/field-label:not-data-checked:border-input after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 aria-invalid:aria-checked:border-primary dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground group-has-[:focus-visible]/field-label:data-checked:border-primary dark:data-checked:bg-primary appearance-none";

interface RadioGroupApi {
	readonly name: string;
	readonly selected: () => string | undefined;
	readonly disabled: () => boolean;
	choose(value: string): void;
}

const RadioGroupContext = createContext<RadioGroupApi>("RadioGroup");

export interface RadioGroupProps {
	/** Shared `name`, which is what makes the browser treat these as one group. */
	name: string;
	value?: Reactive<string | undefined>;
	defaultValue?: string;
	disabled?: Reactive<boolean>;
	orientation?: "vertical" | "horizontal";
	onValueChange?: (value: string) => void;
	class?: Reactive<string>;
	children?: Parts;
}

export const RadioGroup = component<RadioGroupProps>((props) => {
	// Tracked even when uncontrolled: the browser checks the input on its own,
	// and `data-state` has to follow it.
	const state = controllable<string | undefined>({
		value: props.value,
		initial: props.defaultValue,
	});

	provide<RadioGroupApi>(RadioGroupContext, {
		name: props.name,
		selected: () => state.current(),
		disabled: () => readOr(props.disabled, false),
		choose: (value) => {
			state.set(value);
			props.onValueChange?.(value);
		},
	});

	return html`<div
		data-slot="radio-group"
		role="radiogroup"
		aria-orientation="${props.orientation ?? "vertical"}"
		class="${() =>
			cn(
				"grid w-full gap-2",
				props.orientation === "horizontal" ? "grid-flow-col auto-cols-max" : "",
				read(props.class),
			)}"
	>${props.children?.()}</div>`;
});

export interface RadioGroupItemProps {
	value: string;
	children?: Slot;
	description?: Slot;
	disabled?: boolean;
	class?: Reactive<string>;
}

export const RadioGroupItem = component<RadioGroupItemProps>((props) => {
	const group = inject(RadioGroupContext);
	const id = uid("radio");
	const descriptionId =
		props.description === undefined ? undefined : uid("radio-description");

	const field = ref<HTMLInputElement>();
	// A choice made before the script ran is kept by hydration: the group takes
	// it here. Only the radio that is checked without being selected speaks.
	onMount(() => {
		const input = untrack(field);
		if (input?.checked && untrack(group.selected) !== props.value) {
			input.dispatchEvent(new Event("change", { bubbles: true }));
		}
	});

	// Centred on its label, as shadcn's demo rows; a description below pins the
	// radio to the first line instead.
	// `?checked` is what the server writes and a form reset goes back to; without
	// it hydration could not tell a choice already made from an untouched radio.
	return html`<div class="${
		props.description === undefined
			? "flex items-center gap-3"
			: "flex items-start gap-3"
	}"><span
			class="relative flex size-4 shrink-0 items-center justify-center"
		><input
				ref=${field}
				type="radio"
				data-slot="radio-group-item"
				id="${id}"
				name="${group.name}"
				value="${props.value}"
				aria-describedby="${descriptionId}"
				data-state="${() => (group.selected() === props.value ? "checked" : "unchecked")}"
				?disabled="${() => props.disabled === true || group.disabled()}"
				.checked="${() => group.selected() === props.value}"
				?checked="${untrack(() => group.selected() === props.value)}"
				class="${() => cn(radioClasses, read(props.class))}"
				@change="${() => group.choose(props.value)}"
			/><span
				data-slot="radio-group-indicator"
				class="pointer-events-none absolute inset-0 flex size-4 items-center justify-center opacity-0 peer-checked:opacity-100"
			><span
					class="absolute top-1/2 left-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary-foreground"
				></span></span></span><div class="grid gap-1 leading-none"><label
				for="${id}"
				class="text-sm leading-none font-medium select-none peer-disabled:cursor-not-allowed peer-disabled:opacity-50"
			>${slot(props.children)}</label>${
				props.description === undefined
					? null
					: html`<p id="${descriptionId}" class="text-muted-foreground text-sm">${slot(
							props.description,
						)}</p>`
			}</div></div>`;
});

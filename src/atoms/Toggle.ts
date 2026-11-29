/**
 * Toggle — a button that stays pressed.
 *
 * `aria-pressed` rather than a checkbox: the control is a button whose effect
 * applies immediately (bold, mute, filter on), not a value being collected for
 * submission. Screen readers announce it as "toggle button, pressed", which is
 * what the user needs to hear.
 *
 * The variants are exported for ToggleGroup, which reuses them so a grouped
 * toggle and a standalone one cannot drift apart.
 */

import { component, html } from "@c9up/aurora";
import { type Slot, slot } from "../lib/children.js";
import { cva, type VariantProps } from "../lib/cva.js";
import { accessor, type Reactive, read, readOr } from "../lib/props.js";

export const toggleVariants = cva(
	"group/toggle inline-flex items-center justify-center gap-1 rounded-lg text-sm font-medium whitespace-nowrap transition-all outline-none hover:bg-muted hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 aria-pressed:bg-muted data-[state=on]:bg-muted dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
	{
		variants: {
			variant: {
				default: "bg-transparent",
				outline: "border border-input bg-transparent hover:bg-muted",
			},
			size: {
				default:
					"h-8 min-w-8 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
				sm: "h-7 min-w-7 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
				lg: "h-9 min-w-9 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
			},
		},
		defaultVariants: { variant: "default", size: "default" },
	},
);

export type ToggleVariants = VariantProps<typeof toggleVariants>;

export interface ToggleProps {
	children?: Slot;
	pressed?: Reactive<boolean>;
	variant?: Reactive<ToggleVariants["variant"]>;
	size?: Reactive<ToggleVariants["size"]>;
	disabled?: Reactive<boolean>;
	label?: Reactive<string | undefined>;
	value?: string;
	class?: Reactive<string>;
	onPressedChange?: (pressed: boolean) => void;
}

export const Toggle = component<ToggleProps>((props) => {
	return html`<button
		type="button"
		data-slot="toggle"
		data-value="${props.value}"
		aria-pressed="${() => (readOr(props.pressed, false) ? "true" : "false")}"
		data-state="${() => (readOr(props.pressed, false) ? "on" : "off")}"
		aria-label="${accessor(props.label, undefined)}"
		?disabled="${accessor(props.disabled, false)}"
		class="${() =>
			toggleVariants({
				variant: read(props.variant),
				size: read(props.size),
				class: read(props.class),
			})}"
		@click="${() => props.onPressedChange?.(!readOr(props.pressed, false))}"
	>${slot(props.children)}</button>`;
});

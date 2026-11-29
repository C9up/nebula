/**
 * Button — the reference component for the whole library.
 *
 * Every other nebula component follows the shape set here, so it is worth
 * reading once:
 *
 * - Variants come from `cva`, exported separately as `buttonVariants` so a
 *   link or a menu item can borrow the button's look without being a button.
 *   shadcn does the same, and half its examples depend on it.
 * - Every prop that can change is `Reactive<T>` and is bound through
 *   `accessor()`. Aurora does not re-render; a value read once at setup is
 *   frozen, so `disabled: form.pending` would be a bug that only shows up
 *   after the first submit.
 * - `data-slot` mirrors shadcn v4, which stamps one on every part. It gives
 *   host CSS and tests a stable hook that does not depend on the utility
 *   classes, which are the part a user is expected to edit.
 *
 * No `asChild`. React's Slot pattern clones an element and merges props into
 * it; Aurora templates are compiled markup with no element to clone. Where
 * shadcn would write `<Button asChild><a/></Button>`, nebula exports the
 * variants and you put them on the anchor yourself — which is what the Slot
 * was doing anyway, with a runtime in between.
 */

import { component, html } from "@c9up/aurora";
import { type Slot, slot } from "../lib/children.js";
import { cva, type VariantProps } from "../lib/cva.js";
import { accessor, type Reactive, read } from "../lib/props.js";

export const buttonVariants = cva(
	"group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
	{
		variants: {
			variant: {
				default: "bg-primary text-primary-foreground hover:bg-primary/80",
				outline:
					"border-border bg-background hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
				secondary:
					"bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
				ghost:
					"hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
				destructive:
					"bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
				link: "text-primary underline-offset-4 hover:underline",
			},
			size: {
				default:
					"h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
				xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
				sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
				lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
				icon: "size-8",
				"icon-xs":
					"size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
				"icon-sm":
					"size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
				"icon-lg": "size-9",
			},
		},
		defaultVariants: {
			variant: "default",
			size: "default",
		},
	},
);

export type ButtonVariants = VariantProps<typeof buttonVariants>;

export interface ButtonProps {
	children?: Slot;
	variant?: Reactive<ButtonVariants["variant"]>;
	size?: Reactive<ButtonVariants["size"]>;
	/** Defaults to `"button"` — never `"submit"`, which is HTML's default and
	 * the cause of most accidental form submissions. */
	type?: Reactive<"button" | "submit" | "reset">;
	disabled?: Reactive<boolean>;
	class?: Reactive<string>;
	id?: string;
	/** Sets `aria-label`. Required in practice for the `icon*` sizes. */
	label?: Reactive<string | undefined>;
	/**
	 * Makes it a toggle button: `aria-pressed="true"` or `"false"`. Left out,
	 * the button is not a toggle and carries no `aria-pressed`.
	 */
	pressed?: Reactive<boolean | undefined>;
	/** `data-slot`, `button` by default. A part built on it renames it. */
	dataSlot?: string;
	/**
	 * `data-size`, the `size` by default. A part that sizes the button through
	 * its own classes names that size here, as InputGroupButton does.
	 */
	dataSize?: Reactive<string | undefined>;
	onClick?: (event: MouseEvent) => void;
}

export const Button = component<ButtonProps>((props) => {
	// An accessor, not a string: the renderer wraps it in an effect, so the
	// class list tracks whichever of these props were given as signals.
	const classes = (): string =>
		buttonVariants({
			variant: read(props.variant),
			size: read(props.size),
			class: read(props.class),
		});

	return html`<button
		data-slot="${props.dataSlot ?? "button"}"
		data-variant="${() => read(props.variant) ?? "default"}"
		data-size="${() => read(props.dataSize) ?? read(props.size) ?? "default"}"
		id="${props.id}"
		type="${accessor(props.type, "button")}"
		class="${classes}"
		aria-label="${accessor(props.label, undefined)}"
		aria-pressed="${() => {
			const pressed = read(props.pressed);
			return pressed === undefined ? undefined : pressed ? "true" : "false";
		}}"
		?disabled="${accessor(props.disabled, false)}"
		@click="${props.onClick}"
	>${slot(props.children)}</button>`;
});

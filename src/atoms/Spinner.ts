/**
 * Spinner — an indeterminate activity indicator.
 *
 * The `<svg>` itself is the part, as shadcn's: it carries `data-slot`,
 * `role="status"` and the label, and `class` sizes it. A parent that sizes
 * its spinner through the slot (`*:data-[slot=spinner]:size-6`) reaches the
 * glyph, not a wrapper around it. A bare spinning glyph is invisible to a
 * reader; the label is what a screen reader announces.
 *
 * `motion-reduce:animate-none` stops the rotation for users who asked the
 * system to reduce motion. The glyph stays, so the indicator does not vanish.
 *
 * The glyph is Lucide's `loader-circle`, written here rather than taken from
 * the icon set, which marks every icon `aria-hidden` or `role="img"`.
 */

import { component, html } from "@c9up/aurora";
import { cn } from "../lib/cn.js";
import { type Reactive, read, readOr } from "../lib/props.js";

export interface SpinnerProps {
	/** Announced to assistive technology. Defaults to `"Loading"`. */
	label?: Reactive<string>;
	class?: Reactive<string>;
}

export const Spinner = component<SpinnerProps>(
	(props) => html`<svg
		xmlns="http://www.w3.org/2000/svg"
		width="24"
		height="24"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
		data-slot="spinner"
		role="status"
		aria-label="${() => readOr(props.label, "Loading")}"
		class="${() => cn("size-4 animate-spin motion-reduce:animate-none", read(props.class))}"
	><path d="M21 12a9 9 0 1 1-6.219-8.56" /></svg>`,
);

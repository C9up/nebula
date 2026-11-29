/**
 * Kbd — a keyboard key rendered inline.
 *
 * Used by Command and by menu items showing their shortcut. Kept as an atom
 * rather than baked into those two, because shortcut hints show up in tooltips
 * and documentation prose as well.
 */

import { component, html } from "@c9up/aurora";
import { type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { type Reactive, read } from "../lib/props.js";

export interface KbdProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const Kbd = component<KbdProps>((props) => {
	return html`<kbd
		data-slot="kbd"
		class="${() =>
			cn(
				"pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm bg-muted px-1 font-sans text-xs font-medium text-muted-foreground select-none in-data-[slot=tooltip-content]:bg-background/20 in-data-[slot=tooltip-content]:text-background dark:in-data-[slot=tooltip-content]:bg-background/10 [&_svg:not([class*='size-'])]:size-3",
				read(props.class),
			)}"
	>${slot(props.children)}</kbd>`;
});

export interface KbdGroupProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** Keys pressed together, `Ctrl` `K`: spaced as one shortcut. */
export const KbdGroup = component<KbdGroupProps>((props) => {
	return html`<kbd
		data-slot="kbd-group"
		class="${() => cn("inline-flex items-center gap-1", read(props.class))}"
	>${slot(props.children)}</kbd>`;
});

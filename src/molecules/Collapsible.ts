/**
 * Collapsible — a trigger that shows and hides a panel.
 *
 *   Collapsible({ children: () => html`
 *     ${CollapsibleTrigger({ children: "Show more" })}
 *     ${CollapsibleContent({ children: "…" })}
 *   ` })
 *
 * As Radix's, the closed panel is not shown: it carries `hidden`, which the
 * server writes too, so it is neither painted, tabbable nor read, and the
 * caller's classes sit on the panel itself. shadcn gives it no animation.
 *
 * The root and the trigger carry no classes of their own, as upstream: what
 * they look like depends on where they sit. A trigger styled as a button takes
 * `buttonVariants` in its `class`.
 */

import { component, createContext, html, inject, provide } from "@c9up/aurora";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";

interface CollapsibleApi {
	readonly triggerId: string;
	readonly contentId: string;
	readonly open: () => boolean;
	readonly disabled: () => boolean;
	toggle(): void;
}

const CollapsibleContext = createContext<CollapsibleApi>("Collapsible");

export interface CollapsibleProps {
	open?: Reactive<boolean>;
	defaultOpen?: boolean;
	disabled?: Reactive<boolean>;
	onOpenChange?: (open: boolean) => void;
	class?: Reactive<string>;
	children?: Parts;
}

export const Collapsible = component<CollapsibleProps>((props) => {
	const state = controllable<boolean>({
		value: props.open,
		initial: props.defaultOpen ?? false,
		onChange: props.onOpenChange,
	});

	const contentId = uid("collapsible-content");
	const triggerId = uid("collapsible-trigger");

	provide<CollapsibleApi>(CollapsibleContext, {
		triggerId,
		contentId,
		open: () => state.current(),
		disabled: () => readOr(props.disabled, false),
		toggle() {
			if (readOr(props.disabled, false)) return;
			state.set(!state.current());
		},
	});

	return html`<div
		data-slot="collapsible"
		data-state="${() => (state.current() ? "open" : "closed")}"
		data-disabled="${() => (readOr(props.disabled, false) ? "" : undefined)}"
		class="${() => cn(read(props.class))}"
	>${props.children?.()}</div>`;
});

export interface CollapsibleTriggerProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const CollapsibleTrigger = component<CollapsibleTriggerProps>(
	(props) => {
		const collapsible = inject(CollapsibleContext);
		return html`<button
			type="button"
			data-slot="collapsible-trigger"
			id="${collapsible.triggerId}"
			data-state="${() => (collapsible.open() ? "open" : "closed")}"
			aria-expanded="${() => (collapsible.open() ? "true" : "false")}"
			aria-controls="${collapsible.contentId}"
			data-disabled="${() => (collapsible.disabled() ? "" : undefined)}"
			?disabled="${() => collapsible.disabled()}"
			class="${() => cn(read(props.class))}"
			@click="${() => collapsible.toggle()}"
		>${slot(props.children)}</button>`;
	},
);

export interface CollapsibleContentProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const CollapsibleContent = component<CollapsibleContentProps>(
	(props) => {
		const collapsible = inject(CollapsibleContext);
		return html`<div
			data-slot="collapsible-content"
			id="${collapsible.contentId}"
			data-state="${() => (collapsible.open() ? "open" : "closed")}"
			data-disabled="${() => (collapsible.disabled() ? "" : undefined)}"
			?hidden="${() => !collapsible.open()}"
			class="${() => cn(read(props.class))}"
		>${slot(props.children)}</div>`;
	},
);

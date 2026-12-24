/**
 * ToggleGroup — a row of toggles acting as one control.
 *
 * `type` decides both the behaviour and the semantics, and they have to move
 * together. `"single"` is a radio group: one value, `role="radio"` on each
 * button, and picking one clears the rest. `"multiple"` is a set of
 * independent toggle buttons, each with `aria-pressed`, in a
 * `role="toolbar"` as Radix's.
 *
 * As Radix's, the group is one tab stop: Tab lands on the pressed item, or
 * the first one, and the arrows move between items, wrapping at the ends.
 *
 * Getting that pairing wrong is the usual bug here — a single-select group
 * announcing each option as "pressed" tells a screen-reader user they can turn
 * several on at once.
 *
 * The classes come from `Toggle`'s own `cva`, so a grouped button and a
 * standalone one cannot drift apart. Only the corner rounding is overridden,
 * to weld the row into one shape when `spacing` is `0`.
 *
 * The gap is `--spacing(var(--gap))`, and `--gap` is set by a class rather
 * than an inline style: a Content-Security-Policy without `'unsafe-inline'`
 * blocks the `style` attribute, and a server-rendered group must not jump
 * when it hydrates.
 */

import {
	component,
	createContext,
	html,
	inject,
	provide,
	signal,
} from "@c9up/aurora";
import { type ToggleVariants, toggleVariants } from "../atoms/Toggle.js";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import { forward } from "../primitives/direction.js";
import { type FocusRow, focusRow } from "../primitives/focusRow.js";

/** Gap between the items, in spacing units. `0` joins them into one bar. */
export type ToggleGroupSpacing = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

const GAP: Record<ToggleGroupSpacing, string> = {
	0: "[--gap:0]",
	1: "[--gap:1]",
	2: "[--gap:2]",
	3: "[--gap:3]",
	4: "[--gap:4]",
	5: "[--gap:5]",
	6: "[--gap:6]",
	7: "[--gap:7]",
	8: "[--gap:8]",
};

/** `"default"` is 2 and `"0"` is 0, the names the prop had first. */
function spacingOf(
	spacing: "default" | "0" | ToggleGroupSpacing | undefined,
): ToggleGroupSpacing {
	if (spacing === undefined || spacing === "default") return 2;
	if (spacing === "0") return 0;
	return spacing;
}

interface ToggleGroupApi {
	readonly type: "single" | "multiple";
	/** Accessors, so the items follow a reactive `variant` or `size`. */
	readonly variant: () => ToggleVariants["variant"];
	readonly size: () => ToggleVariants["size"];
	readonly spacing: ToggleGroupSpacing;
	readonly disabled: () => boolean;
	isOn(value: string): boolean;
	toggle(value: string): void;
	/** Record an item, in the order they are built. */
	register(value: string, disabled: boolean): void;
	/** Whether this item is the group's one tab stop. */
	isTabStop(value: string): boolean;
	focused(value: string): void;
	/** The arrows, where there is no DOM. */
	readonly row: FocusRow;
}

const ToggleGroupContext = createContext<ToggleGroupApi>("ToggleGroup");

export interface ToggleGroupProps {
	type?: "single" | "multiple";
	defaultValue?: string | readonly string[];
	/**
	 * The pressed item(s), controlled. When it reads as something other than
	 * `undefined`, it wins over the group's own state.
	 */
	value?: Reactive<string | readonly string[] | undefined>;
	variant?: Reactive<ToggleVariants["variant"]>;
	size?: Reactive<ToggleVariants["size"]>;
	/**
	 * Gap between the items, in spacing units. `0` (or `"0"`) joins them into
	 * one bar. Default `2` (also `"default"`).
	 */
	spacing?: "default" | "0" | ToggleGroupSpacing;
	orientation?: "horizontal" | "vertical";
	disabled?: Reactive<boolean>;
	/**
	 * The group's accessible name: what the toggles set, such as "Text
	 * alignment". A screen reader announces it before the items.
	 */
	label?: Reactive<string | undefined>;
	onValueChange?: (value: readonly string[]) => void;
	class?: Reactive<string>;
	children?: Parts;
}

export const ToggleGroup = component<ToggleGroupProps>((props) => {
	const type = props.type ?? "single";
	const spacing = spacingOf(props.spacing);
	const orientation = props.orientation ?? "horizontal";
	const controlled = props.value;
	const state = controllable<readonly string[]>({
		value:
			controlled === undefined
				? undefined
				: () => {
						const value = read(controlled);
						return value === undefined ? undefined : asList(value);
					},
		initial: asList(props.defaultValue),
		onChange: props.onValueChange,
	});
	const selected = (): readonly string[] => state.current();
	const row = focusRow();
	const items: { value: string; disabled: boolean }[] = [];
	const tabStop = signal<string | undefined>(undefined);
	// Bumped on each registration, so an item's tab stop is recomputed once
	// the items after it exist.
	const registered = signal(0);

	function toggle(value: string): void {
		const current = selected();
		const next =
			type === "single"
				? current.includes(value)
					? []
					: [value]
				: current.includes(value)
					? current.filter((entry) => entry !== value)
					: [...current, value];
		state.set(next);
	}

	/** Radix's: the last focused item, else the first pressed, else the first. */
	function isTabStop(value: string): boolean {
		registered();
		const enabled = items.filter((item) => !item.disabled);
		const focused = tabStop();
		if (focused !== undefined && enabled.some((item) => item.value === focused))
			return focused === value;
		const pressed = enabled.find((item) => selected().includes(item.value));
		return (pressed ?? enabled[0])?.value === value;
	}

	function onKeyDown(event: KeyboardEvent): void {
		if (row.answers(event, orientation)) return;
		const root = event.currentTarget;
		if (!(root instanceof HTMLElement)) return;
		const vertical = orientation === "vertical";
		let step = 0;
		if (!vertical && (event.key === "ArrowRight" || event.key === "ArrowLeft"))
			step = forward(event.key, root);
		else if (vertical && event.key === "ArrowDown") step = 1;
		else if (vertical && event.key === "ArrowUp") step = -1;
		const buttons = [
			...root.querySelectorAll<HTMLButtonElement>(
				"[data-slot='toggle-group-item']",
			),
		].filter(
			(button) =>
				!button.disabled &&
				button.closest("[data-slot='toggle-group']") === root,
		);
		const target = event.target;
		const index =
			target instanceof HTMLButtonElement ? buttons.indexOf(target) : -1;
		if (index === -1) return;
		let next: number | undefined;
		if (step !== 0) next = (index + step + buttons.length) % buttons.length;
		else if (event.key === "Home") next = 0;
		else if (event.key === "End") next = buttons.length - 1;
		if (next === undefined) return;
		event.preventDefault();
		buttons[next]?.focus();
	}

	provide<ToggleGroupApi>(ToggleGroupContext, {
		type,
		variant: () => read(props.variant),
		size: () => read(props.size),
		spacing,
		disabled: () => readOr(props.disabled, false),
		isOn: (value) => selected().includes(value),
		toggle,
		register(value, disabled) {
			items.push({ value, disabled });
			registered(items.length);
		},
		isTabStop,
		focused: (value) => tabStop(value),
		row,
	});

	return html`<div
		data-slot="toggle-group"
		role="${type === "single" ? "radiogroup" : "toolbar"}"
		aria-orientation="${type === "single" ? undefined : orientation}"
		aria-label="${() => read(props.label)}"
		data-variant="${() => readOr(props.variant, "default")}"
		data-size="${() => readOr(props.size, "default")}"
		data-spacing="${spacing}"
		data-orientation="${orientation}"
		class="${() =>
			cn(
				"group/toggle-group flex w-fit flex-row items-center gap-[--spacing(var(--gap))] rounded-lg data-[size=sm]:rounded-[min(var(--radius-md),10px)] data-vertical:flex-col data-vertical:items-stretch",
				GAP[spacing],
				read(props.class),
			)}"
		@keydown="${onKeyDown}"
	>${props.children?.()}</div>`;
});

function asList(
	value: string | readonly string[] | undefined,
): readonly string[] {
	if (value === undefined) return [];
	return typeof value === "string" ? [value] : value;
}

export interface ToggleGroupItemProps {
	value: string;
	children?: Slot;
	/** Required when the label is an icon alone. */
	ariaLabel?: string;
	disabled?: boolean;
	variant?: ToggleVariants["variant"];
	size?: ToggleVariants["size"];
	class?: Reactive<string>;
}

export const ToggleGroupItem = component<ToggleGroupItemProps>((props) => {
	const group = inject(ToggleGroupContext);
	const on = (): boolean => group.isOn(props.value);
	const single = group.type === "single";
	group.register(props.value, props.disabled === true);
	const disabled = () => props.disabled === true || group.disabled();
	const part = group.row.part(disabled);

	return html`<button
		type="button"
		data-slot="toggle-group-item"
		id="${part.id}"
		data-state="${() => (on() ? "on" : "off")}"
		data-value="${props.value}"
		data-variant="${() => group.variant() ?? props.variant ?? "default"}"
		data-size="${() => group.size() ?? props.size ?? "default"}"
		data-spacing="${group.spacing}"
		role="${single ? "radio" : undefined}"
		aria-checked="${() => (single ? (on() ? "true" : "false") : undefined)}"
		aria-pressed="${() => (single ? undefined : on() ? "true" : "false")}"
		aria-label="${props.ariaLabel}"
		tabindex="${() => (group.isTabStop(props.value) ? "0" : "-1")}"
		?disabled="${disabled}"
		class="${() =>
			cn(
				"shrink-0 group-data-[spacing=0]/toggle-group:rounded-none group-data-[spacing=0]/toggle-group:px-2 focus:z-10 focus-visible:z-10 group-data-[spacing=0]/toggle-group:has-data-[icon=inline-end]:pr-1.5 group-data-[spacing=0]/toggle-group:has-data-[icon=inline-start]:pl-1.5 group-data-horizontal/toggle-group:data-[spacing=0]:first:rounded-l-lg group-data-vertical/toggle-group:data-[spacing=0]:first:rounded-t-lg group-data-horizontal/toggle-group:data-[spacing=0]:last:rounded-r-lg group-data-vertical/toggle-group:data-[spacing=0]:last:rounded-b-lg group-data-horizontal/toggle-group:data-[spacing=0]:data-[variant=outline]:border-l-0 group-data-vertical/toggle-group:data-[spacing=0]:data-[variant=outline]:border-t-0 group-data-horizontal/toggle-group:data-[spacing=0]:data-[variant=outline]:first:border-l group-data-vertical/toggle-group:data-[spacing=0]:data-[variant=outline]:first:border-t",
				toggleVariants({
					variant: group.variant() ?? props.variant,
					size: group.size() ?? props.size,
				}),
				read(props.class),
			)}"
		@click="${() => group.toggle(props.value)}"
		@focus="${() => {
			group.focused(props.value);
			part.focus();
		}}"
		@blur="${part.blur}"
	>${slot(props.children)}</button>`;
});

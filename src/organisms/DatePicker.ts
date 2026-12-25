/**
 * DatePicker — a Calendar in a popover, behind a button.
 *
 * shadcn composes this out of Popover, Button and Calendar rather than
 * shipping it; nebula ships it, because the composition has three details that
 * are easy to get wrong and pointless to rediscover per project.
 *
 * NAMED DEVIATION — the popover closes on selection, where shadcn's
 * `date-picker-demo` leaves it open (its other date pickers close it). A date
 * picker that stays open after a choice leaves a keyboard user hunting for the
 * way out; closing returns focus to the trigger, so the tab order does not
 * restart at the top of the page.
 *
 * The rest is the demo's: a non-modal popover (focus may leave it, and that
 * closes it), the date in full (`PPP`) through `Intl.DateTimeFormat` in the
 * user's locale, and a chevron at the trigger's end.
 *
 * A hidden input carries the value as ISO `YYYY-MM-DD`, which is what a server
 * wants — never the localised string on the button.
 */

import { component, html, signal } from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import { cn } from "../lib/cn.js";
import { ChevronDownIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { slideInFromSide, zoomInOut } from "../lib/motion.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import { floatingSurface } from "../primitives/floatingSurface.js";
import { layerState, layerSurface } from "../primitives/layerSurface.js";
import { platform } from "../primitives/platform.js";
import {
	Calendar,
	type CalendarLabels,
	type CalendarProps,
	startOfDay,
} from "./Calendar.js";

/** The calendar's words, plus the popup's accessible name. */
export interface DatePickerLabels extends CalendarLabels {
	/** Default `"Choose a date"`, or `"Choose a date range"`. */
	dialog: string;
}

export interface DatePickerProps {
	name?: string;
	value?: Reactive<Date | undefined>;
	defaultValue?: Date;
	placeholder?: string;
	min?: Date;
	max?: Date;
	disabled?: Reactive<boolean>;
	invalid?: Reactive<boolean>;
	/**
	 * The calendar's title: `"label"` (default), or dropdowns to jump to a
	 * month and a year. `"dropdown"` suits a date of birth.
	 */
	captionLayout?: CalendarProps["captionLayout"];
	locale?: string;
	labels?: Partial<DatePickerLabels>;
	class?: Reactive<string>;
	onValueChange?: (date: Date) => void;
}

/**
 * The popup both date pickers open: nova's popover surface, with the
 * `w-auto overflow-hidden p-0` shadcn's date-picker examples put on it, so the
 * calendar sets the width and its own padding.
 */
export const datePickerSurface = cn(
	"z-50 flex w-72 origin-(--nebula-transform-origin) flex-col gap-2.5 rounded-lg bg-popover p-2.5 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden duration-100",
	slideInFromSide,
	zoomInOut,
	"w-auto overflow-hidden p-0",
);

/** `YYYY-MM-DD` from a local date, without a timezone round-trip. */
export function toISODate(date: Date): string {
	const month = String(date.getMonth() + 1).padStart(2, "0");
	const day = String(date.getDate()).padStart(2, "0");
	return `${date.getFullYear()}-${month}-${day}`;
}

export const DatePicker = component<DatePickerProps>((props) => {
	const triggerId = uid("date-picker-trigger");
	const contentId = uid("date-picker-content");
	const gridId = uid("date-picker-grid");
	const open = signal(false);

	const selection = controllable<Date | undefined>({
		value: props.value,
		initial: props.defaultValue,
		onChange: (next) => {
			if (next !== undefined) props.onValueChange?.(next);
		},
	});

	// date-fns' `PPP`, "November 29th, 2026", in the user's locale.
	const format = new Intl.DateTimeFormat(props.locale, { dateStyle: "long" });

	function choose(date: Date): void {
		selection.set(startOfDay(date));
		open(false);
		platform().focus(triggerId);
	}

	/** Escape, where no `dismissable` listens to the document. */
	function onKeyDown(event: KeyboardEvent): void {
		if (platform().layers === null || event.key !== "Escape") return;
		event.preventDefault();
		event.stopPropagation();
		open(false);
	}
	const panel = () =>
		html`<div
			data-slot="date-picker-content"
			data-state="${layerState()}"
			id="${contentId}"
			role="dialog"
			aria-label="${props.labels?.dialog ?? "Choose a date"}"
			@keydown="${onKeyDown}"
			class="${datePickerSurface}"
		>
			${Calendar({
				gridId,
				value: () => selection.current(),
				defaultMonth: selection.current(),
				min: props.min,
				max: props.max,
				locale: props.locale,
				captionLayout: props.captionLayout,
				labels: props.labels,
				onValueChange: choose,
			})}
		</div>`;

	const placement = "bottom-start";
	const offset = 4;
	const wired = layerSurface({
		anchor: () => triggerId,
		triggerId,
		panelId: contentId,
		open: () => open(),
		onClose: () => open(false),
		placement,
		offset,
		content: panel,
		onShown: () => platform().layers?.focusIn(gridId),
	});
	if (!wired)
		floatingSurface({
			anchor: () => document.getElementById(triggerId),
			open: () => open(),
			onClose: () => open(false),
			placement,
			offset,
			// Radix's popover is not modal: focus goes in, and focus leaving it
			// closes it rather than being held.
			autoFocus: true,
			outsideFocus: true,
			// The cursor cell, not the first focusable — landing on the previous-month
			// arrow means the first arrow key pages the calendar instead of moving a
			// day, which is not what a keyboard user reaching a date grid expects.
			initialFocus: (content) => content.querySelector("[data-cursor]"),
			content: panel,
		});

	return html`<div data-slot="date-picker" class="${() => cn("inline-flex", read(props.class))}">
		<button
			type="button"
			id="${triggerId}"
			data-slot="date-picker-trigger"
			aria-haspopup="dialog"
			aria-expanded="${() => (open() ? "true" : "false")}"
			aria-controls="${() => (open() ? contentId : undefined)}"
			aria-invalid="${() => (read(props.invalid) === true ? "true" : undefined)}"
			data-placeholder="${() => (selection.current() === undefined ? "" : undefined)}"
			?disabled="${() => readOr(props.disabled, false)}"
			data-empty="${() => (selection.current() === undefined ? "true" : "false")}"
			class="${buttonVariants({
				variant: "outline",
				class:
					"w-full justify-between text-left font-normal data-[empty=true]:text-muted-foreground",
			})}"
			@click="${() => open(!open())}"
		>
			<span>${() => {
				const current = selection.current();
				return current === undefined
					? (props.placeholder ?? "Pick a date")
					: format.format(current);
			}}</span>
			${ChevronDownIcon()}
		</button>
		<input
			type="hidden"
			name="${props.name}"
			.value="${() => {
				const current = selection.current();
				return current === undefined ? "" : toISODate(current);
			}}"
		/>
	</div>`;
});

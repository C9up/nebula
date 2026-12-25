/**
 * NumberField — a number, an amount or a percentage, typed or stepped.
 *
 * shadcn has none; React Aria's `NumberField` is the model, cut down to what a
 * form needs. Each rule below is one an app re-implementing it tends to miss:
 *
 * - The number reads in the page's language, through `Intl.NumberFormat`:
 *   `1’234.50` in de-CH, `1,234.50` in en-US, `CHF 12.50`, `25%`. What is
 *   typed is read back in the same format, so a Swiss user may type `1’234.5`
 *   or `1234.5` alike. A text that reads as no number goes back to the last
 *   valid value when the field is left, rather than turning into `NaN`.
 * - It is a `spinbutton`, as the ARIA pattern has it: `aria-valuenow`, `-min`,
 *   `-max`, and `aria-valuetext` saying the formatted number ("CHF 12.50", not
 *   "12.5"). Up and Down move by `step`, Page Up and Page Down by ten steps,
 *   Home and End to the bounds. The wheel moves it only while it has the
 *   focus, so scrolling the page over a field never changes a price.
 * - The − and + buttons are greyed at the bounds and keep stepping while held.
 *   They stay out of the Tab order, as React Aria's: the arrows do the same
 *   from the field. A press keeps the focus where it was.
 * - The value is typed in edits and committed when the field is left, on
 *   Enter, and on each step: `onValueChange` hears whole numbers, never `1` on
 *   the way to `12`.
 *
 * Before the script, the server's markup is a plain `<input inputmode=
 * "decimal">` holding the raw number (`1234.5`) under `name`: it can be typed
 * into, and a classic post sends what was typed. Formatting needs the script.
 * Once it runs, the field shows the formatted number and gives `name` up to a
 * hidden input, which posts the raw value (`1234.5`, `0.25` for 25%) — never
 * the formatted text, which a server would have to parse in every language.
 * The spinbutton role and its `aria-value*` are added at the same moment: until
 * then the arrows do nothing, and the field says so by being a plain text box.
 * A number typed before the script is adopted as the field's value.
 */

import {
	component,
	effect,
	html,
	memo,
	onMount,
	onUnmount,
	signal,
	untrack,
} from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import { cn } from "../lib/cn.js";
import { fieldValue } from "../lib/events.js";
import { MinusIcon, PlusIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { accessor, type Reactive, read, readOr } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import { platform } from "../primitives/platform.js";

/** The group draws the border and the ring; the field inside is bare. */
const rootClasses =
	"group/number-field relative flex h-8 w-full min-w-0 items-center rounded-lg border border-input transition-colors outline-none has-[[data-slot=number-field-input]:focus-visible]:border-ring has-[[data-slot=number-field-input]:focus-visible]:ring-3 has-[[data-slot=number-field-input]:focus-visible]:ring-ring/50 has-[[data-slot=number-field-input][aria-invalid=true]]:border-destructive has-[[data-slot=number-field-input][aria-invalid=true]]:ring-3 has-[[data-slot=number-field-input][aria-invalid=true]]:ring-destructive/20 dark:bg-input/30 dark:has-[[data-slot=number-field-input][aria-invalid=true]]:ring-destructive/40 data-disabled:pointer-events-none data-disabled:bg-input/50 data-disabled:opacity-50 dark:data-disabled:bg-input/80";

const inputClasses =
	"h-full w-full min-w-0 flex-1 bg-transparent px-1 text-center text-base tabular-nums outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed md:text-sm";

const stepperClasses = cn(
	buttonVariants({ variant: "ghost", size: "icon-xs" }),
	"mx-1 touch-none text-muted-foreground hover:text-foreground",
);

/** How long a held button waits before it repeats, then how often it does. */
const REPEAT_DELAY = 400;
const REPEAT_INTERVAL = 60;

export interface NumberFieldProps {
	/** The field's id, which a `<label for>` names. Minted when left out. */
	id?: string;
	/** Posted with the raw value (`1234.5`). */
	name?: string;
	/**
	 * The number, controlled. `null` is an empty field; `undefined` leaves the
	 * field to itself, starting from `defaultValue`.
	 */
	value?: Reactive<number | null | undefined>;
	/** The number an uncontrolled field starts at. Default empty (`null`). */
	defaultValue?: number | null;
	min?: Reactive<number | undefined>;
	max?: Reactive<number | undefined>;
	/**
	 * How far an arrow or a button moves the number. Default `1`, or `0.01`
	 * (one percent) with `style: "percent"`. Page Up and Page Down move ten.
	 */
	step?: Reactive<number | undefined>;
	/**
	 * `Intl.NumberFormat` options: `minimumFractionDigits`, `style: "currency"`
	 * with `currency`, `style: "percent"` (the value is then a fraction: `0.25`
	 * shows `25%`), `style: "unit"` with `unit`.
	 */
	formatOptions?: Reactive<Intl.NumberFormatOptions | undefined>;
	/**
	 * The BCP 47 language the number is written in. Default the page's
	 * (`<html lang>`), then the browser's.
	 */
	locale?: Reactive<string | undefined>;
	placeholder?: Reactive<string | undefined>;
	disabled?: Reactive<boolean>;
	/** Shown and posted, but neither typed into nor stepped. */
	readonly?: Reactive<boolean>;
	required?: Reactive<boolean>;
	/** Renders `aria-invalid`, which the group's border and ring key off. */
	invalid?: Reactive<boolean>;
	/** Names the elements describing the field: its help text, its error. */
	describedBy?: Reactive<string | undefined>;
	/** The field's accessible name, for a field no `<label>` names. */
	label?: Reactive<string | undefined>;
	/** The + button's name. Default `"Increase"`. */
	incrementLabel?: Reactive<string>;
	/** The − button's name. Default `"Decrease"`. */
	decrementLabel?: Reactive<string>;
	/** Merged into the group's classes: the border is the group's. */
	class?: Reactive<string>;
	/** Merged into the text field's classes. */
	inputClass?: Reactive<string>;
	/** Each committed change: a step, a blur or Enter after typing. */
	onValueChange?: (value: number | null) => void;
	onBlur?: (event: FocusEvent) => void;
}

export const NumberField = component<NumberFieldProps>((props) => {
	const id = props.id ?? uid("number-field");
	const min = accessor(props.min, undefined);
	const max = accessor(props.max, undefined);
	const disabled = accessor(props.disabled, false);
	const readonly = accessor(props.readonly, false);
	const formatter = memo(() =>
		numberFormat(read(props.locale) ?? pageLocale(), read(props.formatOptions)),
	);
	const symbols = memo(() => numberSymbols(formatter()));
	const step = (): number => {
		const given = read(props.step);
		if (given !== undefined && given > 0) return given;
		return symbols().percent ? 0.01 : 1;
	};

	const state = controllable<number | null>({
		value: props.value,
		initial: props.defaultValue ?? null,
	});
	/** The raw number the server writes, into the field and the hidden input. */
	const initialRaw = raw(untrack(() => state.current()));
	// False on the server and during hydration, where onMount has not run.
	const mounted = signal(false);

	// Without a DOM the field's text is a signal it is bound to.
	const draft =
		platform().layers === null ? null : signal(display(state.current()));
	const drawn: { value: string } | null = draft && {
		get value() {
			return draft();
		},
		set value(text) {
			draft(text);
		},
	};
	const field = (): { value: string } | null => {
		if (drawn !== null) return drawn;
		const found = document.getElementById(id);
		return found instanceof HTMLInputElement ? found : null;
	};
	function display(value: number | null): string {
		return value === null ? "" : formatter().format(value);
	}
	/** Show the committed number, formatted. */
	function reflect(): void {
		const input = field();
		if (input !== null) input.value = display(state.current());
	}

	function clamp(value: number): number {
		const low = min();
		const high = max();
		let next = value;
		if (high !== undefined && next > high) next = high;
		if (low !== undefined && next < low) next = low;
		return next;
	}

	function commit(next: number | null): void {
		const value = next === null ? null : clamp(next);
		if (value !== state.current()) {
			state.set(value);
			props.onValueChange?.(value);
		}
		// A controlled value the caller left put: the field goes back to it.
		reflect();
	}

	/** Commit what is typed, or put the last valid number back. */
	function commitText(): void {
		const input = field();
		if (input === null) return;
		const parsed = parseNumber(input.value, symbols());
		if (parsed === undefined) reflect();
		else
			commit(
				parsed === null ? null : roundTo(parsed, symbols().fractionDigits),
			);
	}

	/**
	 * Move by `steps` steps, from what is typed if it reads as a number. Says
	 * whether the number can still move that way, for a held button.
	 */
	function stepBy(steps: number): boolean {
		const input = field();
		const typed =
			input === null ? undefined : parseNumber(input.value, symbols());
		const from = typeof typed === "number" ? typed : state.current();
		const base = min() ?? 0;
		const size = step();
		const next =
			from === null
				? clamp(0)
				: roundTo(
						stepFrom(from, size, base, steps),
						Math.max(decimalsOf(size), decimalsOf(base)),
					);
		commit(next);
		return steps > 0 ? !atMax() : !atMin();
	}

	const atMin = (): boolean => {
		const value = state.current();
		const low = min();
		return value !== null && low !== undefined && value <= low;
	};
	const atMax = (): boolean => {
		const value = state.current();
		const high = max();
		return value !== null && high !== undefined && value >= high;
	};
	const steppable = (): boolean => mounted() && !disabled() && !readonly();

	function onKeyDown(event: KeyboardEvent): void {
		if (event.key === "Enter") {
			// Committed before the form, which the same key may submit, reads it.
			commitText();
			return;
		}
		if (!steppable()) return;
		let steps = 0;
		switch (event.key) {
			case "ArrowUp":
				steps = 1;
				break;
			case "ArrowDown":
				steps = -1;
				break;
			case "PageUp":
				steps = 10;
				break;
			case "PageDown":
				steps = -10;
				break;
			case "Home": {
				const low = min();
				if (low === undefined) return;
				event.preventDefault();
				commit(low);
				return;
			}
			case "End": {
				const high = max();
				if (high === undefined) return;
				event.preventDefault();
				commit(high);
				return;
			}
			default:
				return;
		}
		event.preventDefault();
		stepBy(steps);
	}

	function onWheel(event: WheelEvent): void {
		// Only the focused field: scrolling the page over one must not change it.
		if (!steppable() || event.ctrlKey || event.deltaY === 0) return;
		if (platform().layers !== null || document.activeElement?.id !== id) return;
		event.preventDefault();
		stepBy(event.deltaY < 0 ? 1 : -1);
	}

	// A held button repeats. The press steps once at once; the click that
	// follows it is then ignored, so a click from a screen reader or a script
	// — which comes with no press — still steps once.
	let delay: ReturnType<typeof setTimeout> | undefined;
	let repeat: ReturnType<typeof setInterval> | undefined;
	let pressed = false;
	function release(): void {
		clearTimeout(delay);
		clearInterval(repeat);
		delay = undefined;
		repeat = undefined;
	}
	function press(steps: number, event: MouseEvent): void {
		if (event.button !== 0 || !steppable()) return;
		// Keeps the focus, and the caret, where they were.
		event.preventDefault();
		release();
		// At the bound the button turns disabled, and a disabled button gets no
		// click to swallow.
		pressed = stepBy(steps);
		if (!pressed) return;
		delay = setTimeout(() => {
			repeat = setInterval(() => {
				if (!stepBy(steps)) cancel();
			}, REPEAT_INTERVAL);
		}, REPEAT_DELAY);
	}
	function click(steps: number): void {
		if (pressed) {
			pressed = false;
			return;
		}
		if (steppable()) stepBy(steps);
	}
	function cancel(): void {
		release();
		pressed = false;
	}

	let stop: (() => void) | undefined;
	onMount(() => {
		// A number typed before the script, written as the server showed it
		// (`1234.5`) or in the page's format, becomes the value.
		const input = drawn === null ? field() : null;
		if (input !== null && input.value !== initialRaw) {
			const typed =
				parseRaw(input.value) ?? parseNumber(input.value, symbols());
			if (typed !== undefined) commit(typed);
		}
		mounted(true);
		stop = effect(() => {
			const value = state.current();
			formatter();
			const target = field();
			if (target !== null) target.value = display(value);
		});
	});
	onUnmount(() => {
		stop?.();
		release();
	});

	const valueNow = (): string | undefined => {
		const value = state.current();
		return mounted() && value !== null ? String(value) : undefined;
	};

	const stepper = (steps: number) => {
		const increment = steps > 0;
		return html`<button
			type="button"
			data-slot="${increment ? "number-field-increment" : "number-field-decrement"}"
			tabindex="-1"
			aria-controls="${id}"
			aria-label="${() =>
				increment
					? readOr(props.incrementLabel, "Increase")
					: readOr(props.decrementLabel, "Decrease")}"
			?disabled="${() => !steppable() || (increment ? atMax() : atMin())}"
			class="${stepperClasses}"
			@pointerdown="${(event: MouseEvent) => press(steps, event)}"
			@pointerup="${release}"
			@pointerleave="${cancel}"
			@pointercancel="${cancel}"
			@contextmenu="${(event: Event) => event.preventDefault()}"
			@click="${() => click(steps)}"
		>${increment ? PlusIcon() : MinusIcon()}</button>`;
	};

	return html`<div
		data-slot="number-field"
		data-disabled="${() => (disabled() ? "true" : undefined)}"
		data-readonly="${() => (readonly() ? "true" : undefined)}"
		class="${() => cn(rootClasses, read(props.class))}"
	>${stepper(-1)}<input
			data-slot="number-field-input"
			id="${id}"
			name="${() => (mounted() ? undefined : props.name)}"
			type="text"
			inputmode="decimal"
			autocomplete="off"
			autocorrect="off"
			spellcheck="false"
			value="${draft ?? initialRaw}"
			role="${() => (mounted() ? "spinbutton" : undefined)}"
			aria-valuenow="${valueNow}"
			aria-valuemin="${() => (mounted() ? min() : undefined)}"
			aria-valuemax="${() => (mounted() ? max() : undefined)}"
			aria-valuetext="${() => {
				const value = state.current();
				return mounted() && value !== null ? display(value) : undefined;
			}}"
			aria-invalid="${() => (read(props.invalid) === true ? "true" : undefined)}"
			aria-describedby="${accessor(props.describedBy, undefined)}"
			aria-label="${accessor(props.label, undefined)}"
			placeholder="${accessor(props.placeholder, undefined)}"
			?disabled="${disabled}"
			?readonly="${readonly}"
			?required="${accessor(props.required, false)}"
			class="${() => cn(inputClasses, read(props.inputClass))}"
			@input="${draft === null ? undefined : (event: Event) => void draft(fieldValue(event))}"
			@keydown="${onKeyDown}"
			@wheel="${onWheel}"
			@blur="${(event: FocusEvent) => {
				commitText();
				props.onBlur?.(event);
			}}"
		/>${stepper(1)}<input
			type="hidden"
			data-slot="number-field-value"
			name="${props.name}"
			value="${initialRaw}"
			.value="${() => raw(state.current())}"
			?disabled="${() => !mounted() || disabled()}"
		/></div>`;
});

/** The raw number a form posts: `1234.5`, or nothing for an empty field. */
function raw(value: number | null): string {
	return value === null ? "" : String(value);
}

/** The page's language, then the browser's; the runtime's on the server. */
function pageLocale(): string | undefined {
	if (typeof document !== "undefined") {
		const lang = document.documentElement.lang;
		if (lang !== "") return lang;
	}
	return typeof navigator === "undefined" ? undefined : navigator.language;
}

/** A formatter, falling back when the language or the options are refused. */
function numberFormat(
	locale: string | undefined,
	options: Intl.NumberFormatOptions | undefined,
): Intl.NumberFormat {
	try {
		return new Intl.NumberFormat(locale, options);
	} catch {
		try {
			return new Intl.NumberFormat(undefined, options);
		} catch {
			return new Intl.NumberFormat();
		}
	}
}

interface NumberSymbols {
	readonly decimal: string;
	readonly group: string | undefined;
	/** Currency, percent sign, unit: text around the number, skipped. */
	readonly affixes: readonly string[];
	/** The value is a fraction shown multiplied by a hundred. */
	readonly percent: boolean;
	/** The fraction digits the format shows, which a typed number is cut to. */
	readonly fractionDigits: number | undefined;
}

const AFFIX_PARTS = new Set([
	"currency",
	"percentSign",
	"unit",
	"literal",
	"compact",
]);

/** What a formatter writes around and inside its digits. */
function numberSymbols(format: Intl.NumberFormat): NumberSymbols {
	const options = format.resolvedOptions();
	const percent = options.style === "percent";
	// The same language and style, forced to show a fraction and groups, so
	// both separators appear. Only the options that change the symbols are
	// carried over: the rounding ones can conflict with a forced fraction.
	const probe = numberFormat(options.locale, {
		style: options.style,
		currency: options.currency,
		currencyDisplay: options.currencyDisplay,
		unit: options.unit,
		unitDisplay: options.unitDisplay,
		numberingSystem: options.numberingSystem,
		minimumFractionDigits: 1,
		maximumFractionDigits: 1,
		useGrouping: true,
	});
	const parts = [
		...probe.formatToParts(-12345.6),
		...format.formatToParts(12345.6),
	];
	let decimal = ".";
	let group: string | undefined;
	const affixes = new Set<string>();
	for (const part of parts) {
		if (part.type === "decimal") decimal = part.value;
		else if (part.type === "group") group = part.value;
		else if (AFFIX_PARTS.has(part.type) && part.value.trim() !== "")
			affixes.add(part.value.trim().toLowerCase());
	}
	if (options.currency !== undefined)
		affixes.add(options.currency.toLowerCase());
	const fraction = options.maximumFractionDigits;
	return {
		decimal,
		group,
		// The longest first, so `CHF` goes before a `C` some unit might hold.
		affixes: [...affixes].sort((a, b) => b.length - a.length),
		percent,
		fractionDigits:
			fraction === undefined ? undefined : fraction + (percent ? 2 : 0),
	};
}

const DIGIT = /[0-9]/;
const SPACE = /\s/;

/**
 * Read a number written in a format: `1’234.5`, `CHF 12.50`, `25 %`.
 *
 * `null` for an empty text, `undefined` for one that is no number. Groups may
 * be written with any space or an apostrophe, whatever the format's own; a
 * `.` or a `,` that is neither of the format's separators is taken as the
 * decimal point, so `12.5` still reads in French.
 */
function parseNumber(
	text: string,
	symbols: NumberSymbols,
): number | null | undefined {
	// Lower case, so `chf` is skipped as `CHF` is; digits are untouched.
	let rest = text.toLowerCase();
	for (const affix of symbols.affixes) rest = rest.split(affix).join(" ");
	rest = rest.trim();
	if (rest === "") return null;
	let digits = "";
	let point = false;
	let negative = false;
	for (const character of rest) {
		if (DIGIT.test(character)) {
			digits += character;
		} else if (
			character === symbols.decimal ||
			((character === "." || character === ",") && character !== symbols.group)
		) {
			if (point) return undefined;
			point = true;
			digits += ".";
		} else if (character === "-" || character === "−") {
			if (negative || digits !== "") return undefined;
			negative = true;
		} else if (!isSeparator(character, symbols.group)) {
			return undefined;
		}
	}
	if (digits === "" || digits === ".") return undefined;
	const value = Number(digits);
	if (!Number.isFinite(value)) return undefined;
	const signed = negative ? -value : value;
	return symbols.percent ? Number((signed / 100).toPrecision(15)) : signed;
}

/** A group separator, the format's own or one a person may type for it. */
function isSeparator(character: string, group: string | undefined): boolean {
	return (
		character === group ||
		character === "'" ||
		character === "’" ||
		character === "+" ||
		SPACE.test(character)
	);
}

const RAW = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

/** A number as a form posts it, `1234.5`: what the server's markup holds. */
function parseRaw(text: string): number | null | undefined {
	const trimmed = text.trim();
	if (trimmed === "") return null;
	return RAW.test(trimmed) ? Number(trimmed) : undefined;
}

/** How many decimals a number is written with: `0.05` has two. */
function decimalsOf(value: number): number {
	if (Number.isInteger(value)) return 0;
	const [mantissa = "", exponent] = value.toString().split("e");
	const decimals = (mantissa.split(".")[1] ?? "").length;
	return Math.max(0, decimals - Number(exponent ?? 0));
}

/** Rounded to `digits` decimals, which drops the float noise of `0.1 + 0.2`. */
function roundTo(value: number, digits: number | undefined): number {
	if (digits === undefined) return value;
	return Number(value.toFixed(Math.min(Math.max(digits, 0), 100)));
}

/**
 * `steps` steps from `value`, on the grid that starts at `base`. A number off
 * the grid goes to the next mark that way first: 1.3 steps up to 2, down to 1.
 */
function stepFrom(
	value: number,
	step: number,
	base: number,
	steps: number,
): number {
	const position = (value - base) / step;
	const nearest = Math.round(position);
	const aligned = Math.abs(position - nearest) < 1e-7;
	const from = aligned
		? nearest
		: steps > 0
			? Math.floor(position)
			: Math.ceil(position);
	return base + (from + steps) * step;
}

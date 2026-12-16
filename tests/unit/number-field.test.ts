/**
 * NumberField: the number in the page's format, the spinbutton keys, the
 * buttons that repeat while held, the raw value a form posts, and the server's
 * markup working before the script.
 */

import {
	form,
	html,
	hydrate,
	renderToString,
	resetIds,
	signal,
	type TemplateResult,
} from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldLabel,
	fieldIds,
} from "../../src/molecules/Field.js";
import {
	NumberField,
	type NumberFieldProps,
} from "../../src/molecules/NumberField.js";
import { mount, press } from "./helpers.js";

afterEach(() => {
	vi.useRealTimers();
	document.body.innerHTML = "";
	document.documentElement.lang = "";
});

function element<T extends Element>(
	selector: string,
	type: new () => T,
	root: ParentNode = document,
): T {
	const found = root.querySelector(selector);
	if (!(found instanceof type)) throw new Error(`no ${selector}`);
	return found;
}

const field = (): HTMLInputElement =>
	element("[data-slot=number-field-input]", HTMLInputElement);
const hidden = (): HTMLInputElement =>
	element("[data-slot=number-field-value]", HTMLInputElement);
const increment = (): HTMLButtonElement =>
	element("[data-slot=number-field-increment]", HTMLButtonElement);
const decrement = (): HTMLButtonElement =>
	element("[data-slot=number-field-decrement]", HTMLButtonElement);

/**
 * de-CH's group separator as this runtime's ICU data writes it: `’` in some
 * Node versions, `'` in others. The field writes whatever Intl gives.
 */
function deChGroup(): string {
	const group = new Intl.NumberFormat("de-CH")
		.formatToParts(1234)
		.find((part) => part.type === "group");
	if (group === undefined) throw new Error("de-CH writes no group separator");
	return group.value;
}

/** `1’234.50` with de-CH's group separator of this runtime. */
const deCh = (text: string): string => text.replaceAll("’", deChGroup());

function numberField(props: NumberFieldProps) {
	return mount(html`<form>${NumberField({ name: "amount", ...props })}</form>`);
}

/** Type a text into the field and leave it. */
function typeAndLeave(text: string): void {
	const input = field();
	input.focus();
	input.value = text;
	input.dispatchEvent(new Event("input", { bubbles: true }));
	input.blur();
}

function key(name: string): KeyboardEvent {
	const event = press(name, { cancelable: true });
	field().dispatchEvent(event);
	return event;
}

function pointer(type: string, target: Element): void {
	target.dispatchEvent(
		new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }),
	);
}

describe("NumberField > the page's format", () => {
	it("writes the number as de-CH and en-US do", () => {
		numberField({
			defaultValue: 1234.5,
			locale: "de-CH",
			formatOptions: { minimumFractionDigits: 2 },
		});
		expect(field().value).toBe(deCh("1’234.50"));
		document.body.innerHTML = "";
		numberField({
			defaultValue: 1234.5,
			locale: "en-US",
			formatOptions: { minimumFractionDigits: 2 },
		});
		expect(field().value).toBe("1,234.50");
	});

	it("takes the page's language when given none", () => {
		document.documentElement.lang = "de-CH";
		numberField({ defaultValue: 1234.5 });
		expect(field().value).toBe(deCh("1’234.5"));
	});

	it("reads back what is typed in that format, with any group separator", () => {
		const changes: (number | null)[] = [];
		numberField({
			locale: "de-CH",
			formatOptions: { minimumFractionDigits: 2 },
			onValueChange: (value) => changes.push(value),
		});
		typeAndLeave("1’234.5");
		expect(hidden().value).toBe("1234.5");
		expect(field().value).toBe(deCh("1’234.50"));
		typeAndLeave("2'000");
		expect(hidden().value).toBe("2000");
		typeAndLeave("3 000,25");
		expect(hidden().value).toBe("3000.25");
		expect(changes).toEqual([1234.5, 2000, 3000.25]);
	});

	it("reads en-US and fr-CH as they are written", () => {
		numberField({ locale: "en-US" });
		typeAndLeave("1,234.5");
		expect(hidden().value).toBe("1234.5");
		document.body.innerHTML = "";
		numberField({ locale: "fr-CH" });
		typeAndLeave("1 234,5");
		expect(hidden().value).toBe("1234.5");
		expect(field().value).toBe(new Intl.NumberFormat("fr-CH").format(1234.5));
	});

	it("puts the last valid number back when the text is no number", () => {
		const changes: (number | null)[] = [];
		numberField({
			defaultValue: 12,
			locale: "en-US",
			onValueChange: (value) => changes.push(value),
		});
		typeAndLeave("12abc");
		expect(field().value).toBe("12");
		expect(hidden().value).toBe("12");
		typeAndLeave("1.2.3");
		expect(field().value).toBe("12");
		expect(changes).toEqual([]);
	});

	it("empties to null, and posts nothing", () => {
		const changes: (number | null)[] = [];
		numberField({
			defaultValue: 12,
			onValueChange: (value) => changes.push(value),
		});
		typeAndLeave("");
		expect(changes).toEqual([null]);
		expect(hidden().value).toBe("");
		expect(field().hasAttribute("aria-valuenow")).toBe(false);
	});

	it("keeps a typed number inside the bounds, cut to the format's decimals", () => {
		numberField({
			min: 0,
			max: 100,
			locale: "en-US",
			formatOptions: { maximumFractionDigits: 2 },
		});
		typeAndLeave("250");
		expect(hidden().value).toBe("100");
		typeAndLeave("-4");
		expect(hidden().value).toBe("0");
		typeAndLeave("3.14159");
		expect(hidden().value).toBe("3.14");
	});

	it("commits on Enter, before the form reads it", () => {
		numberField({ locale: "en-US" });
		const input = field();
		input.focus();
		input.value = "42";
		key("Enter");
		expect(hidden().value).toBe("42");
	});

	it("shows and reads an amount in CHF", () => {
		numberField({
			defaultValue: 12.5,
			locale: "fr-CH",
			formatOptions: { style: "currency", currency: "CHF" },
		});
		const shown = new Intl.NumberFormat("fr-CH", {
			style: "currency",
			currency: "CHF",
		}).format(12.5);
		expect(field().value).toBe(shown);
		expect(field().getAttribute("aria-valuetext")).toBe(shown);
		typeAndLeave("CHF 20.75");
		expect(hidden().value).toBe("20.75");
		typeAndLeave("chf 8");
		expect(hidden().value).toBe("8");
	});

	it("keeps a percentage as a fraction, stepping by one percent", () => {
		numberField({
			defaultValue: 0.25,
			locale: "en-US",
			formatOptions: { style: "percent" },
		});
		expect(field().value).toBe("25%");
		expect(hidden().value).toBe("0.25");
		key("ArrowUp");
		expect(hidden().value).toBe("0.26");
		typeAndLeave("40 %");
		expect(hidden().value).toBe("0.4");
		typeAndLeave("12.5");
		expect(hidden().value).toBe("0.13");
	});

	it("follows a controlled value", () => {
		const value = signal<number | null>(5);
		numberField({ value, locale: "en-US" });
		expect(field().value).toBe("5");
		value(1500);
		expect(field().value).toBe("1,500");
		expect(hidden().value).toBe("1500");
		expect(field().getAttribute("aria-valuenow")).toBe("1500");
	});

	it("goes back to a controlled value the caller left put", () => {
		numberField({ value: 5, locale: "en-US" });
		typeAndLeave("9");
		expect(field().value).toBe("5");
		key("ArrowUp");
		expect(field().value).toBe("5");
	});
});

describe("NumberField > spinbutton", () => {
	it("is a spinbutton carrying its value, bounds and spoken text", () => {
		numberField({
			defaultValue: 1234.5,
			min: 0,
			max: 5000,
			locale: "de-CH",
			formatOptions: { minimumFractionDigits: 2 },
		});
		const input = field();
		expect(input.getAttribute("role")).toBe("spinbutton");
		expect(input.getAttribute("inputmode")).toBe("decimal");
		expect(input.getAttribute("aria-valuenow")).toBe("1234.5");
		expect(input.getAttribute("aria-valuemin")).toBe("0");
		expect(input.getAttribute("aria-valuemax")).toBe("5000");
		expect(input.getAttribute("aria-valuetext")).toBe(deCh("1’234.50"));
	});

	it("steps with the arrows, ten steps with the page keys, to the bounds with Home and End", () => {
		numberField({ defaultValue: 10, min: 0, max: 100, step: 2 });
		const up = key("ArrowUp");
		expect(up.defaultPrevented).toBe(true);
		expect(hidden().value).toBe("12");
		key("ArrowDown");
		key("ArrowDown");
		expect(hidden().value).toBe("8");
		key("PageUp");
		expect(hidden().value).toBe("28");
		key("PageDown");
		expect(hidden().value).toBe("8");
		key("End");
		expect(hidden().value).toBe("100");
		key("ArrowUp");
		expect(hidden().value).toBe("100");
		key("Home");
		expect(hidden().value).toBe("0");
		key("PageDown");
		expect(hidden().value).toBe("0");
	});

	it("leaves Home and End to the caret when there is no bound", () => {
		numberField({ defaultValue: 3 });
		expect(key("Home").defaultPrevented).toBe(false);
		expect(key("End").defaultPrevented).toBe(false);
		expect(hidden().value).toBe("3");
	});

	it("steps from what is typed, onto the step's grid, without float noise", () => {
		numberField({ defaultValue: 0.1, step: 0.1, locale: "en-US" });
		key("ArrowUp");
		key("ArrowUp");
		expect(hidden().value).toBe("0.3");
		const input = field();
		input.value = "1.25";
		key("ArrowUp");
		expect(hidden().value).toBe("1.3");
		input.value = "1.25";
		key("ArrowDown");
		expect(hidden().value).toBe("1.2");
	});

	it("starts an empty field at zero, kept inside the bounds", () => {
		numberField({ min: 5, max: 10 });
		key("ArrowUp");
		expect(hidden().value).toBe("5");
	});

	it("turns with the wheel only while it has the focus", () => {
		numberField({ defaultValue: 5 });
		const wheel = (deltaY: number): WheelEvent => {
			const event = new WheelEvent("wheel", {
				deltaY,
				bubbles: true,
				cancelable: true,
			});
			field().dispatchEvent(event);
			return event;
		};
		const unfocused = wheel(-100);
		expect(unfocused.defaultPrevented).toBe(false);
		expect(hidden().value).toBe("5");
		field().focus();
		const focused = wheel(-100);
		expect(focused.defaultPrevented).toBe(true);
		expect(hidden().value).toBe("6");
		wheel(100);
		wheel(100);
		expect(hidden().value).toBe("4");
	});
});

describe("NumberField > the buttons", () => {
	it("step once per press, and once per click with no press", () => {
		numberField({ defaultValue: 5 });
		const plus = increment();
		pointer("pointerdown", plus);
		pointer("pointerup", plus);
		plus.click();
		expect(hidden().value).toBe("6");
		// A screen reader's or a script's click comes with no press.
		plus.click();
		expect(hidden().value).toBe("7");
		decrement().click();
		expect(hidden().value).toBe("6");
	});

	it("are greyed at the bounds", () => {
		numberField({ defaultValue: 1, min: 0, max: 2 });
		expect(decrement().disabled).toBe(false);
		decrement().click();
		expect(decrement().disabled).toBe(true);
		expect(increment().disabled).toBe(false);
		key("End");
		expect(increment().disabled).toBe(true);
	});

	it("keep stepping while held, until the bound or the release", () => {
		vi.useFakeTimers();
		numberField({ defaultValue: 0, max: 20 });
		const plus = increment();
		pointer("pointerdown", plus);
		expect(hidden().value).toBe("1");
		vi.advanceTimersByTime(399);
		expect(hidden().value).toBe("1");
		vi.advanceTimersByTime(1 + 60 * 3);
		expect(hidden().value).toBe("4");
		pointer("pointerup", plus);
		vi.advanceTimersByTime(1000);
		expect(hidden().value).toBe("4");
		pointer("pointerdown", plus);
		vi.advanceTimersByTime(5000);
		expect(hidden().value).toBe("20");
		expect(plus.disabled).toBe(true);
	});

	it("keep the focus in the field and stay out of the Tab order", () => {
		numberField({ defaultValue: 0 });
		const plus = increment();
		expect(plus.getAttribute("tabindex")).toBe("-1");
		expect(plus.getAttribute("type")).toBe("button");
		expect(plus.getAttribute("aria-controls")).toBe(field().id);
		const down = new MouseEvent("pointerdown", {
			bubbles: true,
			cancelable: true,
			button: 0,
		});
		plus.dispatchEvent(down);
		expect(down.defaultPrevented).toBe(true);
	});

	it("are named Increase and Decrease, or what is given", () => {
		numberField({});
		expect(increment().getAttribute("aria-label")).toBe("Increase");
		expect(decrement().getAttribute("aria-label")).toBe("Decrease");
		document.body.innerHTML = "";
		numberField({ incrementLabel: "Augmenter", decrementLabel: "Diminuer" });
		expect(increment().getAttribute("aria-label")).toBe("Augmenter");
		expect(decrement().getAttribute("aria-label")).toBe("Diminuer");
	});
});

describe("NumberField > disabled and read-only", () => {
	it("disabled: nothing steps and nothing is posted", () => {
		numberField({ defaultValue: 3, disabled: true });
		expect(field().disabled).toBe(true);
		expect(hidden().disabled).toBe(true);
		expect(increment().disabled).toBe(true);
		key("ArrowUp");
		expect(hidden().value).toBe("3");
		const root = element("[data-slot=number-field]", HTMLDivElement);
		expect(root.dataset.disabled).toBe("true");
	});

	it("read-only: shown and posted, but not stepped", () => {
		numberField({ defaultValue: 3, readonly: true });
		expect(field().readOnly).toBe(true);
		expect(hidden().disabled).toBe(false);
		expect(increment().disabled).toBe(true);
		expect(decrement().disabled).toBe(true);
		key("ArrowUp");
		expect(hidden().value).toBe("3");
	});
});

describe("NumberField > in a form", () => {
	it("posts the raw value under its name through the hidden input", () => {
		const view = numberField({
			defaultValue: 1234.5,
			locale: "de-CH",
			formatOptions: { minimumFractionDigits: 2 },
		});
		const posted = new FormData(element("form", HTMLFormElement, view.host));
		expect(posted.getAll("amount")).toEqual(["1234.5"]);
		expect(field().hasAttribute("name")).toBe(false);
		expect(hidden().type).toBe("hidden");
	});

	it("is labelled, described and failed by a Field, and writes an Aurora form", () => {
		const initial: { quantity: number | null } = { quantity: 1 };
		const order = form({
			initial,
			validate: (values) =>
				values.quantity === null ? { quantity: "Required" } : {},
			submit: async () => {},
		});
		const quantity = order.field("quantity");
		const ids = fieldIds();
		mount(
			Field({
				ids,
				children: () =>
					html`${FieldLabel({ children: "Quantity" })}${NumberField({
						id: ids.control,
						name: "quantity",
						min: 0,
						describedBy: ids.describedBy,
						invalid: () => quantity.error() !== null,
						value: () => quantity.value(),
						onValueChange: (value) => quantity.set(value),
						onBlur: () => quantity.markTouched(),
					})}${FieldDescription({ children: "How many." })}${FieldError({
						children: () => quantity.error() ?? undefined,
					})}`,
			}),
		);
		const label = element("label", HTMLLabelElement);
		expect(label.htmlFor).toBe(field().id);
		expect(field().getAttribute("aria-describedby")).toBe(ids.describedBy);
		key("ArrowUp");
		expect(order.values().quantity).toBe(2);
		typeAndLeave("");
		expect(order.values().quantity).toBe(null);
		expect(quantity.touched()).toBe(true);
		expect(order.validate()).toBe(false);
		expect(field().getAttribute("aria-invalid")).toBe("true");
		expect(element("[data-slot=field-error]", HTMLDivElement).textContent).toBe(
			"Required",
		);
	});
});

describe("NumberField > before the script", () => {
	function serverThenHydrate(
		page: () => TemplateResult,
		before: (host: HTMLElement) => void = () => {},
	): HTMLElement {
		const host = document.createElement("div");
		document.body.appendChild(host);
		resetIds();
		host.innerHTML = renderToString(page());
		before(host);
		hydrate(host, page);
		return host;
	}

	const page = (): TemplateResult =>
		html`<form>${NumberField({
			name: "amount",
			defaultValue: 1234.5,
			min: 0,
			locale: "de-CH",
			formatOptions: { minimumFractionDigits: 2 },
		})}</form>`;

	it("renders a plain decimal field posting the raw number", () => {
		const host = document.createElement("div");
		document.body.appendChild(host);
		host.innerHTML = renderToString(page());
		const input = element("[data-slot=number-field-input]", HTMLInputElement);
		expect(input.getAttribute("inputmode")).toBe("decimal");
		expect(input.getAttribute("type")).toBe("text");
		expect(input.value).toBe("1234.5");
		expect(input.getAttribute("role")).toBe(null);
		expect(input.hasAttribute("aria-valuenow")).toBe(false);
		expect(input.disabled).toBe(false);
		// The buttons need the script: greyed until it runs.
		expect(
			element("[data-slot=number-field-increment]", HTMLButtonElement).disabled,
		).toBe(true);
		const posted = new FormData(element("form", HTMLFormElement, host));
		expect(posted.getAll("amount")).toEqual(["1234.5"]);
		expect(host.innerHTML).not.toMatch(/\sstyle=/);
	});

	it("adopts the number typed before the script, and formats it", () => {
		const changes: (number | null)[] = [];
		const host = serverThenHydrate(
			() =>
				html`<form>${NumberField({
					name: "amount",
					defaultValue: 1234.5,
					locale: "de-CH",
					formatOptions: { minimumFractionDigits: 2 },
					onValueChange: (value) => changes.push(value),
				})}</form>`,
			(root) => {
				element(
					"[data-slot=number-field-input]",
					HTMLInputElement,
					root,
				).value = "99.5";
			},
		);
		expect(field().value).toBe("99.50");
		expect(field().getAttribute("role")).toBe("spinbutton");
		expect(changes).toEqual([99.5]);
		const posted = new FormData(element("form", HTMLFormElement, host));
		expect(posted.getAll("amount")).toEqual(["99.5"]);
	});

	it("formats the server's number once hydrated, the name moved to the hidden input", () => {
		const host = serverThenHydrate(page);
		expect(field().value).toBe(deCh("1’234.50"));
		expect(field().hasAttribute("name")).toBe(false);
		expect(increment().disabled).toBe(false);
		const posted = new FormData(element("form", HTMLFormElement, host));
		expect(posted.getAll("amount")).toEqual(["1234.5"]);
	});
});

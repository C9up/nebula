/**
 * TimeField: segments in the locale's order, the spinbutton keyboard, the
 * value a form posts, and the native input a page shows before its script.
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
	FieldLabel,
	fieldIds,
} from "../../src/molecules/Field.js";
import {
	formatTime,
	localeHourCycle,
	parseTime,
	TimeField,
	type TimeFieldProps,
} from "../../src/molecules/TimeField.js";
import { mount, press } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

function show(props: TimeFieldProps): HTMLElement {
	return mount(TimeField(props)).host;
}

function segments(host: ParentNode): HTMLInputElement[] {
	return [
		...host.querySelectorAll<HTMLInputElement>(
			"[data-slot=time-field-segment]",
		),
	];
}

function segment(host: ParentNode, type: string): HTMLInputElement {
	const found = host.querySelector(`[data-segment="${type}"]`);
	if (!(found instanceof HTMLInputElement)) throw new Error(`no ${type}`);
	return found;
}

function hidden(host: ParentNode): HTMLInputElement {
	const found = host.querySelector("input[type=hidden]");
	if (!(found instanceof HTMLInputElement)) throw new Error("no hidden input");
	return found;
}

/** Focus a segment and press keys on it, one after the other. */
function typeInto(target: HTMLInputElement, ...keys: string[]): void {
	target.focus();
	for (const key of keys) {
		const active = document.activeElement ?? target;
		active.dispatchEvent(press(key));
	}
}

describe("parseTime and formatTime", () => {
	it("reads HH:mm and HH:mm:ss, and refuses what is not a time", () => {
		expect(parseTime("09:05")).toEqual({ hours: 9, minutes: 5, seconds: 0 });
		expect(parseTime("23:59:30")).toEqual({
			hours: 23,
			minutes: 59,
			seconds: 30,
		});
		expect(parseTime("24:00")).toBeUndefined();
		expect(parseTime("9h05")).toBeUndefined();
		expect(parseTime("")).toBeUndefined();
	});

	it("writes a 24-hour time, with seconds on request", () => {
		const time = { hours: 7, minutes: 3, seconds: 9 };
		expect(formatTime(time, false)).toBe("07:03");
		expect(formatTime(time, true)).toBe("07:03:09");
	});

	it("knows the locale's clock", () => {
		expect(localeHourCycle("en-US")).toBe(12);
		expect(localeHourCycle("fr-CH")).toBe(24);
	});
});

describe("TimeField > segments", () => {
	it("follows a 12-hour locale: hour, minute, then AM/PM", () => {
		const host = show({ locale: "en-US", defaultValue: "14:05" });
		expect(segments(host).map((input) => input.dataset.segment)).toEqual([
			"hour",
			"minute",
			"dayPeriod",
		]);
		expect(segments(host).map((input) => input.value)).toEqual([
			"02",
			"05",
			"PM",
		]);
		expect(segment(host, "hour").getAttribute("aria-valuemin")).toBe("1");
		expect(segment(host, "hour").getAttribute("aria-valuemax")).toBe("12");
	});

	it("follows a 24-hour locale, with no AM/PM", () => {
		const host = show({ locale: "fr-CH", defaultValue: "14:05" });
		expect(segments(host).map((input) => input.value)).toEqual(["14", "05"]);
		expect(segment(host, "hour").getAttribute("aria-valuemax")).toBe("23");
	});

	it("puts AM/PM first where the locale does", () => {
		const host = show({ locale: "ko-KR", hourCycle: 12 });
		expect(segments(host)[0]?.dataset.segment).toBe("dayPeriod");
	});

	it("lets hourCycle overrule the locale", () => {
		const host = show({
			locale: "en-US",
			hourCycle: 24,
			defaultValue: "14:05",
		});
		expect(segments(host).map((input) => input.value)).toEqual(["14", "05"]);
		const french = show({ locale: "fr-CH", hourCycle: 12 });
		expect(segments(french).map((input) => input.dataset.segment)).toContain(
			"dayPeriod",
		);
	});

	it("adds the seconds with granularity second", () => {
		const host = show({
			locale: "fr-CH",
			granularity: "second",
			defaultValue: "08:09:10",
		});
		expect(segments(host).map((input) => input.value)).toEqual([
			"08",
			"09",
			"10",
		]);
		expect(hidden(host).value).toBe("08:09:10");
	});

	it("draws the locale's separators as text, so the time reads as one", () => {
		const host = show({ locale: "en-US" });
		const literals = [
			...host.querySelectorAll("[data-slot=time-field-group] > span"),
		].map((span) => span.textContent);
		expect(literals[0]).toBe(":");
		expect(literals[1]?.trim()).toBe("");
	});

	it("makes every segment a named spinbutton, empty until filled", () => {
		const host = show({ locale: "fr-CH" });
		for (const input of segments(host)) {
			expect(input.getAttribute("role")).toBe("spinbutton");
			expect(input.getAttribute("aria-valuetext")).toBe("Empty");
			expect(input.hasAttribute("aria-valuenow")).toBe(false);
		}
		expect(
			segments(host).map((input) => input.getAttribute("aria-label")),
		).toEqual(["Hour", "Minute"]);
	});

	it("takes its segment names from labels", () => {
		const host = show({
			locale: "fr-CH",
			granularity: "second",
			labels: {
				hour: "Heures",
				minute: "Minutes",
				second: "Secondes",
				empty: "Vide",
			},
		});
		expect(
			segments(host).map((input) => input.getAttribute("aria-label")),
		).toEqual(["Heures", "Minutes", "Secondes"]);
		expect(segment(host, "hour").getAttribute("aria-valuetext")).toBe("Vide");
	});
});

describe("TimeField > keyboard", () => {
	it("steps a segment with the arrows, wrapping round", () => {
		const host = show({ locale: "fr-CH", defaultValue: "23:59" });
		typeInto(segment(host, "hour"), "ArrowUp");
		expect(segment(host, "hour").value).toBe("00");
		typeInto(segment(host, "minute"), "ArrowUp");
		expect(segment(host, "minute").value).toBe("00");
		typeInto(segment(host, "minute"), "ArrowDown");
		expect(segment(host, "minute").value).toBe("59");
		expect(hidden(host).value).toBe("00:59");
	});

	it("moves the minutes by step", () => {
		const host = show({ locale: "fr-CH", defaultValue: "10:07", step: 15 });
		typeInto(segment(host, "minute"), "ArrowUp");
		expect(segment(host, "minute").value).toBe("15");
		typeInto(segment(host, "minute"), "ArrowDown", "ArrowDown");
		expect(segment(host, "minute").value).toBe("45");
	});

	it("starts an empty segment at its first value, or its last going down", () => {
		const host = show({ locale: "en-US" });
		typeInto(segment(host, "hour"), "ArrowUp");
		expect(segment(host, "hour").value).toBe("01");
		typeInto(segment(host, "minute"), "ArrowDown");
		expect(segment(host, "minute").value).toBe("59");
	});

	it("fills a segment from typed digits and moves on", () => {
		const onValueChange = vi.fn<(value: string) => void>();
		const host = show({ locale: "fr-CH", onValueChange });
		typeInto(segment(host, "hour"), "1", "4");
		expect(segment(host, "hour").value).toBe("14");
		expect(document.activeElement).toBe(segment(host, "minute"));
		typeInto(segment(host, "minute"), "3", "0");
		expect(hidden(host).value).toBe("14:30");
		expect(onValueChange).toHaveBeenLastCalledWith("14:30");
	});

	it("moves on at once when no further digit could follow", () => {
		const host = show({ locale: "fr-CH" });
		typeInto(segment(host, "hour"), "3");
		expect(segment(host, "hour").value).toBe("03");
		expect(document.activeElement).toBe(segment(host, "minute"));
		typeInto(segment(host, "minute"), "7");
		expect(segment(host, "minute").value).toBe("07");
	});

	it("chooses AM or PM from a letter, and the value stays on 24 hours", () => {
		const host = show({ locale: "en-US" });
		typeInto(segment(host, "hour"), "0", "9");
		typeInto(segment(host, "minute"), "1", "5");
		expect(hidden(host).value).toBe("");
		typeInto(segment(host, "dayPeriod"), "p");
		expect(segment(host, "dayPeriod").value).toBe("PM");
		expect(hidden(host).value).toBe("21:15");
		typeInto(segment(host, "dayPeriod"), "ArrowUp");
		expect(hidden(host).value).toBe("09:15");
	});

	it("reads 12 AM as midnight and 12 PM as noon", () => {
		const host = show({ locale: "en-US", defaultValue: "00:30" });
		expect(segment(host, "hour").value).toBe("12");
		expect(segment(host, "dayPeriod").value).toBe("AM");
		typeInto(segment(host, "dayPeriod"), "p");
		expect(hidden(host).value).toBe("12:30");
	});

	it("empties a segment on Backspace, then goes back to the previous one", () => {
		const onValueChange = vi.fn<(value: string) => void>();
		const host = show({
			locale: "fr-CH",
			defaultValue: "14:30",
			onValueChange,
		});
		typeInto(segment(host, "minute"), "Backspace");
		expect(segment(host, "minute").value).toBe("");
		expect(hidden(host).value).toBe("");
		expect(onValueChange).toHaveBeenLastCalledWith("");
		document.activeElement?.dispatchEvent(press("Backspace"));
		expect(document.activeElement).toBe(segment(host, "hour"));
	});

	it("moves between segments with Left and Right", () => {
		const host = show({ locale: "fr-CH" });
		typeInto(segment(host, "hour"), "ArrowRight");
		expect(document.activeElement).toBe(segment(host, "minute"));
		document.activeElement?.dispatchEvent(press("ArrowLeft"));
		expect(document.activeElement).toBe(segment(host, "hour"));
	});

	it("leaves a read-only field as it is", () => {
		const host = show({
			locale: "fr-CH",
			defaultValue: "10:00",
			readonly: true,
		});
		typeInto(segment(host, "hour"), "ArrowUp", "5");
		expect(hidden(host).value).toBe("10:00");
	});

	it("takes digits a phone keyboard sends without a keydown", () => {
		const host = show({ locale: "fr-CH" });
		const hour = segment(host, "hour");
		hour.focus();
		hour.value = "8";
		hour.dispatchEvent(
			new InputEvent("input", {
				data: "8",
				inputType: "insertText",
				bubbles: true,
			}),
		);
		expect(segment(host, "hour").value).toBe("08");
	});

	it("fills every segment from a pasted time", () => {
		const host = show({ locale: "fr-CH" });
		const event = new Event("paste", { bubbles: true, cancelable: true });
		Object.defineProperty(event, "clipboardData", {
			value: { getData: () => "17:45" },
		});
		segment(host, "hour").dispatchEvent(event);
		expect(hidden(host).value).toBe("17:45");
	});
});

describe("TimeField > value", () => {
	it("posts HH:mm under its name", () => {
		const host = show({ name: "opens", locale: "fr-CH", defaultValue: "9:05" });
		expect(hidden(host).name).toBe("opens");
		expect(hidden(host).value).toBe("09:05");
	});

	it("follows a controlled value, and leaves a half-typed time alone", () => {
		const value = signal<string | undefined>("08:00");
		const host = show({ locale: "fr-CH", value, onValueChange: value });
		value("18:20");
		expect(segments(host).map((input) => input.value)).toEqual(["18", "20"]);
		typeInto(segment(host, "minute"), "Backspace");
		expect(value()).toBe("");
		expect(segment(host, "hour").value).toBe("18");
	});

	it("marks a time outside min and max invalid", () => {
		const host = show({
			locale: "fr-CH",
			min: "09:00",
			max: "17:00",
			defaultValue: "08:30",
		});
		const group = host.querySelector("[data-slot=time-field-group]");
		expect(group?.getAttribute("aria-invalid")).toBe("true");
		typeInto(segment(host, "hour"), "1", "0");
		expect(group?.hasAttribute("aria-invalid")).toBe(false);
	});

	it("tells when focus leaves the whole field, not a segment", () => {
		const onBlur = vi.fn();
		const host = show({ locale: "fr-CH", onBlur });
		segment(host, "hour").focus();
		segment(host, "minute").focus();
		expect(onBlur).not.toHaveBeenCalled();
		segment(host, "minute").blur();
		expect(onBlur).toHaveBeenCalledTimes(1);
	});
});

describe("TimeField > Field and Form", () => {
	it("is named by a FieldLabel and described by the field", () => {
		const ids = fieldIds();
		const host = mount(
			Field({
				ids,
				children: () =>
					html`${FieldLabel({ children: "Opens at" })}${TimeField({
						id: ids.control,
						locale: "fr-CH",
						describedBy: ids.describedBy,
					})}${FieldDescription({ children: "Local time." })}`,
			}),
		).host;
		const label = host.querySelector("label");
		expect(label?.getAttribute("for")).toBe(segments(host)[0]?.id);
		const group = host.querySelector("[data-slot=time-field-group]");
		expect(group?.getAttribute("aria-labelledby")).toBe(ids.label);
		expect(segment(host, "minute").getAttribute("aria-describedby")).toBe(
			ids.describedBy,
		);
	});

	it("writes into an Aurora form and shows its error", () => {
		const booking = form({
			initial: { at: "" },
			validate: (values) => (values.at === "" ? { at: "Required" } : {}),
			submit: async () => {},
		});
		const field = booking.field("at");
		const host = show({
			name: "at",
			locale: "fr-CH",
			value: () => field.value(),
			onValueChange: (next) => booking.set("at", next),
			invalid: () => field.error() !== null && field.error() !== undefined,
			onBlur: () => field.markTouched(),
		});
		booking.validate();
		expect(segment(host, "hour").getAttribute("aria-invalid")).toBe("true");
		typeInto(segment(host, "hour"), "0", "7");
		typeInto(segment(host, "minute"), "4", "5");
		expect(booking.values().at).toBe("07:45");
		expect(segment(host, "hour").hasAttribute("aria-invalid")).toBe(false);
	});
});

describe("TimeField > before the script", () => {
	function page(props: TimeFieldProps): () => TemplateResult {
		return () => html`<form>${TimeField(props)}</form>`;
	}

	it("renders a native time input that posts on its own", () => {
		resetIds();
		const markup = renderToString(
			TimeField({
				id: "opens",
				name: "opens",
				defaultValue: "09:30",
				min: "08:00",
				max: "18:00",
				step: 15,
				required: true,
			}),
		);
		const input = markup.match(/<input[^>]*>/)?.[0] ?? "";
		expect(input).toContain('type="time"');
		expect(input).toContain('name="opens"');
		expect(input).toContain('id="opens"');
		expect(input).toContain('value="09:30"');
		expect(input).toContain('min="08:00"');
		expect(input).toContain('max="18:00"');
		expect(input).toContain('step="900"');
		expect(input).toMatch(/\srequired/);
		expect(markup).not.toContain("spinbutton");
		expect(markup).not.toMatch(/\sstyle=/);
	});

	it("keeps what was typed into the native input once hydrated", () => {
		const onValueChange = vi.fn<(value: string) => void>();
		const build = page({ name: "opens", locale: "fr-CH", onValueChange });
		const host = document.createElement("div");
		document.body.appendChild(host);
		resetIds();
		host.innerHTML = renderToString(build());
		const native = host.querySelector("input[type=time]");
		if (!(native instanceof HTMLInputElement)) throw new Error("no native");
		native.value = "16:20";
		hydrate(host, build);
		expect(host.querySelector("input[type=time]")).toBeNull();
		expect(segments(host).map((input) => input.value)).toEqual(["16", "20"]);
		expect(hidden(host).value).toBe("16:20");
		expect(hidden(host).name).toBe("opens");
		expect(onValueChange).toHaveBeenCalledWith("16:20");
	});
});

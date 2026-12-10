/**
 * DateTimePicker: the instant it names in its zone, across both
 * daylight-saving switches, the popover that holds a calendar and a time
 * field, and the native input a page shows before its script.
 */

import {
	form,
	html,
	hydrate,
	renderToString,
	resetIds,
	signal,
} from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Field, FieldLabel, fieldIds } from "../../src/molecules/Field.js";
import {
	DateTimePicker,
	type DateTimePickerProps,
	toISOWithOffset,
	zonedTimeToInstant,
} from "../../src/organisms/DateTimePicker.js";
import { mount, portalContent, press } from "./helpers.js";

const ZURICH = "Europe/Zurich";
const NEW_YORK = "America/New_York";

afterEach(() => {
	document.body.innerHTML = "";
});

function show(props: DateTimePickerProps): HTMLElement {
	return mount(DateTimePicker(props)).host;
}

function trigger(host: ParentNode): HTMLButtonElement {
	const found = host.querySelector("[data-slot=date-time-picker-trigger]");
	if (!(found instanceof HTMLButtonElement)) throw new Error("no trigger");
	return found;
}

function hidden(host: ParentNode): HTMLInputElement {
	const found = host.querySelector("input[type=hidden]");
	if (!(found instanceof HTMLInputElement)) throw new Error("no hidden input");
	return found;
}

/** A day of the month on show, by its number. */
function day(number: number): HTMLButtonElement {
	const found = [
		...document.querySelectorAll<HTMLButtonElement>("[data-slot=calendar-day]"),
	].find(
		(button) =>
			button.getAttribute("data-outside") === null &&
			button.textContent === String(number),
	);
	if (found === undefined) throw new Error(`no day ${number}`);
	return found;
}

function segment(type: string): HTMLInputElement {
	const found = portalContent()?.querySelector(`[data-segment="${type}"]`);
	if (!(found instanceof HTMLInputElement)) throw new Error(`no ${type}`);
	return found;
}

function typeTime(...keys: string[]): void {
	const first = segment("hour");
	first.focus();
	for (const key of keys)
		(document.activeElement ?? first).dispatchEvent(press(key));
}

describe("zonedTimeToInstant and toISOWithOffset", () => {
	const iso = (date: string, time: string, zone: string): string => {
		const instant = zonedTimeToInstant(date, time, zone);
		if (instant === undefined) throw new Error("no instant");
		return toISOWithOffset(instant, zone);
	};

	it("takes the offset of the day chosen, either side of the spring switch", () => {
		expect(iso("2026-03-28", "10:00", ZURICH)).toBe(
			"2026-03-28T10:00:00+01:00",
		);
		expect(iso("2026-03-29", "10:00", ZURICH)).toBe(
			"2026-03-29T10:00:00+02:00",
		);
		expect(iso("2026-03-29", "01:59", ZURICH)).toBe(
			"2026-03-29T01:59:00+01:00",
		);
		expect(iso("2026-03-29", "03:00", ZURICH)).toBe(
			"2026-03-29T03:00:00+02:00",
		);
	});

	it("takes the offset of the day chosen, either side of the autumn switch", () => {
		expect(iso("2026-10-24", "10:00", ZURICH)).toBe(
			"2026-10-24T10:00:00+02:00",
		);
		expect(iso("2026-10-25", "10:00", ZURICH)).toBe(
			"2026-10-25T10:00:00+01:00",
		);
	});

	it("moves a time the spring switch skips forward by the gap", () => {
		expect(iso("2026-03-29", "02:30", ZURICH)).toBe(
			"2026-03-29T03:30:00+02:00",
		);
	});

	it("takes the earlier of the two times the autumn switch repeats", () => {
		expect(iso("2026-10-25", "02:30", ZURICH)).toBe(
			"2026-10-25T02:30:00+02:00",
		);
		expect(
			zonedTimeToInstant("2026-10-25", "02:30", ZURICH)?.toISOString(),
		).toBe("2026-10-25T00:30:00.000Z");
	});

	it("works the same west of Greenwich, with a negative offset", () => {
		expect(iso("2026-03-07", "09:00", NEW_YORK)).toBe(
			"2026-03-07T09:00:00-05:00",
		);
		expect(iso("2026-03-08", "09:00", NEW_YORK)).toBe(
			"2026-03-08T09:00:00-04:00",
		);
		expect(iso("2026-11-01", "09:00", NEW_YORK)).toBe(
			"2026-11-01T09:00:00-05:00",
		);
	});

	it("writes UTC as +00:00, and an instant in another zone's clock", () => {
		const instant = new Date("2026-07-01T12:00:00Z");
		expect(toISOWithOffset(instant, "UTC")).toBe("2026-07-01T12:00:00+00:00");
		expect(toISOWithOffset(instant, "Asia/Kolkata")).toBe(
			"2026-07-01T17:30:00+05:30",
		);
	});

	it("refuses a day or a time it cannot read", () => {
		expect(zonedTimeToInstant("29.03.2026", "10:00", ZURICH)).toBeUndefined();
		expect(zonedTimeToInstant("2026-03-29", "", ZURICH)).toBeUndefined();
	});
});

describe("DateTimePicker > the popover", () => {
	it("holds a calendar and a time field, in a named dialog", () => {
		const host = show({ timeZone: ZURICH, locale: "en-GB" });
		trigger(host).click();
		const popup = portalContent();
		expect(popup?.getAttribute("role")).toBe("dialog");
		expect(popup?.getAttribute("aria-label")).toBe("Choose a date and time");
		expect(popup?.querySelector("[data-slot=calendar-day]")).not.toBeNull();
		const group = popup?.querySelector("[data-slot=time-field-group]");
		const labelId = group?.getAttribute("aria-labelledby") ?? "";
		expect(document.getElementById(labelId)?.textContent).toBe("Time");
		expect(trigger(host).getAttribute("aria-expanded")).toBe("true");
	});

	it("goes from the day to the hours while the time is empty", () => {
		const host = show({
			timeZone: ZURICH,
			locale: "en-GB",
			defaultValue: "",
		});
		trigger(host).click();
		day(12).click();
		expect(portalContent()).not.toBeNull();
		expect(document.activeElement).toBe(segment("hour"));
		expect(hidden(host).value).toBe("");
	});

	it("closes on a day once the time is set, and focus returns to the trigger", () => {
		const onOpenChange = vi.fn<(open: boolean) => void>();
		const host = show({
			timeZone: ZURICH,
			locale: "en-GB",
			defaultValue: "2026-06-10T09:00:00+02:00",
			onOpenChange,
		});
		trigger(host).click();
		day(11).click();
		expect(portalContent()).toBeNull();
		expect(document.activeElement).toBe(trigger(host));
		expect(hidden(host).value).toBe("2026-06-11T09:00:00+02:00");
		expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
	});

	it("replaces its words through labels and placeholder", () => {
		const host = show({
			timeZone: ZURICH,
			locale: "fr-CH",
			placeholder: "Choisir une date et une heure",
			labels: {
				dialog: "Choisir une date et une heure",
				time: "Heure",
				hour: "Heures",
				previousMonth: "Mois précédent",
			},
		});
		expect(trigger(host).textContent?.trim()).toBe(
			"Choisir une date et une heure",
		);
		trigger(host).click();
		const popup = portalContent();
		expect(popup?.getAttribute("aria-label")).toBe(
			"Choisir une date et une heure",
		);
		expect(popup?.textContent).toContain("Heure");
		expect(segment("hour").getAttribute("aria-label")).toBe("Heures");
		expect(
			popup?.querySelector("button[aria-label]")?.getAttribute("aria-label"),
		).toBe("Mois précédent");
	});
});

describe("DateTimePicker > daylight saving", () => {
	it("keeps 10:00 when the day moves across the spring switch", () => {
		const onValueChange = vi.fn<(value: string) => void>();
		const host = show({
			name: "starts",
			timeZone: ZURICH,
			locale: "fr-CH",
			defaultValue: "2026-03-28T10:00:00+01:00",
			onValueChange,
		});
		trigger(host).click();
		day(29).click();
		expect(hidden(host).value).toBe("2026-03-29T10:00:00+02:00");
		expect(onValueChange).toHaveBeenLastCalledWith("2026-03-29T10:00:00+02:00");
		expect(trigger(host).textContent).toContain("10:00");
	});

	it("keeps 10:00 when the day moves across the autumn switch", () => {
		const host = show({
			name: "starts",
			timeZone: ZURICH,
			locale: "fr-CH",
			defaultValue: "2026-10-24T10:00:00+02:00",
		});
		trigger(host).click();
		day(25).click();
		expect(hidden(host).value).toBe("2026-10-25T10:00:00+01:00");
		expect(trigger(host).textContent).toContain("10:00");
	});

	it("names the switch day's offset for a time typed on it", () => {
		// The value opens the calendar on March 2026.
		const picked = show({
			timeZone: ZURICH,
			locale: "fr-CH",
			defaultValue: "2026-03-01T00:00:00+01:00",
		});
		trigger(picked).click();
		day(29).click();
		expect(portalContent()).toBeNull();
		trigger(picked).click();
		typeTime("1", "8", "4", "5");
		expect(hidden(picked).value).toBe("2026-03-29T18:45:00+02:00");
	});

	it("shows a value written in another offset on the zone's clock", () => {
		const host = show({
			timeZone: ZURICH,
			locale: "fr-CH",
			defaultValue: "2026-10-25T09:00:00Z",
		});
		expect(hidden(host).value).toBe("2026-10-25T10:00:00+01:00");
		trigger(host).click();
		expect(segment("hour").value).toBe("10");
	});
});

describe("DateTimePicker > value", () => {
	it("posts an empty value until both halves are chosen", () => {
		const host = show({ name: "due", timeZone: ZURICH, locale: "en-GB" });
		expect(hidden(host).name).toBe("due");
		expect(hidden(host).value).toBe("");
		expect(trigger(host).getAttribute("data-empty")).toBe("true");
	});

	it("follows a controlled value", () => {
		const value = signal<string | undefined>("2026-06-10T09:00:00+02:00");
		const host = show({
			timeZone: ZURICH,
			locale: "en-GB",
			value,
			onValueChange: value,
		});
		value("2026-12-24T18:30:00+01:00");
		expect(hidden(host).value).toBe("2026-12-24T18:30:00+01:00");
		expect(trigger(host).textContent).toContain("18:30");
	});

	it("marks a moment outside min and max invalid", () => {
		const host = show({
			timeZone: ZURICH,
			locale: "en-GB",
			min: new Date("2026-06-10T08:00:00+02:00"),
			defaultValue: "2026-06-10T07:00:00+02:00",
		});
		expect(trigger(host).getAttribute("aria-invalid")).toBe("true");
	});

	it("names the zone it was given on the trigger", () => {
		const host = show({
			timeZone: NEW_YORK,
			locale: "en-US",
			defaultValue: "2026-07-04T12:00:00-04:00",
		});
		expect(trigger(host).textContent).toMatch(/EDT/);
	});
});

describe("DateTimePicker > Field and Form", () => {
	it("is named by a FieldLabel, then by what it shows", () => {
		const ids = fieldIds();
		const host = mount(
			Field({
				ids,
				children: () =>
					html`${FieldLabel({ children: "Starts" })}${DateTimePicker({
						id: ids.control,
						timeZone: ZURICH,
						describedBy: ids.describedBy,
					})}`,
			}),
		).host;
		const button = trigger(host);
		expect(host.querySelector("label")?.getAttribute("for")).toBe(button.id);
		const [labelId, valueId] = (
			button.getAttribute("aria-labelledby") ?? ""
		).split(" ");
		expect(labelId).toBe(ids.label);
		expect(document.getElementById(valueId ?? "")?.textContent).toBe(
			"Pick a date and time",
		);
		expect(button.getAttribute("aria-describedby")).toBe(ids.describedBy);
	});

	it("writes into an Aurora form", () => {
		const meeting = form({
			initial: { starts: "" },
			validate: (values) =>
				values.starts === "" ? { starts: "Required" } : {},
			submit: async () => {},
		});
		const field = meeting.field("starts");
		const host = show({
			name: "starts",
			timeZone: ZURICH,
			locale: "en-GB",
			value: () => field.value(),
			onValueChange: (next) => meeting.set("starts", next),
			invalid: () => field.error() !== null && field.error() !== undefined,
			onOpenChange: (open) => {
				if (!open) field.markTouched();
			},
		});
		meeting.validate();
		expect(trigger(host).getAttribute("aria-invalid")).toBe("true");
		trigger(host).click();
		day(15).click();
		typeTime("0", "8", "3", "0");
		expect(meeting.values().starts).toMatch(/-15T08:30:00\+0[12]:00$/);
		expect(trigger(host).hasAttribute("aria-invalid")).toBe(false);
	});
});

describe("DateTimePicker > before the script", () => {
	it("renders a native datetime-local input on the zone's clock", () => {
		resetIds();
		const markup = renderToString(
			DateTimePicker({
				id: "starts",
				name: "starts",
				timeZone: ZURICH,
				defaultValue: "2026-03-29T08:00:00Z",
				required: true,
			}),
		);
		const input = markup.match(/<input[^>]*>/)?.[0] ?? "";
		expect(input).toContain('type="datetime-local"');
		expect(input).toContain('name="starts"');
		expect(input).toContain('id="starts"');
		expect(input).toContain('value="2026-03-29T10:00"');
		expect(input).toMatch(/\srequired/);
		expect(markup).not.toContain("<button");
		expect(markup).not.toMatch(/\sstyle=/);
	});

	it("keeps what was typed into the native input once hydrated", () => {
		const build = () =>
			html`<form>${DateTimePicker({ name: "starts", timeZone: ZURICH, locale: "en-GB" })}</form>`;
		const host = document.createElement("div");
		document.body.appendChild(host);
		resetIds();
		host.innerHTML = renderToString(build());
		const native = host.querySelector("input[type=datetime-local]");
		if (!(native instanceof HTMLInputElement)) throw new Error("no native");
		native.value = "2026-10-25T10:00";
		hydrate(host, build);
		expect(host.querySelector("input[type=datetime-local]")).toBeNull();
		expect(hidden(host).value).toBe("2026-10-25T10:00:00+01:00");
		expect(trigger(host).textContent).toContain("10:00");
	});
});

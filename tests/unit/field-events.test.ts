/// <reference lib="dom" />
/** Fields read what an event says, not the class of what sent it. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fieldChecked, fieldInput, fieldValue } from "../../src/lib/events.js";

afterEach(() => vi.unstubAllGlobals());

/** An event as orbit's fields send it: a plain target. */
function sent(target: object | null): Event {
	const event = new Event("change");
	Object.defineProperty(event, "target", { value: target });
	return event;
}

describe("field events", () => {
	it("reads a target that is no element, without a DOM", () => {
		vi.stubGlobal("HTMLInputElement", undefined);
		expect(fieldValue(sent({ value: "typed" }))).toBe("typed");
		expect(fieldChecked(sent({ checked: true }))).toBe(true);
		expect(fieldInput(sent({ checked: true }))).toBeNull();
	});

	it("reads nothing from what is no field", () => {
		expect(fieldValue(sent(null))).toBe("");
		expect(fieldValue(sent({ value: 3 }))).toBe("");
		expect(fieldChecked(sent({}))).toBe(false);
	});
});

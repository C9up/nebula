/// <reference lib="dom" />
/**
 * What a field's event says, read from its target's properties rather than
 * its class: orbit's fields send a target of the same shape, and there is no
 * `HTMLInputElement` to compare it with there.
 */

/** The `value` of the field an event comes from, or "". */
export function fieldValue(event: Event): string {
	const target = event.target;
	if (target === null || !("value" in target)) return "";
	return typeof target.value === "string" ? target.value : "";
}

/** Whether the checkbox or switch an event comes from is on. */
export function fieldChecked(event: Event): boolean {
	const target = event.target;
	return target !== null && "checked" in target && target.checked === true;
}

/** The `<input>` an event comes from; null where the page has no DOM. */
export function fieldInput(event: Event): HTMLInputElement | null {
	if (typeof HTMLInputElement === "undefined") return null;
	return event.target instanceof HTMLInputElement ? event.target : null;
}

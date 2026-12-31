/**
 * A select the server rendered, in Chromium: the choice made before the script
 * ran stays, however the options were written, and the chevron follows `dir`.
 */

import "../../nebula.css";
import { component, html, hydrate, renderToString } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
	NativeSelect,
	NativeSelectOptGroup,
	NativeSelectOption,
} from "../../src/atoms/NativeSelect.js";
import type { Child, Slot } from "../../src/lib/children.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
	host = document.createElement("div");
	document.body.appendChild(host);
});

afterEach(() => {
	dispose?.();
	dispose = undefined;
	host.remove();
});

const option = (value: string) =>
	NativeSelectOption({ value, children: value.toUpperCase() });
const options = (): Child => [
	option("a"),
	NativeSelectOptGroup({ label: "G", children: [option("b"), option("c")] }),
];

const forms: Record<string, () => Slot> = {
	template: () => html`${options()}`,
	array: options,
	function: () => () => options(),
};

function find(): HTMLSelectElement {
	const select = host.querySelector("select");
	if (select === null) throw new Error("no select");
	return select;
}

describe.each(Object.entries(forms))(
	"nebula > NativeSelect hydrated, children as %s",
	(_name, children) => {
		it.each([
			["controlled", "b"],
			["uncontrolled", undefined],
		])("keeps a choice made before the script (%s)", async (_kind, value) => {
			const change = vi.fn();
			const Page = component(
				() =>
					html`<div>${NativeSelect({
						value,
						children: children(),
						onValueChange: change,
					})}</div>`,
			);
			host.innerHTML = renderToString(Page());
			expect(find().value).toBe(value ?? "a");
			await userEvent.selectOptions(find(), "c");
			dispose = hydrate(host, Page);
			expect(find().value).toBe("c");
			expect(change).toHaveBeenCalledWith("c", expect.anything());
		});
	},
);

describe("nebula > NativeSelect right to left", () => {
	it("puts the chevron on the side the text leaves free", () => {
		dispose = hydrate(
			host,
			(() => {
				const Page = component(
					() =>
						html`<div>${NativeSelect({ dir: "rtl", children: option("a") })}</div>`,
				);
				host.innerHTML = renderToString(Page());
				return Page;
			})(),
		);
		const select = find().getBoundingClientRect();
		const icon = host
			.querySelector("[data-slot='native-select-icon']")
			?.getBoundingClientRect();
		expect(icon?.left).toBeLessThan(select.left + select.width / 2);
		expect(getComputedStyle(find()).paddingLeft).toBe("32px");
	});
});

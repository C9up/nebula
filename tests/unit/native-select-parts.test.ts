/**
 * shadcn's NativeSelect is written with `<NativeSelectOption>` and
 * `<NativeSelectOptGroup>` children. They render the native elements, and sit
 * beside the `options` list rather than replacing it.
 */

import { html, signal } from "@c9up/aurora";
import { describe, expect, it } from "vitest";
import {
	NativeSelect,
	NativeSelectOptGroup,
	NativeSelectOption,
} from "../../src/atoms/NativeSelect.js";
import { mount } from "./helpers.js";

describe("nebula > NativeSelect parts", () => {
	it("reproduces shadcn's example: options and groups as children", () => {
		const view = mount(
			NativeSelect({
				name: "role",
				children: () => html`
					${NativeSelectOption({ value: "", children: "Select role" })}
					${NativeSelectOptGroup({
						label: "Engineering",
						children: html`${NativeSelectOption({
							value: "dev",
							children: "Developer",
						})}${NativeSelectOption({ value: "qa", children: "QA" })}`,
					})}
					${NativeSelectOption({ value: "ops", disabled: true, children: "Ops" })}
				`,
			}),
		);
		const select = view.host.querySelector("select");
		expect(select?.querySelectorAll("option")).toHaveLength(4);
		const group = select?.querySelector("optgroup");
		expect(group?.getAttribute("label")).toBe("Engineering");
		expect(group?.querySelectorAll("option")).toHaveLength(2);
		expect(group?.getAttribute("data-slot")).toBe("native-select-optgroup");
		const ops = select?.querySelector<HTMLOptionElement>("option[value='ops']");
		expect(ops?.disabled).toBe(true);
		expect(ops?.getAttribute("data-slot")).toBe("native-select-option");
		view.dispose();
	});

	it("shows the select's value on the option parts", () => {
		const view = mount(
			NativeSelect({
				value: "qa",
				children: () =>
					html`${NativeSelectOption({
						value: "dev",
						children: "Developer",
					})}${NativeSelectOption({ value: "qa", children: "QA" })}`,
			}),
		);
		const select = view.host.querySelector("select");
		expect(select?.value).toBe("qa");
		view.dispose();
	});

	it("follows a reactive value through the parts", () => {
		const role = signal("dev");
		const view = mount(
			NativeSelect({
				value: role,
				children: () =>
					html`${NativeSelectOption({
						value: "dev",
						children: "Developer",
					})}${NativeSelectOption({ value: "qa", children: "QA" })}`,
			}),
		);
		const select = view.host.querySelector("select");
		expect(select?.value).toBe("dev");
		role("qa");
		expect(select?.value).toBe("qa");
		view.dispose();
	});

	it("honours selected on a part when the select has no value of its own", () => {
		const view = mount(
			NativeSelect({
				children: () =>
					html`${NativeSelectOption({
						value: "a",
						children: "A",
					})}${NativeSelectOption({ value: "b", selected: true, children: "B" })}`,
			}),
		);
		expect(view.host.querySelector("select")?.value).toBe("b");
		view.dispose();
	});

	it("takes options and parts together, the options first", () => {
		const view = mount(
			NativeSelect({
				options: [{ value: "x", label: "From the list" }],
				children: () =>
					NativeSelectOption({ value: "y", children: "From a part" }),
			}),
		);
		const values = [...view.host.querySelectorAll("option")].map((option) =>
			option.getAttribute("value"),
		);
		expect(values).toEqual(["x", "y"]);
		view.dispose();
	});

	it("keeps rendering the options list alone, as before", () => {
		const view = mount(
			NativeSelect({ options: [{ value: "x", label: "X", group: "G" }] }),
		);
		expect(
			view.host.querySelector("optgroup option")?.textContent?.trim(),
		).toBe("X");
		view.dispose();
	});
});

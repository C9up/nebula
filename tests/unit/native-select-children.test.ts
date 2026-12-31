/**
 * The parts follow the select's value however the children are written: a
 * template or an array is built before the select, an accessor inside it.
 */

import { html, hydrate, renderToString, signal } from "@c9up/aurora";
import { describe, expect, it } from "vitest";
import {
	NativeSelect,
	NativeSelectOptGroup,
	NativeSelectOption,
} from "../../src/atoms/NativeSelect.js";
import type { Child } from "../../src/lib/children.js";
import { mount } from "./helpers.js";

const dev = () => NativeSelectOption({ value: "dev", children: "Developer" });
const qa = () => NativeSelectOption({ value: "qa", children: "QA" });

const forms: Record<string, () => Child | (() => Child)> = {
	template: () => html`${dev()}${qa()}`,
	array: () => [dev(), qa()],
	function: () => () => html`${dev()}${qa()}`,
	"group in a template": () =>
		html`${NativeSelectOptGroup({
			label: "Team",
			children: html`${dev()}${qa()}`,
		})}`,
	"group in an array": () => [
		NativeSelectOptGroup({ label: "Team", children: [dev(), qa()] }),
	],
	"group with a function": () =>
		NativeSelectOptGroup({ label: "Team", children: () => [dev(), qa()] }),
	"function returning parts built before": () => {
		const built = [dev(), qa()];
		return () => built;
	},
	"accessor inside a template": () => html`${() => [dev(), qa()]}`,
};

describe.each(Object.entries(forms))(
	"nebula > NativeSelect children as %s",
	(_name, children) => {
		it("shows the value, and follows it", () => {
			const value = signal("qa");
			const view = mount(NativeSelect({ value, children: children() }));
			const select = view.host.querySelector("select");
			expect(select?.value).toBe("qa");
			value("dev");
			expect(select?.value).toBe("dev");
			view.dispose();
		});

		it("is chosen in the server HTML, and after hydration", () => {
			const page = () => NativeSelect({ value: "qa", children: children() });
			const host = document.createElement("div");
			host.innerHTML = renderToString(page());
			expect(
				host.querySelector("option[selected]")?.getAttribute("value"),
			).toBe("qa");
			const stop = hydrate(host, page);
			expect(host.querySelector("select")?.value).toBe("qa");
			expect(host.querySelectorAll("option")).toHaveLength(2);
			stop();
		});
	},
);

describe("nebula > NativeSelect children shared and shadcn attributes", () => {
	it("serves two selects from the same children", () => {
		const shared = [dev(), qa()];
		const view = mount(
			html`${NativeSelect({ value: "qa", children: shared })}${NativeSelect({
				value: "dev",
				children: shared,
			})}`,
		);
		expect(
			[...view.host.querySelectorAll("select")].map((select) => select.value),
		).toEqual(["qa", "dev"]);
		view.dispose();
	});

	it("passes aria-invalid and dir to the select", () => {
		const view = mount(
			NativeSelect({ "aria-invalid": "true", dir: "rtl", children: dev() }),
		);
		const select = view.host.querySelector("select");
		expect(select?.getAttribute("aria-invalid")).toBe("true");
		expect(select?.getAttribute("dir")).toBe("rtl");
		view.dispose();
	});

	it("sets neither when not asked", () => {
		const view = mount(NativeSelect({ children: dev() }));
		const select = view.host.querySelector("select");
		expect(select?.hasAttribute("aria-invalid")).toBe(false);
		expect(select?.hasAttribute("dir")).toBe(false);
		view.dispose();
	});
});

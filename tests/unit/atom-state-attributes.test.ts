import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import { Checkbox } from "../../src/atoms/Checkbox.js";
import { Marker, MarkerContent, MarkerIcon } from "../../src/atoms/Marker.js";
import { Switch } from "../../src/atoms/Switch.js";
import { Toggle } from "../../src/atoms/Toggle.js";
import { mount } from "./helpers.js";

/**
 * The state attributes shadcn's classes key on.
 *
 * Checkbox and Switch draw themselves from the native `:checked`, but a
 * wrapper such as Field's choice card is keyed on `data-state`, so the
 * attribute has to follow a click as well as the prop. Toggle's pressed fill
 * keys on `data-state="on"`.
 */

const disposers: Array<() => void> = [];
afterEach(() => {
	while (disposers.length > 0) disposers.pop()?.();
	document.body.innerHTML = "";
});

function show(template: Parameters<typeof mount>[0]): HTMLElement {
	const mounted = mount(template);
	disposers.push(mounted.dispose);
	return mounted.host;
}

function input(host: HTMLElement): HTMLInputElement {
	const found = host.querySelector("input");
	if (!(found instanceof HTMLInputElement)) throw new Error("no input");
	return found;
}

describe("nebula > Checkbox data-state", () => {
	it("follows a click on an uncontrolled box", () => {
		const box = input(show(Checkbox({ label: "Agree" })));
		expect(box.dataset.state).toBe("unchecked");

		box.click();

		expect(box.dataset.state).toBe("checked");
	});

	it("follows the checked prop", () => {
		const checked = signal(false);
		const box = input(show(Checkbox({ label: "Agree", checked })));

		checked(true);

		expect(box.dataset.state).toBe("checked");
	});

	it("says indeterminate while mixed, and leaves it on a click", () => {
		const box = input(
			show(Checkbox({ label: "All rows", indeterminate: true })),
		);
		expect(box.dataset.state).toBe("indeterminate");

		box.click();

		expect(box.dataset.state).toBe("checked");
	});
});

describe("nebula > Switch data-state and size", () => {
	it("follows a click", () => {
		const control = input(show(Switch({ label: "Dark mode" })));
		expect(control.dataset.state).toBe("unchecked");

		control.click();

		expect(control.dataset.state).toBe("checked");
	});

	it("puts the size on the wrapper the thumb is grouped under", () => {
		const host = show(Switch({ label: "Dark mode", size: "sm" }));
		const wrapper = host.querySelector("[data-slot='switch']");
		expect(wrapper?.getAttribute("data-size")).toBe("sm");
		expect(wrapper?.classList.contains("group/switch")).toBe(true);
	});

	it("marks an invalid switch for assistive technology", () => {
		const control = input(show(Switch({ label: "Terms", invalid: true })));
		expect(control.getAttribute("aria-invalid")).toBe("true");
	});
});

describe("nebula > Toggle data-state", () => {
	it("is on while pressed", () => {
		const pressed = signal(false);
		const host = show(Toggle({ label: "Bold", pressed }));
		const button = host.querySelector("button");
		expect(button?.dataset.state).toBe("off");

		pressed(true);

		expect(button?.dataset.state).toBe("on");
		expect(button?.getAttribute("aria-pressed")).toBe("true");
	});
});

describe("nebula > Marker layouts", () => {
	it("is a plain left-aligned line by default, as shadcn's", () => {
		const host = show(Marker({ label: "Today" }));
		expect(host.querySelectorAll("span.h-px")).toHaveLength(0);
		const marker = host.querySelector("[data-slot='marker']");
		expect(marker?.classList.contains("justify-start")).toBe(true);
	});

	it("draws span rules when asked, and for a marker with no label", () => {
		const host = show(Marker({ label: "Today", rules: true }));
		expect(host.querySelectorAll("span.h-px")).toHaveLength(2);
		const bare = show(Marker({}));
		expect(bare.querySelectorAll("span.h-px")).toHaveLength(2);
	});

	it("takes shadcn's parts in place of label and icon", () => {
		const host = show(
			Marker({
				dataSlot: "checkpoint",
				children: html`${MarkerIcon({ children: "•" })}${MarkerContent({
					class: "gap-2",
					children: "Saved",
				})}`,
			}),
		);
		const marker = host.querySelector("[data-slot='checkpoint']");
		expect(marker?.getAttribute("role")).toBe("status");
		expect(
			host
				.querySelector("[data-slot='marker-icon']")
				?.getAttribute("aria-hidden"),
		).toBe("true");
		const content = host.querySelector("[data-slot='marker-content']");
		expect(content?.textContent).toBe("Saved");
		expect(content?.classList.contains("gap-2")).toBe(true);
		expect(host.querySelectorAll("span.h-px")).toHaveLength(0);
	});

	it("puts contentClass on the label's content", () => {
		const host = show(Marker({ label: "Today", contentClass: "font-medium" }));
		expect(
			host
				.querySelector("[data-slot='marker-content']")
				?.classList.contains("font-medium"),
		).toBe(true);
	});

	it("leaves the rules to the separator layout's pseudo-elements", () => {
		const host = show(Marker({ label: "Today", variant: "separator" }));
		const marker = host.querySelector("[data-slot='marker']");
		expect(marker?.getAttribute("data-variant")).toBe("separator");
		expect(host.querySelectorAll("span.h-px")).toHaveLength(0);
	});
});

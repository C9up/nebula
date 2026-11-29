/**
 * What the atoms do the way their Radix primitives do.
 *
 * Each case is a behaviour shadcn's docs show and nebula once did otherwise:
 * a toggle that never flipped without a signal, a slider with no range, a
 * checkbox that could not start checked, a spinner sized through a wrapper.
 */

import { type html, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AspectRatio } from "../../src/atoms/AspectRatio.js";
import { Checkbox } from "../../src/atoms/Checkbox.js";
import { Progress } from "../../src/atoms/Progress.js";
import { Separator } from "../../src/atoms/Separator.js";
import { Slider } from "../../src/atoms/Slider.js";
import { Spinner } from "../../src/atoms/Spinner.js";
import { Switch } from "../../src/atoms/Switch.js";
import { Toggle } from "../../src/atoms/Toggle.js";
import { mount } from "./helpers.js";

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

function serverMarkup(template: ReturnType<typeof html>): HTMLElement {
	resetIds();
	const host = document.createElement("div");
	host.innerHTML = renderToString(template);
	return host;
}

function find<T extends Element>(
	host: ParentNode,
	selector: string,
	type: new () => T,
): T {
	const found = host.querySelector(selector);
	if (!(found instanceof type)) throw new Error(`no ${selector}`);
	return found;
}

function slide(input: HTMLInputElement, value: number): void {
	input.value = String(value);
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("nebula > AspectRatio", () => {
	it("puts class and data-slot on the content box, as Radix does", () => {
		const host = show(
			AspectRatio({ ratio: 16 / 9, class: "flex items-center", children: "x" }),
		);
		const box = host.querySelector("[data-slot='aspect-ratio']");
		expect(box?.classList.contains("flex")).toBe(true);
		expect(box?.classList.contains("absolute")).toBe(true);
		expect(box?.textContent).toBe("x");
		expect(box?.parentElement?.dataset.slot).toBe("aspect-ratio-wrapper");
	});
});

describe("nebula > Checkbox and Switch defaultChecked", () => {
	it("starts a checkbox checked and lets a click clear it", () => {
		const host = show(Checkbox({ label: "Terms", defaultChecked: true }));
		const box = find(host, "input", HTMLInputElement);
		expect(box.checked).toBe(true);
		expect(box.dataset.state).toBe("checked");
		box.click();
		expect(box.checked).toBe(false);
		expect(box.dataset.state).toBe("unchecked");
	});

	it("writes the checked state into the server's markup", () => {
		const host = serverMarkup(
			Checkbox({ label: "Terms", defaultChecked: true }),
		);
		expect(host.querySelector("input")?.hasAttribute("checked")).toBe(true);
		const off = serverMarkup(Checkbox({ label: "Terms" }));
		expect(off.querySelector("input")?.hasAttribute("checked")).toBe(false);
	});

	it("starts a switch on", () => {
		const host = show(Switch({ label: "Wi-Fi", defaultChecked: true }));
		const control = find(host, "input", HTMLInputElement);
		expect(control.checked).toBe(true);
		expect(control.dataset.state).toBe("checked");
		expect(
			serverMarkup(Switch({ defaultChecked: true }))
				.querySelector("input")
				?.hasAttribute("checked"),
		).toBe(true);
	});
});

describe("nebula > Toggle, controlled or not", () => {
	it("flips on its own when given no pressed prop", () => {
		const onPressedChange = vi.fn();
		const host = show(Toggle({ label: "Bookmark", onPressedChange }));
		const button = find(host, "button", HTMLButtonElement);
		expect(button.dataset.state).toBe("off");
		button.click();
		expect(button.dataset.state).toBe("on");
		expect(button.getAttribute("aria-pressed")).toBe("true");
		expect(onPressedChange).toHaveBeenCalledWith(true);
	});

	it("starts pressed with defaultPressed", () => {
		const host = show(Toggle({ label: "Bold", defaultPressed: true }));
		expect(find(host, "button", HTMLButtonElement).dataset.state).toBe("on");
	});

	it("holds a controlled value the caller does not update", () => {
		const pressed = signal(false);
		const host = show(Toggle({ label: "Bold", pressed }));
		const button = find(host, "button", HTMLButtonElement);
		button.click();
		expect(button.dataset.state).toBe("off");
		pressed(true);
		expect(button.dataset.state).toBe("on");
	});

	it("marks a disabled toggle and does not flip it", () => {
		const onPressedChange = vi.fn();
		const host = show(
			Toggle({ label: "Bold", disabled: true, onPressedChange }),
		);
		const button = find(host, "button", HTMLButtonElement);
		expect(button.hasAttribute("data-disabled")).toBe(true);
		button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		expect(onPressedChange).not.toHaveBeenCalled();
		expect(button.dataset.state).toBe("off");
	});
});

describe("nebula > Separator orientation", () => {
	it("writes aria-orientation only for a vertical, non-decorative one", () => {
		const across = show(Separator({ decorative: false }));
		const rule = across.querySelector("[data-slot='separator']");
		expect(rule?.getAttribute("role")).toBe("separator");
		expect(rule?.hasAttribute("aria-orientation")).toBe(false);
		const down = show(
			Separator({ decorative: false, orientation: "vertical" }),
		);
		expect(
			down
				.querySelector("[data-slot='separator']")
				?.getAttribute("aria-orientation"),
		).toBe("vertical");
	});
});

describe("nebula > Progress state attributes", () => {
	it("carries Radix's data-state, data-value, data-max and a percentage", () => {
		const value = signal<number | null>(13);
		const host = show(Progress({ value }));
		const bar = host.querySelector("[data-slot='progress']");
		const indicator = host.querySelector("[data-slot='progress-indicator']");
		expect(bar?.getAttribute("data-state")).toBe("loading");
		expect(bar?.getAttribute("data-value")).toBe("13");
		expect(bar?.getAttribute("data-max")).toBe("100");
		expect(bar?.getAttribute("aria-valuetext")).toBe("13%");
		expect(indicator?.getAttribute("data-state")).toBe("loading");
		value(100);
		expect(bar?.getAttribute("data-state")).toBe("complete");
		value(null);
		expect(bar?.getAttribute("data-state")).toBe("indeterminate");
		expect(bar?.hasAttribute("data-value")).toBe(false);
		expect(bar?.hasAttribute("aria-valuetext")).toBe(false);
	});
});

describe("nebula > Spinner", () => {
	it("is the svg itself, sized by class and named for a reader", () => {
		const host = show(Spinner({ class: "size-6" }));
		const svg = host.querySelector("svg");
		expect(svg?.getAttribute("data-slot")).toBe("spinner");
		expect(svg?.getAttribute("role")).toBe("status");
		expect(svg?.getAttribute("aria-label")).toBe("Loading");
		expect(svg?.classList.contains("size-6")).toBe(true);
		expect(svg?.parentElement).toBe(host);
	});
});

describe("nebula > Slider range", () => {
	const fill = (host: ParentNode): string | null | undefined =>
		host
			.querySelector("[data-slot='slider-range'] rect")
			?.getAttribute("transform");

	it("fills the track up to defaultValue, on the server too", () => {
		const host = serverMarkup(
			Slider({ defaultValue: 75, max: 100, label: "Volume" }),
		);
		expect(fill(host)).toBe("translate(-25 0)");
		expect(host.querySelector("input")?.getAttribute("value")).toBe("75");
	});

	it("moves the range with an uncontrolled thumb and reports both events", () => {
		const onValueChange = vi.fn();
		const onValueCommit = vi.fn();
		const host = show(
			Slider({
				defaultValue: 20,
				label: "Volume",
				onValueChange,
				onValueCommit,
			}),
		);
		const input = find(host, "input", HTMLInputElement);
		slide(input, 60);
		expect(fill(host)).toBe("translate(-40 0)");
		expect(onValueChange).toHaveBeenCalledWith(60, expect.any(Event));
		input.dispatchEvent(new Event("change", { bubbles: true }));
		expect(onValueCommit).toHaveBeenCalledWith(60, expect.any(Event));
	});

	it("follows a controlled value, and snaps back when it is left put", () => {
		const value = signal(10);
		const host = show(Slider({ value, label: "Volume" }));
		const input = find(host, "input", HTMLInputElement);
		slide(input, 50);
		expect(input.value).toBe("10");
		expect(fill(host)).toBe("translate(-90 0)");
		value(30);
		expect(input.value).toBe("30");
		expect(fill(host)).toBe("translate(-70 0)");
	});

	it("measures the range between min and max, and sizes from the root", () => {
		const host = show(
			Slider({
				defaultValue: 150,
				min: 100,
				max: 200,
				class: "max-w-xs",
				label: "Budget",
			}),
		);
		expect(fill(host)).toBe("translate(-50 0)");
		const root = host.querySelector("[data-slot='slider']");
		expect(root?.classList.contains("max-w-xs")).toBe(true);
	});

	it("stands up when vertical, filling from the bottom", () => {
		const host = show(
			Slider({ defaultValue: 25, orientation: "vertical", label: "Volume" }),
		);
		for (const slot of ["slider", "slider-track", "slider-range"]) {
			expect(
				host
					.querySelector(`[data-slot='${slot}']`)
					?.getAttribute("data-orientation"),
			).toBe("vertical");
		}
		expect(fill(host)).toBe("translate(0 75)");
		const input = find(host, "input", HTMLInputElement);
		expect(input.getAttribute("aria-orientation")).toBe("vertical");
		expect(input.className).toContain("[writing-mode:vertical-lr]");
		slide(input, 60);
		expect(fill(host)).toBe("translate(0 40)");
	});

	it("is horizontal by default", () => {
		const host = show(Slider({ label: "Volume" }));
		expect(
			host
				.querySelector("[data-slot='slider']")
				?.getAttribute("data-orientation"),
		).toBe("horizontal");
		expect(
			find(host, "input", HTMLInputElement).hasAttribute("aria-orientation"),
		).toBe(false);
	});

	it("marks the root when disabled", () => {
		const host = show(Slider({ disabled: true, label: "Volume" }));
		const root = host.querySelector("[data-slot='slider']");
		expect(root?.hasAttribute("data-disabled")).toBe(true);
		expect(find(host, "input", HTMLInputElement).disabled).toBe(true);
	});
});

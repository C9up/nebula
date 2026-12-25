/// <reference lib="dom" />
/** Fields, dates and disclosures where there is no DOM to ask: orbit's apps. */
import { html, type TemplateResult } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Slider } from "../../src/atoms/Slider.js";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "../../src/molecules/Accordion.js";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "../../src/molecules/Collapsible.js";
import { NumberField } from "../../src/molecules/NumberField.js";
import {
	ToggleGroup,
	ToggleGroupItem,
} from "../../src/molecules/ToggleGroup.js";
import { DatePicker } from "../../src/organisms/DatePicker.js";
import { DateRangePicker } from "../../src/organisms/DateRangePicker.js";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "../../src/organisms/Tooltip.js";
import {
	orbitPlatform,
	platform,
	usePlatform,
} from "../../src/primitives/platform.js";
import { press as keydown, type Mounted, mount } from "./helpers.js";
import { type PlayedOrbit, playOrbit } from "./orbit-parts.js";

let orbit: PlayedOrbit;
let view: Mounted;

beforeEach(() => {
	orbit = playOrbit();
	// orbit goes to what Tab would stop at: in a calendar, the cursor's day.
	const focusIn = (id: string) =>
		document
			.getElementById(id)
			?.querySelector<HTMLElement>("button:not([tabindex='-1'])")
			?.focus();
	usePlatform(orbitPlatform({ ...orbit, focusIn }));
});

afterEach(() => {
	view.dispose();
	usePlatform(null);
	vi.useRealTimers();
});

const show = (template: TemplateResult) => {
	view = mount(template);
};
const find = (selector: string) =>
	document.querySelector<HTMLElement>(selector);
function get(selector: string): HTMLElement {
	const found = find(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}
const focused = () => document.activeElement;
const type = (...keys: string[]) => {
	for (const key of keys) focused()?.dispatchEvent(keydown(key));
};
const settle = () => new Promise((done) => setTimeout(done));

describe("without a DOM", () => {
	it("NumberField reads what is typed, and steps by the arrows", () => {
		const heard = vi.fn();
		show(
			NumberField({
				defaultValue: 1234.5,
				locale: "en-US",
				onValueChange: heard,
			}),
		);
		const input = get("[data-slot=number-field-input]");
		if (!(input instanceof HTMLInputElement)) throw new Error("no field");
		expect(input.getAttribute("value")).toBe("1,234.5");
		input.value = "2,000";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		input.dispatchEvent(new Event("blur"));
		expect(heard).toHaveBeenLastCalledWith(2000);
		input.focus();
		type("ArrowUp");
		expect(heard).toHaveBeenLastCalledWith(2001);
	});

	it("Slider reads its target by its shape", () => {
		const heard = vi.fn();
		show(Slider({ defaultValue: 30, onValueChange: heard }));
		const input = get("input[type=range]");
		if (!(input instanceof HTMLInputElement)) throw new Error("no range");
		input.value = "40";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		expect(heard.mock.calls[0]?.[0]).toBe(40);
	});

	it("ToggleGroup's arrows skip a disabled item and wrap", () => {
		show(
			ToggleGroup({
				children: () =>
					html`${["a", "b", "c"].map((value) => ToggleGroupItem({ value, children: value, disabled: value === "b" }))}`,
			}),
		);
		const item = (value: string) => get(`[data-value=${value}]`);
		item("a").focus();
		type("ArrowRight");
		expect(focused()).toBe(item("c"));
		type("ArrowRight");
		expect(focused()).toBe(item("a"));
		type("End");
		expect(focused()).toBe(item("c"));
	});

	it("Accordion opens a section, and only moves from a header", () => {
		show(
			Accordion({
				children: () =>
					html`${["1", "2"].map((value) => AccordionItem({ value, children: () => html`${AccordionTrigger({ children: value })}${AccordionContent({ children: html`<input data-in="${value}" />` })}` }))}`,
			}),
		);
		const [first, second] = document.querySelectorAll<HTMLElement>(
			"[data-slot=accordion-trigger]",
		);
		first?.click();
		const panel = get("[data-slot=accordion-content]");
		expect(panel.hidden).toBe(false);
		first?.focus();
		type("ArrowDown");
		expect(focused()).toBe(second);
		get("[data-in='1']").focus();
		type("ArrowDown");
		expect(focused()).toBe(get("[data-in='1']"));
		second?.click();
		expect(panel.hidden).toBe(true);
	});

	it("Collapsible shows and hides its panel at once", () => {
		show(
			Collapsible({
				children: () =>
					html`${CollapsibleTrigger({ children: "More" })}${CollapsibleContent({ children: "text" })}`,
			}),
		);
		const panel = get("[data-slot=collapsible-content]");
		expect(panel.hidden).toBe(true);
		get("[data-slot=collapsible-trigger]").click();
		expect(panel.hidden).toBe(false);
	});

	it("a section that closes stays until its exit has played", () => {
		let over = () => {};
		const { layers } = platform();
		if (layers === null) throw new Error("no layers");
		layers.afterExit = (_id, run) => {
			over = run;
			return () => {
				over = () => {};
			};
		};
		show(
			Collapsible({
				defaultOpen: true,
				children: () =>
					html`${CollapsibleTrigger({ children: "More" })}${CollapsibleContent({ class: "data-closed:animate-accordion-up", children: "text" })}`,
			}),
		);
		const panel = get("[data-slot=collapsible-content]");
		const trigger = get("[data-slot=collapsible-trigger]");
		expect(panel.className).toContain("animate-none!");
		trigger.click();
		expect(panel.className).not.toContain("animate-none!");
		expect(panel.dataset.state).toBe("closed");
		expect(panel.hidden).toBe(false);
		trigger.click();
		over();
		expect(panel.hidden).toBe(false);
		trigger.click();
		over();
		expect(panel.hidden).toBe(true);
	});

	it("DatePicker opens on its day, moves by the keys, and gives the focus back", async () => {
		const heard = vi.fn();
		show(
			DatePicker({
				defaultValue: new Date(2026, 10, 12),
				onValueChange: heard,
			}),
		);
		const trigger = get("[data-slot=date-picker-trigger]");
		trigger.click();
		expect(focused()?.textContent).toBe("12");
		type("ArrowDown");
		await settle();
		expect(focused()?.textContent).toBe("19");
		type("Enter");
		expect(heard).toHaveBeenCalledWith(new Date(2026, 10, 19));
		expect(find("[data-slot=date-picker-content]")).toBeNull();
		expect(focused()).toBe(trigger);
		trigger.click();
		type("Escape");
		expect(find("[data-slot=date-picker-content]")).toBeNull();
		trigger.click();
		orbit.pressOn(document.body);
		expect(find("[data-slot=date-picker-content]")).toBeNull();
	});

	it("DateRangePicker stays open until both ends are picked", async () => {
		const heard = vi.fn();
		show(
			DateRangePicker({
				defaultValue: {
					from: new Date(2026, 10, 2),
					to: new Date(2026, 10, 3),
				},
				onValueChange: heard,
			}),
		);
		get("[data-slot=date-range-picker-trigger]").click();
		type("ArrowRight");
		await settle();
		type("Enter");
		expect(find("[data-slot=date-range-picker-content]")).not.toBeNull();
		type("ArrowDown");
		await settle();
		type("Enter");
		expect(find("[data-slot=date-range-picker-content]")).toBeNull();
		expect(heard).toHaveBeenLastCalledWith({
			from: new Date(2026, 10, 3),
			to: new Date(2026, 10, 10),
		});
	});

	it("Tooltip shows while hovered or focused, and goes at a press", () => {
		vi.useFakeTimers();
		show(
			Tooltip({
				children: () =>
					html`${TooltipTrigger({ children: html`<button>Save</button>` })}${TooltipContent({ children: "Saves" })}`,
			}),
		);
		const trigger = get("[data-slot=tooltip-trigger]");
		const tip = () => find("[data-slot=tooltip-content]");
		trigger.dispatchEvent(new Event("pointerenter"));
		expect(tip()?.textContent?.trim()).toBe("Saves");
		trigger.dispatchEvent(new Event("pointerleave"));
		vi.advanceTimersByTime(200);
		expect(tip()).toBeNull();
		get("button").focus();
		expect(tip()).not.toBeNull();
		orbit.pressOn(get("button"));
		expect(tip()).toBeNull();
	});
});

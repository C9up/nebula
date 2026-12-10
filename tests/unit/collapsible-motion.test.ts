/**
 * The Collapsible panel animates as Radix's: it measures itself, publishes
 * the size through the CSSOM, stays shown while it closes, and does not
 * animate when it is open at first render.
 */

import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "../../src/molecules/Collapsible.js";
import { computedStyle, mount, tick } from "./helpers.js";

afterEach(() => {
	vi.restoreAllMocks();
	document.body.innerHTML = "";
	document.head.innerHTML = "";
});

const ANIMATED =
	"overflow-hidden data-open:animate-accordion-down data-closed:animate-accordion-up";

function collapsible(options: { defaultOpen?: boolean; class?: string } = {}) {
	return Collapsible({
		defaultOpen: options.defaultOpen,
		children: () =>
			html`${CollapsibleTrigger({ children: "More" })}${CollapsibleContent({
				class: options.class,
				children: "Detail",
			})}`,
	});
}

const trigger = (): HTMLElement | null =>
	document.querySelector<HTMLElement>("[data-slot='collapsible-trigger']");
const panel = (): HTMLElement | null =>
	document.querySelector<HTMLElement>("[data-slot='collapsible-content']");

/**
 * jsdom lays nothing out: give the panel this size. Other elements (the
 * trigger aurora measures on a click) keep jsdom's own measurement.
 */
function sized(width: number, height: number): string[] {
	const seen: string[] = [];
	const measure = HTMLElement.prototype.getBoundingClientRect;
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
		function (this: HTMLElement) {
			if (this.dataset.slot !== "collapsible-content")
				return measure.call(this);
			// What the animation looked like when the panel was measured.
			seen.push(this.style.animationName);
			return new DOMRect(0, 0, width, height);
		},
	);
	return seen;
}

/** The closing keyframes exist and every element declares them. */
function closingAnimates(): void {
	const style = document.createElement("style");
	style.textContent = "@keyframes accordion-up { to { height: 0 } }";
	document.head.appendChild(style);
	vi.spyOn(window, "getComputedStyle").mockReturnValue(
		computedStyle({
			animationName: "accordion-up",
			animationDuration: "200ms",
			animationDelay: "0s",
			animationIterationCount: "1",
			transitionProperty: "none",
			transitionDuration: "0s",
			transitionDelay: "0s",
		}),
	);
}

function ended(element: HTMLElement | null): void {
	const event = new Event("animationend");
	Object.defineProperty(event, "animationName", { value: "accordion-up" });
	element?.dispatchEvent(event);
}

describe("Collapsible > motion", () => {
	it("opens and closes at once without an animation", async () => {
		const view = mount(collapsible());
		trigger()?.click();
		expect(panel()?.hidden).toBe(false);

		trigger()?.click();
		await tick();
		expect(panel()?.dataset.state).toBe("closed");
		expect(panel()?.hidden).toBe(true);
		view.dispose();
	});

	it("publishes the measured size before the open animation runs", async () => {
		const seen = sized(320, 120);
		const view = mount(collapsible({ class: ANIMATED }));
		trigger()?.click();
		await tick();

		const element = panel();
		expect(
			element?.style.getPropertyValue("--radix-collapsible-content-height"),
		).toBe("120px");
		expect(
			element?.style.getPropertyValue("--radix-collapsible-content-width"),
		).toBe("320px");
		// Measured with the animation paused, then given back so it plays.
		expect(seen).toEqual(["none"]);
		expect(element?.style.animationName).toBe("");
		view.dispose();
	});

	it("stays shown until the closing animation ends", async () => {
		sized(320, 120);
		const view = mount(collapsible({ class: ANIMATED }));
		trigger()?.click();
		await tick();

		closingAnimates();
		trigger()?.click();
		await tick();
		expect(panel()?.dataset.state).toBe("closed");
		expect(panel()?.hidden).toBe(false);

		ended(panel());
		expect(panel()?.hidden).toBe(true);
		view.dispose();
	});

	it("reopening during the exit keeps the panel shown", async () => {
		sized(320, 120);
		const view = mount(collapsible({ class: ANIMATED }));
		trigger()?.click();
		await tick();

		closingAnimates();
		trigger()?.click();
		await tick();
		trigger()?.click();
		await tick();
		ended(panel());
		expect(panel()?.dataset.state).toBe("open");
		expect(panel()?.hidden).toBe(false);
		view.dispose();
	});

	it("does not animate on first render when open by default", async () => {
		sized(320, 120);
		const view = mount(collapsible({ defaultOpen: true, class: ANIMATED }));
		const element = panel();
		expect(element?.hidden).toBe(false);
		expect(element?.style.animationName).toBe("none");
		expect(
			element?.style.getPropertyValue("--radix-collapsible-content-height"),
		).toBe("120px");

		// After the first frame, the next toggle animates again.
		await new Promise((resolve) => requestAnimationFrame(resolve));
		trigger()?.click();
		await tick();
		expect(element?.style.animationName).toBe("");
		view.dispose();
	});
});

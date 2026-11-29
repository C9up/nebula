import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import { Button } from "../../src/atoms/Button.js";
import {
	Plan,
	PlanAction,
	PlanContent,
	PlanDescription,
	PlanFooter,
	PlanHeader,
	PlanTitle,
} from "../../src/organisms/Plan.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

describe("Plan", () => {
	it("shimmers its header while streaming and unfolds its steps", () => {
		const streaming = signal(true);
		const view = mount(
			Plan({
				isStreaming: streaming,
				children: () =>
					html`${PlanHeader({
						children: html`${PlanTitle({ children: "Plan: migrate" })}${PlanDescription({ children: "1 of 2 done" })}`,
						action: PlanAction({
							children: Button({ size: "sm", children: "Build" }),
						}),
					})}${PlanContent({ children: "Install" })}${PlanFooter({ children: "Footer" })}`,
			}),
		);
		const trigger = document.querySelector<HTMLButtonElement>(
			"[data-slot='trace-collapsible-trigger']",
		);
		const line = trigger?.querySelector<HTMLElement>(
			"[data-slot='trace-line']",
		);
		const root = document.querySelector("[data-slot='plan']");
		expect(line?.dataset.status).toBe("running");
		expect(root?.getAttribute("aria-busy")).toBe("true");
		expect(line?.textContent).toBe("Plan: migrate1 of 2 done");
		streaming(false);
		expect(line?.hasAttribute("data-status")).toBe(false);
		expect(root?.hasAttribute("aria-busy")).toBe(false);

		// The action sits beside the button, never inside it.
		const action = document.querySelector("[data-slot='plan-action']");
		expect(action?.closest("button")).toBeNull();
		expect(action?.parentElement?.dataset.slot).toBe("plan-header");

		expect(trigger?.getAttribute("aria-expanded")).toBe("false");
		trigger?.click();
		expect(trigger?.getAttribute("aria-expanded")).toBe("true");
		expect(
			document.querySelector<HTMLElement>(
				"[data-slot='trace-collapsible-content']",
			)?.hidden,
		).toBe(false);
		view.dispose();
	});

	it("starts open with defaultOpen", () => {
		const view = mount(
			Plan({
				defaultOpen: true,
				children: () =>
					html`${PlanHeader({ children: PlanTitle({ children: "Plan" }) })}${PlanContent(
						{ children: "Step" },
					)}`,
			}),
		);
		expect(
			document
				.querySelector("[data-slot='trace-collapsible-trigger']")
				?.getAttribute("aria-expanded"),
		).toBe("true");
		view.dispose();
	});
});

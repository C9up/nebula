import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	ModelSelector,
	ModelSelectorContent,
	ModelSelectorGroup,
	ModelSelectorItem,
	ModelSelectorList,
	ModelSelectorLogo,
	ModelSelectorTrigger,
} from "../../src/organisms/ModelSelector.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const names: Record<string, string> = {
	"gpt-5": "GPT-5",
	"gpt-5-mini": "GPT-5 mini",
};

function selector() {
	const model = signal("gpt-5");
	const view = mount(
		ModelSelector({
			children: () => html`
				${ModelSelectorTrigger({ label: () => `Model: ${names[model()]}`, children: () => names[model()] })}
				${ModelSelectorContent({
					children: () =>
						ModelSelectorList({
							value: model,
							onValueChange: model,
							children: () =>
								ModelSelectorGroup({
									heading: "OpenAI",
									children: html`${ModelSelectorItem({ value: "gpt-5", children: "GPT-5" })}${ModelSelectorItem({ value: "gpt-5-mini", children: "GPT-5 mini" })}`,
								}),
						}),
				})}
			`,
		}),
	);
	const trigger = document.querySelector<HTMLButtonElement>(
		"[data-slot=dropdown-menu-trigger]",
	);
	if (trigger === null) throw new Error("no trigger");
	return { view, model, trigger };
}

describe("ModelSelector", () => {
	it("names the trigger with its label and the current model", () => {
		const { view, trigger, model } = selector();
		expect(trigger.textContent?.replace(/\s+/g, " ").trim()).toBe("GPT-5");
		expect(trigger.getAttribute("aria-label")).toBe("Model: GPT-5");
		expect(trigger.querySelector(".sr-only")).toBeNull();
		model("gpt-5-mini");
		expect(trigger.getAttribute("aria-label")).toBe("Model: GPT-5 mini");
		expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
		expect(trigger.getAttribute("aria-expanded")).toBe("false");
		view.dispose();
	});

	it("opens a menu with the provider's label and the selected model checked", () => {
		const { view, trigger } = selector();
		trigger.click();
		expect(trigger.getAttribute("aria-expanded")).toBe("true");
		const rows = [...document.querySelectorAll("[role=menuitemradio]")];
		expect(rows.map((row) => row.getAttribute("aria-checked"))).toEqual([
			"true",
			"false",
		]);
		expect(document.body.textContent).toContain("OpenAI");
		view.dispose();
	});

	it("picks a model, updates the trigger and closes the menu", () => {
		const { view, model, trigger } = selector();
		trigger.click();
		const rows = [
			...document.querySelectorAll<HTMLElement>("[role=menuitemradio]"),
		];
		rows[1]?.click();
		expect(model()).toBe("gpt-5-mini");
		expect(trigger.textContent).toContain("GPT-5 mini");
		expect(trigger.getAttribute("aria-expanded")).toBe("false");
		view.dispose();
	});
});

describe("ModelSelectorLogo", () => {
	it("names the logo after the provider and loads only the given source", () => {
		const view = mount(
			ModelSelectorLogo({ provider: "openai", src: "/logos/openai.svg" }),
		);
		const image = document.querySelector("img");
		expect(image?.getAttribute("alt")).toBe("openai logo");
		expect(image?.getAttribute("src")).toBe("/logos/openai.svg");
		view.dispose();
	});
});

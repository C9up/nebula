import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Suggestion, Suggestions } from "../../src/organisms/Suggestion.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

describe("Suggestions", () => {
	it("is a named group of buttons that scrolls sideways", () => {
		const view = mount(
			Suggestions({
				label: "Suggestions",
				children: html`${Suggestion({ suggestion: "Fix the build" })}`,
			}),
		);
		const row = document.querySelector("[data-slot=suggestions]");
		expect(row?.getAttribute("role")).toBe("group");
		expect(row?.getAttribute("aria-label")).toBe("Suggestions");
		expect(row?.className).toContain("overflow-x-auto");
		view.dispose();
	});
});

describe("Suggestion", () => {
	it("sends its prompt when pressed", () => {
		const onClick = vi.fn();
		const view = mount(Suggestion({ suggestion: "Fix the build", onClick }));
		const button = document.querySelector("button");
		expect(button?.textContent).toBe("Fix the build");
		expect(button?.getAttribute("type")).toBe("button");
		expect(button?.dataset.variant).toBe("outline");
		expect(button?.dataset.size).toBe("sm");
		button?.click();
		expect(onClick).toHaveBeenCalledWith("Fix the build");
		view.dispose();
	});

	it("sends the prompt, not the label, when children replace it", () => {
		const onClick = vi.fn();
		const view = mount(
			Suggestion({
				suggestion: "Fix the failing build",
				onClick,
				children: "Fix",
			}),
		);
		const button = document.querySelector("button");
		expect(button?.textContent).toBe("Fix");
		button?.click();
		expect(onClick).toHaveBeenCalledWith("Fix the failing build");
		view.dispose();
	});
});

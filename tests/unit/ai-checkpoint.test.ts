import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Checkpoint,
	CheckpointIcon,
	CheckpointTrigger,
} from "../../src/organisms/Checkpoint.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const one = (selector: string): HTMLElement | null =>
	document.querySelector<HTMLElement>(selector);

describe("Checkpoint", () => {
	it("is a separator marker with its label and a restore button", () => {
		const restore = vi.fn();
		const view = mount(
			Checkpoint({
				children: html`${CheckpointIcon({})}Button renamed${CheckpointTrigger({
					label: "Restore to Button renamed",
					onClick: restore,
					children: "Restore",
				})}`,
			}),
		);
		const marker = one("[data-slot='checkpoint']");
		expect(marker?.dataset.variant).toBe("separator");
		expect(marker?.getAttribute("role")).toBe("status");
		const content = one("[data-slot='checkpoint-content']");
		expect(content?.classList.contains("inline-flex")).toBe(true);
		expect(content?.className).toContain(
			"group-data-[variant=separator]/marker:text-center",
		);
		expect(
			one("[data-slot='checkpoint-icon']")?.getAttribute("aria-hidden"),
		).toBe("true");
		expect(one("[data-slot='checkpoint-icon'] svg")).not.toBeNull();
		const button = one("[data-slot='button']");
		expect(button?.dataset.size).toBe("xs");
		expect(button?.dataset.variant).toBe("outline");
		expect(button?.getAttribute("aria-label")).toBe(
			"Restore to Button renamed",
		);
		button?.click();
		expect(restore).toHaveBeenCalledOnce();
		view.dispose();
	});

	it("wraps the button in a tooltip when given one", () => {
		const view = mount(
			CheckpointTrigger({ tooltip: "Restores this turn", children: "Restore" }),
		);
		expect(
			one("[data-slot='tooltip-trigger'] > [data-slot='button']"),
		).not.toBeNull();
		view.dispose();
	});
});

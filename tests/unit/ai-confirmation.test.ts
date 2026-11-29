import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Confirmation,
	ConfirmationAccepted,
	ConfirmationAction,
	ConfirmationActions,
	ConfirmationMedia,
	ConfirmationRejected,
	ConfirmationRequest,
	ConfirmationTitle,
} from "../../src/organisms/Confirmation.js";
import type { ToolApproval, ToolState } from "../../src/organisms/Tool.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const one = (selector: string): HTMLElement | null =>
	document.querySelector<HTMLElement>(selector);

function question(
	state: () => ToolState,
	approval: () => ToolApproval | undefined,
	answer: (approved: boolean) => void,
) {
	return Confirmation({
		state,
		approval,
		children: () => html`
			${ConfirmationMedia({ children: "$" })}
			${ConfirmationTitle({
				description: "The command runs in this project.",
				children: html`
					${ConfirmationRequest({ children: "Run rm -rf dist?" })}
					${ConfirmationAccepted({ children: "Approved" })}
					${ConfirmationRejected({ children: "Denied" })}
				`,
			})}
			${ConfirmationActions({
				children: html`
					${ConfirmationAction({ variant: "outline", onClick: () => answer(false), children: "Deny" })}
					${ConfirmationAction({ onClick: () => answer(true), children: "Approve" })}
				`,
			})}
		`,
	});
}

describe("Confirmation", () => {
	it("shows nothing before the call asks, then an outlined alert", async () => {
		const state = signal<ToolState>("input-available");
		const approval = signal<ToolApproval | undefined>(undefined);
		const view = mount(question(state, approval, () => {}));
		expect(one("[data-slot='confirmation']")).toBeNull();

		state("approval-requested");
		approval({ id: "a1" });
		await tick();
		const root = one("[data-slot='confirmation']");
		expect(root?.getAttribute("role")).toBe("alert");
		expect(root?.dataset.variant).toBe("outline");
		expect(root?.dataset.size).toBe("sm");
		expect(root?.className).toContain("border-border");
		expect(one("[data-slot='item-media']")?.dataset.variant).toBe("icon");
		expect(one("[data-slot='item-title']")?.textContent?.trim()).toBe(
			"Run rm -rf dist?",
		);
		expect(one("[data-slot='item-description']")?.textContent).toBe(
			"The command runs in this project.",
		);
		expect(
			document.querySelectorAll("[data-slot='item-actions'] button"),
		).toHaveLength(2);
		view.dispose();
	});

	it("answers through its actions, which then go", async () => {
		const state = signal<ToolState>("approval-requested");
		const approval = signal<ToolApproval | undefined>({ id: "a1" });
		const answer = vi.fn((approved: boolean) => {
			approval({ id: "a1", approved });
			state("approval-responded");
		});
		const view = mount(question(state, approval, answer));
		const buttons = document.querySelectorAll<HTMLButtonElement>(
			"[data-slot='item-actions'] button",
		);
		expect(buttons[1]?.dataset.size).toBe("sm");
		buttons[1]?.click();
		await tick();
		expect(answer).toHaveBeenCalledWith(true);
		expect(one("[data-slot='item-actions']")).toBeNull();
		expect(one("[data-slot='item-title']")?.textContent?.trim()).toBe(
			"Approved",
		);
		view.dispose();
	});

	it("says it was denied", async () => {
		const view = mount(
			question(
				() => "output-denied",
				() => ({ id: "a1", approved: false }),
				() => {},
			),
		);
		await tick();
		expect(one("[data-slot='item-title']")?.textContent?.trim()).toBe("Denied");
		view.dispose();
	});
});

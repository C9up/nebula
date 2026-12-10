import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	MessageBranch,
	MessageBranchContent,
	MessageBranchNext,
	MessageBranchPage,
	MessageBranchPrevious,
	type MessageBranchProps,
	MessageBranchSelector,
} from "../../src/organisms/MessageBranch.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const one = (selector: string): HTMLElement | null =>
	document.querySelector<HTMLElement>(selector);
const branches = (): HTMLElement[] => [
	...document.querySelectorAll<HTMLElement>(
		"[data-slot='message-branch-content']",
	),
];
const shown = (): string[] =>
	branches()
		.filter((branch) => !branch.hidden)
		.map((branch) => branch.textContent ?? "");
const page = (): string | null =>
	one("[data-slot='message-branch-page']")?.textContent ?? null;
const status = (): string | null =>
	one("[data-slot='message-branch-status']")?.textContent ?? null;
const previous = (): HTMLElement | null =>
	one("[data-slot='message-branch-previous']");
const next = (): HTMLElement | null => one("[data-slot='message-branch-next']");

function branched(
	versions: readonly string[],
	props: Omit<MessageBranchProps, "children"> = {},
) {
	return MessageBranch({
		...props,
		children: () =>
			html`${MessageBranchContent({ children: versions })}${MessageBranchSelector(
				{
					children: html`${MessageBranchPrevious({})}${MessageBranchPage({})}${MessageBranchNext({})}`,
				},
			)}`,
	});
}

describe("MessageBranch", () => {
	it("shows one branch, hides the others", () => {
		const view = mount(branched(["One", "Two", "Three"]));
		expect(branches()).toHaveLength(3);
		expect(shown()).toEqual(["One"]);
		expect(page()).toBe("1 of 3");
		expect(previous()?.getAttribute("aria-label")).toBe("Previous branch");
		expect(next()?.getAttribute("aria-label")).toBe("Next branch");
		expect(one("[data-slot='message-branch-selector']")?.hidden).toBe(false);
		expect(
			one("[data-slot='message-branch-selector']")?.getAttribute("role"),
		).toBe("group");
		view.dispose();
	});

	it("starts on defaultBranch", () => {
		const view = mount(branched(["One", "Two", "Three"], { defaultBranch: 2 }));
		expect(shown()).toEqual(["Three"]);
		expect(page()).toBe("3 of 3");
		view.dispose();
	});

	it("steps with the buttons, reports and announces each change", async () => {
		const onBranchChange = vi.fn();
		const view = mount(branched(["One", "Two", "Three"], { onBranchChange }));
		await tick();
		expect(status()).toBe("");
		next()?.click();
		expect(shown()).toEqual(["Two"]);
		expect(page()).toBe("2 of 3");
		expect(onBranchChange).toHaveBeenLastCalledWith(1);
		expect(status()).toBe("Branch 2 of 3");
		previous()?.click();
		expect(shown()).toEqual(["One"]);
		expect(onBranchChange).toHaveBeenLastCalledWith(0);
		expect(status()).toBe("Branch 1 of 3");
		view.dispose();
	});

	it("stops at the ends, the buttons staying focusable", () => {
		const onBranchChange = vi.fn();
		const view = mount(branched(["One", "Two"], { onBranchChange }));
		expect(previous()?.getAttribute("aria-disabled")).toBe("true");
		expect(previous()?.hasAttribute("disabled")).toBe(false);
		expect(next()?.hasAttribute("aria-disabled")).toBe(false);
		previous()?.click();
		expect(onBranchChange).not.toHaveBeenCalled();
		next()?.focus();
		next()?.click();
		expect(next()?.getAttribute("aria-disabled")).toBe("true");
		expect(previous()?.hasAttribute("aria-disabled")).toBe(false);
		// The focus stays on the button that was pressed.
		expect(document.activeElement).toBe(next());
		next()?.click();
		expect(onBranchChange).toHaveBeenCalledOnce();
		expect(shown()).toEqual(["Two"]);
		view.dispose();
	});

	it("wraps around with loop, as Vercel's", () => {
		const view = mount(branched(["One", "Two"], { loop: true }));
		expect(previous()?.hasAttribute("aria-disabled")).toBe(false);
		previous()?.click();
		expect(shown()).toEqual(["Two"]);
		next()?.click();
		expect(shown()).toEqual(["One"]);
		view.dispose();
	});

	it("hides the selector with a single branch", () => {
		const view = mount(branched(["Only"]));
		expect(one("[data-slot='message-branch-selector']")?.hidden).toBe(true);
		expect(shown()).toEqual(["Only"]);
		view.dispose();
	});

	it("follows a controlled branch and a growing list", () => {
		const index = signal(0);
		const versions = signal<readonly string[]>(["One"]);
		const view = mount(
			MessageBranch({
				branch: index,
				onBranchChange: (value) => index(value),
				children: () =>
					html`${MessageBranchContent({ children: versions })}${MessageBranchSelector(
						{
							children: html`${MessageBranchPage({})}${MessageBranchNext({})}`,
						},
					)}`,
			}),
		);
		expect(one("[data-slot='message-branch-selector']")?.hidden).toBe(true);
		versions(["One", "Two"]);
		expect(page()).toBe("1 of 2");
		expect(one("[data-slot='message-branch-selector']")?.hidden).toBe(false);
		index(1);
		expect(shown()).toEqual(["Two"]);
		next()?.click();
		expect(index()).toBe(1);
		view.dispose();
	});

	it("takes its texts", async () => {
		const view = mount(
			MessageBranch({
				announcement: (n, total) => `Version ${n} sur ${total}`,
				children: () =>
					html`${MessageBranchContent({ children: ["A", "B"] })}${MessageBranchSelector(
						{
							label: "Versions",
							children: html`${MessageBranchPrevious({ label: "Précédente" })}${MessageBranchPage(
								{ format: (n, total) => `${n}/${total}` },
							)}${MessageBranchNext({ label: "Suivante", children: "›" })}`,
						},
					)}`,
			}),
		);
		await tick();
		expect(
			one("[data-slot='message-branch-selector']")?.getAttribute("aria-label"),
		).toBe("Versions");
		expect(previous()?.getAttribute("aria-label")).toBe("Précédente");
		expect(next()?.textContent).toBe("›");
		expect(page()).toBe("1/2");
		next()?.click();
		expect(status()).toBe("Version 2 sur 2");
		view.dispose();
	});
});

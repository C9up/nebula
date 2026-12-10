import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThumbsUpIcon } from "../../src/lib/icons.js";
import {
	MessageAction,
	MessageActions,
	MessageToolbar,
} from "../../src/organisms/MessageActions.js";
import { mount, press, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const one = (selector: string): HTMLElement | null =>
	document.querySelector<HTMLElement>(selector);
const buttons = (): HTMLElement[] => [
	...document.querySelectorAll<HTMLElement>("[data-slot='message-action']"),
];

function stubClipboard(writeText: (text: string) => Promise<void>): void {
	vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
}

describe("MessageActions", () => {
	it("is a named horizontal toolbar of named buttons", () => {
		const view = mount(
			MessageActions({
				children: html`${MessageAction({ label: "Retry" })}${MessageAction({
					tooltip: "Like",
					children: ThumbsUpIcon(),
				})}`,
			}),
		);
		const row = one("[data-slot='message-actions']");
		expect(row?.getAttribute("role")).toBe("toolbar");
		expect(row?.getAttribute("aria-orientation")).toBe("horizontal");
		expect(row?.getAttribute("aria-label")).toBe("Message actions");
		const [retry, like] = buttons();
		expect(retry?.getAttribute("aria-label")).toBe("Retry");
		expect(retry?.dataset.variant).toBe("ghost");
		expect(retry?.dataset.size).toBe("icon-sm");
		// The tooltip's text names a button that has no label.
		expect(like?.getAttribute("aria-label")).toBe("Like");
		expect(
			one("[data-slot='tooltip-trigger'] > [data-slot='message-action']"),
		).not.toBeNull();
		view.dispose();
	});

	it("takes its name and classes", () => {
		const view = mount(
			MessageActions({ label: "Answer actions", class: "justify-end" }),
		);
		const row = one("[data-slot='message-actions']");
		expect(row?.getAttribute("aria-label")).toBe("Answer actions");
		expect(row?.className).toContain("justify-end");
		expect(row?.className).toContain("items-center");
		view.dispose();
	});

	it("is one tab stop the arrows move through, wrapping", () => {
		const view = mount(
			MessageActions({
				children: html`${MessageAction({ label: "A" })}${MessageAction({
					label: "B",
				})}${MessageAction({ label: "C" })}`,
			}),
		);
		const [a, b, c] = buttons();
		expect(a?.tabIndex).toBe(0);
		expect(b?.tabIndex).toBe(-1);
		expect(c?.tabIndex).toBe(-1);
		a?.focus();
		a?.dispatchEvent(press("ArrowRight"));
		expect(document.activeElement).toBe(b);
		b?.dispatchEvent(press("End"));
		expect(document.activeElement).toBe(c);
		c?.dispatchEvent(press("ArrowRight"));
		expect(document.activeElement).toBe(a);
		a?.dispatchEvent(press("ArrowLeft"));
		expect(document.activeElement).toBe(c);
		view.dispose();
	});

	it("presses the focused action with Enter", () => {
		const retry = vi.fn();
		const view = mount(
			MessageActions({
				children: MessageAction({ label: "Retry", onClick: retry }),
			}),
		);
		const [button] = buttons();
		button?.focus();
		button?.dispatchEvent(press("Enter"));
		expect(retry).toHaveBeenCalledOnce();
		view.dispose();
	});

	it("reflects a toggle's state and a disabled action", () => {
		const view = mount(
			html`${MessageAction({ label: "Like", pressed: true })}${MessageAction({
				label: "Share",
				disabled: true,
			})}`,
		);
		const [like, share] = buttons();
		expect(like?.getAttribute("aria-pressed")).toBe("true");
		expect(share?.hasAttribute("disabled")).toBe(true);
		view.dispose();
	});

	it("copies, shows a check, announces, then comes back", async () => {
		vi.useFakeTimers();
		const writeText = vi.fn(() => Promise.resolve());
		stubClipboard(writeText);
		const onCopy = vi.fn();
		const view = mount(
			MessageAction({ label: "Copy", copy: () => "The answer", onCopy }),
		);
		const [button] = buttons();
		const status = one("[data-slot='message-action-status']");
		expect(status?.getAttribute("aria-live")).toBe("polite");
		expect(status?.textContent).toBe("");
		button?.click();
		await vi.advanceTimersByTimeAsync(0);
		expect(writeText).toHaveBeenCalledWith("The answer");
		expect(onCopy).toHaveBeenCalledOnce();
		expect(button?.getAttribute("aria-label")).toBe("Copied");
		expect(status?.textContent).toBe("Copied");
		await vi.advanceTimersByTimeAsync(2000);
		expect(button?.getAttribute("aria-label")).toBe("Copy");
		expect(status?.textContent).toBe("");
		view.dispose();
	});

	it("claims nothing when the clipboard refuses", async () => {
		stubClipboard(() => Promise.reject(new Error("denied")));
		const onError = vi.fn();
		const view = mount(
			MessageAction({ label: "Copy", copy: "x", copiedLabel: "Done", onError }),
		);
		buttons()[0]?.click();
		await tick();
		expect(onError).toHaveBeenCalledOnce();
		expect(buttons()[0]?.getAttribute("aria-label")).toBe("Copy");
		expect(one("[data-slot='message-action-status']")?.textContent).toBe("");
		view.dispose();
	});

	it("reports a missing clipboard", () => {
		vi.stubGlobal("navigator", { ...navigator, clipboard: undefined });
		const onError = vi.fn();
		const view = mount(MessageAction({ label: "Copy", copy: "x", onError }));
		buttons()[0]?.click();
		expect(onError).toHaveBeenCalledOnce();
		view.dispose();
	});
});

describe("MessageToolbar", () => {
	it("lays the actions and the branch selector out on one row", () => {
		const view = mount(MessageToolbar({ children: "row" }));
		const row = one("[data-slot='message-toolbar']");
		expect(row?.className).toContain("justify-between");
		view.dispose();
	});
});

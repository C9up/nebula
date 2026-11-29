/**
 * A HoverCard opened by focus can be entered from the keyboard, which
 * Radix's cannot: Tab goes into the card as if it sat right after the
 * trigger, and leaves it back into the page around the trigger.
 */

import { html } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button } from "../../src/atoms/Button.js";
import {
	HoverCard,
	HoverCardContent,
	HoverCardTrigger,
} from "../../src/organisms/HoverCard.js";
import { mount, portalContent, press } from "./helpers.js";

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
	document.body.innerHTML = "";
});

const CARD_LINKS = html`<a href="/posts">Posts</a><a href="/likes">Likes</a>`;

function page(trigger: "link" | "button" = "link") {
	return mount(
		html`<button type="button" id="before">Before</button>${HoverCard({
			openDelay: 100,
			closeDelay: 100,
			children: () =>
				html`${
					trigger === "link"
						? HoverCardTrigger({ href: "/ada", children: "@ada" })
						: HoverCardTrigger({ children: Button({ children: "@ada" }) })
				}${HoverCardContent({ children: CARD_LINKS })}`,
		})}<button type="button" id="after">After</button>`,
	);
}

/** Focus the trigger's control and let the open delay pass. */
function focusAndOpen(): HTMLElement {
	const trigger = document.querySelector<HTMLElement>(
		"[data-slot='hover-card-trigger']",
	);
	const target =
		trigger?.querySelector<HTMLElement>("button") ?? trigger ?? null;
	if (target === null) throw new Error("no trigger");
	target.focus();
	vi.advanceTimersByTime(100);
	return target;
}

/** Press a key on whatever has focus, and say whether it was taken. */
function tab(shiftKey = false): boolean {
	const event = press("Tab", { shiftKey, cancelable: true });
	(document.activeElement ?? document.body).dispatchEvent(event);
	return event.defaultPrevented;
}

function triggerState(): string | null | undefined {
	return document
		.querySelector("[data-slot='hover-card-trigger']")
		?.getAttribute("data-state");
}

function cardLinks(): HTMLAnchorElement[] {
	return [...(portalContent()?.querySelectorAll("a") ?? [])];
}

describe("nebula > HoverCard keyboard", () => {
	it("Tab from the focused trigger moves into the open card", () => {
		const view = page();
		focusAndOpen();
		expect(portalContent()?.dataset.state).toBe("open");
		expect(tab()).toBe(true);
		expect(document.activeElement).toBe(cardLinks()[0]);
		expect(triggerState()).toBe("open");
		view.dispose();
	});

	it("Tab from the trigger is left alone while the card is closed", () => {
		const view = page();
		const trigger = document.querySelector<HTMLElement>(
			"[data-slot='hover-card-trigger']",
		);
		trigger?.focus();
		// Before the open delay: no card yet, the browser tabs on.
		expect(tab()).toBe(false);
		view.dispose();
	});

	it("Tab past the last control goes to what follows the trigger, and the card closes", () => {
		const view = page();
		focusAndOpen();
		tab();
		cardLinks()[1]?.focus();
		expect(tab()).toBe(true);
		expect(document.activeElement?.id).toBe("after");
		vi.advanceTimersByTime(100);
		expect(triggerState()).toBe("closed");
		view.dispose();
	});

	it("Shift+Tab before the first control goes back to the trigger, and the card stays", () => {
		const view = page();
		const trigger = focusAndOpen();
		tab();
		expect(tab(true)).toBe(true);
		expect(document.activeElement).toBe(trigger);
		vi.advanceTimersByTime(500);
		expect(triggerState()).toBe("open");
		view.dispose();
	});

	it("Tab between the card's controls is left to the browser", () => {
		const view = page();
		focusAndOpen();
		tab();
		// On the first of two links, Tab moves to the second by itself;
		// on the second, Shift+Tab moves back by itself.
		expect(tab()).toBe(false);
		cardLinks()[1]?.focus();
		expect(tab(true)).toBe(false);
		view.dispose();
	});

	it("Escape in the card closes it and returns to the trigger, which does not reopen it", () => {
		const view = page();
		const trigger = focusAndOpen();
		tab();
		document.activeElement?.dispatchEvent(press("Escape"));
		expect(document.activeElement).toBe(trigger);
		expect(triggerState()).toBe("closed");
		vi.advanceTimersByTime(500);
		expect(triggerState()).toBe("closed");
		expect(portalContent()).toBeNull();
		view.dispose();
	});

	it("Escape returns to the button a span trigger wraps", () => {
		const view = page("button");
		const button = focusAndOpen();
		expect(button.tagName).toBe("BUTTON");
		tab();
		expect(document.activeElement).toBe(cardLinks()[0]);
		document.activeElement?.dispatchEvent(press("Escape"));
		expect(document.activeElement).toBe(button);
		view.dispose();
	});

	it("focus leaving both the trigger and the card closes it", () => {
		const view = page();
		focusAndOpen();
		tab();
		document.querySelector<HTMLElement>("#before")?.focus();
		expect(triggerState()).toBe("open");
		vi.advanceTimersByTime(100);
		expect(triggerState()).toBe("closed");
		view.dispose();
	});
});

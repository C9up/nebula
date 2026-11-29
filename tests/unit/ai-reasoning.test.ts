import { html, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	Reasoning,
	ReasoningContent,
	ReasoningTrigger,
	useReasoning,
} from "../../src/organisms/Reasoning.js";
import { mount } from "./helpers.js";

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
	document.body.innerHTML = "";
});

const trigger = () =>
	document.querySelector<HTMLButtonElement>(
		"[data-slot='trace-collapsible-trigger']",
	);
const line = () =>
	document.querySelector<HTMLElement>("[data-slot='trace-line']");

function reasoning(
	streaming: () => boolean,
	text: () => string,
	extra: { defaultOpen?: boolean; duration?: number } = {},
) {
	return Reasoning({
		isStreaming: streaming,
		defaultOpen: extra.defaultOpen,
		duration: extra.duration,
		children: () =>
			html`${ReasoningTrigger()}${ReasoningContent({ children: text })}`,
	});
}

describe("Reasoning", () => {
	it("is a plain line until the text has a first character", () => {
		const text = signal("");
		const view = mount(reasoning(() => true, text));
		expect(trigger()).toBeNull();
		expect(line()?.dataset.status).toBe("running");
		expect(line()?.textContent).toBe("Thinking");
		expect(
			document.querySelector("[data-slot='trace-collapsible-content']"),
		).toBeNull();

		text("The deploy log has three phases.");
		expect(trigger()?.getAttribute("aria-expanded")).toBe("true");
		expect(
			document.querySelector("[data-slot='trace-collapsible-content-inner']")
				?.textContent,
		).toBe("The deploy log has three phases.");
		view.dispose();
	});

	it("opens when the model starts and closes a second after it stops, with the measured time", () => {
		const streaming = signal(false);
		const text = signal("Thinking about it.");
		const view = mount(reasoning(streaming, text));
		expect(trigger()?.getAttribute("aria-expanded")).toBe("false");
		expect(line()?.textContent).toBe("Thought for a few seconds");

		streaming(true);
		expect(trigger()?.getAttribute("aria-expanded")).toBe("true");
		expect(line()?.dataset.status).toBe("running");

		vi.advanceTimersByTime(3200);
		streaming(false);
		expect(line()?.textContent).toBe("Thought for 4s");
		expect(line()?.hasAttribute("data-status")).toBe(false);
		vi.advanceTimersByTime(999);
		expect(trigger()?.getAttribute("aria-expanded")).toBe("true");
		vi.advanceTimersByTime(1);
		expect(trigger()?.getAttribute("aria-expanded")).toBe("false");
		view.dispose();
	});

	it("lets the reader's toggle win over the automatic close", () => {
		const streaming = signal(true);
		const view = mount(reasoning(streaming, () => "Thinking about it."));
		trigger()?.click();
		expect(trigger()?.getAttribute("aria-expanded")).toBe("false");
		trigger()?.click();
		expect(trigger()?.getAttribute("aria-expanded")).toBe("true");
		streaming(false);
		vi.advanceTimersByTime(5000);
		expect(trigger()?.getAttribute("aria-expanded")).toBe("true");
		view.dispose();
	});

	it("does not open on its own when defaultOpen is false", () => {
		const streaming = signal(false);
		const view = mount(
			reasoning(streaming, () => "Thinking.", { defaultOpen: false }),
		);
		streaming(true);
		expect(trigger()?.getAttribute("aria-expanded")).toBe("false");
		view.dispose();
	});

	it("shows the duration the server measured, in the caller's words", () => {
		const view = mount(
			Reasoning({
				duration: 5,
				children: () =>
					html`${ReasoningTrigger({
						getThinkingMessage: (streaming, duration) =>
							streaming ? "Réflexion" : `Réflexion de ${duration} s`,
					})}${ReasoningContent({ children: "…" })}`,
			}),
		);
		expect(line()?.textContent).toBe("Réflexion de 5 s");
		view.dispose();
	});

	it("shares its state with the app's own parts", () => {
		const streaming = signal(true);
		let state: ReturnType<typeof useReasoning> | undefined;
		const view = mount(
			Reasoning({
				isStreaming: streaming,
				children: () => {
					state = useReasoning();
					return html`${ReasoningTrigger()}`;
				},
			}),
		);
		expect(state?.isStreaming()).toBe(true);
		expect(state?.isOpen()).toBe(true);
		streaming(false);
		expect(state?.isStreaming()).toBe(false);
		view.dispose();
	});
});

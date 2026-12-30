/**
 * The small molecules on a page the server rendered, in Chromium. The ids of
 * the server's markup are rewritten so they differ from the browser's: every
 * element is reached through a ref, so the components still work. What the
 * person typed or chose before the script ran is kept.
 */

import "../../nebula.css";
import {
	component,
	html,
	hydrate,
	renderToString,
	signal,
	type TemplateResult,
} from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "../../src/molecules/Accordion.js";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "../../src/molecules/Collapsible.js";
import {
	InputOTP,
	InputOTPGroup,
	InputOTPSlot,
} from "../../src/molecules/InputOTP.js";
import { NumberField } from "../../src/molecules/NumberField.js";
import { PasswordInput } from "../../src/molecules/PasswordInput.js";
import { Rating } from "../../src/molecules/Rating.js";
import {
	Stepper,
	StepperContent,
	StepperItem,
	StepperNext,
	StepperTitle,
	StepperTrigger,
} from "../../src/molecules/Stepper.js";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "../../src/molecules/Tabs.js";
import { TimeField } from "../../src/molecules/TimeField.js";
import { Toolbar, ToolbarButton } from "../../src/molecules/Toolbar.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
	host = document.createElement("div");
	document.body.appendChild(host);
});

afterEach(() => {
	dispose?.();
	dispose = undefined;
	host.remove();
});

function find<T extends HTMLElement = HTMLElement>(selector: string): T {
	const found = host.querySelector<T>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

/** The server's page, shown, with minted ids the browser will not repeat. */
function served(view: () => TemplateResult): () => void {
	const Page = component(view);
	// Only the minted ones, which end in a number: an app's own id stays.
	host.innerHTML = renderToString(Page()).replace(
		/ (id|for|aria-controls|aria-labelledby)="(?=[^"]*-\d)/g,
		' $1="server-',
	);
	return () => {
		dispose = hydrate(host, Page);
	};
}

describe("hydrated small molecules", () => {
	it("Tabs and Toolbar move with the arrows", async () => {
		served(
			() =>
				html`${Tabs({
					defaultValue: "a",
					children: () =>
						html`${TabsList({
							children: html`${TabsTrigger({ value: "a", children: "A" })}${TabsTrigger({ value: "b", children: "B" })}`,
						})}${TabsContent({ value: "a", children: "one" })}${TabsContent({ value: "b", children: "two" })}`,
				})}${Toolbar({
					label: "Format",
					children: html`${ToolbarButton({ children: "Bold" })}${ToolbarButton({ children: "Italic" })}`,
				})}`,
		)();
		const tabs = host.querySelectorAll<HTMLElement>("[role=tab]");
		tabs[0]?.focus();
		await userEvent.keyboard("{ArrowRight}");
		expect(document.activeElement).toBe(tabs[1]);
		expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");

		const buttons = host.querySelectorAll<HTMLElement>(
			"[data-slot=toolbar] button",
		);
		buttons[0]?.focus();
		await userEvent.keyboard("{ArrowRight}");
		expect(document.activeElement).toBe(buttons[1]);
	});

	it("Stepper focuses the heading of the step it arrives at", async () => {
		served(
			() =>
				html`${Stepper({
					children: () =>
						html`${[1, 2].map((step) =>
							StepperItem({
								step,
								children: () =>
									html`${StepperTrigger({ children: html`${StepperTitle({ children: `Name ${step}` })}` })}`,
							}),
						)}${[1, 2].map((step) =>
							StepperContent({ step, children: html`<h3>Head ${step}</h3>` }),
						)}${StepperNext({})}`,
				})}`,
		)();
		await userEvent.click(find("[data-slot=stepper-next]"));
		await vi.waitFor(() =>
			expect(document.activeElement?.textContent).toBe("Head 2"),
		);
		expect(find("[data-slot=stepper-announcer]").textContent).toBe(
			"Step 2 of 2: Name 2",
		);
	});

	it("Accordion and Collapsible open and close", async () => {
		served(
			() =>
				html`${Accordion({
					collapsible: true,
					children: () =>
						html`${AccordionItem({
							value: "a",
							children: () =>
								html`${AccordionTrigger({ children: "Q" })}${AccordionContent({ children: "Answer" })}`,
						})}`,
				})}${Collapsible({
					children: () =>
						html`${CollapsibleTrigger({ children: "More" })}${CollapsibleContent({ children: "Hidden" })}`,
				})}`,
		)();
		const panel = find("[data-slot=accordion-content]");
		await userEvent.click(find("[data-slot=accordion-trigger]"));
		expect(panel.hidden).toBe(false);
		// Followed its content again once the opening keyframes ended.
		await vi.waitFor(() =>
			expect(
				panel.style.getPropertyValue("--radix-accordion-content-height"),
			).toBe(""),
		);
		await userEvent.click(find("[data-slot=accordion-trigger]"));
		await vi.waitFor(() => expect(panel.hidden).toBe(true));

		const content = find("[data-slot=collapsible-content]");
		await userEvent.click(find("[data-slot=collapsible-trigger]"));
		expect(content.hidden).toBe(false);
		expect(
			content.style.getPropertyValue("--radix-collapsible-content-height"),
		).not.toBe("");
		await userEvent.click(find("[data-slot=collapsible-trigger]"));
		await vi.waitFor(() => expect(content.hidden).toBe(true));
	});
});

describe("typed before hydration", () => {
	it("NumberField keeps it and reports it; a held button repeats", async () => {
		const changes: (number | null)[] = [];
		const start = served(
			() =>
				html`${NumberField({
					name: "n",
					locale: "en-US",
					defaultValue: 1,
					onValueChange: (value) => changes.push(value),
				})}`,
		);
		const input = find<HTMLInputElement>("[data-slot=number-field-input]");
		await userEvent.fill(input, "1234.5");
		start();
		expect(input.value).toBe("1,234.5");
		expect(changes).toEqual([1234.5]);
		expect(find<HTMLInputElement>("input[type=hidden]").value).toBe("1234.5");

		input.focus();
		await userEvent.keyboard("{ArrowUp}");
		await userEvent.keyboard("{Enter}");
		// Up goes to the next multiple of the step.
		expect(input.value).toBe("1,235");

		const more = find("[data-slot=number-field-increment]");
		const at = { button: 0, bubbles: true, cancelable: true };
		more.dispatchEvent(new PointerEvent("pointerdown", at));
		await vi.waitFor(() => expect(changes.length).toBeGreaterThan(5));
		more.dispatchEvent(new PointerEvent("pointerup", at));
		const held = changes.length;
		await new Promise((done) => setTimeout(done, 200));
		expect(changes.length).toBe(held);
	});

	it("NumberField leaves a text it cannot read yet", async () => {
		const start = served(() => html`${NumberField({ name: "n" })}`);
		const input = find<HTMLInputElement>("[data-slot=number-field-input]");
		await userEvent.fill(input, "-");
		start();
		expect(input.value).toBe("-");
	});

	it("a controlled NumberField takes the app's value", async () => {
		const changes: (number | null)[] = [];
		const start = served(
			() =>
				html`${NumberField({
					locale: "en-US",
					value: 7,
					onValueChange: (value) => changes.push(value),
				})}`,
		);
		const input = find<HTMLInputElement>("[data-slot=number-field-input]");
		await userEvent.fill(input, "9");
		start();
		expect(changes).toEqual([9]);
		expect(input.value).toBe("7");
	});

	it("TimeField keeps the time typed in the native input", async () => {
		const changes: string[] = [];
		const start = served(
			() =>
				html`<label id="when-label" for="when">When</label>${TimeField({
					id: "when",
					name: "t",
					hourCycle: 24,
					locale: "en-GB",
					onValueChange: (value) => changes.push(value),
				})}`,
		);
		const native = find<HTMLInputElement>("input[type=time]");
		native.focus();
		native.value = "14:05";
		start();
		const segments = host.querySelectorAll<HTMLInputElement>("[data-segment]");
		expect([...segments].map((segment) => segment.value)).toEqual(["14", "05"]);
		expect(changes).toEqual(["14:05"]);
		expect(find<HTMLInputElement>("input[type=hidden]").value).toBe("14:05");
		expect(document.activeElement).toBe(segments[0]);
		expect(
			find("[data-slot=time-field-group]").getAttribute("aria-labelledby"),
		).toBe("when-label");
		await userEvent.keyboard("{ArrowRight}");
		expect(document.activeElement).toBe(segments[1]);
	});

	it("PasswordInput keeps it, tells the app, and hides on submit", async () => {
		const typed = signal("");
		const Form = () =>
			html`<form>${PasswordInput({
				name: "p",
				value: typed,
				onInput: (value) => typed(value),
			})}</form>`;
		const start = served(Form);
		const input = find<HTMLInputElement>("input[name=p]");
		await userEvent.fill(input, "secret");
		start();
		expect(input.value).toBe("secret");
		expect(typed()).toBe("secret");

		await userEvent.click(find("[data-slot=password-input-toggle]"));
		expect(input.type).toBe("text");
		const form = find<HTMLFormElement>("form");
		let atSubmit = "";
		form.addEventListener("submit", (event) => {
			event.preventDefault();
			atSubmit = input.type;
		});
		form.requestSubmit();
		expect(atSubmit).toBe("password");
	});

	it("InputOTP keeps a code typed box by box or all in one", async () => {
		for (const filled of [["1", "2", "3"], ["123"]]) {
			const codes: string[] = [];
			const start = served(
				() =>
					html`${InputOTP({
						length: 4,
						name: "code",
						onValueChange: (value) => codes.push(value),
						children: () =>
							html`${InputOTPGroup({
								children: html`${[0, 1, 2, 3].map(() => InputOTPSlot({}))}`,
							})}`,
					})}`,
			);
			const boxes = host.querySelectorAll<HTMLInputElement>(
				"[data-slot=input-otp-slot]",
			);
			for (const [index, text] of filled.entries()) {
				const box = boxes[index];
				if (box) await userEvent.fill(box, text);
			}
			start();
			expect([...boxes].map((box) => box.value)).toEqual(["1", "2", "3", ""]);
			expect(codes.at(-1)).toBe("123");
			expect(find<HTMLInputElement>("input[name=code]").value).toBe("123");
			boxes[3]?.focus();
			await userEvent.keyboard("{Backspace}");
			expect(document.activeElement).toBe(boxes[2]);
			await userEvent.keyboard("{ArrowLeft}");
			expect(document.activeElement).toBe(boxes[1]);
			dispose?.();
			dispose = undefined;
		}
	});

	it("Rating keeps the star chosen before", async () => {
		const chosen: number[] = [];
		const start = served(
			() =>
				html`${Rating({
					name: "score",
					defaultValue: 2,
					onValueChange: (value) => chosen.push(value),
				})}`,
		);
		const radios = host.querySelectorAll<HTMLInputElement>("input[type=radio]");
		radios[4]?.click();
		start();
		expect(radios[4]?.checked).toBe(true);
		expect(chosen).toEqual([5]);
		expect(
			[...host.querySelectorAll("[data-slot=rating-item]")].map((item) =>
				item.getAttribute("data-state"),
			),
		).toEqual(["full", "full", "full", "full", "full"]);
	});
});

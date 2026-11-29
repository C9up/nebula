import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import { Attachment } from "../../src/molecules/Attachment.js";
import { Bubble } from "../../src/molecules/Bubble.js";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
	InputGroupTextarea,
} from "../../src/molecules/InputGroup.js";
import {
	InputOTP,
	InputOTPGroup,
	InputOTPSlot,
} from "../../src/molecules/InputOTP.js";
import { RadioGroup, RadioGroupItem } from "../../src/molecules/RadioGroup.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

function only<T extends Element>(selector: string, kind: new () => T): T {
	const found = document.querySelector(selector);
	if (!(found instanceof kind)) throw new Error(`no ${selector}`);
	return found;
}

describe("InputGroupAddon", () => {
	function group() {
		return InputGroup({
			children: html`${InputGroupInput({ id: "query" })}${InputGroupAddon({
				children: html`<span data-testid="unit">€</span><button type="button">Clear</button>`,
			})}`,
		});
	}

	it("focuses the input when its own surface is clicked", () => {
		const view = mount(group());
		only("[data-testid='unit']", HTMLSpanElement).click();
		expect(document.activeElement?.id).toBe("query");
		view.dispose();
	});

	it("focuses a textarea control too", () => {
		const view = mount(
			InputGroup({
				children: html`${InputGroupTextarea({ id: "message" })}${InputGroupAddon(
					{
						align: "block-end",
						children: html`<span data-testid="count">0/280</span>`,
					},
				)}`,
			}),
		);
		only("[data-testid='count']", HTMLSpanElement).click();
		expect(document.activeElement?.id).toBe("message");
		view.dispose();
	});

	it("leaves a click on a button inside it to the button", () => {
		const view = mount(group());
		only("[data-slot='input-group-addon'] button", HTMLButtonElement).click();
		expect(document.activeElement?.id).not.toBe("query");
		view.dispose();
	});
});

describe("InputOTPSlot", () => {
	it("marks the focused box active, and only while it has focus", () => {
		const view = mount(
			InputOTP({
				length: 2,
				children: () =>
					InputOTPGroup({ children: [InputOTPSlot({}), InputOTPSlot({})] }),
			}),
		);
		const boxes = [
			...document.querySelectorAll<HTMLInputElement>("input[data-otp-index]"),
		];
		boxes[1]?.focus();
		expect(boxes[1]?.getAttribute("data-active")).toBe("true");
		expect(boxes[0]?.hasAttribute("data-active")).toBe(false);
		boxes[1]?.blur();
		expect(boxes[1]?.hasAttribute("data-active")).toBe(false);
		view.dispose();
	});
});

describe("RadioGroupItem", () => {
	it("follows the checked input with data-state when uncontrolled", () => {
		const view = mount(
			RadioGroup({
				name: "plan",
				defaultValue: "free",
				children: () =>
					html`${RadioGroupItem({ value: "free", children: "Free" })}${RadioGroupItem(
						{ value: "pro", children: "Pro" },
					)}`,
			}),
		);
		const pro = only("input[value='pro']", HTMLInputElement);
		const free = only("input[value='free']", HTMLInputElement);
		expect(free.getAttribute("data-state")).toBe("checked");
		pro.checked = true;
		pro.dispatchEvent(new Event("change", { bubbles: true }));
		expect(pro.getAttribute("data-state")).toBe("checked");
		expect(free.getAttribute("data-state")).toBe("unchecked");
		view.dispose();
	});
});

describe("Attachment", () => {
	it("names the link laid over the chip after the file", () => {
		const view = mount(
			Attachment({ name: "report.pdf", href: "/files/report.pdf" }),
		);
		const link = only("[data-slot='attachment-trigger']", HTMLAnchorElement);
		expect(link.getAttribute("href")).toBe("/files/report.pdf");
		expect(link.textContent?.trim()).toBe("report.pdf");
		view.dispose();
	});

	it("is a bare root for its parts when given children", () => {
		const view = mount(
			Attachment({ size: "sm", state: "uploading", children: "parts" }),
		);
		const root = only("[data-slot='attachment']", HTMLDivElement);
		expect(root.getAttribute("data-size")).toBe("sm");
		expect(root.getAttribute("data-state")).toBe("uploading");
		expect(root.textContent).toBe("parts");
		view.dispose();
	});
});

describe("Bubble", () => {
	it("clamps collapsedLines to a class the stylesheet defines", () => {
		const view = mount(
			Bubble({ collapsible: true, collapsedLines: 40, children: "Long" }),
		);
		const content = only("[data-slot='bubble-content']", HTMLDivElement);
		expect(content.classList.contains("line-clamp-12")).toBe(true);
		view.dispose();
	});
});

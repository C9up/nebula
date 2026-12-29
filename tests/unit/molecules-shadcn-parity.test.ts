/**
 * Molecules behaving as shadcn's Radix flavour does: what is shown when, the
 * keyboard, and the props shadcn's docs demos use.
 */

import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "../../src/molecules/Accordion.js";
import {
	Bubble,
	BubbleContent,
	BubbleReactions,
} from "../../src/molecules/Bubble.js";
import {
	Field,
	FieldDescription,
	FieldLabel,
	FieldSet,
} from "../../src/molecules/Field.js";
import {
	InputOTP,
	InputOTPGroup,
	InputOTPSlot,
} from "../../src/molecules/InputOTP.js";
import { Item, ItemContent } from "../../src/molecules/Item.js";
import {
	Message,
	MessageAvatar,
	MessageContent,
	MessageFooter,
} from "../../src/molecules/Message.js";
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from "../../src/molecules/Resizable.js";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "../../src/molecules/Tabs.js";
import {
	ToggleGroup,
	ToggleGroupItem,
} from "../../src/molecules/ToggleGroup.js";
import { mount, press, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const all = (selector: string): HTMLElement[] => [
	...document.querySelectorAll<HTMLElement>(selector),
];

function sections(
	options: {
		value?: () => string | undefined;
		onValueChange?: (open: readonly string[]) => void;
		disabled?: string;
	} = {},
) {
	return Accordion({
		type: "single",
		collapsible: true,
		value: options.value,
		onValueChange: options.onValueChange,
		children: () =>
			["a", "b", "c"].map((value) =>
				AccordionItem({
					value,
					disabled: options.disabled === value,
					children: () =>
						html`${AccordionTrigger({ children: value })}${AccordionContent({
							class: "border px-4",
							children: `Body ${value}`,
						})}`,
				}),
			),
	});
}

describe("Accordion", () => {
	it("hides a closed panel and shows it once opened", async () => {
		const view = mount(sections());
		const panel = all("[data-slot='accordion-content']")[0];
		expect(panel?.hidden).toBe(true);
		all("[data-slot='accordion-trigger']")[0]?.click();
		expect(panel?.hidden).toBe(false);
		expect(panel?.dataset.state).toBe("open");
		all("[data-slot='accordion-trigger']")[0]?.click();
		// The close waits for the keyframes the click put on the panel; jsdom
		// runs none, so it ends on the next microtask.
		await tick();
		expect(panel?.hidden).toBe(true);
		view.dispose();
	});

	it("keeps every header a tab stop, and wraps the arrows", () => {
		const view = mount(sections());
		const triggers = all("[data-slot='accordion-trigger']");
		expect(triggers.every((trigger) => !trigger.hasAttribute("tabindex"))).toBe(
			true,
		);
		triggers[2]?.focus();
		triggers[2]?.dispatchEvent(press("ArrowDown"));
		expect(document.activeElement).toBe(triggers[0]);
		triggers[0]?.dispatchEvent(press("ArrowUp"));
		expect(document.activeElement).toBe(triggers[2]);
		triggers[2]?.dispatchEvent(press("Home"));
		expect(document.activeElement).toBe(triggers[0]);
		view.dispose();
	});

	it("skips a disabled header", () => {
		const view = mount(sections({ disabled: "b" }));
		const triggers = all("[data-slot='accordion-trigger']");
		triggers[0]?.focus();
		triggers[0]?.dispatchEvent(press("ArrowDown"));
		expect(document.activeElement).toBe(triggers[2]);
		view.dispose();
	});

	it("follows a controlled value and asks for changes", () => {
		const open = signal<string | undefined>("b");
		const asked: string[][] = [];
		const view = mount(
			sections({
				value: open,
				onValueChange: (next) => asked.push([...next]),
			}),
		);
		const triggers = all("[data-slot='accordion-trigger']");
		expect(triggers[1]?.getAttribute("aria-expanded")).toBe("true");
		open("c");
		expect(triggers[2]?.getAttribute("aria-expanded")).toBe("true");
		expect(triggers[1]?.getAttribute("aria-expanded")).toBe("false");
		triggers[0]?.click();
		expect(asked).toEqual([["a"]]);
		view.dispose();
	});
});

describe("Field parts outside a Field", () => {
	it("render under a fieldset, and a label takes its for", () => {
		const view = mount(
			FieldSet({
				children: html`${FieldDescription({ children: "Secure" })}${FieldLabel({
					for: "card",
					children: "Card",
				})}`,
			}),
		);
		expect(
			document.querySelector("[data-slot='field-description']")?.textContent,
		).toBe("Secure");
		expect(document.querySelector("label")?.getAttribute("for")).toBe("card");
		view.dispose();
	});

	it("still point at the field's ids inside one", () => {
		const view = mount(
			Field({
				children: () => html`${FieldLabel({ children: "Email" })}`,
			}),
		);
		expect(document.querySelector("label")?.getAttribute("for")).toMatch(
			/field/,
		);
		view.dispose();
	});
});

describe("InputOTP", () => {
	const otp = (props: {
		defaultValue?: string;
		value?: () => string | undefined;
	}) =>
		InputOTP({
			length: 3,
			...props,
			children: () =>
				InputOTPGroup({
					children: [InputOTPSlot({}), InputOTPSlot({}), InputOTPSlot({})],
				}),
		});
	const boxes = (): string[] =>
		[
			...document.querySelectorAll<HTMLInputElement>(
				"[data-slot='input-otp-slot']",
			),
		].map((box) => box.value);

	it("shows defaultValue in the boxes", () => {
		const view = mount(otp({ defaultValue: "12" }));
		expect(boxes()).toEqual(["1", "2", ""]);
		view.dispose();
	});

	it("follows a controlled value", () => {
		const code = signal<string | undefined>("123");
		const view = mount(otp({ value: code }));
		expect(boxes()).toEqual(["1", "2", "3"]);
		code("9");
		expect(boxes()).toEqual(["9", "", ""]);
		view.dispose();
	});
});

describe("Item", () => {
	it("renders the row as a link when given an href", () => {
		const view = mount(
			Item({ href: "/profile", children: ItemContent({ children: "Me" }) }),
		);
		const row = document.querySelector("[data-slot='item']");
		expect(row?.tagName).toBe("A");
		expect(row?.getAttribute("href")).toBe("/profile");
		view.dispose();
	});
});

describe("Bubble composed", () => {
	it("takes shadcn's parts with no content box of its own", () => {
		const view = mount(
			Bubble({
				composed: true,
				variant: "muted",
				children: html`${BubbleContent({ children: "Hi" })}${BubbleReactions({
					label: "Reactions: thumbs up",
					children: "👍",
				})}`,
			}),
		);
		expect(
			document.querySelectorAll("[data-slot='bubble-content']"),
		).toHaveLength(1);
		const reactions = document.querySelector("[data-slot='bubble-reactions']");
		expect(reactions?.getAttribute("role")).toBe("img");
		expect(reactions?.getAttribute("aria-label")).toBe("Reactions: thumbs up");
		view.dispose();
	});
});

describe("Message", () => {
	it("reads parts as children when no shorthand prop is set", () => {
		const view = mount(
			Message({
				align: "end",
				children: html`${MessageAvatar({ children: "ME" })}${MessageContent({
					children: html`${Bubble({ children: "Hi" })}${MessageFooter({ children: "Delivered" })}`,
				})}`,
			}),
		);
		const root = document.querySelector("[data-slot='message']");
		expect(root?.getAttribute("data-align")).toBe("end");
		expect(
			root?.querySelectorAll("[data-slot='message-content']"),
		).toHaveLength(1);
		expect(root?.querySelectorAll("[data-slot='bubble']")).toHaveLength(1);
		view.dispose();
	});

	it("keeps the shorthand for plain text", () => {
		const view = mount(Message({ children: "Hello" }));
		expect(
			document.querySelector("[data-slot='bubble-content']")?.textContent,
		).toBe("Hello");
		view.dispose();
	});
});

describe("Resizable", () => {
	it("takes shadcn's orientation and the first panel's defaultSize", () => {
		const view = mount(
			ResizablePanelGroup({
				orientation: "vertical",
				children: () =>
					html`${ResizablePanel({ defaultSize: "25%", children: "A" })}${ResizableHandle(
						{},
					)}${ResizablePanel({ defaultSize: "75%", children: "B" })}`,
			}),
		);
		const first = document.querySelector<HTMLElement>(
			"[data-slot='resizable-panel']",
		);
		expect(first?.style.flex).toBe("25 1 0px");
		expect(
			document
				.querySelector("[data-slot='resizable-panel-group']")
				?.getAttribute("aria-orientation"),
		).toBe("vertical");
		view.dispose();
	});
});

describe("Tabs", () => {
	it("marks each panel active or inactive, as Radix", () => {
		const view = mount(
			Tabs({
				defaultValue: "a",
				children: () =>
					html`${TabsList({
						children: html`${TabsTrigger({ value: "a", children: "A" })}${TabsTrigger(
							{
								value: "b",
								children: "B",
							},
						)}`,
					})}${TabsContent({ value: "a", children: "1" })}${TabsContent({
						value: "b",
						children: "2",
					})}`,
			}),
		);
		const panels = all("[data-slot='tabs-content']");
		expect(panels.map((panel) => panel.dataset.state)).toEqual([
			"active",
			"inactive",
		]);
		view.dispose();
	});
});

describe("ToggleGroup", () => {
	const group = (props: {
		type: "single" | "multiple";
		value?: () => string | undefined;
		defaultValue?: string;
	}) =>
		ToggleGroup({
			...props,
			children: () =>
				["a", "b", "c"].map((value) =>
					ToggleGroupItem({ value, children: value }),
				),
		});

	it("is one tab stop, on the pressed item", () => {
		const view = mount(group({ type: "single", defaultValue: "b" }));
		const items = all("[data-slot='toggle-group-item']");
		expect(items.map((item) => item.tabIndex)).toEqual([-1, 0, -1]);
		view.dispose();
	});

	it("moves with the arrows and wraps", () => {
		const view = mount(group({ type: "multiple" }));
		const items = all("[data-slot='toggle-group-item']");
		expect(
			document
				.querySelector("[data-slot='toggle-group']")
				?.getAttribute("role"),
		).toBe("toolbar");
		items[2]?.focus();
		items[2]?.dispatchEvent(press("ArrowRight"));
		expect(document.activeElement).toBe(items[0]);
		expect(items[0]?.tabIndex).toBe(0);
		items[0]?.dispatchEvent(press("ArrowLeft"));
		expect(document.activeElement).toBe(items[2]);
		view.dispose();
	});

	it("follows a controlled value", () => {
		const value = signal<string | undefined>("a");
		const view = mount(group({ type: "single", value }));
		const items = all("[data-slot='toggle-group-item']");
		expect(items[0]?.getAttribute("aria-checked")).toBe("true");
		value("c");
		expect(items[2]?.getAttribute("aria-checked")).toBe("true");
		expect(items[0]?.getAttribute("aria-checked")).toBe("false");
		view.dispose();
	});
});

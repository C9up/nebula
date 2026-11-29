import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Avatar, AvatarFallback, AvatarImage } from "../../src/atoms/Avatar.js";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "../../src/molecules/Accordion.js";
import {
	Breadcrumb,
	BreadcrumbEllipsis,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbList,
	BreadcrumbPage,
	BreadcrumbSeparator,
} from "../../src/molecules/Breadcrumb.js";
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
import { mount, press } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const all = (selector: string): HTMLElement[] => [
	...document.querySelectorAll<HTMLElement>(selector),
];

/** The parts, assembled. `() =>` so they see `Collapsible`'s context. */
function collapsible(options: { disabled?: boolean } = {}) {
	return Collapsible({
		disabled: options.disabled,
		children: () =>
			html`${CollapsibleTrigger({ children: "More" })}${CollapsibleContent({
				children: "Detail",
			})}`,
	});
}

describe("Collapsible", () => {
	it("starts closed, with the panel hidden", () => {
		// `hidden`, as Radix: not painted, not tabbable, not read. An attribute
		// the server writes, so the panel is closed before hydration, and no
		// `style` attribute a strict CSP would block.
		const view = mount(collapsible());
		const trigger = document.querySelector("[data-slot='collapsible-trigger']");
		const panel = document.querySelector<HTMLElement>(
			"[data-slot='collapsible-content']",
		);

		expect(trigger?.getAttribute("aria-expanded")).toBe("false");
		expect(panel?.hidden).toBe(true);
		expect(panel?.dataset.state).toBe("closed");
		expect(panel?.hasAttribute("style")).toBe(false);
		view.dispose();
	});

	it("puts the caller's classes on the panel itself", () => {
		// They used to sit on an inner wrapper squeezed to 0fr, whose border
		// and padding cannot shrink: a closed panel showed as a line.
		const view = mount(
			Collapsible({
				children: () =>
					html`${CollapsibleTrigger({ children: "More" })}${CollapsibleContent({
						class: "rounded-md border px-4 py-2",
						children: "Details",
					})}`,
			}),
		);
		const panel = document.querySelector<HTMLElement>(
			"[data-slot='collapsible-content']",
		);
		expect(panel?.className).toContain("border");
		expect(panel?.textContent).toBe("Details");
		view.dispose();
	});

	it("opens on click and shows the panel", () => {
		const view = mount(collapsible());
		document
			.querySelector<HTMLElement>("[data-slot='collapsible-trigger']")
			?.click();

		const trigger = document.querySelector("[data-slot='collapsible-trigger']");
		const panel = document.querySelector<HTMLElement>(
			"[data-slot='collapsible-content']",
		);
		expect(trigger?.getAttribute("aria-expanded")).toBe("true");
		expect(panel?.hidden).toBe(false);
		expect(panel?.dataset.state).toBe("open");
		view.dispose();
	});

	it("points the trigger at the panel it controls", () => {
		const view = mount(collapsible());
		const trigger = document.querySelector("[data-slot='collapsible-trigger']");
		const panel = document.querySelector("[data-slot='collapsible-content']");
		expect(trigger?.getAttribute("aria-controls")).toBe(panel?.id);
		view.dispose();
	});

	it("refuses to open while disabled", () => {
		const view = mount(collapsible({ disabled: true }));
		document
			.querySelector<HTMLElement>("[data-slot='collapsible-trigger']")
			?.click();
		expect(
			document
				.querySelector("[data-slot='collapsible-trigger']")
				?.getAttribute("aria-expanded"),
		).toBe("false");
		view.dispose();
	});
});

describe("Accordion", () => {
	const items = [
		{ value: "a", trigger: "A", content: "Body A" },
		{ value: "b", trigger: "B", content: "Body B" },
	];

	/** The parts, assembled. `() =>` so they see the group's context. */
	function accordion(options: {
		type?: "single" | "multiple";
		collapsible?: boolean;
		defaultValue?: string;
		onValueChange?: (open: readonly string[]) => void;
	}) {
		return Accordion({
			type: options.type,
			collapsible: options.collapsible,
			defaultValue: options.defaultValue,
			onValueChange: options.onValueChange,
			children: () =>
				items.map((item) =>
					AccordionItem({
						value: item.value,
						children: () =>
							html`${AccordionTrigger({
								children: item.trigger,
							})}${AccordionContent({ children: item.content })}`,
					}),
				),
		});
	}

	it("closes the open section when another opens, in single mode", () => {
		const view = mount(accordion({}));
		const triggers = all("[data-slot='accordion-trigger']");

		triggers[0]?.click();
		expect(triggers[0]?.getAttribute("aria-expanded")).toBe("true");

		triggers[1]?.click();
		expect(triggers[0]?.getAttribute("aria-expanded")).toBe("false");
		expect(triggers[1]?.getAttribute("aria-expanded")).toBe("true");
		view.dispose();
	});

	it("keeps sections independent in multiple mode", () => {
		const view = mount(accordion({ type: "multiple" }));
		const triggers = all("[data-slot='accordion-trigger']");
		triggers[0]?.click();
		triggers[1]?.click();
		expect(triggers[0]?.getAttribute("aria-expanded")).toBe("true");
		expect(triggers[1]?.getAttribute("aria-expanded")).toBe("true");
		view.dispose();
	});

	it("lets a single accordion close entirely when collapsible", () => {
		const view = mount(accordion({ collapsible: true }));
		const trigger = all("[data-slot='accordion-trigger']")[0];
		trigger?.click();
		trigger?.click();
		expect(trigger?.getAttribute("aria-expanded")).toBe("false");
		view.dispose();
	});

	it("keeps the open section of a single accordion open by default, as Radix", () => {
		const view = mount(accordion({}));
		const trigger = all("[data-slot='accordion-trigger']")[0];
		trigger?.click();
		trigger?.click();
		expect(trigger?.getAttribute("aria-expanded")).toBe("true");
		// Radix marks the header that cannot close.
		expect(trigger?.getAttribute("aria-disabled")).toBe("true");
		view.dispose();
	});

	it("holds the last section open when collapsible is off", () => {
		const view = mount(accordion({ collapsible: false, defaultValue: "a" }));
		const trigger = all("[data-slot='accordion-trigger']")[0];
		trigger?.click();
		expect(trigger?.getAttribute("aria-expanded")).toBe("true");
		view.dispose();
	});

	it("reports the open set on change", () => {
		const onValueChange = vi.fn<(open: readonly string[]) => void>();
		const view = mount(accordion({ type: "multiple", onValueChange }));
		all("[data-slot='accordion-trigger']")[0]?.click();
		all("[data-slot='accordion-trigger']")[1]?.click();
		expect(onValueChange).toHaveBeenLastCalledWith(["a", "b"]);
		view.dispose();
	});

	it("opens what defaultValue names", () => {
		const view = mount(accordion({ defaultValue: "b" }));
		const triggers = all("[data-slot='accordion-trigger']");
		expect(triggers[1]?.getAttribute("aria-expanded")).toBe("true");
		view.dispose();
	});
});

describe("Tabs", () => {
	const items = [
		{ value: "a", label: "A", content: "Panel A" },
		{ value: "b", label: "B", content: "Panel B" },
	];

	/** The parts, assembled. `() =>` so they see `Tabs`' context. */
	function tabsView(options: {
		items: ReadonlyArray<{
			value: string;
			label: string;
			content: string;
			disabled?: boolean;
		}>;
		onValueChange?: (value: string) => void;
	}) {
		return Tabs({
			onValueChange: options.onValueChange,
			children: () =>
				html`${TabsList({
					children: options.items.map((item) =>
						TabsTrigger({
							value: item.value,
							children: item.label,
							disabled: item.disabled,
						}),
					),
				})}${options.items.map((item) =>
					TabsContent({ value: item.value, children: item.content }),
				)}`,
		});
	}

	it("selects the first tab and hides the other panel", () => {
		const view = mount(tabsView({ items }));
		const tabs = all("[role='tab']");
		const panels = all("[role='tabpanel']");
		expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
		expect(panels[0]?.hasAttribute("hidden")).toBe(false);
		expect(panels[1]?.hasAttribute("hidden")).toBe(true);
		view.dispose();
	});

	it("switches on click", () => {
		const onValueChange = vi.fn<(value: string) => void>();
		const view = mount(tabsView({ items, onValueChange }));
		all("[role='tab']")[1]?.click();

		expect(all("[role='tab']")[1]?.getAttribute("aria-selected")).toBe("true");
		expect(all("[role='tabpanel']")[1]?.hasAttribute("hidden")).toBe(false);
		expect(onValueChange).toHaveBeenCalledWith("b");
		view.dispose();
	});

	it("keeps hidden panels mounted, so their state survives", () => {
		// Unmounting would lose a half-filled form or a scroll position on every
		// trip to another tab.
		const view = mount(tabsView({ items }));
		all("[role='tab']")[1]?.click();
		expect(all("[role='tabpanel']")).toHaveLength(2);
		view.dispose();
	});

	it("pairs each tab with its panel both ways", () => {
		const view = mount(tabsView({ items }));
		const tabs = all("[role='tab']");
		const panels = all("[role='tabpanel']");
		expect(tabs[0]?.getAttribute("aria-controls")).toBe(panels[0]?.id);
		expect(panels[0]?.getAttribute("aria-labelledby")).toBe(tabs[0]?.id);
		view.dispose();
	});

	it("skips a disabled tab when choosing the default", () => {
		const view = mount(
			tabsView({
				items: [
					{ value: "a", label: "A", content: "x", disabled: true },
					...items.slice(1, 2),
				],
			}),
		);
		expect(all("[role='tab']")[1]?.getAttribute("aria-selected")).toBe("true");
		view.dispose();
	});
});

describe("ToggleGroup", () => {
	const items = [
		{ value: "left", label: "L" },
		{ value: "center", label: "C" },
	];

	/** The parts, assembled. `() =>` so they see the group's context. */
	function toggleGroup(options: {
		type: "single" | "multiple";
		onValueChange?: (value: readonly string[]) => void;
	}) {
		return ToggleGroup({
			type: options.type,
			onValueChange: options.onValueChange,
			children: () =>
				items.map((item) =>
					ToggleGroupItem({ value: item.value, children: item.label }),
				),
		});
	}

	it("announces a single-select group as radios", () => {
		// The pairing that matters: a single-select group announcing "pressed"
		// tells a screen-reader user they can turn several on at once.
		const view = mount(toggleGroup({ type: "single" }));
		const group = document.querySelector("[data-slot='toggle-group']");
		expect(group?.getAttribute("role")).toBe("radiogroup");
		const buttons = all("[data-slot='toggle-group-item']");
		expect(buttons[0]?.getAttribute("role")).toBe("radio");
		expect(buttons[0]?.hasAttribute("aria-pressed")).toBe(false);
		view.dispose();
	});

	it("restyles its items when a reactive variant or size changes", () => {
		const variant = signal<"default" | "outline">("default");
		const size = signal<"default" | "sm">("default");
		const view = mount(
			ToggleGroup({
				type: "single",
				variant,
				size,
				children: () => ToggleGroupItem({ value: "left", children: "L" }),
			}),
		);
		const item = (): Element | null =>
			document.querySelector("[data-slot='toggle-group-item']");
		expect(item()?.getAttribute("data-variant")).toBe("default");
		variant("outline");
		size("sm");
		expect(item()?.getAttribute("data-variant")).toBe("outline");
		expect(item()?.getAttribute("data-size")).toBe("sm");
		expect(item()?.className).toContain("border-input");
		view.dispose();
	});

	it("announces a multi-select group as pressed toggles", () => {
		const view = mount(toggleGroup({ type: "multiple" }));
		const buttons = all("[data-slot='toggle-group-item']");
		expect(buttons[0]?.getAttribute("aria-pressed")).toBe("false");
		expect(buttons[0]?.hasAttribute("role")).toBe(false);
		view.dispose();
	});

	it("replaces the selection in single mode", () => {
		const onValueChange = vi.fn<(value: readonly string[]) => void>();
		const view = mount(toggleGroup({ type: "single", onValueChange }));
		const buttons = all("[data-slot='toggle-group-item']");
		buttons[0]?.click();
		buttons[1]?.click();
		expect(onValueChange).toHaveBeenLastCalledWith(["center"]);
		view.dispose();
	});

	it("accumulates in multiple mode and toggles back off", () => {
		const onValueChange = vi.fn<(value: readonly string[]) => void>();
		const view = mount(toggleGroup({ type: "multiple", onValueChange }));
		const buttons = all("[data-slot='toggle-group-item']");
		buttons[0]?.click();
		buttons[1]?.click();
		expect(onValueChange).toHaveBeenLastCalledWith(["left", "center"]);
		buttons[0]?.click();
		expect(onValueChange).toHaveBeenLastCalledWith(["center"]);
		view.dispose();
	});
});

describe("InputOTP", () => {
	/** The parts, assembled. `() =>` so the slots see the field's context. */
	function otp(options: {
		length: number;
		name?: string;
		onComplete?: (value: string) => void;
	}) {
		return InputOTP({
			length: options.length,
			name: options.name,
			onComplete: options.onComplete,
			children: () =>
				InputOTPGroup({
					children: Array.from({ length: options.length }, () =>
						InputOTPSlot({}),
					),
				}),
		});
	}

	function boxes(): HTMLInputElement[] {
		return [
			...document.querySelectorAll<HTMLInputElement>("input[data-otp-index]"),
		];
	}

	function type(box: HTMLInputElement | undefined, value: string): void {
		if (box === undefined) throw new Error("no such box");
		box.value = value;
		box.dispatchEvent(new Event("input", { bubbles: true }));
	}

	it("renders one box per character and one hidden field", () => {
		const view = mount(otp({ length: 4, name: "code" }));
		expect(boxes()).toHaveLength(4);
		// One field, not four — the control posts as a single value.
		expect(
			document.querySelectorAll("input[type='hidden'][name='code']"),
		).toHaveLength(1);
		view.dispose();
	});

	it("advances as you type and mirrors into the hidden field", () => {
		const view = mount(otp({ length: 3, name: "code" }));
		const inputs = boxes();
		type(inputs[0], "1");
		expect(document.activeElement).toBe(inputs[1]);
		type(inputs[1], "2");

		const hidden = document.querySelector<HTMLInputElement>(
			"input[type='hidden']",
		);
		expect(hidden?.value).toBe("12");
		view.dispose();
	});

	it("keeps the typed character when a box already holds one", () => {
		const view = mount(otp({ length: 3 }));
		const inputs = boxes();
		const box = inputs[0];
		if (box === undefined) throw new Error("no first box");
		// What a browser sends for one key pressed in a box already filled.
		box.value = "19";
		box.dispatchEvent(
			new InputEvent("input", {
				bubbles: true,
				inputType: "insertText",
				data: "9",
			}),
		);
		expect(inputs[0]?.value).toBe("9");
		expect(inputs[1]?.value).toBe("");
		view.dispose();
	});

	it("steps back and clears on backspace in an empty box", () => {
		// What makes holding backspace erase the whole code.
		const view = mount(otp({ length: 3 }));
		const inputs = boxes();
		type(inputs[0], "1");
		inputs[1]?.dispatchEvent(press("Backspace"));
		expect(document.activeElement).toBe(inputs[0]);
		view.dispose();
	});

	it("fills every box from a paste, wherever it started", () => {
		const view = mount(otp({ length: 6, name: "code" }));
		const inputs = boxes();
		const paste = new Event("paste", { bubbles: true });
		Object.defineProperty(paste, "clipboardData", {
			value: { getData: () => "482913" },
		});
		inputs[0]?.dispatchEvent(paste);

		expect(inputs.map((input) => input.value).join("")).toBe("482913");
		expect(
			document.querySelector<HTMLInputElement>("input[type='hidden']")?.value,
		).toBe("482913");
		view.dispose();
	});

	it("reports completion once every box is filled", () => {
		const onComplete = vi.fn<(value: string) => void>();
		const view = mount(otp({ length: 2, onComplete }));
		const inputs = boxes();
		type(inputs[0], "7");
		expect(onComplete).not.toHaveBeenCalled();
		type(inputs[1], "9");
		expect(onComplete).toHaveBeenCalledWith("79");
		view.dispose();
	});

	it("offers the code to the OS autofill on the first box only", () => {
		const view = mount(otp({ length: 3 }));
		const inputs = boxes();
		expect(inputs[0]?.getAttribute("autocomplete")).toBe("one-time-code");
		expect(inputs[1]?.getAttribute("autocomplete")).toBe("off");
		view.dispose();
	});
});

describe("Resizable", () => {
	/** The parts, assembled. `() =>` so they see the group's context. */
	function resizable(options: {
		first: string;
		second: string;
		defaultSize?: number;
		minSize?: number;
		maxSize?: number;
		direction?: "horizontal" | "vertical";
		withHandle?: boolean;
		onResize?: (percent: number) => void;
	}) {
		return ResizablePanelGroup({
			direction: options.direction,
			defaultSize: options.defaultSize,
			minSize: options.minSize,
			maxSize: options.maxSize,
			onResize: options.onResize,
			children: () =>
				html`${ResizablePanel({
					children: options.first,
				})}${ResizableHandle({
					withHandle: options.withHandle,
				})}${ResizablePanel({ children: options.second })}`,
		});
	}

	it("exposes the divider as a separator with a live value", () => {
		// A resizable layout reachable only by dragging is unusable by keyboard,
		// and a divider with no value says nothing about where it sits.
		const view = mount(
			resizable({
				first: "L",
				second: "R",
				defaultSize: 40,
			}),
		);
		const handle = document.querySelector("[data-slot='resizable-handle']");
		expect(handle?.getAttribute("role")).toBe("separator");
		expect(handle?.getAttribute("aria-valuenow")).toBe("40");
		expect(handle?.getAttribute("aria-orientation")).toBe("vertical");
		view.dispose();
	});

	it("moves with the arrows", () => {
		const onResize = vi.fn<(percent: number) => void>();
		const view = mount(
			resizable({
				first: "L",
				second: "R",
				defaultSize: 50,
				onResize,
			}),
		);
		const handle = document.querySelector<HTMLElement>(
			"[data-slot='resizable-handle']",
		);

		handle?.dispatchEvent(press("ArrowRight"));
		expect(onResize).toHaveBeenLastCalledWith(55);
		handle?.dispatchEvent(press("ArrowLeft"));
		expect(onResize).toHaveBeenLastCalledWith(50);
		view.dispose();
	});

	it("jumps to the bounds with Home and End, and clamps to them", () => {
		const view = mount(
			resizable({
				first: "L",
				second: "R",
				defaultSize: 50,
				minSize: 20,
				maxSize: 80,
			}),
		);
		const handle = document.querySelector<HTMLElement>(
			"[data-slot='resizable-handle']",
		);

		handle?.dispatchEvent(press("End"));
		expect(handle?.getAttribute("aria-valuenow")).toBe("80");
		handle?.dispatchEvent(press("ArrowRight"));
		expect(handle?.getAttribute("aria-valuenow")).toBe("80");

		handle?.dispatchEvent(press("Home"));
		expect(handle?.getAttribute("aria-valuenow")).toBe("20");
		view.dispose();
	});

	it("swaps to the vertical axis and its arrows", () => {
		const view = mount(
			resizable({
				first: "T",
				second: "B",
				direction: "vertical",
			}),
		);
		const handle = document.querySelector<HTMLElement>(
			"[data-slot='resizable-handle']",
		);
		expect(handle?.getAttribute("aria-orientation")).toBe("horizontal");

		handle?.dispatchEvent(press("ArrowDown"));
		expect(handle?.getAttribute("aria-valuenow")).toBe("55");
		view.dispose();
	});
});

describe("Avatar parts", () => {
	it("shows the fallback when there is no image at all", () => {
		const view = mount(
			Avatar({ children: () => AvatarFallback({ children: "AB" }) }),
		);
		expect(
			document.querySelector("[data-slot='avatar-fallback']")?.textContent,
		).toBe("AB");
		view.dispose();
	});

	it("shows the fallback while the image is still loading, as Radix does", () => {
		// An empty circle until the photo arrives would be worse than initials;
		// `delayMs` is how a fast picture avoids flashing them
		// (avatar-image-loading).
		const view = mount(
			Avatar({
				children: () =>
					html`${AvatarImage({ src: "/me.png", alt: "Me" })}${AvatarFallback({
						children: "AB",
					})}`,
			}),
		);
		// Not the picture: it is rendered once loaded.
		expect(document.querySelector("[data-slot='avatar-image']")).toBeNull();
		expect(
			document.querySelector("[data-slot='avatar-fallback']")?.textContent,
		).toBe("AB");
		view.dispose();
	});

	it("refuses a part used outside its Avatar", () => {
		expect(() => AvatarFallback({ children: "AB" })).toThrowError(
			/context "Avatar"/,
		);
	});
});

describe("Breadcrumb parts", () => {
	it("renders every upstream slot, and marks the current page", () => {
		const view = mount(
			Breadcrumb({
				children: BreadcrumbList({
					children: html`${BreadcrumbItem({
						children: BreadcrumbLink({ href: "/", children: "Home" }),
					})}${BreadcrumbSeparator({})}${BreadcrumbItem({
						children: BreadcrumbEllipsis({}),
					})}${BreadcrumbSeparator({})}${BreadcrumbItem({
						children: BreadcrumbPage({ children: "Now" }),
					})}`,
				}),
			}),
		);
		for (const name of [
			"breadcrumb",
			"breadcrumb-list",
			"breadcrumb-item",
			"breadcrumb-link",
			"breadcrumb-separator",
			"breadcrumb-ellipsis",
			"breadcrumb-page",
		]) {
			expect(
				document.querySelector(`[data-slot='${name}']`),
				name,
			).not.toBeNull();
		}
		expect(
			document
				.querySelector("[data-slot='breadcrumb-page']")
				?.getAttribute("aria-current"),
		).toBe("page");
		// A chevron between every crumb is noise read aloud; the list already
		// conveys the sequence.
		expect(
			document
				.querySelector("[data-slot='breadcrumb-separator']")
				?.getAttribute("aria-hidden"),
		).toBe("true");
		view.dispose();
	});
});

describe("Accordion parts", () => {
	it("pairs each trigger with its panel both ways", () => {
		const view = mount(accordionFixture());
		const trigger = document.querySelector("[data-slot='accordion-trigger']");
		const panel = document.querySelector("[data-slot='accordion-content']");
		expect(trigger?.getAttribute("aria-controls")).toBe(panel?.id);
		view.dispose();
	});

	it("refuses a trigger outside an AccordionItem", () => {
		expect(() =>
			Accordion({ children: () => AccordionTrigger({ children: "A" }) }),
		).toThrowError(/context "AccordionItem"/);
	});
});

function accordionFixture() {
	return Accordion({
		children: () =>
			AccordionItem({
				value: "a",
				children: () =>
					html`${AccordionTrigger({ children: "A" })}${AccordionContent({
						children: "Body",
					})}`,
			}),
	});
}

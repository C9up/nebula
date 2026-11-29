import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "../../src/atoms/Button.js";
import { Textarea } from "../../src/atoms/Textarea.js";
import { CodeBlockCopyButton } from "../../src/molecules/CodeBlock.js";
import {
	InputGroup,
	InputGroupButton,
	InputGroupTextarea,
} from "../../src/molecules/InputGroup.js";
import { Item } from "../../src/molecules/Item.js";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "../../src/organisms/DropdownMenu.js";
import { mount, press, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const one = <T extends Element = HTMLElement>(selector: string): T | null =>
	document.querySelector<T>(selector);

describe("Button", () => {
	it("is a toggle only when pressed is given, and follows it", () => {
		const pressed = signal<boolean | undefined>(false);
		const view = mount(
			html`${Button({ label: "Good response", pressed })}${Button({ label: "Retry" })}`,
		);
		const toggle = one("[aria-label='Good response']");
		expect(toggle?.getAttribute("aria-pressed")).toBe("false");
		pressed(true);
		expect(toggle?.getAttribute("aria-pressed")).toBe("true");
		pressed(undefined);
		expect(toggle?.hasAttribute("aria-pressed")).toBe(false);
		expect(one("[aria-label='Retry']")?.hasAttribute("aria-pressed")).toBe(
			false,
		);
		view.dispose();
	});

	it("takes a renamed slot and a data-size of its own", () => {
		const view = mount(
			Button({ dataSlot: "terminal-clear-button", dataSize: "icon-sm" }),
		);
		const button = one("[data-slot='terminal-clear-button']");
		expect(button?.dataset.size).toBe("icon-sm");
		expect(button?.dataset.variant).toBe("default");
		view.dispose();
	});
});

describe("InputGroupButton", () => {
	it("names the group size in data-size and follows a reactive type", () => {
		const submits = signal(true);
		const view = mount(
			InputGroupButton({
				size: "icon-sm",
				label: "Send",
				type: () => (submits() ? "submit" : "button"),
			}),
		);
		const button = one<HTMLButtonElement>("[data-slot='button']");
		expect(button?.dataset.size).toBe("icon-sm");
		expect(button?.className).toContain("size-8");
		expect(button?.type).toBe("submit");
		submits(false);
		expect(button?.type).toBe("button");
		view.dispose();
	});
});

describe("InputGroup", () => {
	it("greys itself for a disabled control, not for a disabled button", () => {
		const view = mount(
			InputGroup({
				children: html`${InputGroupTextarea({ label: "Message" })}${InputGroupButton(
					{ label: "Send", disabled: true },
				)}`,
			}),
		);
		const group = one("[data-slot='input-group']");
		const classes = group?.className.split(" ") ?? [];
		expect(classes).toContain(
			"has-[[data-slot=input-group-control]:disabled]:opacity-50",
		);
		expect(classes.some((name) => name.startsWith("has-disabled:"))).toBe(
			false,
		);
		view.dispose();
	});
});

describe("Textarea", () => {
	it("takes a name and the keyboard, paste and composition handlers", () => {
		const onKeyDown = vi.fn();
		const onPaste = vi.fn();
		const onCompositionStart = vi.fn();
		const onCompositionEnd = vi.fn();
		const view = mount(
			Textarea({
				label: "Message",
				rows: 3,
				onKeyDown,
				onPaste,
				onCompositionStart,
				onCompositionEnd,
			}),
		);
		const field = one<HTMLTextAreaElement>("textarea");
		expect(field?.getAttribute("aria-label")).toBe("Message");
		expect(field?.getAttribute("rows")).toBe("3");
		field?.dispatchEvent(press("Enter"));
		field?.dispatchEvent(new Event("paste", { bubbles: true }));
		field?.dispatchEvent(new Event("compositionstart", { bubbles: true }));
		field?.dispatchEvent(new Event("compositionend", { bubbles: true }));
		expect(onKeyDown).toHaveBeenCalledOnce();
		expect(onPaste).toHaveBeenCalledOnce();
		expect(onCompositionStart).toHaveBeenCalledOnce();
		expect(onCompositionEnd).toHaveBeenCalledOnce();
		view.dispose();
	});
});

describe("DropdownMenuTrigger", () => {
	it("takes its name from label", () => {
		const name = signal("Model: GPT-5");
		const view = mount(
			DropdownMenu({
				children: () =>
					html`${DropdownMenuTrigger({ label: name, children: "GPT-5" })}${DropdownMenuContent(
						{ children: () => DropdownMenuItem({ children: "GPT-5" }) },
					)}`,
			}),
		);
		const trigger = one("[data-slot='dropdown-menu-trigger']");
		expect(trigger?.getAttribute("aria-label")).toBe("Model: GPT-5");
		name("Model: GPT-5 mini");
		expect(trigger?.getAttribute("aria-label")).toBe("Model: GPT-5 mini");
		view.dispose();
	});
});

describe("Item", () => {
	it("takes a role, its ARIA names and a renamed slot", () => {
		const view = mount(
			Item({
				dataSlot: "confirmation",
				role: "alert",
				label: "Approve the command",
				describedBy: "detail",
				live: "polite",
				children: "Run rm -rf dist?",
			}),
		);
		const item = one("[data-slot='confirmation']");
		expect(item?.getAttribute("role")).toBe("alert");
		expect(item?.getAttribute("aria-label")).toBe("Approve the command");
		expect(item?.getAttribute("aria-describedby")).toBe("detail");
		expect(item?.getAttribute("aria-live")).toBe("polite");
		expect(item?.hasAttribute("aria-labelledby")).toBe(false);
		view.dispose();
	});
});

describe("CodeBlockCopyButton callbacks", () => {
	it("calls onCopy and keeps the check for its timeout", async () => {
		const writeText = vi.fn<(text: string) => Promise<void>>(() =>
			Promise.resolve(),
		);
		vi.stubGlobal("navigator", { clipboard: { writeText } });
		vi.useFakeTimers();
		const onCopy = vi.fn();
		const view = mount(
			CodeBlockCopyButton({ value: "ls", onCopy, timeout: 500 }),
		);
		const button = one("[data-slot='code-block-copy-button']");
		button?.click();
		await vi.advanceTimersByTimeAsync(0);
		expect(onCopy).toHaveBeenCalledOnce();
		expect(button?.getAttribute("aria-label")).toBe("Copied");
		await vi.advanceTimersByTimeAsync(500);
		expect(button?.getAttribute("aria-label")).toBe("Copy");
		view.dispose();
	});

	it("calls onError when the clipboard is missing or refuses", async () => {
		const onError = vi.fn<(error: Error) => void>();
		vi.stubGlobal("navigator", {});
		const view = mount(CodeBlockCopyButton({ value: "ls", onError }));
		one("[data-slot='code-block-copy-button']")?.click();
		expect(onError.mock.calls[0]?.[0]?.message).toBe(
			"Clipboard API not available",
		);
		view.dispose();

		vi.stubGlobal("navigator", {
			clipboard: { writeText: () => Promise.reject(new Error("denied")) },
		});
		const again = mount(CodeBlockCopyButton({ value: "ls", onError }));
		one("[data-slot='code-block-copy-button']")?.click();
		await tick();
		expect(onError.mock.calls[1]?.[0]?.message).toBe("denied");
		again.dispose();
	});
});

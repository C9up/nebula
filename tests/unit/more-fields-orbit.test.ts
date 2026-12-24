/// <reference lib="dom" />
/** Times, codes, tags, palettes, cards and toasts with no DOM to ask. */
import { html, signal, type TemplateResult } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	InputOTP,
	InputOTPGroup,
	InputOTPSlot,
	REGEXP_ONLY_DIGITS,
} from "../../src/molecules/InputOTP.js";
import { TimeField } from "../../src/molecules/TimeField.js";
import {
	Command,
	CommandInput,
	CommandItem,
	CommandItems,
	CommandList,
} from "../../src/organisms/Command.js";
import { CommandDialog } from "../../src/organisms/CommandDialog.js";
import { DateTimePicker } from "../../src/organisms/DateTimePicker.js";
import {
	HoverCard,
	HoverCardContent,
	HoverCardTrigger,
} from "../../src/organisms/HoverCard.js";
import {
	NavigationMenu,
	NavigationMenuContent,
	NavigationMenuItem,
	NavigationMenuLink,
	NavigationMenuList,
	NavigationMenuTrigger,
} from "../../src/organisms/NavigationMenu.js";
import { TagsInput } from "../../src/organisms/TagsInput.js";
import { createToastManager, Toaster } from "../../src/organisms/Toast.js";
import { orbitPlatform, usePlatform } from "../../src/primitives/platform.js";
import { press as keydown, type Mounted, mount } from "./helpers.js";
import { type PlayedOrbit, playOrbit } from "./orbit-parts.js";

let orbit: PlayedOrbit;
let view: Mounted;
let shortcuts: Map<string, () => void>;

beforeEach(() => {
	orbit = playOrbit();
	shortcuts = new Map();
	usePlatform(
		orbitPlatform({
			...orbit,
			shortcut(keys, run) {
				shortcuts.set(keys, run);
				return () => shortcuts.delete(keys);
			},
		}),
	);
});

afterEach(() => {
	view.dispose();
	usePlatform(null);
	vi.useRealTimers();
});

const show = (template: TemplateResult) => {
	view = mount(template);
};
const find = (selector: string) =>
	document.querySelector<HTMLElement>(selector);
function get(selector: string): HTMLElement {
	const found = find(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}
const focused = () => document.activeElement;
const type = (...keys: string[]) => {
	for (const key of keys) focused()?.dispatchEvent(keydown(key));
};
const settle = () => new Promise((done) => setTimeout(done));
/** What the app last wrote in a field: orbit shows it over what was typed. */
const told = (input: Element) => input.getAttribute("value") ?? "";
/** The field's text is now `text`, as orbit tells it. */
function write(input: Element | null, text: string): void {
	if (!(input instanceof HTMLInputElement)) throw new Error("no field");
	input.value = text;
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("without a DOM", () => {
	it("TimeField fills its segments from the keys, and steps them", () => {
		const heard = vi.fn();
		show(TimeField({ id: "t", hourCycle: 24, onValueChange: heard }));
		expect(find("input[type=time]")).toBeNull();
		get("#t").focus();
		type("0", "9", "3", "0");
		expect(heard).toHaveBeenLastCalledWith("09:30");
		type("ArrowUp");
		expect(heard).toHaveBeenLastCalledWith("09:31");
		type("ArrowLeft", "Backspace");
		expect(heard).toHaveBeenLastCalledWith("");
		expect(focused()).toBe(get("#t"));
		expect(get("#t").textContent).toBe("--");
	});

	it("TimeField gives a key typed before the focus moved to the next segment", () => {
		const late: string[] = [];
		usePlatform(orbitPlatform({ ...orbit, focus: (id) => late.push(id) }));
		const heard = vi.fn();
		show(TimeField({ id: "t", hourCycle: 24, onValueChange: heard }));
		get("#t").focus();
		type("0", "9", "4");
		get(`#${late.at(-1)}`).focus();
		type("5");
		expect(heard).toHaveBeenLastCalledWith("09:45");
	});

	it("TimeField tells that the focus left, not that it moved inside", async () => {
		const left = vi.fn();
		show(
			html`${TimeField({ id: "t", hourCycle: 24, onBlur: left })}<button id="out"></button>`,
		);
		get("#t").focus();
		type("ArrowRight");
		await settle();
		expect(left).not.toHaveBeenCalled();
		get("#out").focus();
		await settle();
		expect(left).toHaveBeenCalledTimes(1);
	});

	it("DateTimePicker goes from the day to the hours, and back to its button", () => {
		const heard = vi.fn();
		show(
			DateTimePicker({ timeZone: "UTC", hourCycle: 24, onValueChange: heard }),
		);
		const trigger = get("[data-slot=date-time-picker-trigger]");
		trigger.click();
		get("[data-slot=date-time-picker-content] [data-cursor]").click();
		expect(focused()?.getAttribute("data-segment")).toBe("hour");
		type("1", "0", "1", "5");
		expect(heard.mock.calls.at(-1)?.[0]).toMatch(/T10:15/);
		type("Escape");
		expect(find("[data-slot=date-time-picker-content]")).toBeNull();
		expect(focused()).toBe(trigger);
	});

	it("InputOTP moves on as it is typed, and shares a whole code out", () => {
		const done = vi.fn();
		show(
			InputOTP({
				length: 4,
				pattern: REGEXP_ONLY_DIGITS,
				onComplete: done,
				children: () =>
					html`${InputOTPGroup({ children: html`${[0, 1, 2, 3].map(() => InputOTPSlot({}))}` })}`,
			}),
		);
		const boxes = [
			...document.querySelectorAll<HTMLInputElement>("[data-otp-index]"),
		];
		const texts = () => boxes.map(told).join("");
		boxes[0]?.focus();
		write(focused(), "x");
		expect(texts()).toBe("");
		for (const digit of "12") write(focused(), digit);
		expect([texts(), focused()]).toEqual(["12", boxes[2]]);
		type("Backspace");
		expect([texts(), focused()]).toEqual(["1", boxes[1]]);
		boxes[0]?.focus();
		write(focused(), "15");
		expect([texts(), focused()]).toEqual(["5", boxes[1]]);
		boxes[0]?.focus();
		write(boxes[0] ?? null, "5678");
		expect(texts()).toBe("5678");
		expect(done).toHaveBeenLastCalledWith("5678");
	});

	it("TagsInput takes tags on a comma, on Enter and as the focus leaves", async () => {
		const heard = vi.fn();
		show(
			html`${TagsInput({ id: "tags", onValueChange: heard })}<button id="out"></button>`,
		);
		const input = get("#tags");
		if (!(input instanceof HTMLInputElement)) throw new Error("no field");
		input.focus();
		write(input, "one,");
		expect([heard.mock.lastCall?.[0], told(input)]).toEqual([["one"], ""]);
		write(input, "two");
		type("Enter");
		expect([heard.mock.lastCall?.[0], told(input)]).toEqual([
			["one", "two"],
			"",
		]);
		write(input, "three");
		get("#out").focus();
		await settle();
		expect(heard.mock.lastCall?.[0]).toEqual(["one", "two", "three"]);
		input.focus();
		input.value = told(input);
		type("Backspace");
		expect(focused()?.textContent).toContain("three");
		type("Delete");
		expect(heard.mock.lastCall?.[0]).toEqual(["one", "two"]);
	});

	it("TagsInput picks a suggestion, and starts afresh", async () => {
		const heard = vi.fn();
		show(
			TagsInput({
				id: "tags",
				suggestions: ["red", "green"],
				onValueChange: heard,
			}),
		);
		const input = get("#tags");
		if (!(input instanceof HTMLInputElement)) throw new Error("no field");
		input.focus();
		write(input, "gr");
		await settle();
		type("ArrowDown", "Enter");
		await settle();
		expect([heard.mock.lastCall?.[0], told(input)]).toEqual([["green"], ""]);
	});

	it("Command filters, walks and scrolls to its items", () => {
		const heard = vi.fn();
		show(
			Command({
				onSelect: heard,
				children: () =>
					html`${CommandInput({})}${CommandList({
						children: () =>
							html`${CommandItem({ value: "open", children: "Open" })}${CommandItems(
								{
									items: Array.from({ length: 500 }, (_, n) => `file ${n}`),
									value: (item: string) => item,
								},
							)}`,
					})}`,
			}),
		);
		const input = get("[data-slot=command-input]");
		input.focus();
		type("ArrowDown", "Enter");
		expect(heard).toHaveBeenLastCalledWith("file 0");
		type("End", "Enter");
		expect(heard).toHaveBeenLastCalledWith("file 499");
		expect(orbit.revealed.at(-1)).toBe("option:file 499");
		write(input, "file 42");
		type("ArrowDown", "Enter");
		expect(heard).toHaveBeenLastCalledWith("file 420");
	});

	it("CommandDialog opens by its shortcut on the search field", () => {
		const heard = vi.fn();
		show(
			CommandDialog({
				shortcut: "k",
				onSelect: heard,
				children: () =>
					html`${CommandInput({})}${CommandList({ children: () => html`${CommandItem({ value: "a", children: "A" })}` })}`,
			}),
		);
		const toggle = shortcuts.get("Mod+k");
		toggle?.();
		expect(focused()).toBe(get("[data-slot=command-input]"));
		type("Enter");
		expect(heard).toHaveBeenCalledWith("a");
		expect(find("[data-slot=command-dialog]")).toBeNull();
		toggle?.();
		type("Escape");
		expect(find("[data-slot=command-dialog]")).toBeNull();
	});

	it("HoverCard opens on a rest, lets Tab in and Escape out", () => {
		vi.useFakeTimers();
		show(
			HoverCard({
				children: () =>
					html`${HoverCardTrigger({ children: html`<button id="who">Ada</button>` })}${HoverCardContent({ children: html`<button id="in">Follow</button>` })}`,
			}),
		);
		const card = () => find("[data-slot=hover-card-content]");
		get("[data-slot=hover-card-trigger]").dispatchEvent(
			new Event("pointerenter"),
		);
		vi.advanceTimersByTime(699);
		expect(card()).toBeNull();
		vi.advanceTimersByTime(1);
		expect(card()).not.toBeNull();
		get("#who").focus();
		type("Tab");
		expect(focused()).toBe(get("#in"));
		vi.advanceTimersByTime(1000);
		expect(card()).not.toBeNull();
		type("Escape");
		expect([card(), focused()]).toEqual([null, get("#who")]);
		vi.advanceTimersByTime(1000);
		expect(card()).toBeNull();
	});

	it("NavigationMenu walks its bar, and its open panel by the keyboard", () => {
		show(
			NavigationMenu({
				children: () =>
					NavigationMenuList({
						children: html`${["One", "Two"].map((name) =>
							NavigationMenuItem({
								children: () =>
									html`${NavigationMenuTrigger({ children: name })}${NavigationMenuContent({ children: () => html`<button id="in-${name}">${name}</button>` })}`,
							}),
						)}${NavigationMenuItem({ children: () => NavigationMenuLink({ href: "#", children: "Docs" }) })}`,
					}),
			}),
		);
		const [one, two] = document.querySelectorAll<HTMLElement>(
			"[data-slot=navigation-menu-trigger]",
		);
		one?.focus();
		type("ArrowRight");
		expect(focused()).toBe(two);
		type("Enter");
		expect(find("#in-Two")).not.toBeNull();
		one?.focus();
		type("Enter");
		expect([find("#in-Two"), find("#in-One") === null]).toEqual([null, false]);
		type("ArrowDown");
		expect(focused()).toBe(get("#in-One"));
		type("Escape");
		expect([find("#in-One"), focused()]).toEqual([null, one]);
	});

	it("Toaster shows a column, held while the mouse is on it", () => {
		vi.useFakeTimers();
		const manager = createToastManager();
		const undo = vi.fn();
		// Before anything listens: kept, though there is no document.
		show(Toaster({ toastManager: manager, timeout: 1000, limit: 2 }));
		manager.add({ title: "Saved" });
		manager.add({
			title: "Deleted",
			actionProps: { children: "Undo", onClick: undo },
		});
		const titles = () =>
			[...document.querySelectorAll("[data-slot=toast-title]")].map(
				(title) => title.textContent,
			);
		expect(titles()).toEqual(["Deleted", "Saved"]);
		expect(orbit.places()[0]).toMatchObject({ x: 400, width: 384 });
		get("[data-slot=toast-action]").click();
		expect(undo).toHaveBeenCalledTimes(1);
		const region = get("[data-slot=toast-viewport]");
		region.dispatchEvent(new Event("mouseenter"));
		vi.advanceTimersByTime(5000);
		expect(titles().length).toBe(2);
		region.dispatchEvent(new Event("mouseleave"));
		get("[data-slot=toast-close]").click();
		return Promise.resolve().then(() => {
			expect(titles()).toEqual(["Saved"]);
			vi.advanceTimersByTime(1000);
			return Promise.resolve().then(() => {
				expect(find("[data-slot=toast-viewport]")).toBeNull();
			});
		});
	});

	it("a controlled time is shown", () => {
		const value = signal("08:05");
		show(TimeField({ id: "t", hourCycle: 24, value: () => value() }));
		value("17:20");
		expect(get("#t").textContent).toBe("17");
	});
});

/**
 * Select, Combobox, Command and TagsInput on a page the server rendered, in
 * Chromium, with ids that differ between the server and the browser: the
 * trigger, the field and the list are reached through refs. What was typed
 * before the script ran stays.
 */

import "../../nebula.css";
import { component, html, hydrate, renderToString, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import {
	Combobox,
	ComboboxChips,
	ComboboxChipsInput,
	ComboboxContent,
	ComboboxInput,
	ComboboxItem,
	ComboboxList,
	useComboboxAnchor,
} from "../../src/organisms/Combobox.js";
import {
	Command,
	CommandInput,
	CommandItem,
	CommandItems,
	CommandList,
} from "../../src/organisms/Command.js";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "../../src/organisms/Select.js";
import { TagsInput } from "../../src/organisms/TagsInput.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
	host = document.createElement("div");
	host.className = "p-8 pt-24";
	document.body.appendChild(host);
});

afterEach(() => {
	dispose?.();
	dispose = undefined;
	host.remove();
});

function find<T extends HTMLElement = HTMLElement>(selector: string): T {
	const found = document.querySelector<T>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

function input(element: HTMLElement): HTMLInputElement {
	if (!(element instanceof HTMLInputElement)) throw new Error("not an input");
	return element;
}

/** Server-render the page, let `before` act on it, then hydrate it. */
function hydrated(
	page: () => unknown,
	field: string,
	before: (field: HTMLElement) => void = () => {},
): HTMLElement {
	const Page = component(() => html`<div>${page()}</div>`);
	// The server numbered its ids otherwise than the browser will.
	host.innerHTML = renderToString(Page()).replace(
		/-(\d+)(?=["\s])/g,
		"-server$1",
	);
	const element = find(field);
	const serverId = element.id;
	before(element);
	dispose = hydrate(host, Page);
	expect(find(field)).toBe(element);
	expect(serverId).toContain("-server");
	return element;
}

/** The option `aria-activedescendant` names, by its text. */
function active(field: HTMLElement): string | undefined {
	const id = field.getAttribute("aria-activedescendant");
	if (id === null) return undefined;
	return document.getElementById(id)?.textContent?.trim();
}

const NAMES = ["Apple", "Banana", "Cherry", "Damson"];

describe("a hydrated Select", () => {
	it("walks, seeks, picks and dismisses with the keyboard", async () => {
		const trigger = hydrated(
			() =>
				Select({
					children: () =>
						html`${SelectTrigger({ children: SelectValue({}) })}${SelectContent(
							{
								children: () =>
									html`${NAMES.map((name) => SelectItem({ value: name, children: name }))}`,
							},
						)}`,
				}),
			"[data-slot=select-trigger]",
		);
		trigger.focus();
		await userEvent.keyboard("{ArrowDown}");
		expect(active(trigger)).toBe("Apple");
		expect(find("[role=listbox]").getAttribute("aria-labelledby")).toBe(
			trigger.id,
		);
		await userEvent.keyboard("{ArrowDown}");
		expect(active(trigger)).toBe("Banana");
		await userEvent.keyboard("{End}");
		expect(active(trigger)).toBe("Damson");
		await userEvent.keyboard("{Home}");
		expect(active(trigger)).toBe("Apple");
		await userEvent.keyboard("c");
		expect(active(trigger)).toBe("Cherry");
		await userEvent.keyboard("{Enter}");
		expect(document.activeElement).toBe(trigger);
		expect(trigger.textContent).toContain("Cherry");
		await userEvent.keyboard("{Enter}");
		await userEvent.keyboard("{Escape}");
		expect(trigger.getAttribute("aria-expanded")).toBe("false");
		expect(document.activeElement).toBe(trigger);
	});
});

function combobox() {
	return Combobox({
		name: "fruit",
		children: () =>
			html`${ComboboxInput({})}${ComboboxContent({
				children: () =>
					ComboboxList({
						children: NAMES.map((name) =>
							ComboboxItem({ value: name, children: name }),
						),
					}),
			})}`,
	});
}

const FIELD = "[data-slot=input-group-control]";

describe("a hydrated Combobox", () => {
	it("filters, walks, picks and dismisses with the keyboard", async () => {
		const field = input(hydrated(() => combobox(), FIELD));
		field.focus();
		await userEvent.keyboard("{ArrowDown}");
		expect(active(field)).toBe("Apple");
		await userEvent.keyboard("{ArrowDown}");
		expect(active(field)).toBe("Banana");
		await userEvent.keyboard("{Escape}");
		expect(field.getAttribute("aria-expanded")).toBe("false");
		await userEvent.keyboard("che");
		expect(field.getAttribute("aria-expanded")).toBe("true");
		await userEvent.keyboard("{ArrowDown}{Enter}");
		expect(field.value).toBe("Cherry");
		expect(field.getAttribute("aria-expanded")).toBe("false");
		expect(document.activeElement).toBe(field);
	});

	it("keeps what was typed before the script, and searches with it", async () => {
		const field = input(
			hydrated(
				() => combobox(),
				FIELD,
				(element) => {
					element.focus();
					input(element).value = "Ban";
				},
			),
		);
		expect(field.value).toBe("Ban");
		await vi.waitFor(() =>
			expect(field.getAttribute("aria-expanded")).toBe("true"),
		);
		await userEvent.keyboard("{ArrowDown}");
		expect(active(field)).toBe("Banana");
		expect(field.value).toBe("Ban");
	});

	it("keeps what was typed in a field that has not the focus", () => {
		const field = input(
			hydrated(
				() => combobox(),
				FIELD,
				(element) => {
					input(element).value = "Dam";
				},
			),
		);
		expect(field.value).toBe("Dam");
		expect(field.getAttribute("aria-expanded")).toBe("false");
	});

	it("hangs from a box of the app's own, through the anchor's ref", async () => {
		const field = hydrated(() => {
			const anchor = useComboboxAnchor();
			return html`<div
					id="${anchor.id}"
					ref=${anchor.ref}
					data-slot="own-box"
					style="width:240px;height:40px;margin-left:40px"
				></div>${Combobox({
					children: () =>
						html`${ComboboxInput({})}${ComboboxContent({
							anchor,
							children: () =>
								ComboboxList({
									children: ComboboxItem({ value: "a", children: "Alpha" }),
								}),
						})}`,
				})}`;
		}, FIELD);
		await userEvent.click(field);
		const box = find("[data-slot=own-box]").getBoundingClientRect();
		await vi.waitFor(() => {
			const popup = find("[data-slot=combobox-content]").parentElement;
			const at = popup?.getBoundingClientRect();
			expect(Math.abs((at?.left ?? 0) - box.left)).toBeLessThan(2);
			expect(Math.abs((at?.top ?? 0) - box.bottom - 6)).toBeLessThan(2);
		});
	});

	it("hands its chips to the anchor they take", () => {
		let anchor: ReturnType<typeof useComboboxAnchor> | undefined;
		const chips = hydrated(() => {
			const own = useComboboxAnchor();
			anchor = own;
			return Combobox({
				multiple: true,
				children: () =>
					html`${ComboboxChips({ anchor: own, children: () => ComboboxChipsInput({}) })}${ComboboxContent(
						{
							anchor: own,
							children: () =>
								ComboboxList({
									children: ComboboxItem({ value: "a", children: "Alpha" }),
								}),
						},
					)}`,
			});
		}, "[data-slot=combobox-chips]");
		expect(anchor?.element()).toBe(chips);
	});
});

describe("a hydrated Command", () => {
	it("walks and runs items with the keyboard", async () => {
		const run = vi.fn();
		const field = hydrated(
			() =>
				Command({
					onSelect: run,
					children: () =>
						html`${CommandInput({})}${CommandList({
							children: () =>
								html`${NAMES.map((name) => CommandItem({ value: name, children: name }))}`,
						})}`,
				}),
			"[data-slot=command-input]",
		);
		field.focus();
		await vi.waitFor(() => expect(active(field)).toBe("Apple"));
		await userEvent.keyboard("{ArrowDown}");
		expect(active(field)).toBe("Banana");
		await userEvent.keyboard("{End}");
		expect(active(field)).toBe("Damson");
		await userEvent.keyboard("{Home}");
		expect(active(field)).toBe("Apple");
		await userEvent.keyboard("che");
		await vi.waitFor(() => expect(active(field)).toBe("Cherry"));
		await userEvent.keyboard("{Enter}");
		expect(run).toHaveBeenLastCalledWith("Cherry");
	});

	it("scrolls a long list to the option it reaches", async () => {
		const items = Array.from({ length: 500 }, (_, index) => `Item ${index}`);
		const field = hydrated(
			() =>
				Command({
					children: () =>
						html`${CommandInput({})}${CommandList({
							children: () =>
								CommandItems<string>({ items, value: (item) => item }),
						})}`,
				}),
			"[data-slot=command-input]",
		);
		field.focus();
		await userEvent.keyboard("{End}");
		await vi.waitFor(() => expect(active(field)).toBe("Item 499"));
		expect(find("[data-slot=command-list]").scrollTop).toBeGreaterThan(1000);
	});
});

describe("a hydrated TagsInput", () => {
	const page = () =>
		TagsInput({ name: "tags", suggestions: NAMES, label: "Fruits" });
	const TAGS = "[data-slot=combobox-chip-input]";
	const tags = () =>
		[...document.querySelectorAll<HTMLInputElement>("input[type=hidden]")].map(
			(input) => input.value,
		);

	it("picks a suggestion and adds free text with the keyboard", async () => {
		const field = input(hydrated(page, TAGS));
		field.focus();
		await userEvent.keyboard("{ArrowDown}");
		expect(active(field)).toBe("Apple");
		await userEvent.keyboard("{ArrowDown}{Enter}");
		expect(tags()).toEqual(["Banana"]);
		await userEvent.keyboard("{Escape}kiwi{Enter}");
		expect(tags()).toEqual(["Banana", "kiwi"]);
		await userEvent.keyboard("{ArrowLeft}");
		expect(document.activeElement?.getAttribute("data-slot")).toBe(
			"combobox-chip",
		);
		await userEvent.keyboard("{ArrowRight}");
		expect(document.activeElement).toBe(field);
	});

	it("turns what was typed before the script into tags", () => {
		const field = input(
			hydrated(page, TAGS, (element) => {
				input(element).value = "one, two";
			}),
		);
		expect(tags()).toEqual(["one", "two"]);
		expect(field.value).toBe("");
	});

	for (const kept of [true, false]) {
		it(`reports what was typed to an app that ${kept ? "takes" : "ignores"} it`, () => {
			const value = signal<readonly string[]>(["x"]);
			const onValueChange = vi.fn((next: readonly string[]) => {
				if (kept) value(next);
			});
			const field = input(
				hydrated(
					() =>
						TagsInput({
							name: "tags",
							value,
							onValueChange,
							suggestions: NAMES,
						}),
					TAGS,
					(element) => {
						input(element).value = "one, two";
					},
				),
			);
			expect(onValueChange).toHaveBeenCalledExactlyOnceWith([
				"x",
				"one",
				"two",
			]);
			expect(tags()).toEqual(kept ? ["x", "one", "two"] : ["x"]);
			expect(field.value).toBe("");
		});
	}
});

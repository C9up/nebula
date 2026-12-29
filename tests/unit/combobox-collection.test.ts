/**
 * `ComboboxCollection`, `useComboboxAnchor` and the type-ahead of a closed
 * trigger: the parts of Base UI's combobox that nova's has.
 */

import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	Combobox,
	ComboboxChip,
	ComboboxChips,
	ComboboxChipsInput,
	ComboboxCollection,
	ComboboxContent,
	ComboboxEmpty,
	ComboboxGroup,
	ComboboxInput,
	ComboboxItem,
	ComboboxItems,
	ComboboxLabel,
	ComboboxList,
	ComboboxTrigger,
	ComboboxValue,
	useComboboxAnchor,
} from "../../src/organisms/Combobox.js";
import { type Mounted, mount, press, tick } from "./helpers.js";

let view: Mounted | undefined;

afterEach(() => {
	view?.dispose();
	view = undefined;
	document.body.innerHTML = "";
});

const field = (): HTMLInputElement => {
	const element = document.querySelector("input[role=combobox]");
	if (!(element instanceof HTMLInputElement)) throw new Error("no field");
	return element;
};

function type(text: string): void {
	field().value = text;
	field().dispatchEvent(new Event("input", { bubbles: true }));
}

const visible = (): string[] =>
	[...document.querySelectorAll<HTMLElement>("[role=option]")]
		.filter((element) => !element.hidden)
		.map((element) => element.textContent?.trim() ?? "");

const zones = [
	{ name: "Americas", items: ["New York", "Chicago", "Toronto"] },
	{ name: "Europe", items: ["Paris", "Berlin"] },
];

describe("nebula > ComboboxCollection", () => {
	function grouped(extra: () => unknown = () => null) {
		return Combobox({
			children: () =>
				html`${ComboboxInput({ placeholder: "Zone" })}${ComboboxContent({
					children: () =>
						html`${ComboboxEmpty({ children: "None." })}${ComboboxList({
							children: () =>
								html`${zones.map((zone) =>
									ComboboxGroup({
										items: zone.items,
										children: () =>
											html`${ComboboxLabel({ children: zone.name })}${ComboboxCollection<string>(
												{
													children: (item, index) =>
														ComboboxItem({
															value: item,
															children: `${item}`,
															keywords: [String(index)],
														}),
												},
											)}`,
									}),
								)}${extra()}`,
						})}`,
				})}`,
		});
	}

	it("renders each group's items through the function", () => {
		view = mount(grouped());
		field().click();
		expect(visible()).toEqual([
			"New York",
			"Chicago",
			"Toronto",
			"Paris",
			"Berlin",
		]);
		const groups = [...document.querySelectorAll("[data-slot=combobox-group]")];
		expect(
			groups.map((group) => group.querySelectorAll("[role=option]").length),
		).toEqual([3, 2]);
	});

	it("filters, hides an empty group and picks like written items", () => {
		let picked: string | undefined;
		view = mount(
			Combobox({
				onValueChange: (value: string | undefined) => {
					picked = value;
				},
				children: () =>
					html`${ComboboxInput({})}${ComboboxContent({
						children: () =>
							html`${ComboboxList({
								children: () =>
									html`${zones.map((zone) =>
										ComboboxGroup({
											items: zone.items,
											children: () =>
												html`${ComboboxLabel({ children: zone.name })}${ComboboxCollection<string>(
													{
														children: (item) =>
															ComboboxItem({ value: item, children: item }),
													},
												)}`,
										}),
									)}`,
							})}`,
					})}`,
			}),
		);
		field().click();
		type("par");
		expect(visible()).toEqual(["Paris"]);
		const hidden = [
			...document.querySelectorAll<HTMLElement>("[data-slot=combobox-group]"),
		].map((group) => group.hidden);
		expect(hidden).toEqual([true, false]);
		field().dispatchEvent(press("ArrowDown"));
		field().dispatchEvent(press("Enter"));
		expect(picked).toBe("Paris");
		expect(field().value).toBe("Paris");
	});

	it("takes its own items, and the field names a chosen one before it opens", () => {
		view = mount(
			Combobox({
				defaultValue: "b",
				children: () =>
					html`${ComboboxInput({})}${ComboboxContent({
						children: () =>
							html`${ComboboxList({
								children: () =>
									html`${ComboboxCollection<{ id: string; name: string }>({
										items: [
											{ id: "a", name: "Alpha" },
											{ id: "b", name: "Beta" },
										],
										children: (item) =>
											ComboboxItem({ value: item.id, children: item.name }),
									})}`,
							})}`,
					})}`,
			}),
		);
		expect(field().value).toBe("Beta");
	});

	it("shares a list with a virtualized ComboboxItems", async () => {
		view = mount(
			Combobox({
				children: () =>
					html`${ComboboxInput({})}${ComboboxContent({
						children: () =>
							html`${ComboboxList({
								children: () =>
									html`${ComboboxCollection<string>({
										items: ["Home", "Settings"],
										children: (item) =>
											ComboboxItem({ value: item, children: item }),
									})}${ComboboxItems<number>({
										items: Array.from({ length: 3000 }, (_, i) => i),
										value: (n) => `n${n}`,
										textValue: (n) => `Number ${n}`,
									})}`,
							})}`,
					})}`,
			}),
		);
		field().click();
		await tick();
		expect(document.querySelectorAll("[role=option]").length).toBeLessThan(60);
		type("number 2999");
		await tick();
		expect(visible()).toEqual(["Number 2999"]);
		type("set");
		await tick();
		expect(visible()).toEqual(["Settings"]);
		field().dispatchEvent(press("ArrowDown"));
		field().dispatchEvent(press("Enter"));
		expect(field().value).toBe("Settings");
	});
});

describe("nebula > useComboboxAnchor", () => {
	it("gives an id that the element and the popup agree on", () => {
		const anchor = useComboboxAnchor();
		expect(anchor.element()).toBeNull();
		view = mount(
			html`<div id="${anchor.id}" data-slot="own-anchor"></div>${Combobox({
				children: () =>
					html`${ComboboxInput({})}${ComboboxContent({
						anchor,
						children: () =>
							html`${ComboboxList({
								children: [ComboboxItem({ value: "a", children: "Alpha" })],
							})}`,
					})}`,
			})}`,
		);
		expect(anchor.element()?.dataset.slot).toBe("own-anchor");
		field().click();
		const popup = document.querySelector("[data-slot=combobox-content]");
		expect(popup?.getAttribute("data-chips")).toBe("true");
	});

	it("is what ComboboxChips wears as its id", () => {
		const anchor = useComboboxAnchor();
		view = mount(
			Combobox({
				multiple: true,
				defaultValue: ["a"],
				children: () =>
					html`${ComboboxChips({
						anchor,
						children: () =>
							html`${ComboboxValue({
								children: (values) =>
									html`${values.map((value) => ComboboxChip({ value, children: value }))}${ComboboxChipsInput({})}`,
							})}`,
					})}${ComboboxContent({
						anchor,
						children: () =>
							html`${ComboboxList({
								children: [ComboboxItem({ value: "a", children: "a" })],
							})}`,
					})}`,
			}),
		);
		const chips = document.querySelector("[data-slot=combobox-chips]");
		expect(chips?.id).toBe(anchor.id);
		expect(anchor.element()).toBe(chips);
	});

	it("takes an id, an element or a function too", () => {
		view = mount(html`<div id="host-box"></div>`);
		const box = document.getElementById("host-box");
		expect(box).not.toBeNull();
		for (const target of ["host-box", box, () => box]) {
			const picker = Combobox({
				children: () =>
					html`${ComboboxInput({})}${ComboboxContent({
						anchor: target ?? undefined,
						children: () => html`${ComboboxList({ children: [] })}`,
					})}`,
			});
			expect(picker).toBeDefined();
		}
	});
});

describe("nebula > the trigger's type-ahead", () => {
	function countries(multiple = false) {
		const names = ["Argentina", "Australia", "Brazil", "Canada", "Chile"];
		return Combobox({
			...(multiple ? { multiple: true as const } : {}),
			children: () =>
				html`${ComboboxTrigger({
					children: ComboboxValue({ placeholder: "Select country" }),
				})}${ComboboxContent({
					children: () =>
						html`${ComboboxInput({ showTrigger: false })}${ComboboxList({
							children: names.map((name) =>
								ComboboxItem({ value: name, children: name }),
							),
						})}`,
				})}`,
		});
	}

	const trigger = (): HTMLElement => {
		const element = document.querySelector<HTMLElement>(
			"[data-slot=combobox-trigger]",
		);
		if (element === null) throw new Error("no trigger");
		return element;
	};
	const typeOn = (character: string): KeyboardEvent => {
		const event = press(character, { cancelable: true });
		trigger().dispatchEvent(event);
		return event;
	};
	const shown = (): string => trigger().textContent?.trim() ?? "";

	it("picks the next item starting with the letter, without opening", () => {
		view = mount(countries());
		const event = typeOn("b");
		expect(event.defaultPrevented).toBe(true);
		expect(shown()).toContain("Brazil");
		expect(trigger().getAttribute("aria-expanded")).toBe("false");
		expect(document.querySelector("[data-slot=combobox-content]")).toBeNull();
	});

	it("goes on to the next one with the same letter, and wraps", () => {
		view = mount(countries());
		typeOn("c");
		expect(shown()).toContain("Canada");
		typeOn("c");
		expect(shown()).toContain("Chile");
		typeOn("c");
		expect(shown()).toContain("Canada");
	});

	it("builds one search from letters typed together", () => {
		view = mount(countries());
		typeOn("a");
		expect(shown()).toContain("Argentina");
		typeOn("u");
		expect(shown()).toContain("Australia");
	});

	it("leaves the choice alone when nothing starts with the letter", () => {
		view = mount(countries());
		typeOn("b");
		typeOn("z");
		expect(shown()).toContain("Brazil");
	});

	it("does nothing with a modifier, and leaves Space to open the button", () => {
		view = mount(countries());
		trigger().dispatchEvent(press("b", { ctrlKey: true }));
		expect(shown()).toContain("Select country");
		const space = typeOn(" ");
		expect(space.defaultPrevented).toBe(false);
	});

	it("does not pick while open, and not on a multiple combobox", () => {
		view = mount(countries(true));
		const event = typeOn("b");
		expect(event.defaultPrevented).toBe(false);
	});
});

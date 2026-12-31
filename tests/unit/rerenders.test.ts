/**
 * What each interaction re-renders, counted with aurora's `countRerenders`.
 *
 * The counts are pinned: a binding that starts re-running without its own data
 * having changed fails here. `effect` counts every binding or effect that ran
 * again, whether it wrote or not; `attribute` and `property` count only the
 * writes that changed the DOM; `memo` counts the derived values computed again
 * to learn whether anything has to follow.
 */

import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import { Calendar } from "../../src/organisms/Calendar.js";
import {
	Combobox,
	ComboboxContent,
	ComboboxEmpty,
	ComboboxInput,
	ComboboxItem,
	ComboboxItems,
	ComboboxList,
} from "../../src/organisms/Combobox.js";
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandItems,
	CommandList,
} from "../../src/organisms/Command.js";
import { DataTable } from "../../src/organisms/DataTable.js";
import {
	MessageScroller,
	MessageScrollerContent,
	MessageScrollerItems,
	MessageScrollerProvider,
	MessageScrollerViewport,
} from "../../src/organisms/MessageScroller.js";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "../../src/organisms/Select.js";
import { Toaster, toast } from "../../src/organisms/Sonner.js";
import { TagsInput } from "../../src/organisms/TagsInput.js";
import { Tree } from "../../src/organisms/Tree.js";
import { disposeAll, expectRerenders, mount, press, tick } from "./helpers.js";

afterEach(() => {
	toast.dismiss();
	disposeAll();
	document.body.innerHTML = "";
});

const fruits = ["Apple", "Apricot", "Banana"];
const many = Array.from({ length: 300 }, (_unused, index) => `c${index}`);

function type(input: HTMLInputElement, text: string): void {
	input.value = text;
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

function inputOf(root: ParentNode): HTMLInputElement {
	const input = root.querySelector("input");
	if (input === null) throw new Error("no input");
	return input;
}

async function key(target: Element, name: string): Promise<void> {
	target.dispatchEvent(press(name));
	await tick();
}

describe("nebula > re-renders: TagsInput", () => {
	it("re-renders nothing when a load answers what is already shown", async () => {
		const answers: Array<(list: readonly string[]) => void> = [];
		mount(
			TagsInput({
				loadSuggestions: () =>
					new Promise<readonly string[]>((resolve) => answers.push(resolve)),
			}),
		);
		const input = inputOf(document);
		input.focus();
		type(input, "a");
		await tick();
		answers.at(-1)?.([...fruits]);
		await tick();
		type(input, "ap");
		await tick();
		await expectRerenders(async () => {
			answers.at(-1)?.([...fruits]);
			await tick();
		}, {});
	});
});

describe("nebula > re-renders: Combobox", () => {
	async function fruitPicker(): Promise<HTMLInputElement> {
		mount(
			Combobox({
				children: () =>
					html`${ComboboxInput({})}${ComboboxContent({
						children: () =>
							html`${ComboboxEmpty({ children: "No." })}${ComboboxList({
								children: fruits.map((fruit) =>
									ComboboxItem({ value: fruit, children: fruit }),
								),
							})}`,
					})}`,
			}),
		);
		const input = inputOf(document);
		input.click();
		await tick();
		return input;
	}

	it("re-runs only the filter on a keystroke", async () => {
		const input = await fruitPicker();
		type(input, "a");
		await tick();
		// 7 effects: each of the 3 options asks whether it still matches (the
		// filter), the field takes the query, and three ask whether anything is
		// left (`data-empty` on the popup and on the list, and the empty
		// message). Writes: "Banana" hides, and the field's value.
		await expectRerenders(() => type(input, "ap"), {
			effect: 7,
			attribute: 1,
			property: 1,
		});
	});

	it("re-runs only the two options an arrow moves between", async () => {
		const input = await fruitPicker();
		await key(input, "ArrowDown");
		// Effects: the highlight's selector, the option left, the option
		// reached, and the input's `aria-activedescendant`. The third option
		// does not run.
		await expectRerenders(() => key(input, "ArrowDown"), {
			effect: 4,
			attribute: 3,
		});
	});

	it("keeps the rows of a long list on a keystroke that keeps its window", async () => {
		mount(
			Combobox({
				children: () =>
					html`${ComboboxInput({})}${ComboboxContent({
						children: () =>
							ComboboxList({
								children: () =>
									ComboboxItems({
										items: many,
										value: (code) => code,
										textValue: (code) => code,
									}),
							}),
					})}`,
			}),
		);
		const input = inputOf(document);
		input.click();
		await tick();
		// Every option still matches: the list is filtered again (memos), and no
		// option built re-runs a binding, nor is the list reconciled. Effects:
		// the field's value and what follows the filtered list outside the rows.
		await expectRerenders(() => type(input, "c"), {
			effect: 4,
			memo: 20,
			property: 1,
		});
	});
});

describe("nebula > re-renders: Command", () => {
	async function palette(): Promise<HTMLInputElement> {
		const view = mount(
			Command({
				children: () =>
					html`${CommandInput({})}${CommandList({
						children: () =>
							html`${CommandEmpty({ children: "No." })}${CommandGroup({
								heading: "Fruits",
								children: () =>
									html`${fruits.map((fruit) =>
										CommandItem({ value: fruit, children: fruit }),
									)}`,
							})}`,
					})}`,
			}),
		);
		await tick();
		return inputOf(view.host);
	}

	it("re-runs only the filter on a keystroke that keeps the highlight", async () => {
		const input = await palette();
		type(input, "a");
		await tick();
		// Effects: the 3 items and the group ask whether they match, and the
		// empty state whether anything does; one more follows the sorted order.
		// Memos: the sorted units, their items, whether it sorts, and the
		// highlight, which stays on "Apple" so no item's highlight runs. The
		// write is "Banana" hiding.
		await expectRerenders(() => type(input, "ap"), {
			effect: 6,
			memo: 4,
			attribute: 1,
		});
	});

	it("re-runs only the two items an arrow moves between", async () => {
		const input = await palette();
		// The selector, the input's `aria-activedescendant`, and three bindings
		// on each of the two items: `aria-selected`, `data-active`,
		// `data-selected`. The memo is the highlight.
		await expectRerenders(() => key(input, "ArrowDown"), {
			effect: 8,
			memo: 1,
			attribute: 7,
		});
	});

	it("keeps the rows of a long list on a keystroke that keeps its window", async () => {
		const view = mount(
			Command({
				children: () =>
					html`${CommandInput({})}${CommandList({
						children: () =>
							CommandItems({
								items: many,
								value: (code) => code,
								textValue: (code) => code,
							}),
					})}`,
			}),
		);
		await tick();
		const input = inputOf(view.host);
		// The list is filtered and sorted again (memos); the rows built stay as
		// they are. The write is the list becoming a grid, to sort by `order`.
		await expectRerenders(() => type(input, "c"), {
			effect: 3,
			memo: 24,
			attribute: 1,
		});
	});
});

describe("nebula > re-renders: Select", () => {
	it("re-runs only the two options a typed letter moves between", async () => {
		const options = ["Apple", "Banana", "Cherry", "Date", "Elder", "Fig"];
		const view = mount(
			Select({
				children: () =>
					html`${SelectTrigger({
						children: SelectValue({ placeholder: "Pick" }),
					})}${SelectContent({
						children: () =>
							html`${options.map((option) =>
								SelectItem({ value: option, children: option }),
							)}`,
					})}`,
			}),
		);
		const trigger = view.host.querySelector("button");
		if (trigger === null) throw new Error("no trigger");
		await key(trigger, "Enter");
		// The selector, the trigger's `aria-activedescendant`, and `data-active`
		// with `data-highlighted` on the option left and the one reached. The
		// four other options do not run.
		await expectRerenders(() => key(trigger, "b"), {
			effect: 6,
			attribute: 5,
		});
	});
});

describe("nebula > re-renders: DataTable", () => {
	it("re-runs only the row checked and the header's checkbox", async () => {
		const view = mount(
			DataTable({
				columns: [{ key: "id", header: "Id" }],
				rows: [{ id: "a" }, { id: "b" }, { id: "c" }],
				rowKey: (row) => row.id,
				selectable: true,
			}),
		);
		await tick();
		const boxes = view.host.querySelectorAll<HTMLElement>("tbody input");
		boxes[0]?.click();
		await tick();
		// The header stays "some": its checkbox does not run. Effects: the
		// row's `data-state`, and its checkbox's three bindings. Memos: each of
		// the 3 rows asks whether it is selected, and the header how many are.
		await expectRerenders(
			async () => {
				boxes[1]?.click();
				await tick();
			},
			{ effect: 4, memo: 4, attribute: 2, property: 1 },
		);
	});
});

describe("nebula > re-renders: Tree", () => {
	interface Entry {
		id: string;
		children?: Entry[];
	}
	const items: Entry[] = [
		{ id: "a", children: [{ id: "a1" }, { id: "a2" }] },
		{ id: "b" },
		{ id: "c" },
		{ id: "d" },
	];

	async function files(): Promise<HTMLElement> {
		const view = mount(
			Tree<Entry>({
				items,
				itemId: (entry) => entry.id,
				childrenOf: (entry) => entry.children,
				textValue: (entry) => entry.id,
			}),
		);
		await tick();
		const tree = view.host.querySelector<HTMLElement>("[role=tree]");
		if (tree === null) throw new Error("no tree");
		await key(tree, "ArrowDown");
		return tree;
	}

	it("opens a node without rebuilding what the other rows show", async () => {
		const tree = await files();
		// The list gains two rows: one reconciliation. The three rows below
		// move and re-run five bindings each, all writing: `id`, `data-index`,
		// `aria-labelledby`, the label's `id` and the position (`style`). The
		// 18 other effects are row "a", whose node changed (it writes
		// `aria-expanded` and `data-state`), and the list's own. No moved row
		// rebuilds its content or rewrites its `aria-posinset`.
		await expectRerenders(() => key(tree, "ArrowRight"), {
			effect: 33,
			memo: 15,
			list: 1,
			attribute: 14,
			property: 4,
		});
		expect(tree.querySelectorAll("[role=treeitem]")).toHaveLength(6);
	});

	it("re-runs only the two rows an arrow moves between", async () => {
		const tree = await files();
		// `aria-activedescendant` and `data-active` on the two rows. Memos:
		// every row asks whether it is the active one.
		await expectRerenders(() => key(tree, "ArrowDown"), {
			effect: 3,
			memo: 6,
			attribute: 3,
		});
	});
});

describe("nebula > re-renders: MessageScroller", () => {
	it("adds a message without re-running the rows there", async () => {
		const turns = signal(
			Array.from({ length: 8 }, (_unused, index) => ({ id: `${index}` })),
		);
		mount(
			MessageScrollerProvider({
				children: () =>
					html`${MessageScroller({
						children: html`${MessageScrollerViewport({
							children: MessageScrollerContent({
								children: () =>
									MessageScrollerItems({
										items: () => turns(),
										messageId: (turn) => turn.id,
										render: (turn) => html`<p>${() => turn().id}</p>`,
									}),
							}),
						})}`,
					})}`,
			}),
		);
		await tick();
		// One reconciliation for the new row. The memos are the rows in view and
		// the spacers around them; the effects, the watch for new messages and
		// the window's own. None of the 8 rows runs.
		await expectRerenders(
			async () => {
				turns([...turns(), { id: "new" }]);
				await tick();
			},
			{ effect: 3, memo: 4, list: 1 },
		);
	});
});

describe("nebula > re-renders: Sonner", () => {
	it("adds a toast without reconciling the corners", async () => {
		mount(Toaster({}));
		toast("One");
		await tick();
		// Two lists change: the corner's stack and the live region. The set of
		// corners does not (a memo compares it). One setup: the new row. The
		// effects are the new stack size reaching the row already there, which
		// moves back (`data-index`, `data-front`, its `style`), and the new
		// row's own mount (`data-mounted`, `style`).
		await expectRerenders(
			async () => {
				toast("Two");
				await tick();
			},
			{
				effect: 9,
				memo: 1,
				list: 2,
				attribute: 3,
				property: 2,
				setup: 1,
			},
		);
	});
});

describe("nebula > re-renders: Calendar", () => {
	it("re-runs only the days a new pick changes", async () => {
		const view = mount(Calendar({ defaultMonth: new Date(2026, 2, 1) }));
		await tick();
		const days = [
			...view.host.querySelectorAll<HTMLButtonElement>(
				"[data-slot=calendar-day]",
			),
		];
		days[10]?.click();
		await tick();
		// Twelve bindings write, and twelve run: the day left and the day picked
		// (the cell's two, the button's two, the cursor's two). The memos are
		// each of the 35 days asking whether it is chosen and whether it holds
		// the cursor, plus the selection itself and the day Tab lands on.
		await expectRerenders(
			async () => {
				days[12]?.click();
				await tick();
			},
			{ effect: 12, memo: 72, attribute: 12 },
		);
	});
});

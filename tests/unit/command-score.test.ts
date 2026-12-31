/**
 * The fuzzy score (cmdk's `command-score`) and `Command` sorting by it.
 */

import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import { commandScore, matchedIndices } from "../../src/lib/commandScore.js";
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandItems,
	CommandList,
	type CommandProps,
	CommandSeparator,
} from "../../src/organisms/Command.js";
import { mount, press, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

describe("commandScore", () => {
	it("scores the same string 1 and a missing letter 0", () => {
		expect(commandScore("hello", "hello")).toBe(1);
		expect(commandScore("hello", "hellx")).toBe(0);
		expect(commandScore("hello", "z")).toBe(0);
	});

	it("takes a prefix not matched to the end down by one percent", () => {
		expect(commandScore("hello", "hell")).toBeCloseTo(0.99, 5);
		expect(commandScore("hello", "h")).toBeCloseTo(0.99, 5);
	});

	it("ignores the case at a small cost", () => {
		const score = commandScore("Hello", "hello");
		expect(score).toBeGreaterThan(0.99);
		expect(score).toBeLessThan(1);
	});

	it("ranks a run over a word start over a jump inside a word", () => {
		const run = commandScore("new file", "new");
		const wordStart = commandScore("new file", "nf");
		const inside = commandScore("anew file", "nf");
		expect(run).toBeGreaterThan(wordStart);
		expect(wordStart).toBeGreaterThan(inside);
		expect(inside).toBeGreaterThan(0);
	});

	it("treats a space and a dash as the same break", () => {
		expect(commandScore("new-file", "nf")).toBeCloseTo(
			commandScore("new file", "nf"),
			5,
		);
	});

	it("scores a word start after a gap character at 0.8", () => {
		const score = commandScore("new_file", "nf");
		expect(score).toBeLessThan(commandScore("new file", "nf"));
		expect(score).toBeGreaterThan(0.5);
	});

	it("penalises each letter skipped", () => {
		// A jump inside a word, and a little less for each letter gone by.
		expect(commandScore("abcdef", "af")).toBeCloseTo(0.17 * 0.999 ** 4, 6);
		expect(commandScore("abcf", "af")).toBeGreaterThan(
			commandScore("abcdef", "af"),
		);
		expect(commandScore("a1234f", "af")).toBeGreaterThan(
			commandScore("a123456789f", "af"),
		);
	});

	it("accepts two swapped letters", () => {
		expect(commandScore("form", "fomr")).toBeGreaterThan(0);
		expect(commandScore("form", "fomr")).toBeLessThan(
			commandScore("form", "fo"),
		);
	});

	it("counts the keywords as part of the string", () => {
		expect(commandScore("Settings", "prefs")).toBe(0);
		expect(commandScore("Settings", "prefs", ["prefs"])).toBeGreaterThan(0.5);
		expect(commandScore("Settings", "set", ["prefs"])).toBeGreaterThan(
			commandScore("Settings", "prefs", ["prefs"]),
		);
	});
});

describe("matchedIndices", () => {
	it("returns the run the text holds", () => {
		expect(matchedIndices("New file", "file")).toEqual([4, 5, 6, 7]);
	});

	it("returns the letters in order, at word starts when it can", () => {
		expect(matchedIndices("New file", "nf")).toEqual([0, 4]);
	});

	it("returns nothing when it does not match", () => {
		expect(matchedIndices("New file", "xyz")).toEqual([]);
		expect(matchedIndices("New file", "")).toEqual([]);
	});
});

function palette(props: Partial<CommandProps> = {}) {
	return mount(
		Command({
			...props,
			children: () =>
				html`${CommandInput({})}${CommandList({
					children: () =>
						html`${CommandEmpty({ children: "Nothing." })}${CommandGroup({
							heading: "Files",
							children: () =>
								html`${CommandItem({ value: "open", children: "Open file" })}${CommandItem(
									{ value: "new", children: "New file" },
								)}`,
						})}${CommandGroup({
							heading: "Edit",
							children: () =>
								html`${CommandItem({ value: "find", children: "Find in files" })}${CommandItem(
									{
										value: "format",
										children: "Format document",
										keywords: ["tidy"],
									},
								)}`,
						})}`,
				})}`,
		}),
	);
}

const input = (): HTMLInputElement | null =>
	document.querySelector<HTMLInputElement>("[data-slot='command-input']");

function search(text: string): void {
	const field = input();
	if (field === null) return;
	field.value = text;
	field.dispatchEvent(new Event("input", { bubbles: true }));
}

const visible = (): string[] =>
	[...document.querySelectorAll<HTMLElement>("[data-slot='command-item']")]
		.filter((element) => !element.hidden)
		.sort(
			(a, b) =>
				Number(a.style.order === "" ? 0 : a.style.order) -
				Number(b.style.order === "" ? 0 : b.style.order),
		)
		.map((element) => element.textContent ?? "");

function highlighted(): string {
	const id = input()?.getAttribute("aria-activedescendant") ?? "";
	return document.getElementById(id)?.textContent ?? "";
}

describe("Command > fuzzy filtering", () => {
	it("finds an approximate query and puts the best match first", async () => {
		palette();
		await tick();
		search("fmt");
		await tick();
		expect(visible()).toEqual(["Format document"]);
		search("nf");
		await tick();
		expect(visible()[0]).toBe("New file");
		expect(highlighted()).toBe("New file");
	});

	it("matches a keyword", async () => {
		palette();
		await tick();
		search("tidy");
		await tick();
		expect(visible()).toEqual(["Format document"]);
	});

	it("sorts the items in a group and the groups by their best item", async () => {
		palette();
		await tick();
		search("file");
		await tick();
		const order = (element: HTMLElement): number => Number(element.style.order);
		const groups = [
			...document.querySelectorAll<HTMLElement>("[data-slot='command-group']"),
		].sort((a, b) => order(a) - order(b));
		expect(groups.every((group) => order(group) >= 1)).toBe(true);
		// "Open file" and "New file" end on the query: the "Files" group first.
		expect(groups[0]?.textContent).toContain("Files");
		const names = [
			...(groups[0]?.querySelectorAll<HTMLElement>(
				"[data-slot='command-item']",
			) ?? []),
		]
			.sort((a, b) => order(a) - order(b))
			.map((element) => element.textContent);
		expect(names.length).toBe(2);
		// The highlight and the arrows follow the sorted order.
		expect(highlighted()).toBe(names[0]);
		input()?.dispatchEvent(press("ArrowDown"));
		await tick();
		expect(highlighted()).toBe(names[1]);
	});

	it("does not move the items without a query, nor with shouldSort off", async () => {
		palette();
		await tick();
		expect(
			[
				...document.querySelectorAll<HTMLElement>("[data-slot='command-item']"),
			].every((element) => element.style.order === ""),
		).toBe(true);
		search("file");
		await tick();
		search("");
		await tick();
		expect(
			[
				...document.querySelectorAll<HTMLElement>("[data-slot='command-item']"),
			].every((element) => element.style.order === ""),
		).toBe(true);
	});

	it("filters without sorting when shouldSort is false", async () => {
		palette({ shouldSort: false });
		await tick();
		search("file");
		await tick();
		expect(
			[
				...document.querySelectorAll<HTMLElement>("[data-slot='command-item']"),
			].every((element) => element.style.order === ""),
		).toBe(true);
		expect(visible().length).toBe(3);
	});

	it("keeps the substring match as an option", async () => {
		palette({ matching: "substring" });
		await tick();
		search("fmt");
		await tick();
		expect(visible()).toEqual([]);
		search("file");
		await tick();
		expect(visible().length).toBe(3);
	});

	it("leaves everything alone with shouldFilter false", async () => {
		palette({ shouldFilter: false });
		await tick();
		search("zzz");
		await tick();
		expect(visible().length).toBe(4);
	});

	it("takes a filter that returns a score", async () => {
		palette({
			filter: (candidate, query) =>
				candidate.textValue.toLowerCase().startsWith(query.toLowerCase())
					? candidate.textValue.length
					: 0,
		});
		await tick();
		search("f");
		await tick();
		expect(visible()).toEqual(["Format document", "Find in files"]);
	});

	it("keeps a boolean filter working", async () => {
		palette({ filter: (candidate) => candidate.textValue.startsWith("N") });
		await tick();
		search("x");
		await tick();
		expect(visible()).toEqual(["New file"]);
	});
});

describe("Command > highlight", () => {
	it("marks the letters matched and keeps the text as the name", async () => {
		palette({ highlight: true });
		await tick();
		search("nf");
		await tick();
		const item = [
			...document.querySelectorAll<HTMLElement>("[data-slot='command-item']"),
		].find((element) => element.textContent === "New file");
		expect(item).toBeDefined();
		const marks = [
			...(item?.querySelectorAll("[data-slot='command-match']") ?? []),
		];
		expect(marks.map((mark) => mark.textContent)).toEqual(["N", "f"]);
		expect(item?.textContent).toBe("New file");
		search("");
		await tick();
		expect(item?.querySelector("[data-slot='command-match']")).toBeNull();
		expect(item?.textContent).toBe("New file");
	});

	it("does not mark anything by default", async () => {
		palette();
		await tick();
		search("nf");
		await tick();
		expect(document.querySelector("[data-slot='command-match']")).toBeNull();
	});
});

describe("Command > CommandItems sorted", () => {
	it("sorts the options by score and keeps the counts right", async () => {
		const words = ["apple pie", "pineapple", "pie", "plain", "applause"];
		mount(
			Command({
				children: () =>
					html`${CommandInput({})}${CommandList({
						children: () =>
							html`${CommandItems<string>({
								items: words,
								value: (word) => word,
							})}`,
					})}`,
			}),
		);
		await tick();
		search("pie");
		await tick();
		const options = [
			...document.querySelectorAll<HTMLElement>("[role=option]"),
		];
		expect(options.map((option) => option.textContent)).toEqual([
			"pie",
			"apple pie",
			"pineapple",
		]);
		expect(options[0]?.getAttribute("aria-setsize")).toBe("3");
		expect(
			options.map((option) => option.getAttribute("aria-posinset")),
		).toEqual(["1", "2", "3"]);
		expect(highlighted()).toBe("pie");
		input()?.dispatchEvent(press("ArrowDown"));
		await tick();
		expect(highlighted()).toBe("apple pie");
	});

	it("sorts the groups by their best option", async () => {
		const rows = [
			{ id: "a", name: "xyz one", group: "Later" },
			{ id: "b", name: "xyz two", group: "Later" },
			{ id: "c", name: "one", group: "First" },
		];
		mount(
			Command({
				children: () =>
					html`${CommandInput({})}${CommandList({
						children: () =>
							html`${CommandItems<(typeof rows)[number]>({
								items: rows,
								value: (row) => row.id,
								textValue: (row) => row.name,
								group: (row) => row.group,
							})}`,
					})}`,
			}),
		);
		await tick();
		search("one");
		await tick();
		const headings = [
			...document.querySelectorAll("[data-slot='command-items-heading']"),
		].map((element) => element.textContent);
		expect(headings).toEqual(["First", "Later"]);
	});

	it("marks the letters of an option's text", async () => {
		mount(
			Command({
				highlight: true,
				children: () =>
					html`${CommandInput({})}${CommandList({
						children: () =>
							html`${CommandItems<string>({
								items: ["Open file", "Close"],
								value: (word) => word,
							})}`,
					})}`,
			}),
		);
		await tick();
		search("ofi");
		await tick();
		const option = document.querySelector("[role=option]");
		expect(option?.textContent).toBe("Open file");
		expect(
			[...(option?.querySelectorAll("[data-slot='command-match']") ?? [])]
				.length,
		).toBeGreaterThan(0);
	});
});

describe("Command > separator", () => {
	const separators = (): HTMLElement[] => [
		...document.querySelectorAll<HTMLElement>(
			"[data-slot='command-separator']",
		),
	];

	function separated(props: Partial<CommandProps> = {}) {
		return mount(
			Command({
				...props,
				children: () =>
					html`${CommandInput({})}${CommandList({
						children: () =>
							html`${CommandItem({ value: "open", children: "Open" })}${CommandSeparator(
								{},
							)}${CommandItem({ value: "new", children: "New" })}${CommandSeparator(
								{ alwaysRender: true },
							)}`,
					})}`,
			}),
		);
	}

	it("hides during a search unless alwaysRender, and comes back", async () => {
		separated();
		await tick();
		expect(separators().map((element) => element.hidden)).toEqual([
			false,
			false,
		]);
		search("n");
		await tick();
		expect(separators().map((element) => element.hidden)).toEqual([
			true,
			false,
		]);
		search("");
		await tick();
		expect(separators().map((element) => element.hidden)).toEqual([
			false,
			false,
		]);
	});

	it("hides during a search the palette does not filter, as cmdk", async () => {
		separated({ shouldFilter: false });
		await tick();
		search("n");
		await tick();
		expect(separators()[0]?.hidden).toBe(true);
	});
});

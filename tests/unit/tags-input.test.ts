/**
 * TagsInput turns typed text into tags: Enter, a comma or a paste adds them,
 * Backspace selects then removes the last one, and a refused tag stays in
 * the field with its message. Its chips and suggestions are a multiple
 * Combobox's, and each tag posts through a hidden input of its own.
 */

import {
	html,
	hydrate,
	renderToString,
	resetIds,
	signal,
	type TemplateResult,
} from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FieldError, fieldIds } from "../../src/molecules/Field.js";
import {
	TagsInput,
	type TagsInputProps,
} from "../../src/organisms/TagsInput.js";
import { type Mounted, mount, press, tick } from "./helpers.js";

let view: Mounted | undefined;

afterEach(() => {
	view?.dispose();
	view = undefined;
	document.body.innerHTML = "";
});

function setup(props: TagsInputProps = {}): {
	tags: () => readonly string[];
	onValueChange: ReturnType<typeof vi.fn>;
} {
	let tags: readonly string[] = props.defaultValue ?? [];
	const onValueChange = vi.fn((next: readonly string[]) => {
		tags = next;
	});
	view = mount(
		html`<form>${TagsInput({ label: "Tags", onValueChange, ...props })}</form>`,
	);
	return { tags: () => tags, onValueChange };
}

function field(): HTMLInputElement {
	const element = document.querySelector(
		"[data-slot=tags-input-field], [data-slot=combobox-chip-input]",
	);
	if (!(element instanceof HTMLInputElement)) throw new Error("no field");
	return element;
}

function type(text: string): void {
	const input = field();
	input.focus();
	input.value = text;
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

function key(name: string, init: KeyboardEventInit = {}): KeyboardEvent {
	const event = press(name, { cancelable: true, ...init });
	const target =
		document.activeElement instanceof HTMLElement
			? document.activeElement
			: field();
	target.dispatchEvent(event);
	return event;
}

function paste(text: string): Event {
	const event = new Event("paste", { bubbles: true, cancelable: true });
	Object.defineProperty(event, "clipboardData", {
		value: { getData: () => text },
	});
	const input = field();
	input.focus();
	input.dispatchEvent(event);
	return event;
}

function chips(): HTMLElement[] {
	return [
		...document.querySelectorAll<HTMLElement>("[data-slot=combobox-chip]"),
	];
}

function chipTexts(): string[] {
	return chips().map((chip) => chip.textContent?.trim() ?? "");
}

function status(): string {
	return (
		document.querySelector("[data-slot=tags-input-status]")?.textContent ?? ""
	);
}

function posted(name = "tags"): string[] {
	const form = document.querySelector("form");
	if (form === null) throw new Error("no form");
	return new FormData(form).getAll(name).map(String);
}

describe("nebula > TagsInput > adding", () => {
	it("adds the typed text on Enter and empties the field", () => {
		const { tags } = setup();
		type("design");
		const event = key("Enter");
		expect(event.defaultPrevented).toBe(true);
		expect(tags()).toEqual(["design"]);
		expect(chipTexts()).toEqual(["design"]);
		expect(field().value).toBe("");
	});

	it("lets Enter in an empty field submit the form", () => {
		setup();
		field().focus();
		expect(key("Enter").defaultPrevented).toBe(false);
	});

	it("adds a tag when a comma is typed, keeping what follows", () => {
		const { tags } = setup();
		type("design,");
		expect(tags()).toEqual(["design"]);
		expect(field().value).toBe("");
		type("a, b, c");
		expect(tags()).toEqual(["design", "a", "b"]);
		expect(field().value).toBe(" c");
	});

	it("takes other delimiters", () => {
		const { tags } = setup({ delimiters: [";"] });
		type("x;y;");
		expect(tags()).toEqual(["x", "y"]);
		type("a,b");
		expect(tags()).toEqual(["x", "y"]);
	});

	it("turns a paste of several values into several tags", () => {
		const { tags } = setup();
		const event = paste("red, green\nblue");
		expect(event.defaultPrevented).toBe(true);
		expect(tags()).toEqual(["red", "green", "blue"]);
		expect(field().value).toBe("");
	});

	it("leaves a paste of one value to the browser", () => {
		const { tags } = setup();
		expect(paste("red").defaultPrevented).toBe(false);
		expect(tags()).toEqual([]);
	});

	it("adds the text left in the field when focus leaves", () => {
		const onBlur = vi.fn();
		const { tags } = setup({ onBlur });
		type("late");
		field().dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
		expect(tags()).toEqual(["late"]);
		expect(onBlur).toHaveBeenCalledTimes(1);
	});

	it("keeps the text on blur with addOnBlur false", () => {
		const { tags } = setup({ addOnBlur: false });
		type("late");
		field().dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
		expect(tags()).toEqual([]);
		expect(field().value).toBe("late");
	});

	it("follows a value the caller owns", () => {
		const value = signal<readonly string[]>(["a"]);
		setup({ value, onValueChange: (next) => value(next) });
		expect(chipTexts()).toEqual(["a"]);
		value(["a", "b"]);
		expect(chipTexts()).toEqual(["a", "b"]);
		type("c");
		key("Enter");
		expect(value()).toEqual(["a", "b", "c"]);
	});
});

describe("nebula > TagsInput > removing", () => {
	it("selects the last chip on the first Backspace, removes it on the second", () => {
		const { tags } = setup({ defaultValue: ["a", "b"] });
		field().focus();
		const first = key("Backspace");
		expect(first.defaultPrevented).toBe(true);
		expect(tags()).toEqual(["a", "b"]);
		expect(document.activeElement).toBe(chips()[1]);
		key("Backspace");
		expect(tags()).toEqual(["a"]);
		expect(chipTexts()).toEqual(["a"]);
	});

	it("leaves Backspace to the text while the field has some", () => {
		const { tags } = setup({ defaultValue: ["a"] });
		type("x");
		expect(key("Backspace").defaultPrevented).toBe(false);
		expect(tags()).toEqual(["a"]);
	});

	it("names each remove button after its tag, and removes it", () => {
		const { tags } = setup({ defaultValue: ["a", "b"] });
		const buttons = [
			...document.querySelectorAll<HTMLButtonElement>(
				"[data-slot=combobox-chip-remove]",
			),
		];
		expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual([
			"Remove a",
			"Remove b",
		]);
		buttons[0]?.click();
		expect(tags()).toEqual(["b"]);
	});

	it("walks the chips with the arrows from the start of the field", () => {
		setup({ defaultValue: ["a", "b"] });
		field().focus();
		key("ArrowLeft");
		expect(document.activeElement).toBe(chips()[1]);
		key("ArrowLeft");
		expect(document.activeElement).toBe(chips()[0]);
		key("ArrowRight");
		key("ArrowRight");
		expect(document.activeElement).toBe(field());
	});

	it("clears only the text on Escape, never the tags", () => {
		const { tags } = setup({ defaultValue: ["a"] });
		type("draft");
		key("Escape");
		expect(field().value).toBe("");
		key("Escape");
		expect(tags()).toEqual(["a"]);
	});

	it("keeps two equal tags apart with allowDuplicates", () => {
		const { tags } = setup({ defaultValue: ["a", "a"], allowDuplicates: true });
		expect(chips()).toHaveLength(2);
		document
			.querySelectorAll<HTMLButtonElement>(
				"[data-slot=combobox-chip-remove]",
			)[1]
			?.click();
		expect(tags()).toEqual(["a"]);
	});
});

describe("nebula > TagsInput > refusing", () => {
	it("refuses a duplicate, keeps it in the field and reports why", () => {
		const onError = vi.fn();
		const { tags } = setup({ defaultValue: ["a"], onError });
		type("a");
		key("Enter");
		expect(tags()).toEqual(["a"]);
		expect(field().value).toBe("a");
		expect(field().getAttribute("aria-invalid")).toBe("true");
		expect(onError).toHaveBeenLastCalledWith("a is already in the list.");
		type("ab");
		expect(onError).toHaveBeenLastCalledWith(undefined);
		expect(field().hasAttribute("aria-invalid")).toBe(false);
	});

	it("accepts a duplicate with allowDuplicates", () => {
		const { tags } = setup({ defaultValue: ["a"], allowDuplicates: true });
		type("a");
		key("Enter");
		expect(tags()).toEqual(["a", "a"]);
	});

	it("stops at max", () => {
		const onError = vi.fn();
		const { tags } = setup({ max: 2, onError });
		paste("a,b,c");
		expect(tags()).toEqual(["a", "b"]);
		expect(field().value).toBe("c");
		expect(onError).toHaveBeenLastCalledWith("No more than 2 tags.");
	});

	it("asks validate, with its own message or the default one", () => {
		const onError = vi.fn();
		const { tags } = setup({
			onError,
			validate: (tag) =>
				tag.length > 5 ? "Five letters at most." : /^[a-z]+$/.test(tag),
		});
		type("toolong");
		key("Enter");
		expect(onError).toHaveBeenLastCalledWith("Five letters at most.");
		type("A1");
		key("Enter");
		expect(onError).toHaveBeenLastCalledWith("A1 is not valid.");
		type("ok");
		key("Enter");
		expect(tags()).toEqual(["ok"]);
		expect(onError).toHaveBeenLastCalledWith(undefined);
	});

	it("shows its message in a FieldError", () => {
		const ids = fieldIds();
		const error = signal<string | undefined>(undefined);
		view = mount(
			html`${TagsInput({
				id: ids.control,
				describedBy: ids.describedBy,
				defaultValue: ["a"],
				onError: (message) => error(message),
			})}${FieldError({ children: error })}`,
		);
		type("a");
		key("Enter");
		expect(document.querySelector("[role=alert]")?.textContent).toContain(
			"a is already in the list.",
		);
		expect(field().id).toBe(ids.control);
		expect(field().getAttribute("aria-describedby")).toBe(ids.describedBy);
	});

	it("does nothing while disabled", () => {
		const { tags } = setup({ disabled: true, defaultValue: ["a"] });
		expect(field().disabled).toBe(true);
		type("b");
		key("Enter");
		expect(tags()).toEqual(["a"]);
	});
});

describe("nebula > TagsInput > announcing", () => {
	it("announces what is added and removed", () => {
		setup({ defaultValue: ["a"] });
		type("b");
		key("Enter");
		expect(status()).toBe("b added.");
		document
			.querySelector<HTMLButtonElement>("[data-slot=combobox-chip-remove]")
			?.click();
		expect(status()).toBe("a removed.");
	});

	it("announces a refusal no FieldError says", () => {
		setup({ defaultValue: ["a"] });
		type("a");
		key("Enter");
		expect(status()).toBe("a is already in the list.");
	});

	it("speaks other languages", () => {
		setup({
			defaultValue: ["a"],
			labels: { added: "{tag} ajouté.", remove: "Retirer {tag}" },
		});
		type("b");
		key("Enter");
		expect(status()).toBe("b ajouté.");
		expect(
			document
				.querySelector("[data-slot=combobox-chip-remove]")
				?.getAttribute("aria-label"),
		).toBe("Retirer a");
	});
});

describe("nebula > TagsInput > suggestions", () => {
	it("is a combobox field when it has suggestions", () => {
		setup({ suggestions: ["react", "vue"] });
		expect(field().getAttribute("role")).toBe("combobox");
	});

	it("picks a suggestion with the Combobox's keys", () => {
		const { tags } = setup({ suggestions: ["react", "vue", "svelte"] });
		type("v");
		key("ArrowDown");
		expect(field().getAttribute("aria-activedescendant")).not.toBeNull();
		key("Enter");
		expect(tags()).toEqual(["vue"]);
		expect(field().value).toBe("");
	});

	it("still adds free text that matches no suggestion", () => {
		const { tags } = setup({ suggestions: ["react"] });
		type("solid");
		key("Enter");
		expect(tags()).toEqual(["solid"]);
	});

	it("does not offer a tag already chosen", () => {
		setup({ suggestions: ["react", "vue"], defaultValue: ["react"] });
		field().focus();
		key("ArrowDown");
		const options = [...document.querySelectorAll("[role=option]")].map((o) =>
			o.textContent?.trim(),
		);
		expect(options).toEqual(["vue"]);
	});

	it("loads suggestions for what is typed, dropping a stale answer", async () => {
		const answers: Array<(list: readonly string[]) => void> = [];
		const loadSuggestions = vi.fn(
			(_query: string) =>
				new Promise<readonly string[]>((resolve) => answers.push(resolve)),
		);
		setup({ loadSuggestions });
		type("r");
		type("re");
		// The first focus loads the whole list, then each query its own.
		expect(loadSuggestions.mock.calls.map((call) => call[0])).toEqual([
			"",
			"r",
			"re",
		]);
		answers[2]?.(["react", "redux"]);
		answers[1]?.(["rust"]);
		answers[0]?.(["ruby"]);
		await tick();
		key("ArrowDown");
		const options = [...document.querySelectorAll("[role=option]")].map((o) =>
			o.textContent?.trim(),
		);
		expect(options).toEqual(["react", "redux"]);
	});
});

describe("nebula > TagsInput > form", () => {
	it("posts each tag through a hidden input of its own", () => {
		setup({ name: "tags", defaultValue: ["a", "b"] });
		type("c");
		key("Enter");
		expect(posted()).toEqual(["a", "b", "c"]);
		expect(field().hasAttribute("name")).toBe(false);
	});
});

describe("nebula > TagsInput > before the script", () => {
	function page(props: TagsInputProps): () => TemplateResult {
		return () => html`<form>${TagsInput({ label: "Tags", ...props })}</form>`;
	}

	function ssrThenHydrate(
		build: () => TemplateResult,
		before: (host: HTMLElement) => void,
	): HTMLElement {
		const host = document.createElement("div");
		document.body.appendChild(host);
		resetIds();
		host.innerHTML = renderToString(build());
		before(host);
		hydrate(host, build);
		return host;
	}

	it("posts the field's own text and the tags before hydration", () => {
		resetIds();
		const host = document.createElement("div");
		document.body.appendChild(host);
		host.innerHTML = renderToString(
			page({ name: "tags", defaultValue: ["a"] })(),
		);
		const input = host.querySelector<HTMLInputElement>(
			"[data-slot=tags-input-field]",
		);
		if (input === null) throw new Error("no field");
		input.value = "b, c";
		expect(posted().sort()).toEqual(["a", "b, c"]);
	});

	for (const suggestions of [undefined, ["react"]]) {
		it(`turns text typed before the script into tags (${suggestions === undefined ? "plain" : "suggestions"})`, () => {
			const changes: (readonly string[])[] = [];
			ssrThenHydrate(
				page({
					name: "tags",
					suggestions,
					onValueChange: (next) => changes.push(next),
				}),
				(host) => {
					const input =
						host.querySelector<HTMLInputElement>("input[type=text]");
					if (input === null) throw new Error("no field");
					input.value = "x, y";
				},
			);
			expect(changes.at(-1)).toEqual(["x", "y"]);
			expect(posted()).toEqual(["x", "y"]);
			expect(field().value).toBe("");
		});
	}
});

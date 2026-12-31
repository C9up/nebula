/**
 * What a questionnaire holds as its answers: the props that let the app or the
 * markup give them, the path they are read along, and what the form posts.
 */

import { html, renderToString, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type Answers,
	type Question,
	Questionnaire,
	QuestionnaireActions,
	QuestionnaireChoice,
	QuestionnaireChoices,
	QuestionnaireError,
	QuestionnaireInput,
	QuestionnaireItem,
	QuestionnaireNext,
	QuestionnairePrevious,
	QuestionnaireProgress,
	type QuestionnaireProps,
	QuestionnaireSkip,
	QuestionnaireSubmit,
	QuestionnaireTitle,
} from "../../src/organisms/Questionnaire.js";
import { type Mounted, mount, press, tick } from "./helpers.js";

let view: Mounted | undefined;

afterEach(() => {
	view?.dispose();
	view = undefined;
});

function show(template: Parameters<typeof mount>[0]): HTMLElement {
	view = mount(template);
	return view.host;
}

const button = (host: HTMLElement, label: string): HTMLButtonElement => {
	const found = [...host.querySelectorAll("button")].find(
		(entry) => entry.textContent?.trim() === label,
	);
	if (found === undefined) throw new Error(`no button ${label}`);
	return found;
};

const active = (host: HTMLElement): HTMLElement => {
	const found = host.querySelector<HTMLElement>("fieldset[data-active]");
	if (found === null) throw new Error("no active item");
	return found;
};

const title = (host: HTMLElement): string =>
	active(host).querySelector("h2")?.textContent?.replace("*", "").trim() ?? "";

const counter = (host: HTMLElement): string =>
	host
		.querySelector("[data-slot='questionnaire-progress']")
		?.textContent?.trim() ?? "";

function choice(host: HTMLElement, value: string): HTMLInputElement {
	const found = active(host).querySelector<HTMLInputElement>(
		`input[value='${value}']`,
	);
	if (found === null) throw new Error(`no choice ${value}`);
	return found;
}

function field(host: HTMLElement): HTMLInputElement | HTMLTextAreaElement {
	const found = active(host).querySelector<
		HTMLInputElement | HTMLTextAreaElement
	>("[data-slot='questionnaire-input-wrapper'] > :first-child");
	if (found === null) throw new Error("no field");
	return found;
}

function type(host: HTMLElement, value: string): void {
	const input = field(host);
	input.value = value;
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

function posted(host: HTMLElement): [string, unknown][] {
	const form = host.querySelector("form");
	if (form === null) throw new Error("no form");
	return [...new FormData(form).entries()];
}

const item = (name: string, body: () => unknown, extra = {}) =>
	QuestionnaireItem({
		name,
		...extra,
		children: () => html`
			${QuestionnaireTitle({ children: name })}${body()}${QuestionnaireError({})}
		`,
	});

const choices = (...values: string[]) =>
	QuestionnaireChoices({
		children: () =>
			values.map((value) =>
				QuestionnaireChoice({ value, children: value.toUpperCase() }),
			),
	});

const actions = () =>
	QuestionnaireActions({
		children: html`${QuestionnairePrevious({})}${QuestionnaireSkip({})}${QuestionnaireNext({})}${QuestionnaireSubmit({})}`,
	});

const survey = (
	items: () => unknown,
	extra: Omit<QuestionnaireProps, "children"> = {},
) =>
	Questionnaire({
		...extra,
		children: () => html`${QuestionnaireProgress({})}${items()}${actions()}`,
	});

describe("nebula > Questionnaire items", () => {
	const items = [
		{ name: "b", choices: [{ value: "2" }, { value: "1" }] },
		{ name: "a" },
		{ name: "off", disabled: true },
	];
	const written = () => [
		item("a", () => QuestionnaireInput({})),
		item("b", () => choices("1", "2")),
		item("off", () => QuestionnaireInput({})),
		item("extra", () => QuestionnaireInput({})),
	];

	it("gives the order, the count and the shortcuts", () => {
		const host = show(survey(written, { items, shortcuts: "letters" }));
		expect(title(host)).toBe("b");
		expect(counter(host)).toBe("Question 1 of 2");
		expect(choice(host, "2").getAttribute("aria-keyshortcuts")).toBe("A");
		expect(choice(host, "1").getAttribute("aria-keyshortcuts")).toBe("B");
		button(host, "Next").click();
		expect(title(host)).toBe("a");
	});

	it("counts the listed items before they are written", () => {
		const more = signal(false);
		const host = show(
			survey(
				() =>
					html`${item("a", () => QuestionnaireInput({}))}${() =>
						more() ? item("later", () => QuestionnaireInput({})) : null}`,
				{ items: [{ name: "a" }, { name: "later" }] },
			),
		);
		expect(counter(host)).toBe("Question 1 of 2");
		more(true);
		button(host, "Next").click();
		expect(title(host)).toBe("later");
	});
});

describe("nebula > Questionnaire choice checked / defaultChecked", () => {
	it("starts with the default, posts it, and restores it on reset", async () => {
		const done = vi.fn();
		const host = show(
			survey(
				() =>
					item("plan", () =>
						QuestionnaireChoices({
							children: () => html`
								${QuestionnaireChoice({ value: "a", children: "A" })}
								${QuestionnaireChoice({ value: "b", defaultChecked: true, children: "B" })}
							`,
						}),
					),
				{ onComplete: done },
			),
		);
		expect(choice(host, "b").checked).toBe(true);
		expect(posted(host)).toEqual([["plan", "b"]]);
		choice(host, "a").click();
		expect(posted(host)).toEqual([["plan", "a"]]);
		host.querySelector("form")?.reset();
		await tick();
		expect(choice(host, "b").checked).toBe(true);
		expect(posted(host)).toEqual([["plan", "b"]]);
	});

	it("follows the app, even for an item not shown, and reverts a refusal", () => {
		const held = signal("a");
		const done = vi.fn();
		const host = show(
			survey(
				() => [
					item("plan", () =>
						QuestionnaireChoices({
							children: () =>
								["a", "b"].map((value) =>
									QuestionnaireChoice({
										value,
										checked: () => held() === value,
										children: value,
									}),
								),
						}),
					),
					item("why", () => QuestionnaireInput({})),
				],
				{ onComplete: done },
			),
		);
		expect(choice(host, "a").checked).toBe(true);
		choice(host, "b").click();
		expect(choice(host, "a").checked).toBe(true);
		expect(choice(host, "b").checked).toBe(false);
		button(host, "Next").click();
		held("b");
		expect(posted(host)).toEqual([["plan", "b"]]);
		button(host, "Submit").click();
		expect(done).toHaveBeenCalledWith({ plan: "b" });
	});

	it("is checked in the server HTML", async () => {
		const page = await renderToString(
			survey(() =>
				item("plan", () =>
					QuestionnaireChoices({
						children: () =>
							QuestionnaireChoice({
								value: "a",
								defaultChecked: true,
								children: "A",
							}),
					}),
				),
			),
		);
		expect(page).toMatch(/<input[^>]*value="a"[^>]*checked=""/);
	});
});

describe("nebula > Questionnaire input value / defaultValue / onChange", () => {
	it("starts from defaultValue, names itself and restores it on reset", async () => {
		const changes = vi.fn();
		const host = show(
			survey(() =>
				item("why", () =>
					QuestionnaireInput({
						defaultValue: "because",
						"aria-label": "Reason",
						onChange: changes,
					}),
				),
			),
		);
		expect(field(host).value).toBe("because");
		expect(field(host).getAttribute("aria-label")).toBe("Reason");
		expect(posted(host)).toEqual([["why", "because"]]);
		type(host, "other");
		expect(changes).toHaveBeenCalledTimes(1);
		host.querySelector("form")?.reset();
		await tick();
		expect(field(host).value).toBe("because");
		expect(posted(host)).toEqual([["why", "because"]]);
	});

	it("shows the app's value and reverts what the app refuses", () => {
		for (const multiline of [false, true]) {
			const held = signal("ab");
			const host = show(
				survey(() =>
					item("code", () =>
						QuestionnaireInput({
							multiline,
							value: held,
							onChange: (event) => {
								const target = event.target;
								if (
									!(target instanceof HTMLInputElement) &&
									!(target instanceof HTMLTextAreaElement)
								)
									return;
								if (target.value.length < 4) held(target.value);
							},
						}),
					),
				),
			);
			type(host, "abc");
			type(host, "abcd");
			expect(field(host).value).toBe("abc");
			expect(posted(host)).toEqual([["code", "abc"]]);
			held("z");
			expect(field(host).value).toBe("z");
			expect(posted(host)).toEqual([["code", "z"]]);
			view?.dispose();
			view = undefined;
		}
	});
});

describe("nebula > Questionnaire abandoned branches", () => {
	const yesNo = [
		{ value: "yes", label: "Yes" },
		{ value: "no", label: "No" },
	];
	const questions: Question[] = [
		{ id: "kids", type: "single", prompt: "Kids?", options: yesNo },
		{
			id: "car",
			type: "single",
			prompt: "Car?",
			options: yesNo,
			when: (given) => given.kids === "yes",
		},
		{
			id: "seat",
			type: "text",
			prompt: "Seat?",
			when: (given) => given.car === "yes",
		},
		{ id: "end", type: "text", prompt: "End?" },
	];

	it("drops them from the count, the answers and the form", () => {
		const done = vi.fn();
		const host = show(Questionnaire({ questions, onComplete: done }));
		choice(host, "yes").click();
		button(host, "Next").click();
		choice(host, "yes").click();
		button(host, "Next").click();
		type(host, "booster");
		button(host, "Back").click();
		button(host, "Back").click();
		choice(host, "no").click();
		expect(counter(host)).toBe("Question 1 of 2");
		button(host, "Next").click();
		expect(title(host)).toBe("End?");
		expect(posted(host)).toEqual([["kids", "no"]]);
		button(host, "Submit").click();
		expect(done).toHaveBeenCalledWith({ kids: "no" });
		// Coming back to the branch finds what was typed there.
		button(host, "Back").click();
		choice(host, "yes").click();
		expect(counter(host)).toBe("Question 1 of 4");
	});

	it("gives next only the answers of the path", () => {
		const seen: Answers[] = [];
		const host = show(
			Questionnaire({
				questions: [
					...questions.slice(0, 3),
					{
						id: "end",
						type: "text",
						prompt: "End?",
						next: (_answer, given) => {
							seen.push(given);
							return undefined;
						},
					},
				],
			}),
		);
		choice(host, "yes").click();
		button(host, "Next").click();
		choice(host, "yes").click();
		button(host, "Back").click();
		choice(host, "no").click();
		expect(seen.at(-1)).toEqual({ kids: "no" });
	});
});

describe("nebula > Questionnaire form data", () => {
	it("posts each answer once", () => {
		const host = show(
			survey(() => [
				item("pick", () => choices("a", "b")),
				item("why", () => QuestionnaireInput({ multiline: true })),
			]),
		);
		choice(host, "a").click();
		expect(posted(host)).toEqual([["pick", "a"]]);
		button(host, "Next").click();
		type(host, "because");
		expect(posted(host)).toEqual([
			["pick", "a"],
			["why", "because"],
		]);
	});

	it("posts the last used of a choice and a free field, both when multiple", () => {
		const done = vi.fn();
		const body = () => html`${choices("a", "b")}${QuestionnaireInput({})}`;
		const host = show(
			survey(
				() => [item("one", body), item("many", body, { multiple: true })],
				{ onComplete: done },
			),
		);
		choice(host, "a").click();
		type(host, "other");
		expect(choice(host, "a").checked).toBe(false);
		expect(posted(host)).toEqual([["one", "other"]]);
		choice(host, "b").click();
		expect(posted(host)).toEqual([["one", "b"]]);
		expect(field(host).value).toBe("other");
		type(host, "");
		expect(posted(host)).toEqual([]);
		type(host, "mine");
		button(host, "Next").click();
		choice(host, "a").click();
		type(host, "more");
		button(host, "Submit").click();
		expect(done).toHaveBeenCalledWith({ one: "mine", many: ["a", "more"] });
		expect(posted(host)).toEqual([
			["one", "mine"],
			["many", "a"],
			["many", "more"],
		]);
	});

	it("posts the free field beside choices before script too", async () => {
		for (const multiline of [false, true]) {
			const page = await renderToString(
				survey(() =>
					item(
						"one",
						() => html`${choices("a")}${QuestionnaireInput({ multiline })}`,
					),
				),
			);
			const host = document.createElement("div");
			host.innerHTML = page;
			const field = host.querySelector<HTMLInputElement>(
				multiline ? "textarea" : "input[type=text]",
			);
			if (field === null) throw new Error("no field");
			field.value = "mine";
			const form = host.querySelector("form") ?? undefined;
			expect([...new FormData(form)]).toEqual([["one", "mine"]]);
		}
	});

	it("requires natively only what every path asks", async () => {
		const page = await renderToString(
			Questionnaire({
				questions: [
					{
						id: "job",
						type: "single",
						required: true,
						prompt: "Job?",
						options: [{ value: "no", label: "No" }],
						next: { no: "mood" },
					},
					{ id: "employer", type: "text", required: true, prompt: "Where?" },
					{ id: "mood", type: "text", required: true, prompt: "Mood?" },
					{
						id: "kid",
						type: "text",
						required: true,
						prompt: "Kid?",
						when: () => false,
					},
				],
			}),
		);
		const required = (name: string): boolean =>
			new RegExp(`<input[^>]*name="${name}"[^>]*required=""`).test(page);
		expect(required("job")).toBe(true);
		expect(required("employer")).toBe(false);
		expect(required("mood")).toBe(true);
		expect(required("kid")).toBe(false);
	});
});

describe("nebula > Questionnaire keyboard, skip, format and reset", () => {
	const questions: Question[] = [
		{ id: "name", type: "text", prompt: "Name?" },
		{ id: "mail", type: "email", prompt: "Mail?" },
		{ id: "end", type: "text", prompt: "End?" },
	];

	it("moves the focus to the item Enter leads to", async () => {
		const host = show(Questionnaire({ questions }));
		field(host).focus();
		type(host, "Ann");
		field(host).dispatchEvent(press("Enter"));
		await tick();
		expect(document.activeElement).toBe(active(host));
		expect(title(host)).toBe("Mail?");
		button(host, "Back").click();
		await tick();
		expect(document.activeElement).toBe(active(host));
	});

	it("drops the answer of a skipped item", () => {
		const done = vi.fn();
		const host = show(Questionnaire({ questions, onComplete: done }));
		type(host, "Ann");
		button(host, "Skip").click();
		expect(posted(host)).toEqual([]);
		button(host, "Back").click();
		expect(field(host).value).toBe("");
		expect(active(host).dataset.status).toBe("skipped");
		type(host, "Bo");
		expect(active(host).dataset.status).toBe("answered");
	});

	it("stays on an e-mail the browser refuses, and can skip it", async () => {
		const done = vi.fn();
		const host = show(Questionnaire({ questions, onComplete: done }));
		button(host, "Next").click();
		type(host, "not-a-mail");
		button(host, "Next").click();
		button(host, "Next").click();
		await tick();
		expect(title(host)).toBe("Mail?");
		expect(field(host).getAttribute("aria-invalid")).toBe("true");
		expect(document.activeElement).toBe(field(host));
		expect(active(host).querySelector("[role='alert']")?.textContent).not.toBe(
			"",
		);
		type(host, "a@b.ch");
		button(host, "Next").click();
		expect(title(host)).toBe("End?");
		button(host, "Back").click();
		type(host, "bad");
		button(host, "Skip").click();
		expect(title(host)).toBe("End?");
		button(host, "Submit").click();
		expect(done).toHaveBeenCalledWith({});
	});

	it("goes back to the start on form.reset(), for a section too", async () => {
		for (const form of [true, false]) {
			const inner = Questionnaire({ questions, form });
			const host = show(form ? inner : html`<form>${inner}</form>`);
			type(host, "Ann");
			button(host, "Next").click();
			type(host, "a@b.ch");
			host.querySelector("form")?.reset();
			await tick();
			expect(title(host)).toBe("Name?");
			expect(field(host).value).toBe("");
			expect(posted(host)).toEqual([]);
			button(host, "Next").click();
			expect(field(host).value).toBe("");
			view?.dispose();
			view = undefined;
		}
	});

	it("keeps its answers when the reset is cancelled", async () => {
		const host = show(Questionnaire({ questions }));
		host
			.querySelector("form")
			?.addEventListener("reset", (event) => event.preventDefault());
		type(host, "Ann");
		host.querySelector("form")?.reset();
		await tick();
		expect(posted(host)).toEqual([["name", "Ann"]]);
	});
});

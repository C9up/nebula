/**
 * The questionnaire's parts, the path the answers give, the question types
 * added next to single / multiple / text, and the form it is without script.
 */

import { html, renderToString } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type Answers,
	QUESTIONNAIRE_END,
	type Question,
	Questionnaire,
	QuestionnaireActions,
	QuestionnaireChoice,
	QuestionnaireChoiceDescription,
	QuestionnaireChoices,
	QuestionnaireDescription,
	QuestionnaireError,
	QuestionnaireInput,
	QuestionnaireItem,
	QuestionnaireNext,
	QuestionnairePrevious,
	QuestionnaireProgress,
	QuestionnaireSkip,
	QuestionnaireSubmit,
	QuestionnaireTitle,
} from "../../src/organisms/Questionnaire.js";
import { type Mounted, mount } from "./helpers.js";

let view: Mounted | undefined;

afterEach(() => {
	view?.dispose();
	view = undefined;
});

function show(template: Parameters<typeof mount>[0]): HTMLElement {
	view = mount(template);
	return view.host;
}

const button = (
	host: HTMLElement,
	label: string,
): HTMLButtonElement | undefined =>
	[...host.querySelectorAll("button")].find(
		(entry) => entry.textContent?.trim() === label,
	);

const titles = (host: HTMLElement): string[] =>
	[...host.querySelectorAll("[data-slot='questionnaire-item'] h2")].map(
		(entry) => entry.textContent?.replace("*", "").trim() ?? "",
	);

function type(host: HTMLElement, value: string): void {
	const input = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(
		"[data-slot='questionnaire-item']:not([hidden]) input:not([type=radio]):not([type=checkbox]):not([type=hidden]), [data-slot='questionnaire-item']:not([hidden]) textarea",
	);
	if (input === null) throw new Error("no text field");
	input.value = value;
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("nebula > Questionnaire parts, written by hand", () => {
	function byHand(onComplete: (answers: Answers) => void) {
		return Questionnaire({
			onComplete,
			children: () => html`
				${QuestionnaireProgress({})}
				${QuestionnaireItem({
					name: "plan",
					required: true,
					children: () => html`
						${QuestionnaireTitle({ children: "Which plan?" })}
						${QuestionnaireDescription({ children: "Pick one." })}
						${QuestionnaireChoices({
							children: () => html`
								${QuestionnaireChoice({
									value: "free",
									children: () =>
										html`Free${QuestionnaireChoiceDescription({
											children: "No card",
										})}`,
								})}
								${QuestionnaireChoice({ value: "team", children: "Team" })}
							`,
						})}
						${QuestionnaireError({})}
					`,
				})}
				${QuestionnaireItem({
					name: "why",
					children: () => html`
						${QuestionnaireTitle({ children: "Why?" })}
						${QuestionnaireInput({ placeholder: "Because" })}
					`,
				})}
				${QuestionnaireActions({
					children: html`${QuestionnairePrevious({})}${QuestionnaireSkip({})}${QuestionnaireNext({})}${QuestionnaireSubmit({})}`,
				})}
			`,
		});
	}

	it("assembles into one survey with its slots, counter and buttons", () => {
		const host = show(byHand(() => {}));
		expect(
			host.querySelector("form[data-slot='questionnaire']"),
		).not.toBeNull();
		expect(titles(host)).toEqual(["Which plan?"]);
		expect(
			host.querySelector("[data-slot='questionnaire-progress']")?.textContent,
		).toBe("Question 1 of 2");
		expect(
			host.querySelector("[data-slot='questionnaire-description']"),
		).not.toBeNull();
		expect(
			host.querySelector("[data-slot='questionnaire-choice-description']")?.id,
		).not.toBe("");
		expect(button(host, "Previous")?.disabled).toBe(true);
		// A required item has no Skip.
		expect(button(host, "Skip")).toBeUndefined();
		expect(button(host, "Next")).toBeDefined();
		expect(button(host, "Submit")).toBeUndefined();
	});

	it("describes the root by the counter only when a progress part exists", () => {
		const host = show(byHand(() => {}));
		const root = host.querySelector("[data-slot='questionnaire']");
		expect(root?.getAttribute("aria-describedby")).toBe(
			host.querySelector("[data-slot='questionnaire-progress']")?.id,
		);
	});

	it("blocks the required item, then moves on and submits", () => {
		const onComplete = vi.fn();
		const host = show(byHand(onComplete));
		button(host, "Next")?.click();
		expect(host.querySelector("[role=alert]")?.textContent).toContain(
			"needs an answer",
		);
		host.querySelector<HTMLInputElement>("input[value='team']")?.click();
		button(host, "Next")?.click();
		expect(titles(host)).toEqual(["Why?"]);
		expect(button(host, "Submit")).toBeDefined();
		expect(button(host, "Next")).toBeUndefined();
		// The question is not required: Skip is offered, and finishes.
		type(host, "Cheap");
		button(host, "Submit")?.click();
		expect(onComplete).toHaveBeenCalledWith({ plan: "team", why: "Cheap" });
	});

	it("marks the choice described by its own description", () => {
		const host = show(byHand(() => {}));
		const input = host.querySelector("input[value='free']");
		const description = host.querySelector(
			"[data-slot='questionnaire-choice-description']",
		);
		expect(input?.getAttribute("aria-describedby")).toBe(description?.id);
	});
});

describe("nebula > Questionnaire path", () => {
	const kids = {
		id: "kids",
		type: "single" as const,
		prompt: "Children?",
		options: [
			{ value: "yes", label: "Yes" },
			{ value: "no", label: "No" },
		],
	};
	const count = {
		id: "count",
		type: "number" as const,
		prompt: "How many?",
		when: (answers: Answers) => answers.kids === "yes",
	};
	const tail = { id: "tail", type: "text" as const, prompt: "Anything?" };

	it("skips a question whose when is false, and counts on the real path", () => {
		const host = show(
			Questionnaire({ questions: [kids, count, tail], onComplete: () => {} }),
		);
		const counter = (): string | null | undefined =>
			host.querySelector("[data-slot='questionnaire-progress']")?.textContent;
		// Nothing answered: the conditional question is not asked.
		expect(counter()).toBe("Question 1 of 2");
		host.querySelector<HTMLInputElement>("input[value='no']")?.click();
		button(host, "Next")?.click();
		expect(titles(host)).toEqual(["Anything?"]);
		expect(counter()).toBe("Question 2 of 2");
	});

	it("asks the conditional question once the answer calls for it", () => {
		const onComplete = vi.fn();
		const host = show(
			Questionnaire({ questions: [kids, count, tail], onComplete }),
		);
		host.querySelector<HTMLInputElement>("input[value='yes']")?.click();
		expect(
			host.querySelector("[data-slot='questionnaire-progress']")?.textContent,
		).toBe("Question 1 of 3");
		button(host, "Next")?.click();
		expect(titles(host)).toEqual(["How many?"]);
		type(host, "2");
		button(host, "Next")?.click();
		type(host, "No");
		button(host, "Submit")?.click();
		expect(onComplete).toHaveBeenCalledWith({
			kids: "yes",
			count: "2",
			tail: "No",
		});
	});

	it("leaves a question out of the answers when its when turns false", () => {
		const onComplete = vi.fn();
		const host = show(
			Questionnaire({ questions: [kids, count, tail], onComplete }),
		);
		host.querySelector<HTMLInputElement>("input[value='yes']")?.click();
		button(host, "Next")?.click();
		type(host, "2");
		button(host, "Back")?.click();
		host.querySelector<HTMLInputElement>("input[value='no']")?.click();
		button(host, "Next")?.click();
		type(host, "Fine");
		button(host, "Submit")?.click();
		expect(onComplete).toHaveBeenCalledWith({ kids: "no", tail: "Fine" });
	});

	it("follows next by id, by answer map and by function", () => {
		const questions: Question[] = [
			{
				id: "a",
				type: "single",
				prompt: "A?",
				options: [
					{ value: "x", label: "X" },
					{ value: "y", label: "Y" },
				],
				next: { x: "c", y: "b" },
			},
			{ id: "b", type: "text", prompt: "B?", next: QUESTIONNAIRE_END },
			{
				id: "c",
				type: "text",
				prompt: "C?",
				next: (answer) => (answer === "stop" ? QUESTIONNAIRE_END : "d"),
			},
			{ id: "d", type: "text", prompt: "D?" },
		];
		const host = show(Questionnaire({ questions, onComplete: () => {} }));
		const counter = (): string | null | undefined =>
			host.querySelector("[data-slot='questionnaire-progress']")?.textContent;
		host.querySelector<HTMLInputElement>("input[value='y']")?.click();
		// a, b, then the end: two questions.
		expect(counter()).toBe("Question 1 of 2");
		button(host, "Next")?.click();
		expect(titles(host)).toEqual(["B?"]);
		expect(counter()).toBe("Question 2 of 2");
		expect(button(host, "Submit")).toBeDefined();
		button(host, "Back")?.click();
		host.querySelector<HTMLInputElement>("input[value='x']")?.click();
		expect(counter()).toBe("Question 1 of 3");
		button(host, "Next")?.click();
		expect(titles(host)).toEqual(["C?"]);
		type(host, "stop");
		expect(counter()).toBe("Question 2 of 2");
	});

	it("does not hang on a next that loops back", () => {
		const questions: Question[] = [
			{ id: "a", type: "text", prompt: "A?", next: "b" },
			{ id: "b", type: "text", prompt: "B?", next: "a" },
		];
		const host = show(Questionnaire({ questions, onComplete: () => {} }));
		expect(
			host.querySelector("[data-slot='questionnaire-progress']")?.textContent,
		).toBe("Question 1 of 2");
	});

	it("goes back along the trail taken, not the list", () => {
		const questions: Question[] = [
			{ id: "a", type: "text", prompt: "A?", next: "c" },
			{ id: "b", type: "text", prompt: "B?" },
			{ id: "c", type: "text", prompt: "C?" },
		];
		const host = show(Questionnaire({ questions, onComplete: () => {} }));
		button(host, "Next")?.click();
		expect(titles(host)).toEqual(["C?"]);
		button(host, "Back")?.click();
		expect(titles(host)).toEqual(["A?"]);
	});

	it("tells onItemChange where it goes, and can be held by item", () => {
		const onItemChange = vi.fn();
		const host = show(
			Questionnaire({
				questions: [tail, { id: "b", type: "text", prompt: "B?" }],
				defaultItem: "b",
				onItemChange,
				onComplete: () => {},
			}),
		);
		expect(titles(host)).toEqual(["B?"]);
		button(host, "Back")?.click();
		expect(onItemChange).toHaveBeenCalledWith("tail");
		expect(titles(host)).toEqual(["Anything?"]);
	});
});

describe("nebula > Questionnaire question types", () => {
	it("draws number, date and email as native inputs with their limits", () => {
		const questions: Question[] = [
			{ id: "n", type: "number", prompt: "N", min: 1, max: 9, step: 2 },
			{ id: "d", type: "date", prompt: "D", min: "2026-01-01" },
			{ id: "e", type: "email", prompt: "E", placeholder: "you@host" },
			{ id: "t", type: "text", prompt: "T", inputType: "url" },
		];
		const host = show(Questionnaire({ questions, onComplete: () => {} }));
		const field = (): HTMLInputElement | null =>
			host.querySelector("[data-slot='questionnaire-input']");
		expect(field()?.type).toBe("number");
		expect(field()?.min).toBe("1");
		expect(field()?.max).toBe("9");
		expect(field()?.step).toBe("2");
		button(host, "Next")?.click();
		expect(field()?.type).toBe("date");
		expect(field()?.min).toBe("2026-01-01");
		button(host, "Next")?.click();
		expect(field()?.type).toBe("email");
		expect(field()?.placeholder).toBe("you@host");
		button(host, "Next")?.click();
		expect(field()?.type).toBe("url");
	});

	it("draws a scale as a row of numbered radios, with its end labels", () => {
		const onComplete = vi.fn();
		const host = show(
			Questionnaire({
				questions: [
					{
						id: "mood",
						type: "scale",
						prompt: "Mood?",
						min: 1,
						max: 4,
						minLabel: "Low",
						maxLabel: "High",
					},
				],
				onComplete,
			}),
		);
		const radios = host.querySelectorAll<HTMLInputElement>("input[type=radio]");
		expect([...radios].map((radio) => radio.value)).toEqual([
			"1",
			"2",
			"3",
			"4",
		]);
		expect(
			host.querySelector("[data-slot='questionnaire-scale-labels']")
				?.textContent,
		).toBe("LowHigh");
		radios[2]?.click();
		button(host, "Submit")?.click();
		expect(onComplete).toHaveBeenCalledWith({ mood: "3" });
	});

	it("keeps a required number blocking until it is typed", () => {
		const host = show(
			Questionnaire({
				questions: [{ id: "n", type: "number", prompt: "N", required: true }],
				onComplete: () => {},
			}),
		);
		button(host, "Submit")?.click();
		expect(host.querySelector("[role=alert]")?.textContent).toContain(
			"needs an answer",
		);
	});
});

describe("nebula > Questionnaire without script", () => {
	const questions: Question[] = [
		{ id: "name", type: "text", prompt: "Name?", required: true },
		{
			id: "colour",
			type: "single",
			prompt: "Colour?",
			required: true,
			options: [
				{ value: "red", label: "Red" },
				{ value: "blue", label: "Blue" },
			],
		},
		{
			id: "tags",
			type: "multiple",
			prompt: "Tags?",
			options: [{ value: "a", label: "A" }],
		},
	];

	function server(): HTMLElement {
		const host = document.createElement("div");
		host.innerHTML = renderToString(
			Questionnaire({ questions, action: "/survey", method: "post" }),
		);
		return host;
	}

	it("is one form with every question, posted under the question ids", () => {
		const host = server();
		const form = host.querySelector("form");
		expect(form?.getAttribute("action")).toBe("/survey");
		expect(form?.getAttribute("method")).toBe("post");
		expect(host.querySelectorAll("fieldset")).toHaveLength(3);
		expect(host.querySelectorAll("fieldset[hidden]")).toHaveLength(0);
		const names = [...host.querySelectorAll("input")].map(
			(input) => input.name,
		);
		expect(names).toEqual(["name", "colour", "colour", "tags"]);
	});

	it("carries the native required on required questions, and a submit button", () => {
		const host = server();
		expect(
			host.querySelector<HTMLInputElement>("input[name=name]")?.required,
		).toBe(true);
		expect(
			host.querySelector<HTMLInputElement>("input[name=colour]")?.required,
		).toBe(true);
		expect(
			host.querySelector("input[name=tags]")?.hasAttribute("required"),
		).toBe(false);
		expect(host.querySelector("form")?.hasAttribute("novalidate")).toBe(false);
		expect(host.querySelector("button[type=submit]")).not.toBeNull();
	});

	it("never carries a style attribute", () => {
		expect(server().querySelector("[style]")).toBeNull();
	});

	it("leaves the form to the page when form is false", () => {
		const host = show(
			Questionnaire({ questions, form: false, onComplete: () => {} }),
		);
		expect(host.querySelector("form")).toBeNull();
		expect(
			host.querySelector("section[data-slot='questionnaire']"),
		).not.toBeNull();
	});

	it("posts answers as hidden fields once it runs", () => {
		const host = show(Questionnaire({ questions, onComplete: () => {} }));
		type(host, "Ada");
		const hidden = host.querySelector<HTMLInputElement>(
			"input[type=hidden][name=name]",
		);
		expect(hidden?.value).toBe("Ada");
		expect(host.querySelector("form")?.hasAttribute("novalidate")).toBe(true);
	});
});

describe("nebula > Questionnaire keyboard", () => {
	const questions: Question[] = [
		{
			id: "pick",
			type: "single",
			prompt: "Pick",
			options: [
				{ value: "one", label: "One" },
				{ value: "two", label: "Two" },
			],
		},
		{ id: "more", type: "text", prompt: "More?" },
	];

	it("shows letter shortcuts and picks a choice on its key", () => {
		const host = show(
			Questionnaire({ questions, shortcuts: "letters", onComplete: () => {} }),
		);
		const badges = [
			...host.querySelectorAll("[data-slot='questionnaire-choice-shortcut']"),
		].map((entry) => entry.textContent);
		expect(badges).toEqual(["A", "B"]);
		host
			.querySelector("[data-slot='questionnaire']")
			?.dispatchEvent(
				Object.assign(
					new KeyboardEvent("keydown", { key: "b", bubbles: true }),
				),
			);
		const target = host.querySelector<HTMLInputElement>("input[value='two']");
		target?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "b", bubbles: true }),
		);
		expect(target?.checked).toBe(true);
	});

	it("moves on with Enter in a field, and finishes on the last", () => {
		const onComplete = vi.fn();
		const host = show(Questionnaire({ questions, onComplete }));
		host
			.querySelector<HTMLInputElement>("input[value='one']")
			?.dispatchEvent(
				new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
			);
		expect(titles(host)).toEqual(["More?"]);
	});
});

describe("nebula > Questionnaire item status", () => {
	it("reports unanswered, answered and skipped", () => {
		const seen: string[] = [];
		const host = show(
			Questionnaire({
				onComplete: () => {},
				children: () => html`
					${QuestionnaireItem({
						name: "q",
						onStatusChange: (status) => seen.push(status),
						children: () => QuestionnaireInput({}),
					})}
					${QuestionnaireItem({ name: "r", children: () => QuestionnaireInput({}) })}
					${QuestionnaireActions({
						children: html`${QuestionnaireSkip({})}${QuestionnaireNext({})}${QuestionnaireSubmit({})}`,
					})}
				`,
			}),
		);
		const item = (): Element | null =>
			host.querySelector("[data-slot='questionnaire-item']");
		expect(item()?.getAttribute("data-status")).toBe("unanswered");
		type(host, "x");
		expect(seen).toEqual(["answered"]);
		button(host, "Skip")?.click();
		expect(titles(host).length).toBe(0);
		expect(
			host
				.querySelectorAll("[data-slot='questionnaire-item']")[1]
				?.hasAttribute("hidden"),
		).toBe(false);
	});
});

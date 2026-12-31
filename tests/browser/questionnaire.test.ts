/**
 * Questionnaire on a page the server rendered, in Chromium: what was checked or
 * typed before the script ran, the keyboard from step to step, and radios the
 * form does not own.
 */

import "../../nebula.css";
import { component, html, hydrate, renderToString, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import {
	Questionnaire,
	QuestionnaireChoice,
	QuestionnaireChoices,
	QuestionnaireItem,
	QuestionnaireTitle,
} from "../../src/organisms/Questionnaire.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
	host = document.createElement("div");
	document.body.appendChild(host);
});

afterEach(() => {
	dispose?.();
	dispose = undefined;
	host.remove();
});

function find<T extends HTMLElement = HTMLInputElement>(selector: string): T {
	const found = host.querySelector<T>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

function serve(page: () => unknown, before: () => void = () => {}): void {
	const Page = component(() => html`<div>${page()}</div>`);
	host.innerHTML = renderToString(Page());
	before();
	dispose = hydrate(host, Page);
}

const posted = (): [string, unknown][] => [
	...new FormData(find<HTMLFormElement>("form")).entries(),
];

const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

const survey = () =>
	Questionnaire({
		questions: [
			{
				id: "plan",
				type: "single",
				prompt: "Plan?",
				options: [
					{ value: "free", label: "Free" },
					{ value: "team", label: "Team" },
				],
			},
			{
				id: "tools",
				type: "multiple",
				prompt: "Tools?",
				options: [
					{ value: "a", label: "A" },
					{ value: "b", label: "B" },
				],
			},
			{ id: "why", type: "text", prompt: "Why?" },
			{ id: "more", type: "text", multiline: true, prompt: "More?" },
		],
	});

describe("nebula > Questionnaire hydrated", () => {
	it("keeps what was checked and typed before the script ran", () => {
		serve(survey, () => {
			find("input[value='team']").click();
			find("input[value='b']").click();
			find("input[data-slot='questionnaire-input']").value = "speed";
			find<HTMLTextAreaElement>("textarea").value = "all of it";
		});
		expect(posted()).toEqual([
			["plan", "team"],
			["tools", "b"],
			["why", "speed"],
			["more", "all of it"],
		]);
		expect(find("input[value='team']").checked).toBe(true);
	});

	it("shows the defaults and the app's choices before and after", () => {
		const held = signal("b");
		const page = () =>
			Questionnaire({
				children: () =>
					html`${QuestionnaireItem({
						name: "one",
						children: () =>
							html`${QuestionnaireTitle({ children: "One?" })}${QuestionnaireChoices(
								{
									children: () =>
										["a", "b"].map((value) =>
											QuestionnaireChoice({
												value,
												checked: () => held() === value,
												children: value,
											}),
										),
								},
							)}`,
					})}`,
			});
		serve(page, () => {
			expect(find("input[value='b']").checked).toBe(true);
		});
		expect(find("input[value='b']").checked).toBe(true);
		find("input[value='a']").click();
		expect(find("input[value='b']").checked).toBe(true);
		expect(find("input[value='a']").checked).toBe(false);
		held("a");
		expect(find("input[value='a']").checked).toBe(true);
	});

	it("walks by the keyboard, the focus following each step", async () => {
		serve(survey);
		find("input[value='free']").focus();
		await userEvent.keyboard("{ArrowDown}");
		expect(posted()).toEqual([["plan", "team"]]);
		await userEvent.keyboard("{Enter}");
		await tick();
		const active = () => find<HTMLElement>("fieldset[data-active]");
		expect(document.activeElement).toBe(active());
		await userEvent.tab();
		expect(document.activeElement).toBe(find("input[value='a']"));
		await userEvent.keyboard(" ");
		await userEvent.keyboard("{Enter}");
		await tick();
		expect(document.activeElement).toBe(active());
		expect(posted()).toEqual([
			["plan", "team"],
			["tools", "a"],
		]);
	});

	it("resets from a real reset button", async () => {
		serve(() => html`${survey()}`);
		find("input[value='team']").click();
		find<HTMLFormElement>("form").reset();
		await tick();
		expect(find("input[value='team']").checked).toBe(false);
		expect(posted()).toEqual([]);
	});
});

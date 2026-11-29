/**
 * Questionnaire — a survey, one question per step.
 *
 * Composed rather than reimplemented: `Input`, `Textarea` and `Progress`
 * already exist, so this file is mostly the state machine over them — which
 * question is showing, what has been answered, and whether the reader may move
 * on. Choices are cards over native radios and checkboxes, as nova draws them.
 *
 * Three decisions worth stating, because each has an obvious wrong answer:
 *
 * **The step counter is announced.** A visual progress bar tells a sighted
 * reader they are on question 3 of 8. `aria-live="polite"` on the counter is
 * what tells everyone else, and without it the survey is a series of
 * unexplained page changes.
 *
 * **Answers survive going back.** Moving to the previous question and forward
 * again keeps what was typed. The alternative — clearing on navigation —
 * punishes the reader for checking what they said a moment ago.
 *
 * **A required question blocks Next, and says why.** Disabling the button
 * silently is the common version, and it leaves the reader clicking a dead
 * control with no explanation. The message appears only after an attempt, so
 * the survey does not open by telling you that you have done nothing wrong yet.
 */

import { component, html, signal } from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import { Input } from "../atoms/Input.js";
import { Progress } from "../atoms/Progress.js";
import { Textarea } from "../atoms/Textarea.js";
import type { Child } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { CheckIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";

export interface QuestionOption {
	value: string;
	label: Child;
	description?: Child;
}

interface BaseQuestion {
	/** Stable key. The answer is filed under it. */
	id: string;
	prompt: Child;
	description?: Child;
	/** Blocks Next until answered. */
	required?: boolean;
}

export interface SingleChoiceQuestion extends BaseQuestion {
	type: "single";
	options: readonly QuestionOption[];
}

export interface MultipleChoiceQuestion extends BaseQuestion {
	type: "multiple";
	options: readonly QuestionOption[];
}

export interface FreeformQuestion extends BaseQuestion {
	type: "text";
	placeholder?: string;
	/** Renders a textarea instead of a single-line input. */
	multiline?: boolean;
}

export type Question =
	| SingleChoiceQuestion
	| MultipleChoiceQuestion
	| FreeformQuestion;

/** One answer: a value for single/text, a set for multiple. */
export type Answer = string | readonly string[];
export type Answers = Readonly<Record<string, Answer>>;

export interface QuestionnaireProps {
	questions: readonly Question[];
	onComplete: (answers: Answers) => void;
	onAnswerChange?: (id: string, answer: Answer) => void;
	/** Allow skipping questions that are not required. Default `true`. */
	skippable?: boolean;
	showProgress?: boolean;
	backLabel?: string;
	nextLabel?: string;
	skipLabel?: string;
	submitLabel?: string;
	/** The progress bar's accessible name. Default `"Questionnaire progress"`. */
	progressLabel?: string;
	/** The counter under the bar. Default `"Question 2 of 5"`. */
	counterLabel?: (position: number, total: number) => string;
	/**
	 * The message after Next on an unanswered required question. Default
	 * `"This question needs an answer before you can continue."`.
	 */
	requiredLabel?: string;
	class?: Reactive<string>;
}

function isSingle(question: Question): question is SingleChoiceQuestion {
	return question.type === "single";
}

function isMultiple(question: Question): question is MultipleChoiceQuestion {
	return question.type === "multiple";
}

/** Narrow an answer to the set form, for a multiple-choice question. */
function asSet(answer: Answer | undefined): readonly string[] {
	if (answer === undefined) return [];
	return typeof answer === "string" ? [answer] : answer;
}

/** Narrow an answer to the single form. */
function asValue(answer: Answer | undefined): string {
	if (answer === undefined) return "";
	return typeof answer === "string" ? answer : (answer[0] ?? "");
}

/** Has this question been answered at all? */
export function isAnswered(
	question: Question,
	answer: Answer | undefined,
): boolean {
	if (answer === undefined) return false;
	if (isMultiple(question)) return asSet(answer).length > 0;
	return asValue(answer).trim() !== "";
}

const REQUIRED_MESSAGE =
	"This question needs an answer before you can continue.";

function questionOf(position: number, total: number): string {
	return `Question ${position} of ${total}`;
}

export const Questionnaire = component<QuestionnaireProps>((props) => {
	const total = props.questions.length;
	const step = signal(0);
	const answers = signal<Answers>({});
	/** Set only after a blocked Next, so the survey does not open scolding. */
	const attempted = signal(false);
	const counterId = uid("questionnaire-counter");
	/**
	 * One minted error id per question. A question's own `id` is the caller's
	 * key: it can repeat across two questionnaires or hold spaces, and neither
	 * is a valid, unique element id.
	 */
	const errorIds = props.questions.map(() => uid("questionnaire-error"));
	/**
	 * The visible controls' names, minted too. Radios that share a name and no
	 * form are one group across the whole document: two questionnaires outside
	 * a form, or a page that reuses a question id, would uncheck each other.
	 * The answers are posted under the question ids by `answerFields`.
	 */
	const controlNames = props.questions.map(() => uid("questionnaire-control"));

	const current = (): Question | undefined => props.questions[step()];

	function answerOf(question: Question): Answer | undefined {
		return answers()[question.id];
	}

	function record(question: Question, answer: Answer): void {
		answers({ ...answers(), [question.id]: answer });
		attempted(false);
		props.onAnswerChange?.(question.id, answer);
	}

	function toggleChoice(question: Question, value: string): void {
		const chosen = asSet(answerOf(question));
		record(
			question,
			chosen.includes(value)
				? chosen.filter((entry) => entry !== value)
				: [...chosen, value],
		);
	}

	function canAdvance(): boolean {
		const question = current();
		if (question === undefined) return false;
		if (question.required !== true) return true;
		return isAnswered(question, answerOf(question));
	}

	function advance(): void {
		if (!canAdvance()) {
			attempted(true);
			return;
		}
		attempted(false);
		if (step() < total - 1) step(step() + 1);
		else props.onComplete(answers());
	}

	function goBack(): void {
		attempted(false);
		if (step() > 0) step(step() - 1);
	}

	function skip(): void {
		attempted(false);
		if (step() < total - 1) step(step() + 1);
		else props.onComplete(answers());
	}

	const isLast = (): boolean => step() === total - 1;

	/**
	 * Every answer as a hidden field named by its question id, so a form
	 * around the questionnaire posts all of them, not only the step shown.
	 */
	function answerFields(): Child {
		return props.questions.flatMap((question) => {
			const answer = answerOf(question);
			if (answer === undefined) return [];
			const values = typeof answer === "string" ? [answer] : [...answer];
			return values.map(
				(value) =>
					html`<input type="hidden" name="${question.id}" value="${value}" />`,
			);
		});
	}

	return html`<section
		data-slot="questionnaire"
		aria-describedby="${props.showProgress === false ? undefined : counterId}"
		class="${() => cn("flex w-full min-w-0 flex-col gap-4", read(props.class))}"
	>
		${
			props.showProgress === false
				? null
				: html`<div class="flex flex-col gap-2">
					${Progress({
						value: () => step() + 1,
						max: total,
						label: props.progressLabel ?? "Questionnaire progress",
					})}
					<p
						id="${counterId}"
						data-slot="questionnaire-progress"
						aria-live="polite"
						class="min-h-[1lh] w-fit min-w-[14ch] text-xs font-medium text-muted-foreground tabular-nums"
					>${() => (props.counterLabel ?? questionOf)(step() + 1, total)}</p>
				</div>`
		}

		${() => renderQuestion()}
		${answerFields}

		<div
			data-slot="questionnaire-actions"
			class="grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 sm:min-h-8"
		>
			<button
				type="button"
				data-slot="questionnaire-previous"
				data-size="default"
				data-variant="outline"
				?disabled="${() => step() === 0}"
				class="${cn(
					buttonVariants({ size: "default", variant: "outline" }),
					"col-start-1 row-start-1 min-h-11 justify-self-start sm:min-h-0",
				)}"
				@click="${goBack}"
			>${props.backLabel ?? "Back"}</button>
			${() =>
				props.skippable === false || current()?.required === true
					? null
					: html`<button
							type="button"
							data-slot="questionnaire-skip"
							data-size="default"
							data-variant="outline"
							class="${cn(
								buttonVariants({ size: "default", variant: "outline" }),
								"col-start-2 row-start-1 min-h-11 justify-self-end sm:min-h-0",
							)}"
							@click="${skip}"
						>${props.skipLabel ?? "Skip"}</button>`}
			<button
				type="button"
				data-slot="${() => (isLast() ? "questionnaire-submit" : "questionnaire-next")}"
				data-size="default"
				data-variant="default"
				class="${cn(
					buttonVariants({ size: "default", variant: "default" }),
					"col-start-3 row-start-1 min-h-11 justify-self-end sm:min-h-0",
				)}"
				@click="${advance}"
			>${() =>
				isLast()
					? (props.submitLabel ?? "Submit")
					: (props.nextLabel ?? "Next")}</button>
		</div>
	</section>`;

	/**
	 * One question as a `fieldset`: its `legend` names the choices as a group
	 * for assistive technology. The prompt stays an `h2` inside the legend, so
	 * heading navigation still lands on it.
	 */
	function renderQuestion(): Child {
		const question = current();
		if (question === undefined) return null;

		const blocked = attempted() && !canAdvance();
		const errorId = errorIds[step()] ?? uid("questionnaire-error");
		const controlName = controlNames[step()] ?? uid("questionnaire-control");

		return html`<fieldset
			data-slot="questionnaire-item"
			class="flex min-w-0 flex-col gap-4 border-0 p-0 outline-none"
		>
			<legend
				data-slot="questionnaire-title"
				class="font-heading text-base leading-snug font-medium text-pretty [&:not(:has(~[data-slot=questionnaire-description]))]:mb-4"
			><h2>
				${question.prompt}${
					question.required === true
						? html`<span aria-hidden="true" class="text-destructive"> *</span>`
						: null
				}
			</h2></legend>
			${
				question.description === undefined
					? null
					: html`<p
							data-slot="questionnaire-description"
							class="text-sm text-pretty text-muted-foreground"
						>${question.description}</p>`
			}
			${renderControl(question, controlName, errorId, blocked)}
			<p
				id="${errorId}"
				data-slot="questionnaire-error"
				role="alert"
				class="mt-2 text-sm text-destructive empty:hidden"
			>${blocked ? (props.requiredLabel ?? REQUIRED_MESSAGE) : ""}</p>
		</fieldset>`;
	}

	function renderControl(
		question: Question,
		controlName: string,
		errorId: string,
		blocked: boolean,
	): Child {
		if (isSingle(question) || isMultiple(question)) {
			const type = isSingle(question) ? "radio" : "checkbox";
			return html`<div
				data-slot="questionnaire-choices"
				class="group/questionnaire-choices grid min-w-0 gap-2"
			>${question.options.map((option) =>
				renderChoice(question, option, type, controlName, errorId, blocked),
			)}</div>`;
		}

		const shared = {
			placeholder: question.placeholder,
			invalid: blocked,
			describedBy: errorId,
			value: () => asValue(answerOf(question)),
			onInput: (value: string) => record(question, value),
		};
		return question.multiline === true
			? Textarea({ ...shared, rows: 4 })
			: html`<div
					data-slot="questionnaire-input-wrapper"
					class="group/questionnaire-input relative w-full min-w-0"
				>${Input({
					...shared,
					class: cn(
						"h-8 min-h-11 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-[color,box-shadow,background-color] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 sm:min-h-0 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
						"selection:bg-primary selection:text-primary-foreground placeholder:text-muted-foreground",
					),
				})}</div>`;
	}

	/**
	 * One option as a card: a native radio or checkbox stretched invisibly over
	 * the whole card, so the card is the click target while the browser keeps
	 * the input's keyboard model (arrows within a radio set, Space to toggle).
	 */
	function renderChoice(
		question: Question,
		option: QuestionOption,
		type: "radio" | "checkbox",
		controlName: string,
		errorId: string,
		blocked: boolean,
	): Child {
		const descriptionId = uid("questionnaire-choice-description");
		const checked = (): boolean =>
			type === "radio"
				? asValue(answerOf(question)) === option.value
				: asSet(answerOf(question)).includes(option.value);
		const describedBy = [
			option.description === undefined ? undefined : descriptionId,
			blocked ? errorId : undefined,
		]
			.filter((id) => id !== undefined)
			.join(" ");

		return html`<label
			data-slot="questionnaire-choice"
			data-type="${type}"
			data-state="${() => (checked() ? "checked" : "unchecked")}"
			data-invalid="${blocked ? "" : undefined}"
			class="${cn(
				"group/questionnaire-choice relative flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border border-input bg-transparent px-3 py-2.5 text-start text-sm transition-colors outline-none select-none hover:bg-muted/50 has-[>input:focus-visible]:border-ring has-[>input:focus-visible]:ring-3 has-[>input:focus-visible]:ring-ring/50 data-invalid:border-destructive dark:bg-input/20 data-checked:border-primary/40 data-checked:bg-muted dark:data-checked:bg-muted",
				"data-disabled:pointer-events-none data-disabled:cursor-not-allowed data-disabled:opacity-50",
			)}"
		>
			<input
				data-slot="questionnaire-choice-input"
				type="${type}"
				name="${controlName}"
				value="${option.value}"
				.checked="${checked}"
				aria-invalid="${blocked ? "true" : undefined}"
				aria-describedby="${describedBy === "" ? undefined : describedBy}"
				class="absolute inset-0 z-10 size-full cursor-pointer opacity-0"
				@change="${() => {
					if (type === "radio") record(question, option.value);
					else toggleChoice(question, option.value);
				}}"
			/>
			<span
				aria-hidden="true"
				data-slot="questionnaire-choice-indicator"
				class="pointer-events-none relative flex size-4 shrink-0 translate-y-[--spacing(0.45)] items-center justify-center rounded-[4px] border border-input group-has-data-[slot=questionnaire-choice-description]/questionnaire-choice:translate-y-0.5 group-data-[type=radio]/questionnaire-choice:rounded-full group-data-checked/questionnaire-choice:border-primary group-data-checked/questionnaire-choice:bg-primary group-data-checked/questionnaire-choice:text-primary-foreground dark:bg-input/30 dark:group-data-checked/questionnaire-choice:bg-primary"
			>
				<span
					data-slot="questionnaire-choice-indicator-dot"
					class="hidden size-2 rounded-full bg-primary-foreground group-data-[type=checkbox]/questionnaire-choice:hidden group-data-checked/questionnaire-choice:block"
				></span>
				${CheckIcon({
					class:
						"hidden size-3.5 group-data-[type=radio]/questionnaire-choice:hidden group-data-checked/questionnaire-choice:block",
				})}
			</span>
			<span
				data-slot="questionnaire-choice-label"
				class="flex min-w-0 flex-1 flex-col gap-0.5 leading-snug"
			>
				${
					// Straight into the column, as shadcn's choice children: a label
					// written as a title span and a detail span stacks, where a wrapper
					// span ran the two together on one line.
					option.label
				}
				${
					option.description === undefined
						? null
						: html`<span
								id="${descriptionId}"
								data-slot="questionnaire-choice-description"
								class="text-muted-foreground"
							>${option.description}</span>`
				}
			</span>
		</label>`;
	}
});

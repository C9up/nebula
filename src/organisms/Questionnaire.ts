/**
 * Questionnaire — a survey, one question per step.
 *
 * Built from the fifteen parts of shadcn's questionnaire: `Questionnaire` (the
 * root), `QuestionnaireProgress`, `QuestionnaireItem`, `QuestionnaireTitle`,
 * `QuestionnaireDescription`, `QuestionnaireChoices`, `QuestionnaireChoice`,
 * `QuestionnaireChoiceDescription`, `QuestionnaireInput`, `QuestionnaireError`,
 * `QuestionnaireActions`, `QuestionnairePrevious`, `QuestionnaireSkip`,
 * `QuestionnaireNext` and `QuestionnaireSubmit`. Written by hand they compose
 * as shadcn's do; handed a `questions` array, the root builds the very same
 * parts for you, which is the form this component had before the parts.
 *
 * Four decisions worth stating, because each has an obvious wrong answer:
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
 *
 * **Without script it is one form.** The server renders every question, as a
 * plain `<form>` whose controls carry the question names and the native
 * `required`: it submits as it stands. Once the script runs the survey
 * collapses to one question per step and the answers travel as hidden fields.
 *
 * The path through the questions is data: an item may carry `when` (is it
 * asked at all?) and `next` (where does it lead?). The counter and the
 * progress bar follow the path the current answers give, not the list, and
 * both only see the answers of that path: a branch the person left counts for
 * nothing, though what was typed there is kept in case they come back.
 *
 * In an item that has choices and a free field, the two post as shadcn's: a
 * single item keeps the last one used, a `multiple` one keeps both, and an
 * empty field posts nothing. Before script, both controls post under the item's
 * name, the field even when it is empty.
 */

import {
	component,
	createContext,
	effect,
	html,
	inject,
	memo,
	onMount,
	onUnmount,
	provide,
	ref,
	signal,
	untrack,
} from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import { Progress } from "../atoms/Progress.js";
import { Textarea } from "../atoms/Textarea.js";
import { type Child, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { CheckIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";

// ── Data model ──────────────────────────────────────────────────────────────

export interface QuestionOption {
	value: string;
	label: Child;
	description?: Child;
}

/** What a `next` can return to end the survey on the spot. */
export const QUESTIONNAIRE_END = "questionnaire:end";

/**
 * Where a question leads. A question id; a map from an answer value to an id;
 * or a function of the answer and of every answer so far. `undefined` (or an
 * answer the map does not know) means the next question in the list, and
 * `QUESTIONNAIRE_END` finishes the survey.
 */
export type QuestionnaireNext =
	| string
	| Readonly<Record<string, string>>
	| ((
			answer: Answer | undefined,
			answers: Answers,
	  ) => string | null | undefined);

interface BaseQuestion {
	/** Stable key. The answer is filed under it. */
	id: string;
	prompt: Child;
	description?: Child;
	/** Blocks Next until answered. */
	required?: boolean;
	/** Asked only while this returns true, given the answers so far. */
	when?: (answers: Answers) => boolean;
	/** Where answering leads, when it is not the next question of the list. */
	next?: QuestionnaireNext;
}

export interface SingleChoiceQuestion extends BaseQuestion {
	type: "single";
	options: readonly QuestionOption[];
}

export interface MultipleChoiceQuestion extends BaseQuestion {
	type: "multiple";
	options: readonly QuestionOption[];
}

/** The `type` of an `<input>` the questionnaire accepts, as shadcn's. */
export type QuestionnaireInputType =
	| "date"
	| "datetime-local"
	| "email"
	| "month"
	| "number"
	| "password"
	| "search"
	| "tel"
	| "text"
	| "time"
	| "url"
	| "week";

export interface FreeformQuestion extends BaseQuestion {
	type: "text";
	placeholder?: string;
	/** Renders a textarea instead of a single-line input. */
	multiline?: boolean;
	/** The native input type of the single-line field. Default `"text"`. */
	inputType?: QuestionnaireInputType;
}

export interface NumberQuestion extends BaseQuestion {
	type: "number";
	placeholder?: string;
	min?: number;
	max?: number;
	step?: number;
}

export interface DateQuestion extends BaseQuestion {
	type: "date";
	/** ISO dates, `2026-01-31`. */
	min?: string;
	max?: string;
}

export interface EmailQuestion extends BaseQuestion {
	type: "email";
	placeholder?: string;
}

/** A row of numbered choices, `min` to `max`. The answer is the number as text. */
export interface ScaleQuestion extends BaseQuestion {
	type: "scale";
	/** Default 1. */
	min?: number;
	/** Default 5. */
	max?: number;
	/** Said under the low end. */
	minLabel?: Child;
	/** Said under the high end. */
	maxLabel?: Child;
}

export type Question =
	| SingleChoiceQuestion
	| MultipleChoiceQuestion
	| FreeformQuestion
	| NumberQuestion
	| DateQuestion
	| EmailQuestion
	| ScaleQuestion;

/** One answer: a value for single/text/number/date/email/scale, a set for multiple. */
export type Answer = string | readonly string[];
export type Answers = Readonly<Record<string, Answer>>;

export type QuestionnaireItemStatus = "unanswered" | "answered" | "skipped";
export type QuestionnaireShortcutMode = "letters" | "numbers";

/** One entry of the root's `items`, as shadcn's. */
export interface QuestionnaireItemDefinition {
	name: string;
	choices?: readonly { value: string; disabled?: boolean }[];
	disabled?: boolean;
	required?: boolean;
}

export interface QuestionnaireProps {
	/**
	 * The questions, as data: the root builds the parts for them. Read once.
	 * Leave it out and write the parts as `children`.
	 */
	questions?: readonly Question[];
	/** The parts, written by hand. Called once, inside the root. */
	children?: Slot;
	/**
	 * The items known before they render, as shadcn's: their order, which of
	 * them count, and the order of their choices for the shortcuts. An item
	 * written but left out of the list is not part of the survey. Read once.
	 */
	items?: readonly QuestionnaireItemDefinition[];
	/**
	 * Called when the survey is finished, with the answers on the path taken.
	 * It stops the form's own submission; leave it out to let the form post.
	 */
	onComplete?: (answers: Answers) => void;
	onAnswerChange?: (id: string, answer: Answer) => void;
	/** The item shown, when you hold it. Pair with `onItemChange`. */
	item?: Reactive<string | undefined>;
	/** The item shown first. Default: the first of the path. */
	defaultItem?: string;
	onItemChange?: (item: string) => void;
	/** Keyboard picks: letters or numbers beside the choices of the current item. */
	shortcuts?: QuestionnaireShortcutMode;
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
	/** The form's `action`, for a survey that posts without script. */
	action?: string;
	/** The form's `method`. */
	method?: "get" | "post" | "dialog";
	/** The form's `id`. */
	id?: string;
	/** Called on the form's submit, after the required questions are checked. */
	onSubmit?: (event: SubmitEvent) => void;
	/**
	 * `false` renders a `<section>` in place of the `<form>`, for a survey that
	 * sits inside a form of the page. The answers still post, as hidden fields.
	 */
	form?: boolean;
	class?: Reactive<string>;
}

// ── Answers ─────────────────────────────────────────────────────────────────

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

function hasAnswer(multiple: boolean, answer: Answer | undefined): boolean {
	if (answer === undefined) return false;
	if (multiple) return asSet(answer).length > 0;
	return asValue(answer).trim() !== "";
}

/** Has this question been answered at all? */
export function isAnswered(
	question: Question,
	answer: Answer | undefined,
): boolean {
	return hasAnswer(isMultiple(question), answer);
}

const REQUIRED_MESSAGE =
	"This question needs an answer before you can continue.";

function questionOf(position: number, total: number): string {
	return `Question ${position} of ${total}`;
}

// ── The path ────────────────────────────────────────────────────────────────

interface ItemDef {
	name: string;
	multiple: boolean;
	required: () => boolean;
	disabled: () => boolean;
	when?: (answers: Answers) => boolean;
	next?: QuestionnaireNext;
}

function resolveNext(def: ItemDef, answers: Answers): string | undefined {
	const next = def.next;
	if (next === undefined) return undefined;
	const answer = answers[def.name];
	if (typeof next === "string") return next;
	if (typeof next === "function") return next(answer, answers) ?? undefined;
	for (const value of asSet(answer)) {
		if (Object.hasOwn(next, value)) return next[value];
	}
	return undefined;
}

/**
 * The names of the questions the answers lead through, in order.
 *
 * Starts at the first question that is asked, then follows `next` where a
 * question has one that the answer resolves, and the list otherwise, skipping
 * a question whose `when` is false. `when` and `next` are given the answers of
 * the path walked so far, never those of a branch left behind. A question
 * already on the path ends it, so a `next` that loops cannot hang the survey.
 */
function walk(defs: readonly ItemDef[], answers: Answers): string[] {
	const path: string[] = [];
	const seen = new Set<string>();
	const walked: Record<string, Answer> = {};
	const asked = (def: ItemDef): boolean =>
		!def.disabled() &&
		(def.when === undefined || def.when({ ...walked }) !== false);
	const firstAsked = (from: number): number => {
		for (let i = from; i < defs.length; i++) {
			const def = defs[i];
			if (def !== undefined && asked(def)) return i;
		}
		return -1;
	};
	let index = firstAsked(0);
	while (index !== -1) {
		const def = defs[index];
		if (def === undefined || seen.has(def.name)) break;
		seen.add(def.name);
		path.push(def.name);
		const answer = answers[def.name];
		if (answer !== undefined) walked[def.name] = answer;
		const target = resolveNext(def, { ...walked });
		if (target === QUESTIONNAIRE_END) break;
		if (target !== undefined) {
			const to = defs.findIndex((entry) => entry.name === target);
			if (to !== -1) {
				index = to;
				continue;
			}
		}
		index = firstAsked(index + 1);
	}
	return path;
}

/**
 * May the path go round this question? Without script nothing can tell, so
 * such a question is not natively `required`: it would block the sending of a
 * survey it has no part in.
 */
function conditional(defs: readonly ItemDef[], name: string): boolean {
	const at = defs.findIndex((def) => def.name === name);
	if (defs[at]?.when !== undefined) return true;
	return defs.slice(0, at).some((def, from) => {
		const next = def.next;
		if (next === undefined) return false;
		if (typeof next === "function") return true;
		const targets = typeof next === "string" ? [next] : Object.values(next);
		return targets.some((target) => {
			if (target === QUESTIONNAIRE_END) return true;
			const to = defs.findIndex((entry) => entry.name === target);
			return to !== -1 && (to > at || to <= from);
		});
	});
}

// ── The state of an item ────────────────────────────────────────────────────

/** What the person did in an item. */
interface Entry {
	/** The choices picked, in the order they were. */
	picked: readonly string[];
	/** The text of the free field. */
	typed: string;
	/** The field was used after the choices: in a single item, it answers. */
	typing: boolean;
	/** The controlled text a later pick took over from. */
	yielded?: string;
	/** Why the browser refuses the text, or `""`. */
	invalid: string;
}

const EMPTY_ENTRY: Entry = {
	picked: [],
	typed: "",
	typing: false,
	invalid: "",
};

/** The controls of an item whose value the app holds. */
interface Controlled {
	choices: Readonly<Record<string, () => boolean>>;
	text?: () => string;
}

type FieldElement = HTMLInputElement | HTMLTextAreaElement;

function isField(element: unknown): element is FieldElement {
	return (
		element instanceof HTMLInputElement ||
		element instanceof HTMLTextAreaElement
	);
}

// ── Context ─────────────────────────────────────────────────────────────────

interface RootInternals {
	isChecked(name: string, value: string): boolean;
	textOf(name: string): string;
	pick(name: string, value: string, on: boolean): void;
	write(name: string, text: string, invalid: string): void;
	/** `defaultChecked` and `defaultValue`, taken the first time only. */
	seed(name: string, part: { choice: string } | { text: string }): void;
	control(
		name: string,
		part: { choice: string; on: () => boolean } | { text: () => string },
	): void;
	/** Put back on the controls what the state says. */
	sync(): void;
	errorOf(name: string): string;
	conditional(name: string): boolean;
	choicesOf(name: string): QuestionnaireItemDefinition["choices"];
	register(def: ItemDef): () => void;
	current(): string | undefined;
	position(): number;
	total(): number;
	isFirst(): boolean;
	isLast(): boolean;
	enhanced(): boolean;
	attempted(): boolean;
	canAdvance(name: string): boolean;
	statusOf(name: string): QuestionnaireItemStatus;
	canSkip(): boolean;
	goNext(): void;
	goPrevious(): void;
	skip(): void;
	hasProgress(value: boolean): void;
	shortcuts: QuestionnaireShortcutMode | undefined;
	requiredLabel: string;
	counterId: string;
	progressLabel: string | undefined;
	counterLabel: (position: number, total: number) => string;
}

const QuestionnaireContext = createContext<RootInternals>("Questionnaire");

interface ItemInternals {
	name: string;
	multiple: boolean;
	required: () => boolean;
	disabled: () => boolean;
	/** Visible: the item shown, or every item before script. */
	shown: () => boolean;
	/** The name the item's radios and checkboxes carry once script runs. */
	controlName: string;
	errorId: string;
	descriptionId: string;
	blocked: () => boolean;
	hasDescription(value: boolean): void;
	claimChoice(): number;
	/** The item has choices: its free field is one answer among them. */
	mixed(): boolean;
	hasChoice(): void;
}

const ItemContext = createContext<ItemInternals>("QuestionnaireItem");

interface ChoiceInternals {
	descriptionId: string;
	hasDescription(value: boolean): void;
}

const ChoiceContext = createContext<ChoiceInternals | null>(
	"QuestionnaireChoice",
	null,
);

const SHORTCUT_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const SHORTCUT_NUMBERS = "123456789";

function shortcutFor(
	mode: QuestionnaireShortcutMode | undefined,
	index: number,
): string | null {
	if (mode === undefined) return null;
	const keys = mode === "letters" ? SHORTCUT_LETTERS : SHORTCUT_NUMBERS;
	return keys[index] ?? null;
}

/** A field that takes typed text: the shortcuts and Enter leave it alone. */
function typesText(target: EventTarget | null): boolean {
	if (target instanceof HTMLTextAreaElement) return true;
	if (target instanceof HTMLSelectElement) return true;
	if (target instanceof HTMLInputElement) {
		return !["button", "checkbox", "radio", "reset", "submit"].includes(
			target.type,
		);
	}
	return target instanceof HTMLElement && target.isContentEditable;
}

// ── Root ────────────────────────────────────────────────────────────────────

export const Questionnaire = component<QuestionnaireProps>((props) => {
	const entries = signal<Readonly<Record<string, Entry>>>({});
	const controls = signal<Readonly<Record<string, Controlled>>>({});
	/** What `defaultChecked` and `defaultValue` gave, for a reset to restore. */
	let initial: Record<string, Entry> = {};
	const seeded = new Set<string>();
	const defs = signal<readonly ItemDef[]>([]);
	const manifest =
		props.items === undefined
			? undefined
			: new Map(props.items.map((item) => [item.name, item]));
	const known = (name: string): boolean => {
		const item = manifest?.get(name);
		return manifest === undefined || (item !== undefined && !item.disabled);
	};
	const startTrail = (): readonly string[] =>
		props.defaultItem === undefined || !known(props.defaultItem)
			? []
			: [props.defaultItem];
	const trail = signal<readonly string[]>(startTrail());
	/** Set only after a blocked Next, so the survey does not open scolding. */
	const attempted = signal(false);
	const skipped = signal<ReadonlySet<string>>(new Set());
	/** False on the server and through hydration: every question shows. */
	const enhanced = signal(false);
	const progressShown = signal(false);
	const counterId = uid("questionnaire-counter");
	const rootElement = ref<HTMLElement>();

	/** The items in the order of the survey: that of `items` when given. */
	const ordered = (): readonly ItemDef[] => {
		const registered = defs();
		if (props.items === undefined) return registered;
		return props.items.map((item) => {
			const def = registered.find((entry) => entry.name === item.name);
			const disabled = (): boolean =>
				item.disabled === true || def?.disabled() === true;
			return def === undefined
				? {
						name: item.name,
						multiple: false,
						required: () => item.required === true,
						disabled,
					}
				: { ...def, disabled };
		});
	};

	const defOf = (name: string): ItemDef | undefined =>
		defs().find((def) => def.name === name);
	const entryOf = (name: string): Entry => entries()[name] ?? EMPTY_ENTRY;
	const multipleOf = (name: string): boolean => defOf(name)?.multiple === true;

	const textOf = (name: string): string =>
		controls()[name]?.text?.() ?? entryOf(name).typed;

	/** The field was used last, or the app holds a text no pick replaced. */
	const fieldUsed = (name: string): boolean =>
		controls()[name]?.text === undefined
			? entryOf(name).typing
			: entryOf(name).yielded !== textOf(name);

	const usesText = (name: string): boolean =>
		fieldUsed(name) && textOf(name).trim() !== "";

	/** The choices checked, those the app holds first. */
	function choicesPicked(name: string): readonly string[] {
		const held = controls()[name]?.choices ?? {};
		return [
			...Object.keys(held).filter((value) => held[value]?.() === true),
			...entryOf(name).picked.filter((value) => !Object.hasOwn(held, value)),
		];
	}

	function answerNow(name: string): Answer | undefined {
		if (skipped().has(name)) return undefined;
		const picked = choicesPicked(name);
		const text = usesText(name) ? textOf(name) : undefined;
		if (!multipleOf(name)) return text ?? picked[0];
		const all = text === undefined ? picked : [...picked, text];
		return all.length === 0 ? undefined : all;
	}

	const answers = memo((): Answers => {
		const given: Record<string, Answer> = {};
		for (const name of new Set([
			...Object.keys(entries()),
			...Object.keys(controls()),
		])) {
			const answer = answerNow(name);
			if (answer !== undefined) given[name] = answer;
		}
		return given;
	});

	const path = memo(() => walk(ordered(), answers()));
	const current = memo((): string | undefined => {
		const held = read(props.item);
		if (held !== undefined) return held;
		return trail()[trail().length - 1] ?? path()[0];
	});
	const index = memo(() => {
		const name = current();
		return name === undefined ? -1 : path().indexOf(name);
	});
	const total = memo(() => path().length);
	const position = memo(() => Math.max(index(), 0) + 1);
	const isFirst = memo(() => index() <= 0);
	// Without script every question shows at once, so the one Submit stands.
	const isLast = memo(() => !enhanced() || index() === path().length - 1);

	function canAdvance(name: string): boolean {
		if (fieldUsed(name) && entryOf(name).invalid !== "") return false;
		const def = defOf(name);
		if (def === undefined || !def.required()) return true;
		return hasAnswer(def.multiple, answers()[name]);
	}

	function statusOf(name: string): QuestionnaireItemStatus {
		const def = defOf(name);
		if (def !== undefined && hasAnswer(def.multiple, answers()[name])) {
			return "answered";
		}
		return skipped().has(name) ? "skipped" : "unanswered";
	}

	function edit(name: string, change: (entry: Entry) => Entry): void {
		const now = untrack(() => entries());
		entries({ ...now, [name]: change(now[name] ?? EMPTY_ENTRY) });
	}

	/** After the person changed something: the item is no longer skipped. */
	function changed(name: string, change: (entry: Entry) => Entry): void {
		if (untrack(() => skipped()).has(name)) {
			const rest = new Set(untrack(() => skipped()));
			rest.delete(name);
			skipped(rest);
		}
		edit(name, change);
		attempted(false);
		untrack(() =>
			props.onAnswerChange?.(
				name,
				answerNow(name) ?? (multipleOf(name) ? [] : ""),
			),
		);
	}

	function pick(name: string, value: string, on: boolean): void {
		changed(name, (entry) => {
			const others = entry.picked.filter((picked) => picked !== value);
			if (untrack(() => multipleOf(name))) {
				return { ...entry, picked: on ? [...others, value] : others };
			}
			return {
				...entry,
				picked: on ? [value] : others,
				typing: false,
				yielded: untrack(() => textOf(name)),
			};
		});
	}

	function write(name: string, text: string, invalid: string): void {
		changed(name, (entry) => ({
			picked: untrack(() => multipleOf(name)) ? entry.picked : [],
			typed: text,
			typing: true,
			invalid,
		}));
	}

	function seed(
		name: string,
		part: { choice: string } | { text: string },
	): void {
		const key = JSON.stringify([name, "choice" in part ? part.choice : null]);
		if (seeded.has(key)) return;
		seeded.add(key);
		const change = (entry: Entry): Entry => {
			if ("text" in part) {
				return { ...entry, typed: part.text, typing: part.text !== "" };
			}
			return untrack(() => multipleOf(name))
				? { ...entry, picked: [...entry.picked, part.choice] }
				: { ...entry, picked: [part.choice], typing: false };
		};
		initial = { ...initial, [name]: change(initial[name] ?? EMPTY_ENTRY) };
		edit(name, change);
	}

	function control(
		name: string,
		part: { choice: string; on: () => boolean } | { text: () => string },
	): void {
		const now = untrack(() => controls());
		const item = now[name] ?? { choices: {} };
		controls({
			...now,
			[name]:
				"text" in part
					? { ...item, text: part.text }
					: {
							...item,
							choices: { ...item.choices, [part.choice]: part.on },
						},
		});
	}

	const isChecked = (name: string, value: string): boolean =>
		!skipped().has(name) &&
		choicesPicked(name).includes(value) &&
		(multipleOf(name) || !usesText(name));

	/**
	 * The bindings write a control only when the state changes. A change the
	 * app refused, a skip or a reset leaves the control to be written by hand.
	 */
	function sync(): void {
		const element = untrack(rootElement);
		if (element === null) return;
		untrack(() => {
			for (const input of element.querySelectorAll<HTMLInputElement>(
				"input[data-slot='questionnaire-choice-input']",
			)) {
				input.checked = isChecked(input.dataset.item ?? "", input.value);
			}
			for (const wrapper of element.querySelectorAll<HTMLElement>(
				"[data-slot='questionnaire-input-wrapper']",
			)) {
				const field = wrapper.firstElementChild;
				const text = textOf(wrapper.dataset.item ?? "");
				if (isField(field) && field.value !== text) field.value = text;
			}
		});
	}

	/**
	 * What was checked or typed before the script ran, told as if it were done
	 * now: the items not shown lose their controls right after.
	 */
	function takeOver(element: HTMLElement): void {
		for (const input of element.querySelectorAll<HTMLInputElement>(
			"input[data-slot='questionnaire-choice-input']",
		)) {
			const known = untrack(() =>
				isChecked(input.dataset.item ?? "", input.value),
			);
			if (input.checked !== known && (input.checked || input.type !== "radio"))
				input.dispatchEvent(new Event("change", { bubbles: true }));
		}
		for (const wrapper of element.querySelectorAll<HTMLElement>(
			"[data-slot='questionnaire-input-wrapper']",
		)) {
			const field = wrapper.firstElementChild;
			if (!isField(field)) continue;
			// The browser keeps one kind of line break.
			const known = untrack(() => textOf(wrapper.dataset.item ?? ""));
			if (field.value !== known.replace(/\r\n?/g, "\n"))
				field.dispatchEvent(new Event("input", { bubbles: true }));
		}
	}

	/** The free field of the item shown. */
	function activeField(): FieldElement | null {
		const field = untrack(rootElement)?.querySelector(
			"fieldset[data-active] [data-slot='questionnaire-input-wrapper'] > :first-child",
		);
		return isField(field) ? field : null;
	}

	/** Ask the browser about the text of the item shown, before leaving it. */
	function checkField(): void {
		const name = untrack(current);
		const field = activeField();
		if (name === undefined || field === null || field.disabled) return;
		if (untrack(() => skipped()).has(name)) return;
		const invalid = field.validity.valid ? "" : field.validationMessage;
		if (untrack(() => entryOf(name).invalid) !== invalid)
			edit(name, (entry) => ({ ...entry, invalid }));
	}

	// The element that had the focus leaves with its item: without this the
	// focus falls to the body, and the keyboard starts again from the page.
	function focusItem(): void {
		queueMicrotask(() => {
			untrack(rootElement)
				?.querySelector<HTMLElement>("fieldset[data-active]")
				?.focus();
		});
	}

	function focusField(): void {
		queueMicrotask(() => {
			untrack(rootElement)
				?.querySelector<HTMLElement>(
					"fieldset[data-active] :is(input:not([type=hidden]), textarea):not(:disabled)",
				)
				?.focus();
		});
	}

	/** The trail up to and including the item shown. */
	function trailToHere(): readonly string[] {
		const here = untrack(current);
		if (here === undefined) return [];
		const known = untrack(() => trail());
		const at = known.indexOf(here);
		return at === -1 ? [here] : known.slice(0, at + 1);
	}

	function go(name: string, from: readonly string[]): void {
		trail([...from, name]);
		props.onItemChange?.(name);
		focusItem();
	}

	function goNext(): void {
		const name = untrack(current);
		if (name === undefined) return;
		checkField();
		if (!untrack(() => canAdvance(name))) {
			attempted(true);
			focusField();
			return;
		}
		advance(name);
	}

	function advance(name: string): void {
		attempted(false);
		const steps = untrack(path);
		const at = steps.indexOf(name);
		const target = steps[at + 1];
		if (at === -1 || target === undefined) return;
		go(target, trailToHere());
	}

	function goPrevious(): void {
		attempted(false);
		const here = trailToHere();
		if (here.length > 1) {
			const target = here[here.length - 2];
			if (target === undefined) return;
			trail(here.slice(0, -1));
			props.onItemChange?.(target);
			focusItem();
			return;
		}
		const steps = untrack(path);
		const name = untrack(current);
		const at = name === undefined ? -1 : steps.indexOf(name);
		const target = steps[at - 1];
		if (target !== undefined) go(target, []);
	}

	/** The answers on the path taken: what a questionnaire hands back. */
	function finalAnswers(): Answers {
		const kept: Record<string, Answer> = {};
		const given = untrack(() => answers());
		for (const name of untrack(path)) {
			const answer = given[name];
			if (answer !== undefined) kept[name] = answer;
		}
		return kept;
	}

	/** Is every question on the path answered where it must be? */
	function checkAll(): boolean {
		checkField();
		const steps = untrack(path);
		const bad = steps.find((name) => !untrack(() => canAdvance(name)));
		if (bad === undefined) return true;
		attempted(true);
		if (bad !== untrack(current)) go(bad, trailToHere());
		focusField();
		return false;
	}

	/** A form is sent, so it posts when nothing else takes the answers. */
	function finish(): void {
		const element = untrack(rootElement);
		if (element instanceof HTMLFormElement) element.requestSubmit();
		else if (checkAll()) props.onComplete?.(finalAnswers());
	}

	/** `form.reset()`: back to the defaults and to the first question. */
	function reset(): void {
		initial = { ...initial };
		entries(initial);
		skipped(new Set());
		attempted(false);
		const before = untrack(current);
		trail(startTrail());
		sync();
		const first = untrack(current);
		if (first !== undefined && first !== before) props.onItemChange?.(first);
	}

	function skip(): void {
		const name = untrack(current);
		if (name === undefined) return;
		const def = defOf(name);
		if (def === undefined || def.required()) return;
		attempted(false);
		// The answer given is dropped, as shadcn's: a skipped item posts nothing.
		edit(name, () => EMPTY_ENTRY);
		skipped(new Set([...untrack(() => skipped()), name]));
		sync();
		if (untrack(isLast)) finish();
		else advance(name);
	}

	const canSkip = (): boolean => {
		if (props.skippable === false) return false;
		const name = current();
		const def = name === undefined ? undefined : defOf(name);
		return def !== undefined && !def.required();
	};

	function onSubmit(event: SubmitEvent): void {
		if (!checkAll()) {
			event.preventDefault();
			return;
		}
		props.onSubmit?.(event);
		if (props.onComplete === undefined) return;
		event.preventDefault();
		props.onComplete(finalAnswers());
	}

	// One handler for Enter, mod+Enter and the answers' digit or letter keys,
	// whose set is only known from the page: not written with key modifiers.
	function onKeyDown(event: KeyboardEvent): void {
		if (event.defaultPrevented || event.isComposing) return;
		const root = event.currentTarget;
		if (!(root instanceof HTMLElement)) return;
		const submitting = (): void => {
			if (untrack(isLast)) {
				if (root instanceof HTMLFormElement) root.requestSubmit();
				else finish();
			} else goNext();
		};
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			submitting();
			return;
		}
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		if (event.key === "Enter") {
			const target = event.target;
			if (
				target instanceof HTMLInputElement &&
				!["button", "reset", "submit"].includes(target.type)
			) {
				event.preventDefault();
				submitting();
			}
			return;
		}
		if (props.shortcuts === undefined || typesText(event.target)) return;
		const key =
			props.shortcuts === "letters" ? event.key.toUpperCase() : event.key;
		// The options are content the app gives the questionnaire.
		const choice = [
			...root.querySelectorAll<HTMLInputElement>(
				"fieldset[data-active] input[data-shortcut]",
			),
		].find((input) => input.dataset.shortcut === key);
		if (choice === undefined) return;
		event.preventDefault();
		choice.focus();
		choice.click();
	}

	provide<RootInternals>(QuestionnaireContext, {
		isChecked,
		textOf,
		pick,
		write,
		seed,
		control,
		sync,
		errorOf: (name) => (fieldUsed(name) ? entryOf(name).invalid : ""),
		conditional: (name) => conditional(ordered(), name),
		choicesOf: (name) => manifest?.get(name)?.choices,
		register(def) {
			defs([...untrack(() => defs()), def]);
			return () => defs(untrack(() => defs()).filter((entry) => entry !== def));
		},
		current,
		position,
		total,
		isFirst,
		isLast,
		enhanced,
		attempted,
		canAdvance,
		statusOf,
		canSkip,
		goNext,
		goPrevious,
		skip,
		hasProgress: (value) => progressShown(value),
		shortcuts: props.shortcuts,
		requiredLabel: props.requiredLabel ?? REQUIRED_MESSAGE,
		counterId,
		progressLabel: props.progressLabel,
		counterLabel: props.counterLabel ?? questionOf,
	});

	onMount(() => {
		const element = untrack(rootElement);
		if (element !== null) takeOver(element);
		enhanced(true);
		// A `<section>` is reset by the form of the page it sits in.
		const form = element?.closest("form");
		const onReset = (event: Event): void => {
			// After the browser's own reset, which comes once every listener ran.
			setTimeout(() => {
				if (!event.defaultPrevented) reset();
			});
		};
		form?.addEventListener("reset", onReset);
		return () => form?.removeEventListener("reset", onReset);
	});

	/**
	 * The parts of the `questions` array, in the order of the list: what the
	 * root was before it exposed them.
	 */
	function fromQuestions(questions: readonly Question[]): Child {
		const labels = {
			back: props.backLabel ?? "Back",
			next: props.nextLabel ?? "Next",
			skip: props.skipLabel ?? "Skip",
			submit: props.submitLabel ?? "Submit",
		};
		return html`${
			props.showProgress === false ? null : QuestionnaireProgress({ bar: true })
		}${questions.map(questionItem)}${QuestionnaireActions({
			children: html`${QuestionnairePrevious({ children: labels.back })}${QuestionnaireSkip(
				{ children: labels.skip },
			)}${QuestionnaireNext({ children: labels.next })}${QuestionnaireSubmit({
				children: labels.submit,
			})}`,
		})}`;
	}

	/** Every answer on the path as a hidden field named by its question. */
	function answerFields(): Child {
		if (!enhanced()) return null;
		const given = answers();
		return path().flatMap((name) => {
			const answer = given[name];
			if (answer === undefined) return [];
			return asSet(answer).map(
				(value) =>
					html`<input type="hidden" name="${name}" value="${value}" />`,
			);
		});
	}

	const body: Slot =
		props.questions === undefined
			? () => untrack(() => slot(props.children)())
			: fromQuestions(props.questions);
	const describedBy = () => (progressShown() ? counterId : undefined);
	const classes = () =>
		cn("flex w-full min-w-0 flex-col gap-4", read(props.class));

	return props.form === false
		? html`<section
				ref=${rootElement}
				data-slot="questionnaire"
				data-shortcuts="${props.shortcuts}"
				aria-describedby="${describedBy}"
				class="${classes}"
				@keydown="${onKeyDown}"
			>${body}${answerFields}</section>`
		: html`<form
				ref=${rootElement}
				data-slot="questionnaire"
				data-shortcuts="${props.shortcuts}"
				id="${props.id}"
				action="${props.action}"
				method="${props.method}"
				?novalidate="${enhanced}"
				aria-describedby="${describedBy}"
				class="${classes}"
				@submit="${onSubmit}"
				@keydown="${onKeyDown}"
			>${body}${answerFields}</form>`;
});

function useRoot(): RootInternals {
	return inject(QuestionnaireContext);
}

// ── Progress ────────────────────────────────────────────────────────────────

export interface QuestionnaireProgressProps {
	/** Replaces the counter text. */
	children?: Slot;
	/**
	 * Draws the progress bar above the counter. Default `false`: shadcn's
	 * progress is the counter alone; the array form turns it on.
	 */
	bar?: boolean;
	/** The bar's accessible name. */
	label?: string;
	/** The counter's words, from the position and the length of the path. */
	counterLabel?: (position: number, total: number) => string;
	class?: Reactive<string>;
}

/**
 * The counter, announced politely at every step, with the bar over it when
 * asked. NAMED DEVIATION: shadcn gives the counter itself `role="progressbar"`;
 * here the bar is the `Progress` atom, so the role sits on it and the counter
 * stays plain text, rather than two progressbars on one page.
 */
export const QuestionnaireProgress = component<QuestionnaireProgressProps>(
	(props) => {
		const root = useRoot();
		root.hasProgress(true);
		onUnmount(() => root.hasProgress(false));
		const counter = (): Child =>
			props.children === undefined
				? (props.counterLabel ?? root.counterLabel)(
						root.position(),
						root.total(),
					)
				: slot(props.children)();
		const text = html`<p
			id="${root.counterId}"
			data-slot="questionnaire-progress"
			aria-live="polite"
			class="${() =>
				cn(
					"min-h-[1lh] w-fit min-w-[14ch] text-xs font-medium text-muted-foreground tabular-nums",
					read(props.class),
				)}"
		>${counter}</p>`;
		return props.bar === true
			? html`<div class="flex flex-col gap-2">
					${Progress({
						value: root.position,
						max: root.total,
						label:
							props.label ?? root.progressLabel ?? "Questionnaire progress",
					})}
					${text}
				</div>`
			: text;
	},
);

// ── Item ────────────────────────────────────────────────────────────────────

export interface QuestionnaireItemProps {
	/** Stable key. The answer is filed under it, and posted under it. */
	name: string;
	/** The item takes a set of answers: checkboxes in place of radios. */
	multiple?: boolean;
	required?: Reactive<boolean>;
	disabled?: Reactive<boolean>;
	/** Marks the item invalid whatever the answer. */
	invalid?: Reactive<boolean>;
	/** Asked only while this returns true, given the answers so far. */
	when?: (answers: Answers) => boolean;
	/** Where answering leads, when it is not the next item. */
	next?: QuestionnaireNext;
	onStatusChange?: (status: QuestionnaireItemStatus) => void;
	/**
	 * The title, the description, the controls and the error. Called inside the
	 * item, and again whenever the item comes back into view.
	 */
	children?: Slot;
	class?: Reactive<string>;
}

/**
 * One question: a `<fieldset>`, whose legend (the title) names the group.
 *
 * The item keeps no state of its own: answers live in the root, so leaving an
 * item and returning to it loses nothing. An item that is not the one shown
 * holds no content once script runs, so the page carries one question at a
 * time; before script, every item is whole and the form submits as it is.
 *
 * Items register in the order they are written. Write them as plain siblings
 * and not inside an accessor that adds or removes them.
 */
export const QuestionnaireItem = component<QuestionnaireItemProps>((props) => {
	const root = useRoot();
	const errorId = uid("questionnaire-error");
	const descriptionId = uid("questionnaire-description");
	const controlName = uid("questionnaire-control");
	const hasDescription = signal(false);
	const mixed = signal((root.choicesOf(props.name)?.length ?? 0) > 0);
	let claimed = 0;

	const required = (): boolean => read(props.required) === true;
	const disabled = (): boolean => read(props.disabled) === true;
	const isCurrent = (): boolean => root.current() === props.name;
	const shown = (): boolean => !root.enhanced() || isCurrent();
	const blocked = (): boolean =>
		read(props.invalid) === true ||
		(root.attempted() && isCurrent() && !root.canAdvance(props.name));

	const unregister = root.register({
		name: props.name,
		multiple: props.multiple === true,
		required,
		disabled,
		when: props.when,
		next: props.next,
	});
	onUnmount(unregister);

	provide<ItemInternals>(ItemContext, {
		name: props.name,
		multiple: props.multiple === true,
		required,
		disabled,
		shown,
		controlName,
		errorId,
		descriptionId,
		blocked,
		hasDescription: (value) => hasDescription(value),
		claimChoice: () => claimed++,
		mixed,
		hasChoice: () => {
			if (!untrack(() => mixed())) mixed(true);
		},
	});

	let last: QuestionnaireItemStatus | undefined;
	const status = memo(() => root.statusOf(props.name));
	if (props.onStatusChange !== undefined) {
		const notify = props.onStatusChange;
		// Told on a change only, not when the item first appears.
		effect(() => {
			const now = status();
			if (last !== undefined && last !== now) untrack(() => notify(now));
			last = now;
		});
	}

	const content = (): Child =>
		untrack(() => {
			if (!shown()) return null;
			claimed = 0;
			return slot(props.children)();
		});
	const describedBy = (): string | undefined =>
		[
			hasDescription() ? descriptionId : undefined,
			blocked() ? errorId : undefined,
		]
			.filter((id) => id !== undefined)
			.join(" ") || undefined;

	return html`<fieldset
		data-slot="questionnaire-item"
		data-status="${status}"
		data-active="${() => (isCurrent() ? "" : undefined)}"
		aria-describedby="${describedBy}"
		aria-invalid="${() => (blocked() ? "true" : undefined)}"
		?hidden="${() => !shown()}"
		?inert="${() => !shown()}"
		?disabled="${disabled}"
		tabindex="-1"
		class="${() =>
			cn(
				"flex min-w-0 flex-col gap-4 border-0 p-0 outline-none",
				read(props.class),
			)}"
	>${() => (shown() ? content() : null)}</fieldset>`;
});

function useItem(): ItemInternals {
	return inject(ItemContext);
}

// ── Title, description, error ───────────────────────────────────────────────

export interface QuestionnairePartProps {
	children?: Slot;
	class?: Reactive<string>;
}

/**
 * The question, as the item's `<legend>`. The prompt stays an `<h2>` inside
 * it, so heading navigation still lands on it; a required item adds an
 * asterisk that is hidden from assistive technology.
 */
export const QuestionnaireTitle = component<QuestionnairePartProps>((props) => {
	const item = useItem();
	return html`<legend
		data-slot="questionnaire-title"
		class="${() =>
			cn(
				"font-heading text-base leading-snug font-medium text-pretty [&:not(:has(~[data-slot=questionnaire-description]))]:mb-4",
				read(props.class),
			)}"
	><h2>
		${slot(props.children)}${() =>
			item.required()
				? html`<span aria-hidden="true" class="text-destructive"> *</span>`
				: null}
	</h2></legend>`;
});

export interface QuestionnaireDescriptionProps extends QuestionnairePartProps {
	id?: string;
}

/** Help under the title, tied to the item's `aria-describedby`. */
export const QuestionnaireDescription =
	component<QuestionnaireDescriptionProps>((props) => {
		const item = useItem();
		item.hasDescription(true);
		onUnmount(() => item.hasDescription(false));
		return html`<p
			id="${props.id ?? item.descriptionId}"
			data-slot="questionnaire-description"
			class="${() =>
				cn("text-sm text-pretty text-muted-foreground", read(props.class))}"
		>${slot(props.children)}</p>`;
	});

export interface QuestionnaireErrorProps extends QuestionnairePartProps {
	id?: string;
}

/**
 * Why Next did not move on. A `role="alert"` paragraph, empty until an
 * attempt was blocked, so it is announced the moment its text appears.
 */
export const QuestionnaireError = component<QuestionnaireErrorProps>(
	(props) => {
		const item = useItem();
		const root = useRoot();
		return html`<p
			id="${props.id ?? item.errorId}"
			data-slot="questionnaire-error"
			role="alert"
			class="${() => cn("mt-2 text-sm text-destructive empty:hidden", read(props.class))}"
		>${() =>
			item.blocked()
				? props.children === undefined
					? root.errorOf(item.name) || root.requiredLabel
					: slot(props.children)()
				: ""}</p>`;
	},
);

// ── Choices ─────────────────────────────────────────────────────────────────

/** The group of choice cards. */
export const QuestionnaireChoices = component<QuestionnairePartProps>(
	(props) => {
		const root = useRoot();
		return html`<div
			data-slot="questionnaire-choices"
			data-shortcuts="${root.shortcuts}"
			class="${() =>
				cn(
					"group/questionnaire-choices grid min-w-0 gap-2",
					read(props.class),
				)}"
		>${slot(props.children)}</div>`;
	},
);

export interface QuestionnaireChoiceProps extends QuestionnairePartProps {
	value: string;
	/** Held by the app: the choice is checked when this says so. */
	checked?: Reactive<boolean>;
	/** Checked at the start, and again after a reset. */
	defaultChecked?: boolean;
	disabled?: Reactive<boolean>;
	/** The input's `change`. `preventDefault()` leaves the answer as it was. */
	onChange?: (event: Event) => void;
}

/**
 * One option as a card: a native radio or checkbox stretched invisibly over
 * the whole card, so the card is the click target while the browser keeps
 * the input's keyboard model (arrows within a radio set, Space to toggle).
 * A radio in a single item, a checkbox in a `multiple` one.
 */
export const QuestionnaireChoice = component<QuestionnaireChoiceProps>(
	(props) => {
		const root = useRoot();
		const item = useItem();
		const type = item.multiple ? "checkbox" : "radio";
		item.hasChoice();
		const claimed = item.claimChoice();
		// Numbered from `items` when it names the choices, else as they come.
		const listed = root
			.choicesOf(item.name)
			?.filter((choice) => !choice.disabled)
			.map((choice) => choice.value);
		const shortcut = shortcutFor(
			root.shortcuts,
			listed === undefined ? claimed : listed.indexOf(props.value),
		);
		if (props.checked !== undefined) {
			root.control(item.name, {
				choice: props.value,
				on: () => read(props.checked) === true,
			});
		} else if (props.defaultChecked === true) {
			root.seed(item.name, { choice: props.value });
		}
		const hasDescription = signal(false);
		const descriptionId = uid("questionnaire-choice-description");
		provide<ChoiceInternals | null>(ChoiceContext, {
			descriptionId,
			hasDescription: (value) => hasDescription(value),
		});
		const checked = (): boolean => root.isChecked(item.name, props.value);
		const off = (): boolean => item.disabled() || read(props.disabled) === true;
		const describedBy = (): string | undefined =>
			[
				hasDescription() ? descriptionId : undefined,
				item.blocked() ? item.errorId : undefined,
			]
				.filter((id) => id !== undefined)
				.join(" ") || undefined;
		const onChange = (event: Event): void => {
			const input = event.target;
			if (!(input instanceof HTMLInputElement)) return;
			const on = input.checked;
			props.onChange?.(event);
			if (!event.defaultPrevented) root.pick(item.name, props.value, on);
			if (event.defaultPrevented || props.checked !== undefined) root.sync();
		};

		return html`<label
			data-slot="questionnaire-choice"
			data-type="${type}"
			data-state="${() => (checked() ? "checked" : "unchecked")}"
			data-checked="${() => (checked() ? "" : undefined)}"
			data-disabled="${() => (off() ? "" : undefined)}"
			data-invalid="${() => (item.blocked() ? "" : undefined)}"
			data-shortcut="${shortcut ?? undefined}"
			class="${() =>
				cn(
					"group/questionnaire-choice relative flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border border-input bg-transparent px-3 py-2.5 text-start text-sm transition-colors outline-none select-none hover:bg-muted/50 has-[>input:focus-visible]:border-ring has-[>input:focus-visible]:ring-3 has-[>input:focus-visible]:ring-ring/50 data-invalid:border-destructive dark:bg-input/20 data-checked:border-primary/40 data-checked:bg-muted dark:data-checked:bg-muted",
					"data-disabled:pointer-events-none data-disabled:cursor-not-allowed data-disabled:opacity-50",
					read(props.class),
				)}"
		>
			<input
				data-slot="questionnaire-choice-input"
				data-shortcut="${shortcut ?? undefined}"
				data-item="${item.name}"
				type="${type}"
				name="${() => (root.enhanced() ? item.controlName : item.name)}"
				form="${() => (root.enhanced() ? "" : undefined)}"
				value="${props.value}"
				?required="${() =>
					!root.enhanced() &&
					item.required() &&
					!item.multiple &&
					!root.conditional(item.name)}"
				?disabled="${off}"
				?checked="${untrack(checked)}"
				.checked="${checked}"
				aria-invalid="${() => (item.blocked() ? "true" : undefined)}"
				aria-describedby="${describedBy}"
				aria-keyshortcuts="${shortcut ?? undefined}"
				class="absolute inset-0 z-10 size-full cursor-pointer opacity-0"
				@change="${onChange}"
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
			>${slot(props.children)}</span>
			<span
				aria-hidden="true"
				data-slot="questionnaire-choice-shortcut"
				class="pointer-events-none ms-auto hidden size-5 shrink-0 translate-y-[--spacing(0.45)] items-center justify-center rounded-md border border-input bg-background font-mono text-[0.625rem] leading-none font-medium text-muted-foreground group-has-data-[slot=questionnaire-choice-description]/questionnaire-choice:translate-y-0.5 group-data-[shortcut]/questionnaire-choice:inline-flex"
			>${shortcut}</span>
		</label>`;
	},
);

/** A line of detail under a choice's label, named by the input's `aria-describedby`. */
export const QuestionnaireChoiceDescription = component<QuestionnairePartProps>(
	(props) => {
		const choice = inject(ChoiceContext);
		choice?.hasDescription(true);
		onUnmount(() => choice?.hasDescription(false));
		return html`<span
			id="${choice?.descriptionId}"
			data-slot="questionnaire-choice-description"
			class="${() => cn("text-muted-foreground", read(props.class))}"
		>${slot(props.children)}</span>`;
	},
);

// ── Input ───────────────────────────────────────────────────────────────────

export interface QuestionnaireInputProps {
	/** The native input type. Default `"text"`. */
	type?: QuestionnaireInputType;
	placeholder?: string;
	min?: number | string;
	max?: number | string;
	step?: number | string;
	autocomplete?: string;
	/** Held by the app: the field shows this text. */
	value?: Reactive<string>;
	/** The text at the start, and again after a reset. */
	defaultValue?: string;
	/** Told of every keystroke, on the native `input` event. */
	onChange?: (event: Event) => void;
	"aria-label"?: string;
	disabled?: Reactive<boolean>;
	/**
	 * NAMED DEVIATION: shadcn has no textarea part. `multiline` draws the
	 * `Textarea` atom in place of the single-line field, `rows` tall.
	 */
	multiline?: boolean;
	rows?: number;
	class?: Reactive<string>;
}

const INPUT_CLASSES =
	"h-8 min-h-11 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-[color,box-shadow,background-color] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 sm:min-h-0 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 selection:bg-primary selection:text-primary-foreground placeholder:text-muted-foreground";

/** The answer typed into the item, a field the item reads and writes. */
export const QuestionnaireInput = component<QuestionnaireInputProps>(
	(props) => {
		const root = useRoot();
		const item = useItem();
		if (props.value !== undefined) {
			root.control(item.name, { text: () => read(props.value) ?? "" });
		} else if (props.defaultValue !== undefined) {
			root.seed(item.name, { text: props.defaultValue });
		}
		const value = (): string => root.textOf(item.name);
		const onInput = (event: Event): void => {
			const field = event.target;
			if (!isField(field)) return;
			props.onChange?.(event);
			root.write(
				item.name,
				field.value,
				field.validity.valid ? "" : field.validationMessage,
			);
			if (props.value !== undefined) root.sync();
		};
		// Always pointed at the error paragraph: it is empty until a blocked
		// attempt, and the field then needs no new attribute to be described.
		const describedBy = (): string => item.errorId;
		const off = (): boolean => item.disabled() || read(props.disabled) === true;
		// Posted under the question name until script takes over: then the
		// answer travels as a hidden field and the visible control has no name.
		// Next to choices, the plain form so posts an empty text beside the one
		// checked: without the name, a text typed there would be lost.
		const name = (): string | undefined =>
			root.enhanced() ? undefined : item.name;
		const required = (): boolean =>
			!root.enhanced() &&
			item.required() &&
			!item.mixed() &&
			!root.conditional(item.name);
		const wrapper = ref<HTMLElement>();
		let control: Child;

		if (props.multiline === true) {
			// The atom's `name` is fixed, so it is taken off by hand.
			onMount(() =>
				effect(() => {
					if (root.enhanced()) {
						untrack(wrapper)
							?.querySelector("textarea")
							?.removeAttribute("name");
					}
				}),
			);
			control = Textarea({
				name: untrack(name),
				placeholder: props.placeholder,
				rows: props.rows ?? 4,
				label: props["aria-label"],
				value,
				invalid: item.blocked,
				describedBy,
				disabled: off,
				required,
				class: props.class,
				onInput: (_text, event) => onInput(event),
			});
		} else {
			control = html`<input
				data-slot="questionnaire-input"
				type="${props.type ?? "text"}"
				name="${name}"
				placeholder="${props.placeholder}"
				min="${props.min}"
				max="${props.max}"
				step="${props.step}"
				autocomplete="${props.autocomplete}"
				aria-label="${props["aria-label"]}"
				?required="${required}"
				?disabled="${off}"
				.value="${value}"
				aria-invalid="${() => (item.blocked() ? "true" : undefined)}"
				aria-describedby="${describedBy}"
				class="${() => cn(INPUT_CLASSES, read(props.class))}"
				@input="${onInput}"
			/>`;
		}
		return html`<div
			ref=${wrapper}
			data-slot="questionnaire-input-wrapper"
			data-item="${item.name}"
			class="group/questionnaire-input relative w-full min-w-0"
		>${control}</div>`;
	},
);

// ── Actions and buttons ─────────────────────────────────────────────────────

/** The row the buttons sit in: Previous at the start, Skip and Next at the end. */
export const QuestionnaireActions = component<QuestionnairePartProps>(
	(props) =>
		html`<div
			data-slot="questionnaire-actions"
			class="${() =>
				cn(
					"grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 sm:min-h-8",
					read(props.class),
				)}"
		>${slot(props.children)}</div>`,
);

type ButtonVariants = NonNullable<Parameters<typeof buttonVariants>[0]>;

export interface QuestionnaireButtonProps {
	/** The label. Default `"Previous"`, `"Skip"`, `"Next"` or `"Submit"`. */
	children?: Slot;
	size?: ButtonVariants["size"];
	variant?: ButtonVariants["variant"];
	disabled?: Reactive<boolean>;
	/** Runs first; `preventDefault()` keeps the questionnaire where it is. */
	onClick?: (event: MouseEvent) => void;
	class?: Reactive<string>;
}

function navButton(
	props: QuestionnaireButtonProps,
	options: {
		slotName: string;
		defaultLabel: string;
		variant: ButtonVariants["variant"];
		place: string;
		type: "button" | "submit";
		off?: () => boolean;
		act?: () => void;
	},
) {
	const size = props.size ?? "default";
	const variant = props.variant ?? options.variant;
	return html`<button
		type="${options.type}"
		data-slot="${options.slotName}"
		data-size="${size}"
		data-variant="${variant}"
		?disabled="${() => options.off?.() === true || read(props.disabled) === true}"
		class="${() =>
			cn(
				buttonVariants({ size, variant }),
				options.place,
				"min-h-11 sm:min-h-0",
				read(props.class),
			)}"
		@click="${(event: MouseEvent) => {
			props.onClick?.(event);
			if (event.defaultPrevented) return;
			options.act?.();
		}}"
	>${() =>
		props.children === undefined
			? options.defaultLabel
			: slot(props.children)()}</button>`;
}

/**
 * Back one step. NAMED DEVIATION: shadcn hides it on the first item; here it
 * stays in its place and is disabled, so the row does not shift.
 */
export const QuestionnairePrevious = component<QuestionnaireButtonProps>(
	(props) => {
		const root = useRoot();
		return navButton(props, {
			slotName: "questionnaire-previous",
			defaultLabel: "Previous",
			variant: "outline",
			place: "col-start-1 row-start-1 justify-self-start",
			type: "button",
			off: root.isFirst,
			act: root.goPrevious,
		});
	},
);

/** Move on without answering. Absent on a required item, or with `skippable: false`. */
export const QuestionnaireSkip = component<QuestionnaireButtonProps>(
	(props) => {
		const root = useRoot();
		return html`${() =>
			root.canSkip()
				? navButton(props, {
						slotName: "questionnaire-skip",
						defaultLabel: "Skip",
						variant: "outline",
						place: "col-start-2 row-start-1 justify-self-end",
						type: "button",
						act: root.skip,
					})
				: null}`;
	},
);

/** To the next item of the path. Absent on the last one, where Submit stands. */
export const QuestionnaireNext = component<QuestionnaireButtonProps>(
	(props) => {
		const root = useRoot();
		return html`${() =>
			root.isLast()
				? null
				: navButton(props, {
						slotName: "questionnaire-next",
						defaultLabel: "Next",
						variant: "default",
						place: "col-start-3 row-start-1 justify-self-end",
						type: "button",
						act: root.goNext,
					})}`;
	},
);

/** Finishes the survey. Shown on the last item of the path only. */
export const QuestionnaireSubmit = component<QuestionnaireButtonProps>(
	(props) => {
		const root = useRoot();
		return html`${() =>
			root.isLast()
				? navButton(props, {
						slotName: "questionnaire-submit",
						defaultLabel: "Submit",
						variant: "default",
						place: "col-start-3 row-start-1 justify-self-end",
						type: "submit",
					})
				: null}`;
	},
);

// ── The array form ──────────────────────────────────────────────────────────

/** The text-like questions: kind, native type and the limits it forwards. */
function inputOf(question: Question): Child {
	switch (question.type) {
		case "text":
			return question.multiline === true
				? QuestionnaireInput({
						multiline: true,
						placeholder: question.placeholder,
					})
				: QuestionnaireInput({
						type: question.inputType,
						placeholder: question.placeholder,
					});
		case "number":
			return QuestionnaireInput({
				type: "number",
				placeholder: question.placeholder,
				min: question.min,
				max: question.max,
				step: question.step,
			});
		case "date":
			return QuestionnaireInput({
				type: "date",
				min: question.min,
				max: question.max,
			});
		case "email":
			return QuestionnaireInput({
				type: "email",
				placeholder: question.placeholder,
				autocomplete: "email",
			});
		default:
			return null;
	}
}

function choiceOf(option: QuestionOption): Child {
	return QuestionnaireChoice({
		value: option.value,
		children: () =>
			html`${option.label}${
				option.description === undefined
					? null
					: QuestionnaireChoiceDescription({ children: option.description })
			}`,
	});
}

function scaleOf(question: ScaleQuestion): Child {
	const low = Math.trunc(question.min ?? 1);
	const high = Math.max(low, Math.trunc(question.max ?? 5));
	const values: number[] = [];
	for (let value = low; value <= high; value++) values.push(value);
	return html`${QuestionnaireChoices({
		class: "flex flex-wrap",
		children: () =>
			values.map((value) =>
				QuestionnaireChoice({
					value: String(value),
					class: "min-w-14 flex-1 justify-center",
					children: String(value),
				}),
			),
	})}${
		question.minLabel === undefined && question.maxLabel === undefined
			? null
			: html`<p
					data-slot="questionnaire-scale-labels"
					class="flex justify-between gap-4 text-xs text-muted-foreground"
				><span>${question.minLabel}</span><span>${question.maxLabel}</span></p>`
	}`;
}

function controlOf(question: Question): Child {
	if (isSingle(question) || isMultiple(question)) {
		return QuestionnaireChoices({
			children: () => question.options.map(choiceOf),
		});
	}
	if (question.type === "scale") return scaleOf(question);
	return inputOf(question);
}

function questionItem(question: Question): Child {
	return QuestionnaireItem({
		name: question.id,
		multiple: isMultiple(question),
		required: question.required === true,
		when: question.when,
		next: question.next,
		children: () => html`
			${QuestionnaireTitle({ children: question.prompt })}
			${
				question.description === undefined
					? null
					: QuestionnaireDescription({ children: question.description })
			}
			${controlOf(question)}
			${QuestionnaireError({})}
		`,
	});
}

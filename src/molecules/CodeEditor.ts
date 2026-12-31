/**
 * CodeEditor — a plain `<textarea>` for code: line numbers and indentation,
 * no highlighting.
 *
 *   CodeEditor({ name: "script", label: "Script", defaultValue: "#!/bin/sh\n" })
 *
 * A real textarea rather than `contenteditable`, so a form posts the text, a
 * phone's keyboard works and the page is editable before its script runs.
 * Lines do not wrap: one line of text is one line on screen, and the column of
 * numbers is one string moved with the field's scroll. It is rebuilt only when
 * the number of lines changes.
 *
 * Tab indents, so the keyboard needs a way out: Escape, then Tab or Shift+Tab.
 */

import {
	component,
	effect,
	html,
	on,
	onMount,
	ref,
	signal,
	uid,
	untrack,
} from "@c9up/aurora";
import { cn } from "../lib/cn.js";
import { accessor, type Reactive, read, readOr } from "../lib/props.js";
import {
	type DismissableLayer,
	dismissable,
} from "../primitives/dismissable.js";

export interface CodeEditorProps {
	/** The text, controlled. */
	value?: Reactive<string>;
	/** The starting text, uncontrolled. */
	defaultValue?: string;
	onValueChange?: (value: string) => void;
	name?: string;
	id?: string;
	/** The field's accessible name, when no `<label for>` names it. */
	label?: Reactive<string | undefined>;
	disabled?: Reactive<boolean>;
	readOnly?: Reactive<boolean>;
	invalid?: Reactive<boolean>;
	/** The width of one indentation, and of a tab character. Default `2`. */
	tabSize?: number;
	/** Default `"spaces"`. */
	indentWith?: "spaces" | "tab";
	/** Default `true`. */
	lineNumbers?: boolean;
	/** Read out with the field: how to leave it with the keyboard. */
	escapeHint?: string;
	class?: Reactive<string>;
}

/** Shared by the field and its numbers: what keeps them level. */
const TEXT =
	"py-2 font-mono text-sm leading-6 whitespace-pre pointer-coarse:text-base";

/** Keys that change nothing by themselves: Shift comes before Shift+Tab. */
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock"]);

function countLines(text: string): number {
	let count = 1;
	for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1))
		count += 1;
	return count;
}

/** Replace a range as typing would, so that the browser's undo knows of it. */
function replace(
	field: HTMLTextAreaElement,
	start: number,
	end: number,
	text: string,
): void {
	field.setSelectionRange(start, end);
	const done =
		typeof document.execCommand === "function" &&
		document.execCommand(text === "" ? "delete" : "insertText", false, text);
	if (done) return;
	field.setRangeText(text, start, end, "end");
	field.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * Indent (or outdent) every line the selection touches. A selection ending at
 * the start of a line does not touch that line.
 */
function shiftLines(
	field: HTMLTextAreaElement,
	unit: string,
	tabSize: number,
	outdent: boolean,
): void {
	const { value, selectionStart, selectionEnd, selectionDirection } = field;
	const first = value.lastIndexOf("\n", selectionStart - 1) + 1;
	const touched =
		selectionEnd > selectionStart && value[selectionEnd - 1] === "\n"
			? selectionEnd - 1
			: selectionEnd;
	const found = value.indexOf("\n", touched);
	const last = found === -1 ? value.length : found;
	const lines = value.slice(first, last).split("\n");
	const spaces = new RegExp(`^(\t| {1,${tabSize}})`);

	// What each line gains or loses at its start.
	const deltas = lines.map((line) => {
		if (outdent) return -(spaces.exec(line)?.[0].length ?? 0);
		return line === "" && lines.length > 1 ? 0 : unit.length;
	});
	if (deltas.every((delta) => delta === 0)) return;

	const next = lines.map((line, index) => {
		const delta = deltas[index] ?? 0;
		return delta < 0 ? line.slice(-delta) : unit.slice(0, delta) + line;
	});

	/** Where a position of the old text is in the new one. */
	function moved(position: number): number {
		let from = first;
		let shift = 0;
		for (const [index, line] of lines.entries()) {
			const delta = deltas[index] ?? 0;
			if (position <= from + line.length) {
				const column = position - from;
				// A selection starting a line keeps the new indentation inside it.
				if (column === 0 && selectionStart !== selectionEnd)
					return from + shift;
				return from + shift + Math.max(0, column + delta);
			}
			from += line.length + 1;
			shift += delta;
		}
		return position + shift;
	}
	const start = moved(selectionStart);
	const end = moved(selectionEnd);

	// One line: only its indentation is touched, which is what undo then shows.
	const [delta = 0] = deltas;
	if (lines.length === 1)
		replace(field, first, first + Math.max(0, -delta), delta > 0 ? unit : "");
	else replace(field, first, last, next.join("\n"));
	field.setSelectionRange(start, end, selectionDirection);
}

export const CodeEditor = component<CodeEditorProps>((props) => {
	const tabSize = props.tabSize ?? 2;
	const unit = props.indentWith === "tab" ? "\t" : " ".repeat(tabSize);
	const numbered = props.lineNumbers !== false;
	const escapeHint =
		props.escapeHint ??
		"Tab indents. Press Escape, then Tab, to leave the field.";
	const hintId = uid("code-editor-hint");

	const initial =
		untrack(() => read(props.value)) ?? props.defaultValue ?? undefined;
	const count = signal(countLines(initial ?? ""));
	const field = ref<HTMLTextAreaElement>();
	const column = ref<HTMLElement>();

	const disabled = () => readOr(props.disabled, false);
	const readOnly = () => readOr(props.readOnly, false);

	/** Escape was pressed: the next Tab leaves the field. */
	let leaving = false;
	let layer: DismissableLayer | null = null;

	/**
	 * While Tab is taken, Escape belongs to the field: a layer that refuses it
	 * stops a dialog around from closing on the first press.
	 */
	function holdEscape(): void {
		release();
		const textarea = untrack(field);
		if (textarea === null || document.activeElement !== textarea) return;
		if (untrack(readOnly) || leaving) return;
		layer = dismissable({
			element: () => textarea,
			escapeKey: false,
			// Opted in so as not to block the layers below; blur does the rest.
			outsideFocus: true,
			onDismiss: () => {},
		});
	}
	function release(): void {
		layer?.remove();
		layer = null;
	}

	function sync(textarea: HTMLTextAreaElement): void {
		count(countLines(textarea.value));
	}
	function follow(): void {
		const textarea = untrack(field);
		const numbers = untrack(column);
		if (textarea === null || numbers === null) return;
		numbers.style.transform = `translateY(${-textarea.scrollTop}px)`;
	}

	function onInput(): void {
		const textarea = untrack(field);
		if (textarea === null) return;
		sync(textarea);
		props.onValueChange?.(textarea.value);
	}

	function onKeyDown(event: KeyboardEvent): void {
		const textarea = untrack(field);
		if (textarea === null || event.isComposing || MODIFIERS.has(event.key))
			return;
		if (untrack(readOnly) || untrack(disabled)) return;
		const modified = event.ctrlKey || event.metaKey || event.altKey;

		if (event.key === "Escape") {
			// A second press is for whatever is around.
			if (leaving) return;
			event.preventDefault();
			event.stopPropagation();
			leaving = true;
			release();
			return;
		}
		if (event.key === "Tab" && !modified) {
			if (leaving) return;
			event.preventDefault();
			shiftLines(textarea, unit, tabSize, event.shiftKey);
			return;
		}
		leaving = false;
		if (layer === null) holdEscape();
		if (event.key !== "Enter" || modified) return;
		const { value, selectionStart, selectionEnd } = textarea;
		const start = value.lastIndexOf("\n", selectionStart - 1) + 1;
		const indent = /^[ \t]*/.exec(value.slice(start, selectionStart))?.[0];
		// With nothing to repeat, the browser's own Enter does it.
		if (!indent) return;
		event.preventDefault();
		replace(textarea, selectionStart, selectionEnd, `\n${indent}`);
	}

	// A dialog focuses its first field before it registers its own layer: ours
	// goes on top only once that is done.
	const onFocus = () => queueMicrotask(holdEscape);
	function onBlur(): void {
		leaving = false;
		release();
	}

	// The reset event comes before the values are back.
	on("document", "reset", (event) => {
		const textarea = untrack(field);
		if (textarea === null || event.target !== textarea.form) return;
		setTimeout(() => {
			sync(textarea);
			follow();
		});
	});

	onMount(() => {
		const textarea = untrack(field);
		if (textarea === null) return;
		textarea.style.tabSize = String(tabSize);
		const stop = effect(() => {
			// A value set by the application sends no `input` event.
			const value = read(props.value);
			if (value !== undefined) count(countLines(value));
			if (readOnly() || disabled()) release();
		});
		// As Textarea: what was typed before the script ran is kept, and told.
		const given = untrack(() => read(props.value)) ?? props.defaultValue;
		const typed =
			textarea.value !== textarea.defaultValue &&
			// The browser keeps one kind of line break.
			textarea.value !== given?.replace(/\r\n?/g, "\n");
		// A field made in the browser got its text as a property: a form reset
		// goes back to the content, which the server alone had written.
		if (props.defaultValue !== undefined)
			textarea.defaultValue = props.defaultValue;
		if (typed) textarea.dispatchEvent(new Event("input", { bubbles: true }));
		else sync(textarea);
		follow();
		if (document.activeElement === textarea) holdEscape();
		return () => {
			stop();
			release();
		};
	});

	const invalid = () => (read(props.invalid) === true ? "true" : undefined);
	const label = accessor(props.label, undefined);
	const describedBy = () => (readOnly() ? undefined : hintId);
	const textareaClasses = cn(
		TEXT,
		"block field-sizing-content min-w-0 flex-1 resize-none overflow-auto bg-transparent px-3 text-start outline-none scrollbar-thin disabled:cursor-not-allowed",
	);

	// As Textarea: with no value at all there is no `.value` slot, which would
	// write "" over what the person typed before the script ran.
	const textarea =
		initial === undefined && props.value === undefined
			? html`<textarea
				ref=${field}
				data-slot="code-editor-input"
				id="${props.id}"
				name="${props.name}"
				wrap="off"
				spellcheck="false"
				autocapitalize="off"
				autocomplete="off"
				autocorrect="off"
				aria-label="${label}"
				aria-invalid="${invalid}"
				aria-describedby="${describedBy}"
				?disabled="${disabled}"
				?readonly="${readOnly}"
				class="${textareaClasses}"
				@input="${onInput}"
				@keydown="${onKeyDown}"
				@scroll="${follow}"
				@focus="${onFocus}"
				@blur="${onBlur}"
			></textarea>`
			: html`<textarea
				ref=${field}
				data-slot="code-editor-input"
				id="${props.id}"
				name="${props.name}"
				wrap="off"
				spellcheck="false"
				autocapitalize="off"
				autocomplete="off"
				autocorrect="off"
				aria-label="${label}"
				aria-invalid="${invalid}"
				aria-describedby="${describedBy}"
				?disabled="${disabled}"
				?readonly="${readOnly}"
				.value="${() => readOr(props.value, props.defaultValue ?? "")}"
				class="${textareaClasses}"
				@input="${onInput}"
				@keydown="${onKeyDown}"
				@scroll="${follow}"
				@focus="${onFocus}"
				@blur="${onBlur}"
			></textarea>`;

	// The hidden copy of the last number gives the column its width; the
	// numbers themselves are out of flow, so they never set the height.
	const gutter = numbered
		? html`<div
			data-slot="code-editor-gutter"
			aria-hidden="true"
			class="relative shrink-0 overflow-hidden border-e border-input bg-muted/50 text-end text-muted-foreground select-none"
		><span class="invisible block h-0 overflow-hidden px-2 font-mono text-sm pointer-coarse:text-base">${() => String(Math.max(count(), 10))}</span><div
				ref=${column}
				data-slot="code-editor-numbers"
				class="${cn(TEXT, "absolute inset-x-0 top-0 px-2")}"
			>${() => Array.from({ length: count() }, (_, i) => i + 1).join("\n")}</div></div>`
		: null;

	return html`<div
		data-slot="code-editor"
		dir="ltr"
		data-disabled="${() => (disabled() ? "" : undefined)}"
		class="${() =>
			cn(
				"flex max-h-96 min-h-32 w-full min-w-0 overflow-hidden rounded-lg border border-input transition-colors has-[textarea:focus-visible]:border-ring has-[textarea:focus-visible]:ring-3 has-[textarea:focus-visible]:ring-ring/50 has-[textarea[aria-invalid=true]]:border-destructive has-[textarea[aria-invalid=true]]:ring-3 has-[textarea[aria-invalid=true]]:ring-destructive/20 data-disabled:bg-input/50 data-disabled:opacity-50 dark:bg-input/30",
				read(props.class),
			)}"
	>${gutter}${textarea}<span id="${hintId}" class="sr-only">${escapeHint}</span></div>`;
});

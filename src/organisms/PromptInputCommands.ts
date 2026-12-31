/**
 * PromptInputCommands — what a message can call, listed while `/` is typed.
 *
 *   PromptInput({ onSubmit, children: () => html`
 *     ${PromptInputCommands({ commands: [{ name: "deploy", description: "Ship it" }] })}
 *     ${PromptInputTextarea({ label: "Message" })}
 *   ` })
 *
 * The message is the search field: the list opens when the text starts with the
 * trigger and the caret is in that first word, and the word filters it. The
 * focus never leaves the textarea, which names the active option.
 *
 * - **Keys.** Up and Down walk the options, around, skipping disabled ones.
 *   Enter and Tab choose, also on a touch keyboard. Escape closes and keeps
 *   the text; the list stays closed until the text changes. Nothing while an
 *   input method composes. While open it is a dismissable layer, so Escape
 *   closes it and not the dialog around the field.
 * - **The exact name** of a command closes the list: Enter then sends.
 * - **Place.** Over the field, above the Input Group, which does not clip it.
 *   An ancestor with `overflow: hidden` does.
 */

import {
	component,
	each,
	effect,
	html,
	memo,
	on,
	onMount,
	onUnmount,
	ref,
	signal,
	untrack,
} from "@c9up/aurora";
import { type Child, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { commandScore } from "../lib/commandScore.js";
import { fill } from "../lib/fill.js";
import { uid } from "../lib/id.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import {
	type DismissableLayer,
	dismissable,
} from "../primitives/dismissable.js";
import {
	type PromptInputFieldMenu,
	usePromptInputFieldMenu,
} from "./PromptInput.js";

export interface PromptInputCommand {
	/** What is typed after the trigger. No spaces. */
	readonly name: string;
	readonly description?: string;
	/** Other words that find it. */
	readonly keywords?: readonly string[];
	readonly disabled?: boolean;
	/** Before the name. */
	readonly icon?: () => Child;
}

export interface PromptInputCommandsLabels {
	/** The announced count of one result. Default `"{count} result"`. */
	result?: string;
	/** Of several. Default `"{count} results"`. */
	results?: string;
}

export interface PromptInputCommandsProps {
	commands: Reactive<readonly PromptInputCommand[]>;
	/** What a message starts with to open the list. Default `"/"`. */
	trigger?: string;
	/**
	 * A command was chosen. `event.preventDefault()` leaves the message as it
	 * is: the app does what it wants instead of writing the name.
	 */
	onSelect?: (command: PromptInputCommand, event: Event) => void;
	/** The list's accessible name. Default `"Commands"`. */
	label?: Reactive<string>;
	/** Shown when no command matches. Left out, the list closes. */
	emptyMessage?: Reactive<string>;
	labels?: PromptInputCommandsLabels;
	/** Draws an option's content. */
	renderCommand?: (command: () => PromptInputCommand) => Child;
	/** On the panel. */
	class?: Reactive<string>;
}

const panelClasses =
	"absolute inset-x-0 bottom-full z-50 mb-1 max-h-[min(15rem,40dvh)] overflow-y-auto overscroll-contain rounded-lg bg-popover p-1 text-start text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10";

export const PromptInputCommands = component<PromptInputCommandsProps>(
	(props) => {
		const api = usePromptInputFieldMenu("PromptInputCommands");
		const trigger = props.trigger ?? "/";
		const listId = uid("prompt-input-commands");
		const root = ref<HTMLDivElement>();
		const text = api.textInput.value;

		// Both stay false on the server and during hydration, so the list is
		// never in markup that no script can close.
		const focused = signal(false);
		const caret = signal({ start: 0, end: 0 });
		const dismissed = signal(false);
		const composing = signal(false);
		/** The option last pointed at, and the word it was pointed at under. */
		const pointed = signal({ name: "", word: "" });

		const wordEnd = (): number => {
			const space = text().search(/\s/);
			return space === -1 ? text().length : space;
		};
		const word = (): string => text().slice(trigger.length, wordEnd());
		const isName = (): boolean =>
			read(props.commands).some((command) => command.name === word());

		const matches = memo((): readonly PromptInputCommand[] => {
			const commands = read(props.commands);
			const query = word();
			if (query === "") return commands;
			// The whole name is there: the list makes way for Enter to send.
			if (isName()) return [];
			return commands
				.map((command) => ({
					command,
					score: commandScore(command.name, query, command.keywords),
				}))
				.filter(({ score }) => score > 0)
				.sort((a, b) => b.score - a.score)
				.map(({ command }) => command);
		});

		const shown = memo((): "none" | "list" | "empty" => {
			if (!focused() || dismissed() || api.disabled()) return "none";
			if (!text().startsWith(trigger)) return "none";
			const { start, end } = caret();
			if (start < trigger.length || end > wordEnd()) return "none";
			if (matches().length > 0) return "list";
			return props.emptyMessage === undefined || isName() ? "none" : "empty";
		});

		const enabled = (): readonly PromptInputCommand[] =>
			matches().filter((command) => command.disabled !== true);
		const active = (): PromptInputCommand | undefined => {
			const list = enabled();
			const { name, word: under } = pointed();
			const kept =
				under === word()
					? list.find((command) => command.name === name)
					: undefined;
			return kept ?? list[0];
		};
		const point = (command: PromptInputCommand): void => {
			pointed({ name: command.name, word: untrack(word) });
		};

		const optionId = (command: PromptInputCommand): string =>
			`${listId}-${command.name.replace(/\s/g, "_")}`;

		const field = (): HTMLTextAreaElement | null =>
			untrack(root)
				?.closest("form")
				?.querySelector<HTMLTextAreaElement>(
					"textarea[data-slot=input-group-control]",
				) ?? null;

		function readCaret(): void {
			const element = field();
			if (element === null) return;
			const { selectionStart, selectionEnd } = element;
			const last = untrack(() => caret());
			if (last.start !== selectionStart || last.end !== selectionEnd)
				caret({ start: selectionStart, end: selectionEnd });
		}

		// A text that changes is a new question. The caret is read once the field
		// shows the new text, which may be after this effect.
		effect(() => {
			text();
			dismissed(false);
			queueMicrotask(readCaret);
		});

		// A layer while open: inside a dialog, Escape closes the list and not the
		// dialog, whose listener runs before the field's. Not while composing, when
		// Escape is the input method's. One handle kept outside the effect: an
		// effect may run again before its own cleanup is in place.
		let layer: DismissableLayer | undefined;
		const dropLayer = (): void => {
			layer?.remove();
			layer = undefined;
		};
		effect(() => {
			if (shown() === "none" || composing()) {
				dropLayer();
				return;
			}
			layer ??= dismissable({
				element: () => untrack(root)?.closest("form") ?? null,
				onDismiss: (reason) => {
					if (reason === "escape") dismissed(true);
				},
			});
		});
		onUnmount(dropLayer);

		function choose(command: PromptInputCommand): void {
			if (command.disabled === true) return;
			const before = untrack(text);
			const event = new Event("select", { cancelable: true });
			props.onSelect?.(command, event);
			if (event.defaultPrevented) {
				// The app left the message alone: the list has done its part.
				if (untrack(text) === before) dismissed(true);
				return;
			}
			const rest = before.slice(untrack(wordEnd));
			const head = `${trigger}${command.name} `;
			const next = head + (rest.startsWith(" ") ? rest.slice(1) : rest);
			api.textInput.setInput(next);
			const element = field();
			element?.focus();
			if (element?.value === next)
				element.setSelectionRange(head.length, head.length);
			readCaret();
		}

		function move(delta: number): void {
			const list = enabled();
			const current = active();
			if (current === undefined) return;
			const at = list.indexOf(current);
			const next = list[(at + delta + list.length) % list.length];
			if (next === undefined) return;
			point(next);
			untrack(root)
				?.querySelector(`#${CSS.escape(optionId(next))}`)
				?.scrollIntoView?.({ block: "nearest" });
		}

		const menu: PromptInputFieldMenu = {
			onKeyDown(event) {
				if (event.isComposing) return false;
				// `selectionchange` comes late: the key is judged on the caret now.
				readCaret();
				return untrack(() => {
					const modified =
						event.shiftKey || event.ctrlKey || event.altKey || event.metaKey;
					const command = active();
					if (shown() === "none" || modified || command === undefined)
						return false;
					if (event.key === "ArrowDown") move(1);
					else if (event.key === "ArrowUp") move(-1);
					else if (event.key === "Enter" || event.key === "Tab")
						choose(command);
					else return false;
					event.preventDefault();
					return true;
				});
			},
			autocomplete: () => (shown() === "none" ? undefined : "list"),
			controls: () => (shown() === "list" ? listId : undefined),
			activeDescendant: () => {
				if (shown() !== "list") return undefined;
				const command = active();
				return command === undefined ? undefined : optionId(command);
			},
		};
		api.menu(menu);
		onUnmount(() => {
			if (untrack(() => api.menu()) === menu) api.menu(undefined);
		});

		on("document", "selectionchange", () => {
			if (document.activeElement === field()) readCaret();
		});
		onMount(() => {
			const form = untrack(root)?.closest("form");
			if (form === null || form === undefined) return;
			const moved = (event: Event): void => {
				if (event.target === field()) readCaret();
			};
			const focusIn = (event: Event): void => {
				if (event.target !== field()) return;
				readCaret();
				focused(true);
			};
			const focusOut = (event: Event): void => {
				if (event.target === field()) focused(false);
			};
			const compose = (event: Event): void => {
				if (event.target === field())
					composing(event.type === "compositionstart");
			};
			form.addEventListener("compositionstart", compose);
			form.addEventListener("compositionend", compose);
			form.addEventListener("focusin", focusIn);
			form.addEventListener("focusout", focusOut);
			form.addEventListener("input", moved);
			form.addEventListener("keyup", moved);
			// Focused already, before this script ran.
			if (document.activeElement === field()) {
				readCaret();
				focused(true);
			}
			return () => {
				form.removeEventListener("compositionstart", compose);
				form.removeEventListener("compositionend", compose);
				form.removeEventListener("focusin", focusIn);
				form.removeEventListener("focusout", focusOut);
				form.removeEventListener("input", moved);
				form.removeEventListener("keyup", moved);
			};
		});

		// The press must not take the focus from the field. A finger that scrolls
		// ends in no click, so it chooses nothing.
		const keepFocus = (event: Event): void => event.preventDefault();

		const content = (command: () => PromptInputCommand): Child =>
			html`${() => command().icon?.()}<span class="min-w-0 flex-1"><span class="block truncate font-medium">${trigger}${() => command().name}</span> ${() => {
				const description = command().description;
				return description === undefined
					? null
					: html`<span class="line-clamp-2 wrap-anywhere text-muted-foreground">${description}</span>`;
			}}</span>`;

		const option = (command: () => PromptInputCommand): Child => html`<li
			id="${() => optionId(command())}"
			data-slot="prompt-input-command"
			role="option"
			aria-selected="${() => (active()?.name === command().name ? "true" : "false")}"
			aria-disabled="${() => (command().disabled === true ? "true" : undefined)}"
			class="flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 select-none aria-selected:bg-accent aria-selected:text-accent-foreground aria-disabled:opacity-50 pointer-coarse:py-2 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
			@pointermove="${(event: PointerEvent) => {
				const over = untrack(command);
				if (event.pointerType !== "touch" && over.disabled !== true)
					point(over);
			}}"
			@click="${() => choose(untrack(command))}"
		>${(props.renderCommand ?? content)(command)}</li>`;

		const panel = (kind: "list" | "empty"): Child =>
			kind === "list"
				? html`<ul
						id="${listId}"
						role="listbox"
						data-slot="prompt-input-commands-list"
						aria-label="${() => readOr(props.label, "Commands")}"
						class="${() => cn(panelClasses, read(props.class))}"
						@pointerdown="${keepFocus}"
						@mousedown="${keepFocus}"
					>${slot(each(matches, (command) => command.name, option))}</ul>`
				: html`<p
						data-slot="prompt-input-commands-empty"
						class="${() => cn(panelClasses, "px-3 py-2 text-muted-foreground", read(props.class))}"
						@pointerdown="${keepFocus}"
						@mousedown="${keepFocus}"
					>${() => read(props.emptyMessage)}</p>`;

		const announcement = (): string => {
			const kind = shown();
			if (kind === "none") return "";
			if (kind === "empty") return read(props.emptyMessage) ?? "";
			const count = matches().length;
			const template =
				count === 1
					? (props.labels?.result ?? "{count} result")
					: (props.labels?.results ?? "{count} results");
			return fill(template, { count: String(count) });
		};

		return html`<div ref=${root} data-slot="prompt-input-commands" class="contents">
			<p role="status" class="sr-only">${announcement}</p>
			${() => {
				const kind = shown();
				return kind === "none" ? null : untrack(() => panel(kind));
			}}
		</div>`;
	},
);

/**
 * CommandDialog — the command palette, full screen.
 *
 * `Command` on its own is a list you place somewhere. This is the form people
 * mean by "command palette": a modal over the page, opened by a keyboard
 * shortcut, dismissed by Escape or a click outside.
 *
 * An organism composing another organism — `Command` inside `modalSurface`.
 * Nothing about the palette's behaviour is re-implemented here; the filter,
 * the highlight and the keyboard model stay in `Command`, and this file adds
 * only the modal shell and the shortcut.
 *
 * The shortcut is opt-in but built in: aurora's `hotkey` listens for it on the
 * page, keeps the browser from acting on it (⌘K is "focus the search bar" in
 * several browsers), ignores a key being composed and ends with the component.
 * It toggles rather than opens, so the same keystroke closes the palette.
 *
 * The title is present but visually hidden. A dialog with no accessible name
 * is announced as just "dialog"; giving it one costs nothing and the palette's
 * own search field is the visible affordance.
 */

import { component, hotkey, html, ref } from "@c9up/aurora";
import type { Child } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { zoomInOut } from "../lib/motion.js";
import { type Reactive, read } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import { modalSurface } from "../primitives/modalSurface.js";
import { Command, type CommandProps } from "./Command.js";
import { dialogBackdropClasses, dialogPanelClasses } from "./Dialog.js";

export interface CommandDialogProps extends Omit<CommandProps, "class"> {
	/** Announced on open. Hidden visually unless `showTitle`. */
	title?: Child;
	description?: Child;
	showTitle?: boolean;
	open?: Reactive<boolean>;
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	/**
	 * A single character that opens the palette with the platform's command
	 * modifier — `"k"` gives ⌘K on macOS and Ctrl+K elsewhere. Omit for a
	 * palette opened only from your own code.
	 */
	shortcut?: string;
	contentClass?: Reactive<string>;
}

/** The name `hotkey` gives a key that cannot be written as itself. */
function keyName(character: string): string {
	if (character === "+") return "plus";
	return character === " " ? "space" : character;
}

export const CommandDialog = component<CommandDialogProps>((props) => {
	const panel = ref<HTMLElement>();
	const titleId = uid("command-dialog-title");
	const descriptionId = uid("command-dialog-description");

	const state = controllable<boolean>({
		value: props.open,
		initial: props.defaultOpen ?? false,
		onChange: props.onOpenChange,
	});

	if (props.shortcut !== undefined) {
		// Either modifier on every platform, so nothing sniffs the user agent
		// (`mod` would be one of the two). Toggle, not open: the same keystroke
		// has to close it. A modifier is held, so it fires from a field too.
		const key = keyName(props.shortcut);
		hotkey([`meta+${key}`, `ctrl+${key}`], () => state.set(!state.current()));
	}

	function close(): void {
		state.set(false);
	}

	function runAndClose(value: string): void {
		props.onSelect?.(value);
		// Closing after the action, not before: a handler that opens another
		// surface should not have this one tearing down focus underneath it.
		close();
	}

	modalSurface({
		open: () => state.current(),
		onClose: close,
		panel: () => panel(),
		// The search field, not the first focusable — the whole point of the
		// palette is that you can start typing immediately. `Command` makes it,
		// so it is looked for inside the panel held here.
		initialFocus: (content) => content.querySelector("input"),
		content: () =>
			html`<div
				data-slot="command-dialog-overlay"
				class="fixed inset-0 z-50"
			>
				<div class="${dialogBackdropClasses}"></div>
				<div
					data-slot="command-dialog"
					ref=${panel}
					role="dialog"
					aria-modal="true"
					aria-labelledby="${titleId}"
					aria-describedby="${descriptionId}"
					tabindex="-1"
					class="${cn(
						dialogPanelClasses,
						zoomInOut,
						"top-1/3 translate-y-0 overflow-hidden rounded-xl! p-0",
						read(props.contentClass),
					)}"
				>
					<h2
						id="${titleId}"
						class="${cn(
							"px-4 pt-4 text-sm font-medium",
							props.showTitle === true ? "" : "sr-only",
						)}"
					>${props.title ?? "Command Palette"}</h2>
					<p id="${descriptionId}" class="sr-only">${props.description ?? "Search for a command to run..."}</p>
					${Command({
						filter: props.filter,
						loop: props.loop,
						label: props.label,
						onSelect: runAndClose,
						// Passed straight through: `Command` calls it inside its own
						// setup, which is where the parts find its context.
						children: props.children,
					})}
				</div>
			</div>`,
	});

	// The palette has no trigger of its own — it is opened by the shortcut or
	// by the `open` prop. Something still has to sit in the tree for the
	// component to mount into; the surface itself lives in a portal.
	return html`<span data-slot="command-dialog-root" hidden></span>`;
});

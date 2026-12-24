/// <reference lib="dom" />
/**
 * Arrows that move the focus among a component's own buttons, where there is
 * no DOM to look them up in (an app drawn by orbit). Each says when it takes
 * the focus; the platform knows their order on screen.
 *
 * Inert in a browser: the parts get no `id`, and the component reads the DOM.
 */
import { onUnmount } from "@c9up/aurora";
import { uid } from "../lib/id.js";
import { platform } from "./platform.js";

/** What a part's template binds. */
export interface RowPart {
	/** Undefined in a browser. */
	readonly id: string | undefined;
	readonly focus: () => void;
	readonly blur: () => void;
}

export interface FocusRow {
	/** Call from the part's setup. `id` when it has one of its own. */
	part(disabled: () => boolean, id?: string): RowPart;
	/**
	 * Whether there is no DOM, so that the row answers the arrows itself: from
	 * the part that has the focus, wrapping around, and Home and End.
	 */
	answers(
		event: KeyboardEvent,
		orientation: "vertical" | "horizontal",
	): boolean;
}

export function focusRow(): FocusRow {
	const parts = new Map<string, () => boolean>();
	let held: string | null = null;
	return {
		part(disabled, own) {
			if (platform().layers === null)
				return { id: own, focus: () => {}, blur: () => {} };
			const id = own ?? uid("focus-row");
			parts.set(id, disabled);
			onUnmount(() => {
				parts.delete(id);
				if (held === id) held = null;
			});
			return {
				id,
				focus: () => {
					held = id;
				},
				blur: () => {
					if (held === id) held = null;
				},
			};
		},
		answers(event, orientation) {
			if (platform().layers === null) return false;
			const vertical = orientation === "vertical";
			const ids = platform().inOrder(
				[...parts].flatMap(([id, disabled]) => (disabled() ? [] : [id])),
			);
			const at = held === null ? -1 : ids.indexOf(held);
			if (at === -1) return true;
			const to = {
				[vertical ? "ArrowUp" : "ArrowLeft"]: at - 1,
				[vertical ? "ArrowDown" : "ArrowRight"]: at + 1,
				Home: 0,
				End: ids.length - 1,
			}[event.key];
			if (to === undefined) return true;
			event.preventDefault();
			const id = ids[(to + ids.length) % ids.length];
			if (id !== undefined) platform().focus(id);
			return true;
		},
	};
}

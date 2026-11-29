/**
 * Direction — set and read the reading direction of a part of the page.
 *
 *   DirectionProvider({ direction: "rtl", children: page })
 *   useDirection(element) // "rtl"
 *
 * shadcn wraps Radix's `DirectionProvider`, which carries the direction in a
 * React context. nebula reads the direction from the page itself, from the
 * computed `direction` that `<html dir>`, a `dir` attribute or a stylesheet
 * set (`primitives/direction.ts`), so every component follows whatever the
 * page says without being told.
 *
 * NAMED DEVIATION — this provider writes `dir` on a `display: contents`
 * wrapper instead of holding a context. A context would be a second source of
 * truth that can disagree with the page; the attribute IS the page, so the
 * provider, the browser's own mirroring of native controls and nebula's arrow
 * keys and placements all read one answer. The wrapper adds no box.
 *
 * NAMED DEVIATION — `useDirection` takes the element to ask about, defaulting
 * to the document: a hook with no argument works in React because the context
 * travels with the render, while here the answer lives on the element.
 */

import { component, html } from "@c9up/aurora";
import type { Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { accessor, type Reactive } from "../lib/props.js";
import { type Direction, directionOf } from "../primitives/direction.js";

export type { Direction } from "../primitives/direction.js";

export interface DirectionProviderProps {
	/** `"ltr"` or `"rtl"`. A signal follows a language switcher. */
	direction?: Reactive<Direction>;
	/** Radix's spelling of `direction`; `direction` wins when both are given. */
	dir?: Reactive<Direction>;
	children?: Slot;
}

export const DirectionProvider = component<DirectionProviderProps>(
	(props) => html`<div
		data-slot="direction"
		dir="${accessor(props.direction ?? props.dir, "ltr")}"
		class="contents"
	>${slot(props.children)}</div>`,
);

/**
 * The direction `element` is laid out in, the document's by default; `"ltr"`
 * where there is no layout to ask, as on the server.
 */
export function useDirection(element?: Element | null): Direction {
	if (element !== undefined && element !== null) return directionOf(element);
	if (typeof document === "undefined") return "ltr";
	return directionOf(document.documentElement);
}

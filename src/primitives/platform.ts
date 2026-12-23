/// <reference lib="dom" />
/**
 * What a component asks of the place it runs in, when a template is not
 * enough: give an element the keyboard, tell which elements show and in what
 * order. In a browser the DOM answers. An app drawn by orbit
 * (`@c9up/orbit`) has no DOM, and gives its own answers once, before it
 * mounts anything:
 *
 *     import { boxOf } from "@c9up/orbit";
 *     import { orbitPlatform, usePlatform } from "@c9up/nebula/primitives";
 *     usePlatform(orbitPlatform({ boxOf, focus }));
 *
 * Elements are named by their `id`, the one thing both sides have.
 */

import { isRightToLeft } from "./direction.js";
import { focusSilently, isVisible } from "./focusable.js";

export interface Platform {
	/** Give the keyboard to an element, without scrolling a page to it. */
	focus(id: string): void;
	/** Those of `ids` that are on screen, in reading order. */
	inOrder(ids: readonly string[]): string[];
	/** Whether the element reads from right to left. */
	isRightToLeft(id: string): boolean;
}

const browser: Platform = {
	focus: (id) => focusSilently(document.getElementById(id)),
	inOrder: (ids) =>
		ids
			.map((id) => document.getElementById(id))
			.filter((element) => element !== null)
			.filter(isVisible)
			.sort((a, b) =>
				a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING
					? -1
					: 1,
			)
			.map((element) => element.id),
	isRightToLeft: (id) => isRightToLeft(document.getElementById(id)),
};

let current: Platform = browser;

/** The place the components run in. */
export function platform(): Platform {
	return current;
}

/** Answer for a place without a DOM; `null` for the browser again. */
export function usePlatform(next: Platform | null): void {
	current = next ?? browser;
}

/** What `orbitPlatform` needs of orbit, which nebula does not depend on. */
export interface OrbitParts {
	/** Where an element is in the window; null when it is not in it. */
	boxOf(
		id: string,
	): { x: number; y: number; width: number; height: number } | null;
	focus(id: string): void;
}

export function orbitPlatform(orbit: OrbitParts): Platform {
	return {
		focus: (id) => orbit.focus(id),
		inOrder: (ids) =>
			ids
				.map((id) => ({ id, box: orbit.boxOf(id) }))
				.flatMap(({ id, box }) =>
					box && box.width > 0 && box.height > 0 ? [{ id, box }] : [],
				)
				// Line by line: on one line when neither is wholly below the other.
				.sort(({ box: a }, { box: b }) => {
					const sameLine = a.y < b.y + b.height && b.y < a.y + a.height;
					return sameLine ? a.x - b.x : a.y - b.y;
				})
				.map(({ id }) => id),
		// orbit lays everything out from left to right.
		isRightToLeft: () => false,
	};
}

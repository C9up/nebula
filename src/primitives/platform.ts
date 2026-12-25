/// <reference lib="dom" />
/**
 * What a component asks of the place it runs in, when a template is not
 * enough: give an element the keyboard, tell which elements show and in what
 * order. In a browser the DOM answers. An app drawn by orbit
 * (`@c9up/orbit`) has no DOM, and gives its own answers once, before it
 * mounts anything:
 *
 *     import * as orbit from "@c9up/orbit";
 *     import { orbitPlatform, usePlatform } from "@c9up/nebula/primitives";
 *     usePlatform(orbitPlatform({ ...orbit, focus, focusIn, shortcut }));
 *
 * Elements are named by their `id`, the one thing both sides have.
 */

import type { TemplateResult } from "@c9up/aurora";
import { isRightToLeft } from "./direction.js";
import type { Rect, Viewport } from "./floating.js";
import { focusSilently, isVisible } from "./focusable.js";

export interface Platform {
	/** Give the keyboard to an element, without scrolling a page to it. */
	focus(id: string): void;
	/** Those of `ids` that are on screen, in reading order. */
	inOrder(ids: readonly string[]): string[];
	/** Whether the element reads from right to left. */
	isRightToLeft(id: string): boolean;
	/** What floats above the app; null in a browser, where the DOM does. */
	readonly layers: Layers | null;
}

/** Where a layer goes, in the window. */
export interface LayerPlace {
	x: number;
	y: number;
	/** As wide as this, instead of as its content. */
	width?: number;
	maxHeight?: number;
	/** It closed: its exit plays here, then it does not show. */
	leaving?: boolean;
	/** Custom properties for what the layer holds. */
	vars?: { readonly [name: `--${string}`]: string };
}

/** How far something is scrolled, in px. */
export interface LayerScroll {
	top: number;
	/** What shows of its content, and all of it. */
	height: number;
	content: number;
}

/** Where an element shows in the window, with its size as laid out. */
export interface LayerBox extends Rect {
	/** How many times larger it shows, on a zoomed canvas; 1 when left out. */
	readonly scale?: number;
}

/** What an element covers of the window: its box, as large as it shows. */
export function shownBox(box: LayerBox): Rect {
	const { x, y, width, height, scale = 1 } = box;
	return { x, y, width: width * scale, height: height * scale };
}

export interface Layers {
	/**
	 * Show `content` above the app; `at` is null while its place is unknown.
	 * Without `at` it covers the window. Its exit animations are seen to the
	 * end once it is closed, unless one of the same `name` opens.
	 */
	open(
		content: () => TemplateResult,
		options: { at?: () => LayerPlace | null; name?: string },
	): () => void;
	/** Tell where an element is, now and each time it moves. */
	watchBox(id: string, listener: (box: LayerBox | null) => void): () => void;
	/** Tell of a press outside of the elements with these `ids`. */
	onPressOutside(ids: readonly string[], listener: () => void): () => void;
	/** The window's size (reactive). */
	windowSize(): Viewport;
	/**
	 * Scroll the list around an element to it, when it does not show whole.
	 * With `key`, to that row of the lazy `each` the element holds.
	 */
	reveal(id: string, key?: string | number): void;
	/** Give the keyboard to the first thing in an element that takes it. */
	focusIn(id: string): void;
	/** The text an element shows. */
	textOf(id: string): string;
	/**
	 * Call `run` once the exit animations an element is about to start are
	 * over, at once when it has none. Returns what forgets it.
	 */
	afterExit?(id: string, run: () => void): () => void;
	/**
	 * Call `run` when the keys (`"Mod+K"`: Command on a Mac, else Ctrl) are
	 * pressed, wherever the focus is. Missing where there is no keyboard.
	 */
	shortcut?(keys: string, run: () => void): () => void;
	/** Scroll what scrolls in an element to its end. */
	revealEnd?(id: string): void;
	/** Where elements are, asked at once. */
	boxOfEach?(ids: readonly string[]): readonly (LayerBox | null)[];
	/** How far what scrolls in an element is scrolled. */
	scrollOf?(id: string): LayerScroll | null;
	/** Scroll it, no further than its end. */
	scrollTo?(id: string, y: number, options?: { smooth?: boolean }): void;
	/** Tell each time it is scrolled, by the reader (`byUser`) or not. */
	watchScroll?(
		id: string,
		listener: (scroll: LayerScroll, byUser: boolean) => void,
	): () => void;
	/**
	 * Ask the person for files, as `<input type="file">`: none when they
	 * cancel. Missing where the place has no such dialog.
	 */
	pickFiles?(options: {
		accept?: string;
		multiple?: boolean;
	}): Promise<readonly File[]>;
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
	layers: null,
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
export interface OrbitParts extends Omit<Layers, "open"> {
	/** Where an element is in the window; null when it is not in it. */
	boxOf(id: string): Rect | null;
	focus(id: string): void;
	overlay: Layers["open"];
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
		layers: {
			open: orbit.overlay,
			watchBox: orbit.watchBox,
			onPressOutside: orbit.onPressOutside,
			windowSize: orbit.windowSize,
			textOf: orbit.textOf,
			reveal: orbit.reveal,
			focusIn: orbit.focusIn,
			afterExit: orbit.afterExit,
			shortcut: orbit.shortcut,
			revealEnd: orbit.revealEnd,
			boxOfEach: orbit.boxOfEach,
			scrollOf: orbit.scrollOf,
			scrollTo: orbit.scrollTo,
			watchScroll: orbit.watchScroll,
			pickFiles: orbit.pickFiles,
		},
	};
}

/**
 * Shared test scaffolding.
 *
 * Not a `.test.ts`, so vitest does not try to run it as a suite.
 */

import {
	countRerenders,
	type RerenderKind,
	render,
	type TemplateResult,
} from "@c9up/aurora";
import { expect } from "vitest";

export interface Mounted {
	/** The element the template was rendered into. */
	readonly host: HTMLElement;
	/** Unmount and remove the host. */
	dispose(): void;
}

const mounted = new Set<Mounted>();

/**
 * Render a template into a fresh host attached to the document.
 *
 * Attached, not detached: `onMount` hooks measure, focus and observe, and all
 * of that behaves differently on a node outside the document. A helper that
 * rendered into a floating fragment would pass tests the real app fails.
 */
export function mount(template: TemplateResult): Mounted {
	const host = document.createElement("div");
	document.body.appendChild(host);
	const stop = render(template, host);
	const view: Mounted = {
		host,
		dispose(): void {
			mounted.delete(view);
			stop();
			host.remove();
		},
	};
	mounted.add(view);
	return view;
}

/**
 * Unmount every view still in the document.
 *
 * Emptying the body is not enough for a component that holds a timer: only
 * unmounting clears it, and one left behind fires after the test file ended,
 * when there is no document any more.
 */
export function disposeAll(): void {
	for (const view of [...mounted]) view.dispose();
}

/**
 * A computed style holding exactly these values, for a stubbed
 * `getComputedStyle`.
 *
 * A real `CSSStyleDeclaration` with the values defined on it, so it is the
 * type the stub must return. jsdom computes no animations, and some of these
 * properties it does not know at all, so setting them through the style
 * would not stick.
 */
export function computedStyle(
	values: Readonly<Record<string, string>>,
): CSSStyleDeclaration {
	const style = document.createElement("div").style;
	for (const [property, value] of Object.entries(values)) {
		Object.defineProperty(style, property, { value, configurable: true });
	}
	return style;
}

/** Every portal host currently in the document. */
export function portals(): HTMLElement[] {
	return [...document.querySelectorAll<HTMLElement>("[data-nebula-portal]")];
}

/** The surface inside the one open portal, or `null`. */
export function portalContent(): HTMLElement | null {
	const host = portals()[0];
	const child = host?.firstElementChild;
	return child instanceof HTMLElement ? child : null;
}

export function press(
	key: string,
	init: KeyboardEventInit = {},
): KeyboardEvent {
	return new KeyboardEvent("keydown", { key, bubbles: true, ...init });
}

/** Let queued microtasks and a frame of timers run. */
export function tick(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 0));
}

/** An exact count, or a ceiling where the exact one is not stable. */
export type ExpectedCount = number | { readonly atMost: number };

/**
 * Run an interaction and check what it re-rendered, per kind.
 *
 * A kind left out must not re-run at all. Async interactions are awaited, so
 * what they schedule before resolving is counted too.
 */
export async function expectRerenders(
	interaction: () => void | Promise<void>,
	expected: Partial<Record<RerenderKind, ExpectedCount>>,
): Promise<void> {
	const counter = countRerenders();
	let actual: Record<RerenderKind, number>;
	try {
		await interaction();
		actual = counter.counts();
	} finally {
		counter.stop();
	}
	const wanted: Record<RerenderKind, number> = {
		effect: 0,
		memo: 0,
		slot: 0,
		list: 0,
		attribute: 0,
		property: 0,
		setup: 0,
	};
	let kind: keyof typeof wanted;
	for (kind in wanted) {
		const count = expected[kind] ?? 0;
		if (typeof count === "number") wanted[kind] = count;
		else wanted[kind] = Math.min(actual[kind], count.atMost);
	}
	expect(actual).toEqual(wanted);
}

/// <reference lib="dom" />
/**
 * What `orbitPlatform` needs of orbit, played by jsdom: every element is a
 * line of its own, in the document's order. The components believe there is
 * no DOM to ask.
 */
import type { LayerPlace, OrbitParts } from "../../src/primitives/platform.js";
import { portal } from "../../src/primitives/portal.js";

export interface PlayedOrbit extends OrbitParts {
	/** Where the layers open now are, oldest first. */
	places(): Array<LayerPlace | null>;
	/** The rows a list was scrolled to. */
	readonly revealed: string[];
	/** A mouse button goes down on this element. */
	pressOn(target: Element): void;
}

export function playOrbit(): PlayedOrbit {
	const open: Array<() => LayerPlace | null> = [];
	const byId = (id: string) => document.getElementById(id);
	const revealed: string[] = [];
	const outside = new Set<(target: Element) => void>();
	const boxOf: OrbitParts["boxOf"] = (id) => {
		const element = document.getElementById(id);
		if (element === null) return null;
		const line = [...document.querySelectorAll("*")].indexOf(element);
		return { x: 10, y: line * 2, width: 100, height: 2 };
	};
	return {
		boxOf,
		focus: (id) => byId(id)?.focus(),
		focusIn(id) {
			const first = byId(id)?.querySelector<HTMLElement>(
				"input:not([type=hidden]), button",
			);
			(first ?? byId(id))?.focus();
		},
		overlay(content, { at = () => null }) {
			// First, as orbit: what the content opens lies above it.
			open.push(at);
			const mounted = portal(content());
			return () => {
				open.splice(open.indexOf(at), 1);
				mounted.close();
			};
		},
		watchBox(id, listener) {
			listener(boxOf(id));
			return () => {};
		},
		onPressOutside(ids, listener) {
			const on = (target: Element) => {
				const inside = ids.some((id) =>
					document.getElementById(id)?.contains(target),
				);
				if (!inside) listener();
			};
			outside.add(on);
			return () => outside.delete(on);
		},
		windowSize: () => ({ width: 800, height: 600 }),
		textOf: (id) => document.getElementById(id)?.textContent ?? "",
		reveal: (id, key) => void revealed.push(String(key ?? id)),
		revealed,
		places: () => open.map((at) => at()),
		pressOn(target) {
			for (const on of [...outside]) on(target);
		},
	};
}

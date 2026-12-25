/**
 * Long lines where nothing scrolls sideways: with no DOM, rows wider than
 * their view are moved together instead, by the left and right arrows, a drag,
 * or a wheel turned sideways. A browser scrolls them by itself: `null` there.
 */

import { onMount, onUnmount, signal } from "@c9up/aurora";
import { platform } from "./platform.js";

/** The advance of a monospaced character at `text-xs`, in px. */
export const CHARACTER_WIDTH = 7.3;

export interface Sideways {
	/** The style of what holds the rows: its width, and how far it is moved. */
	style(): string;
	/** Back to the start of the lines. */
	reset(): void;
	onKey(event: KeyboardEvent): void;
	onDrag(event: Event): void;
	onWheel(event: WheelEvent): void;
}

/** `id` names the view, `width` is the longest row's, in px (reactive). */
export function sideways(id: string, width: () => number): Sideways | null {
	const { layers } = platform();
	if (layers === null) return null;
	const shift = signal(0);
	const seen = signal(0);
	let from = 0;

	const hidden = (): number => Math.max(0, width() - seen());
	const move = (to: number): void => {
		shift(Math.round(Math.min(Math.max(to, 0), hidden())));
	};

	let unwatch: (() => void) | undefined;
	onMount(() => {
		unwatch = layers.watchBox(id, (box) => {
			if (box === null || box.width === seen()) return;
			seen(box.width);
			move(shift());
		});
	});
	onUnmount(() => unwatch?.());

	return {
		style: () =>
			`width:${seen() + hidden()}px;translate:${-Math.min(shift(), hidden())}px 0px`,
		reset: () => shift(0),
		onKey(event) {
			const way =
				event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
			if (way === 0 || hidden() === 0) return;
			event.preventDefault();
			move(shift() + way * 5 * CHARACTER_WIDTH);
		},
		onDrag(event) {
			const dx = Number(Reflect.get(event, "dx"));
			if (Reflect.get(event, "phase") === "start") from = shift();
			if (Number.isFinite(dx)) move(from - dx);
		},
		onWheel: (event) => move(shift() + event.deltaX),
	};
}

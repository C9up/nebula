/**
 * Resizable — two panes with a draggable divider.
 *
 * `react-resizable-panels`, which shadcn wraps, supports arbitrarily nested
 * groups with persisted layouts and collapse-to-zero. nebula ships the case
 * that covers almost every use of it: two panes, one handle. Nesting two of
 * these gets a three-pane layout, which is where the demand stops.
 *
 * The split is one number — the first pane's percentage — driving both panes
 * through `flex-basis`. One source of truth means the two can never disagree,
 * which is the failure mode of tracking a size per pane.
 *
 * Pointer capture on the handle is what keeps the drag alive when the pointer
 * outruns it, which it will: the handle is a few pixels wide and the pointer
 * moves faster than layout. Without capture the drag drops the moment the
 * cursor leaves.
 *
 * The handle is also a real `separator` with `aria-valuenow`, and arrow keys
 * move it. A resizable layout reachable only by dragging is unusable by
 * keyboard, and this is the whole of what it takes to fix that.
 */

import {
	component,
	createContext,
	html,
	inject,
	provide,
	signal,
} from "@c9up/aurora";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { platform } from "../primitives/platform.js";

const KEYBOARD_STEP = 5;

interface ResizableApi {
	readonly rootId: string;
	readonly horizontal: boolean;
	readonly min: number;
	readonly max: number;
	readonly size: () => number;
	setSize(percent: number): void;
	/**
	 * Claim a position: the FIRST panel is the one the size applies to. Its
	 * `defaultSize` stands in for the group's when the group has none.
	 */
	claimPanel(defaultSize: number | undefined): number;
}

const ResizableContext = createContext<ResizableApi>("ResizablePanelGroup");

export interface ResizablePanelGroupProps {
	direction?: "horizontal" | "vertical";
	/** shadcn's name for `direction`, which it takes over when both are given. */
	orientation?: "horizontal" | "vertical";
	/** First pane's share at first render, in percent. Default `50`. */
	defaultSize?: number;
	minSize?: number;
	maxSize?: number;
	onResize?: (percent: number) => void;
	class?: Reactive<string>;
	children?: Parts;
}

export const ResizablePanelGroup = component<ResizablePanelGroupProps>(
	(props) => {
		const horizontal = (props.orientation ?? props.direction) !== "vertical";
		const min = props.minSize ?? 10;
		const max = props.maxSize ?? 90;
		const size = signal(clamp(props.defaultSize ?? 50, min, max));
		const rootId = uid("resizable");
		let panels = 0;

		function setSize(percent: number): void {
			const next = clamp(percent, min, max);
			size(next);
			props.onResize?.(next);
		}

		provide<ResizableApi>(ResizableContext, {
			rootId,
			horizontal,
			min,
			max,
			size: () => size(),
			setSize,
			claimPanel(defaultSize) {
				panels += 1;
				if (
					panels === 1 &&
					props.defaultSize === undefined &&
					defaultSize !== undefined
				) {
					size(clamp(defaultSize, min, max));
				}
				return panels;
			},
		});

		return html`<div
			data-slot="resizable-panel-group"
			id="${rootId}"
			data-direction="${horizontal ? "horizontal" : "vertical"}"
			aria-orientation="${horizontal ? "horizontal" : "vertical"}"
			class="${() =>
				cn(
					"flex h-full w-full aria-[orientation=vertical]:flex-col",
					read(props.class),
				)}"
		>${props.children?.()}</div>`;
	},
);

export interface ResizablePanelProps {
	children?: Slot;
	/**
	 * This pane's share at first render, in percent, as shadcn sets it on the
	 * panel: `50` or `"50%"`. Read on the first panel only, when the group
	 * sets no `defaultSize`; the second takes the rest.
	 */
	defaultSize?: number | `${number}%`;
	class?: Reactive<string>;
}

/**
 * One pane.
 *
 * NAMED DEVIATION — two panes, not n. Upstream's `react-resizable-panels`
 * distributes a size array across any number of panels and persists it;
 * `ResizablePanelGroup` here holds ONE split, so the first panel takes the
 * share and the second takes the rest. The parts are upstream's so a layout
 * written against them reads the same; a third panel would simply have no
 * share of its own.
 *
 * The share is written through the CSSOM (`.style`), never as a `style`
 * attribute: a Content-Security-Policy without `'unsafe-inline'` blocks the
 * attribute, and the CSSOM is not subject to it. A property is not written by
 * the server, so until hydration both panes carry `flex-1` and split the room
 * evenly — the right layout for the default share, and never a collapsed one.
 */
export const ResizablePanel = component<ResizablePanelProps>((props) => {
	const group = inject(ResizableContext);
	const first = group.claimPanel(percentOf(props.defaultSize)) === 1;
	return html`<div
		data-slot="resizable-panel"
		class="${() => cn("flex-1 overflow-hidden", read(props.class))}"
		.style="${() => (first ? `flex: 0 0 ${group.size()}%` : "")}"
	>${slot(props.children)}</div>`;
});

export interface ResizableHandleProps {
	/** Show the grip dots. */
	withHandle?: boolean;
	/** The separator's accessible name. Default `"Resize panes"`. */
	label?: string;
	class?: Reactive<string>;
}

/**
 * The divider.
 *
 * `role="separator"` with `aria-valuenow`, and it takes focus: the arrows,
 * Home and End move it. A drag handle that only answers to a pointer is not
 * reachable at all for a keyboard user, and there is no other way to resize.
 */
export const ResizableHandle = component<ResizableHandleProps>((props) => {
	const group = inject(ResizableContext);

	function percentAt(event: PointerEvent): number | null {
		const root = document.getElementById(group.rootId);
		if (root === null) return null;
		const rect = root.getBoundingClientRect();
		const span = group.horizontal ? rect.width : rect.height;
		if (span === 0) return null;
		const offset = group.horizontal
			? event.clientX - rect.left
			: event.clientY - rect.top;
		return (offset / span) * 100;
	}

	const { layers } = platform();
	/** Without a DOM: the share as the drag starts, and what it is of. */
	let start = 0;
	let span = 0;
	function onPan(event: Event): void {
		const read = (key: string): unknown => Reflect.get(event, key);
		if (read("phase") === "start") {
			start = group.size();
			layers?.watchBox(group.rootId, (box) => {
				if (box !== null) span = group.horizontal ? box.width : box.height;
			})();
		}
		const moved = Number(read(group.horizontal ? "dx" : "dy"));
		if (span > 0 && Number.isFinite(moved))
			group.setSize(start + (moved / span) * 100);
	}

	function onPointerDown(event: PointerEvent): void {
		const target = event.currentTarget;
		if (!(target instanceof HTMLElement)) return;
		event.preventDefault();
		target.setPointerCapture(event.pointerId);

		const onMove = (move: PointerEvent): void => {
			const percent = percentAt(move);
			if (percent !== null) group.setSize(percent);
		};
		const onUp = (): void => {
			target.releasePointerCapture(event.pointerId);
			target.removeEventListener("pointermove", onMove);
			target.removeEventListener("pointerup", onUp);
			target.removeEventListener("pointercancel", onUp);
		};

		target.addEventListener("pointermove", onMove);
		target.addEventListener("pointerup", onUp);
		target.addEventListener("pointercancel", onUp);
	}

	function onKeyDown(event: KeyboardEvent): void {
		const back = group.horizontal ? "ArrowLeft" : "ArrowUp";
		const forward = group.horizontal ? "ArrowRight" : "ArrowDown";

		if (event.key === back) {
			event.preventDefault();
			group.setSize(group.size() - KEYBOARD_STEP);
		} else if (event.key === forward) {
			event.preventDefault();
			group.setSize(group.size() + KEYBOARD_STEP);
		} else if (event.key === "Home") {
			event.preventDefault();
			group.setSize(group.min);
		} else if (event.key === "End") {
			event.preventDefault();
			group.setSize(group.max);
		}
	}

	return html`<div
		data-slot="resizable-handle"
		role="separator"
		tabindex="0"
		aria-orientation="${group.horizontal ? "vertical" : "horizontal"}"
		aria-valuemin="${group.min}"
		aria-valuemax="${group.max}"
		aria-valuenow="${() => Math.round(group.size())}"
		aria-label="${props.label ?? "Resize panes"}"
		class="${() =>
			cn(
				"relative flex w-px items-center justify-center bg-border ring-offset-background after:absolute after:inset-y-0 after:left-1/2 after:w-1 after:-translate-x-1/2 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden aria-[orientation=horizontal]:h-px aria-[orientation=horizontal]:w-full aria-[orientation=horizontal]:after:left-0 aria-[orientation=horizontal]:after:h-1 aria-[orientation=horizontal]:after:w-full aria-[orientation=horizontal]:after:translate-x-0 aria-[orientation=horizontal]:after:-translate-y-1/2 [&[aria-orientation=horizontal]>div]:rotate-90",
				// The panes are sized by flex here, so the handle must not shrink;
				// the cursor says which way it drags.
				group.horizontal
					? "shrink-0 cursor-col-resize"
					: "shrink-0 cursor-row-resize",
				// The room to take hold of it, which `after:` gives in a browser.
				layers !== null &&
					(group.horizontal
						? "z-10 -mx-1 w-[9px] bg-transparent"
						: "z-10 -my-1 h-[9px] bg-transparent aria-[orientation=horizontal]:h-[9px]"),
				read(props.class),
			)}"
		@pointerdown="${layers === null ? onPointerDown : undefined}"
		@pan="${layers === null ? undefined : onPan}"
		@keydown="${onKeyDown}"
	>${
		layers === null
			? null
			: html`<div class="${group.horizontal ? "absolute inset-y-0 left-1 w-px bg-border" : "absolute inset-x-0 top-1 h-px bg-border"}"></div>`
	}${
		props.withHandle === true
			? html`<div class="z-10 flex h-6 w-1 shrink-0 rounded-lg bg-border"></div>`
			: null
	}</div>`;
});

function percentOf(
	size: number | `${number}%` | undefined,
): number | undefined {
	if (size === undefined || typeof size === "number") return size;
	const value = Number.parseFloat(size);
	return Number.isFinite(value) ? value : undefined;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), max);
}

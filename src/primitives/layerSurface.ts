/**
 * What `floatingSurface` does, where there is no DOM (an app drawn by orbit):
 * a panel shown beside an element, closed by a press elsewhere, with the focus
 * handed in and back. The components call it first, and `floatingSurface` when
 * it answers false.
 */
import {
	effect,
	onMount,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import { type Placement, type Rect, resolvePosition } from "./floating.js";
import { type LayerPlace, type Layers, platform } from "./platform.js";

/** The `id`s a press is inside of, for each open layer, oldest first. */
const open: string[][] = [];

/**
 * A panel opened from one of the open layers is part of them: a press in it
 * closes none of those below. Returns what ends that.
 */
export function insideOpenLayers(panelId: string): () => void {
	const below = [...open];
	for (const ids of below) ids.push(panelId);
	return () => {
		for (const ids of below) ids.splice(ids.indexOf(panelId), 1);
	};
}

/** Call `onPress` on a press outside of `ids` and of what opens above. */
export function closeOutside(
	layers: Layers,
	panelId: string,
	triggerId: string,
	onPress: () => void,
): () => void {
	const release = insideOpenLayers(panelId);
	const ids = [triggerId, panelId];
	open.push(ids);
	const stop = layers.onPressOutside(ids, onPress);
	return () => {
		stop();
		open.splice(open.indexOf(ids), 1);
		release();
	};
}

/**
 * Whether an element came under a resting mouse, by a scroll: the keyboard
 * walks the list then, and the mouse must not take the focus back.
 */
export function slidUnderMouse(event: unknown): boolean {
	return (
		typeof event === "object" &&
		event !== null &&
		"moved" in event &&
		event.moved === false
	);
}

export interface BesideOptions {
	anchorId: string;
	panelId: string;
	placement: Placement;
	offset: number;
	alignOffset?: number;
	/** As wide as the anchor. */
	matchWidth?: boolean;
	/** The panel scrolls when the window is too short for it. */
	scrolls?: boolean;
	content: () => TemplateResult;
	/** The panel is laid out: it can take the focus. */
	onShown: () => void;
}

/** Show a panel beside an element, and keep it there; returns what hides it. */
export function showBeside(layers: Layers, options: BesideOptions): () => void {
	const at = signal<LayerPlace | null>(null);
	const anchor = signal<Rect | null>(null);
	const panel = signal<Rect | null>(null);
	const hide = layers.open(options.content, { at: () => at() });
	let shown = false;
	const stops = [
		layers.watchBox(options.anchorId, (box) => void anchor(box)),
		layers.watchBox(options.panelId, (box) => {
			panel(box);
			if (box === null || shown) return;
			shown = true;
			options.onShown();
		}),
		effect(() => {
			const [from, box] = [anchor(), panel()];
			if (from === null || box === null) return;
			const to = resolvePosition(from, box, layers.windowSize(), {
				placement: options.placement,
				offset: options.offset,
				alignOffset: options.alignOffset,
			});
			at({
				x: to.x,
				y: to.y,
				...(options.scrolls === true ? { maxHeight: to.availableHeight } : {}),
				...(options.matchWidth === true ? { width: from.width } : {}),
			});
		}),
	];
	return () => {
		for (const stop of stops) stop();
		hide();
	};
}

export interface LayerSurfaceOptions extends Omit<BesideOptions, "anchorId"> {
	/** The `id` of what the panel lies beside, read on each open. */
	anchor: () => string;
	/** What the focus goes back to, and a press on which is no press outside. */
	triggerId: string;
	open: () => boolean;
	onClose: () => void;
	onClosed?: () => void;
}

/** Call from a component's setup; false in a browser, where it does nothing. */
export function layerSurface(options: LayerSurfaceOptions): boolean {
	const { layers } = platform();
	if (layers === null) return false;
	followOpen(options.open, () => {
		// Pressed elsewhere: the focus is what was pressed, not the trigger.
		let left = false;
		const release = closeOutside(
			layers,
			options.panelId,
			options.triggerId,
			() => {
				left = true;
				options.onClose();
				left = false;
			},
		);
		const remove = showBeside(layers, {
			...options,
			anchorId: options.anchor(),
		});
		return () => {
			options.onClosed?.();
			release();
			remove();
			if (!left) platform().focus(options.triggerId);
		};
	});
	return true;
}

/** Run `show` each time `open` turns true, and what it returned when it ends. */
export function followOpen(open: () => boolean, show: () => () => void): void {
	onMount(() => {
		let hide: (() => void) | null = null;
		const close = () => {
			hide?.();
			hide = null;
		};
		const stop = effect(() => {
			const now = open();
			untrack(() => {
				if (!now) close();
				else if (hide === null) hide = show();
			});
		});
		return () => {
			stop();
			close();
		};
	});
}

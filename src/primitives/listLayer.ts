/**
 * Select's list where there is no DOM (an app drawn by orbit). It stays laid
 * out while closed, unseen, as the browser's closed copy stays mounted: the
 * options exist, and are measured before the list shows.
 */
import {
	effect,
	onMount,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import { type Placement, type Rect, resolvePosition } from "./floating.js";
import { buildWith, closeOutside, followOpen } from "./layerSurface.js";
import {
	type LayerPlace,
	type Layers,
	platform,
	shownBox,
} from "./platform.js";

/** Radix's `CONTENT_MARGIN`: the gap kept to the window's edges. */
const MARGIN = 10;

export interface ListLayerOptions {
	triggerId: string;
	/** The value shown in the trigger, which the option's text lies on. */
	valueId: string;
	listId: string;
	open: () => boolean;
	onClose: () => void;
	content: () => TemplateResult;
	/** The option to open on, and its text. */
	chosen: () => { id: string; textId: string } | undefined;
	/** Have that option built: a long list holds only those in view. */
	build: () => void;
	/** Beside the trigger; without it, over it with the chosen option on it. */
	beside?: { placement: Placement; offset: number };
}

/** Where the chosen option is in the list, before anything is clipped. */
interface Measured {
	readonly list: Rect;
	/** From the trigger's left edge to the list's. */
	readonly dx: number;
	/** From the list's top to the option's middle. */
	readonly middle: number;
	readonly rowHeight: number;
}

/** Call from a component's setup; false in a browser, where it does nothing. */
export function listLayer(options: ListLayerOptions): boolean {
	const { layers } = platform();
	if (layers === null) return false;
	const at = signal<LayerPlace | null>(null);

	onMount(() =>
		layers.open(
			() =>
				buildWith(() => (options.open() ? "open" : "closed"), options.content),
			{ at: () => at() },
		),
	);
	followOpen(options.open, () => {
		at(null);
		let left = false;
		const anchor = signal<Rect | null>(null);
		const measured = signal<Measured | null>(null);
		const chosen = options.chosen()?.id;
		// Once: shown, the list has the size it was given.
		const look = () => {
			const list = boxOf(layers, options.listId);
			if (list === null || untrack(() => measured()) !== null) return;
			if (chosen !== undefined && boxOf(layers, chosen) === null) return;
			measured(measure(layers, options, list));
		};
		options.build();
		const stops = [
			layers.watchBox(
				options.triggerId,
				(box) => void anchor(box && shownBox(box)),
			),
			layers.watchBox(options.listId, look),
			...(chosen === undefined ? [] : [layers.watchBox(chosen, look)]),
			effect(() => {
				const [from, list] = [anchor(), measured()];
				if (from === null || list === null) return;
				at(
					options.beside === undefined
						? over(from, list, layers.windowSize())
						: beside(from, list.list, layers.windowSize(), options.beside),
				);
			}),
			closeOutside(layers, options.listId, options.triggerId, () => {
				left = true;
				options.onClose();
				left = false;
			}),
		];
		platform().focus(chosen ?? options.listId);
		return () => {
			for (const stop of stops) stop();
			const last = untrack(() => at());
			at(last && { ...last, leaving: true });
			if (!left) platform().focus(options.triggerId);
		};
	});
	return true;
}

function boxOf(layers: Layers, id: string): Rect | null {
	let found: Rect | null = null;
	layers.watchBox(id, (box) => {
		found = box && shownBox(box);
	})();
	return found;
}

function measure(
	layers: Layers,
	{ triggerId, valueId, chosen }: ListLayerOptions,
	list: Rect,
): Measured {
	const option = chosen();
	const row = option ? boxOf(layers, option.id) : null;
	const text = option ? boxOf(layers, option.textId) : null;
	const [trigger, value] = [boxOf(layers, triggerId), boxOf(layers, valueId)];
	return {
		list,
		dx: text && trigger && value ? value.x - trigger.x - (text.x - list.x) : 0,
		middle: row ? row.y - list.y + row.height / 2 : 0,
		rowHeight: row?.height ?? 0,
	};
}

/** Radix's item-aligned position: the option's text on the trigger's value. */
function over(
	trigger: Rect,
	{ list, dx, middle, rowHeight }: Measured,
	window: { width: number; height: number },
): LayerPlace {
	const width = Math.max(list.width, trigger.width - dx);
	const lowest = window.height - MARGIN;
	const ideal = trigger.y + trigger.height / 2 - middle;
	// Cut by an edge, the list still shows five options.
	const least = Math.min(list.height, rowHeight * 5);
	const top = Math.max(MARGIN, Math.min(ideal, lowest - least));
	const bottom = Math.min(lowest, Math.max(ideal + list.height, top + least));
	return {
		x: Math.max(
			MARGIN,
			Math.min(trigger.x + dx, window.width - MARGIN - width),
		),
		y: top,
		width,
		...(bottom - top < list.height ? { maxHeight: bottom - top } : {}),
	};
}

function beside(
	trigger: Rect,
	list: Rect,
	window: { width: number; height: number },
	options: { placement: Placement; offset: number },
): LayerPlace {
	const width = Math.max(list.width, trigger.width);
	const to = resolvePosition(trigger, { ...list, width }, window, options);
	const height = Math.min(list.height, to.availableHeight);
	return {
		x: to.x,
		// Measured whole: shortened, it still touches the trigger's side.
		y: to.side === "top" ? trigger.y - options.offset - height : to.y,
		width,
		maxHeight: to.availableHeight,
	};
}

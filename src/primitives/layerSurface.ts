/**
 * What `floatingSurface` does, where there is no DOM (an app drawn by orbit):
 * a panel shown beside an element, closed by a press elsewhere, with the focus
 * handed in and back. The components call it first, and `floatingSurface` when
 * it answers false.
 */
import {
	effect,
	html,
	onMount,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import { type Placement, type Rect, resolvePosition } from "./floating.js";
import {
	type LayerPlace,
	type Layers,
	platform,
	shownBox,
} from "./platform.js";

interface OpenLayer {
	/** The `id`s a press is inside of. */
	readonly ids: string[];
	/** It stays on a press outside, and so does what lies below it. */
	readonly stays: boolean;
}

type LayerState = () => "open" | "closed";

/** Of the layer whose content is being built. */
let building: LayerState | undefined;

/**
 * The `data-state` of a layer's panel and backdrop, which their motion hangs
 * on. Read it as the content is built. None in a browser: the surfaces write
 * the attribute themselves there.
 */
export function layerState(): LayerState | undefined {
	return building;
}

/** Build a layer's content, which `layerState` tells of `state`. */
export function buildWith(
	state: LayerState,
	content: () => TemplateResult,
): TemplateResult {
	const outer = building;
	building = state;
	try {
		return content();
	} finally {
		building = outer;
	}
}

/** Show a layer; what is returned closes it, its exit playing. */
export function openLayer(
	layers: Layers,
	name: string,
	content: () => TemplateResult,
	at?: () => LayerPlace | null,
): () => void {
	const state = signal<"open" | "closed">("open");
	const close = layers.open(() => buildWith(() => state(), content), {
		...(at === undefined ? {} : { at }),
		name,
	});
	return () => {
		state("closed");
		close();
	};
}

/** Call `run` once the exit an element is about to start has played. */
export function afterExit(
	layers: Layers,
	id: string,
	run: () => void,
): () => void {
	if (layers.afterExit !== undefined) return layers.afterExit(id, run);
	run();
	return () => {};
}

/**
 * A toast's row, by its `data-state`: it makes room and gives it back, while
 * the toast in it fades. The gap to the next one is inside, so it goes along.
 */
export const DRAWN_ROW =
	"w-full data-open:animate-accordion-down data-closed:animate-accordion-up";

export interface Section {
	/** Still true while its exit plays. */
	shown: () => boolean;
	/**
	 * It opened or closed since it was built. Before that nothing plays: one
	 * open at first render is there at once.
	 */
	moved: () => boolean;
}

/**
 * A section that opens and closes in the page, where there is no DOM; null in
 * a browser. Call from a component's setup.
 */
export function layerSection(id: string, open: () => boolean): Section | null {
	const { layers } = platform();
	if (layers === null) return null;
	const shown = signal(untrack(open));
	const moved = signal(false);
	onMount(() => {
		let forget = () => {};
		// The first run only subscribes.
		let first = true;
		const stop = effect(() => {
			const now = open();
			if (first) {
				first = false;
				return;
			}
			untrack(() => {
				forget();
				moved(true);
				if (now) shown(true);
				else forget = afterExit(layers, id, () => shown(false));
			});
		});
		return () => {
			stop();
			forget();
		};
	});
	return { shown: () => shown(), moved: () => moved() };
}

/** Oldest first. */
const open: OpenLayer[] = [];

/**
 * A panel opened from one of the open layers is part of them: a press in it
 * closes none of those below. Returns what ends that.
 */
export function insideOpenLayers(panelId: string): () => void {
	const below = open.map(({ ids }) => ids);
	for (const ids of below) ids.push(panelId);
	return () => {
		for (const ids of below) ids.splice(ids.indexOf(panelId), 1);
	};
}

/**
 * Call `onPress` on a press outside of the panel, of its trigger and of what
 * opens above. Without `onPress` the layer stays, and holds those below.
 */
export function closeOutside(
	layers: Layers,
	panelId: string,
	triggerId: string | null,
	onPress?: () => void,
): () => void {
	const release = insideOpenLayers(panelId);
	const ids = triggerId === null ? [panelId] : [triggerId, panelId];
	const layer: OpenLayer = { ids, stays: onPress === undefined };
	open.push(layer);
	const stop = layers.onPressOutside(ids, () => {
		if (!open.slice(open.indexOf(layer)).some(({ stays }) => stays))
			onPress?.();
	});
	return () => {
		stop();
		open.splice(open.indexOf(layer), 1);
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
	/** The `id` of what the panel lies beside, or a place in the window. */
	anchor: string | Rect;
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
	const { anchor: given } = options;
	const anchor = signal<Rect | null>(typeof given === "string" ? null : given);
	const panel = signal<Rect | null>(null);
	const hide = openLayer(layers, options.panelId, options.content, () => at());
	let shown = false;
	const stops = [
		typeof given === "string"
			? layers.watchBox(given, (box) => void anchor(box && shownBox(box)))
			: () => {},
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
				...(options.scrolls === true
					? {
							maxHeight: to.availableHeight,
							// What `floatingSurface` writes on the panel.
							vars: {
								"--nebula-available-height": `${Math.round(to.availableHeight)}px`,
							},
						}
					: {}),
				...(options.matchWidth === true ? { width: from.width } : {}),
			});
		}),
	];
	return () => {
		for (const stop of stops) stop();
		hide();
	};
}

export interface LayerSurfaceOptions extends Omit<BesideOptions, "anchor"> {
	/** Read on each open. */
	anchor: () => string | Rect;
	/**
	 * What the focus goes back to, and a press on which is no press outside.
	 * Without one the platform gives it back to what had it.
	 */
	triggerId: string | null;
	/** What the focus goes back to instead, read on each close; null: nothing. */
	returnTo?: () => string | null;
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
			anchor: options.anchor(),
		});
		return () => {
			options.onClosed?.();
			release();
			remove();
			const to = options.returnTo ? options.returnTo() : options.triggerId;
			if (!left && to !== null) platform().focus(to);
		};
	});
	return true;
}

export interface ModalLayerOptions {
	/** What the focus stays in, and a press outside of which closes. */
	panelId: string;
	/** Null when nothing opens it: the platform gives the focus back itself. */
	triggerId: string | null;
	/** Where the focus goes first, instead of the first thing that takes it. */
	initialId?: string;
}

/**
 * `modalSurface` without a DOM. The panel's `aria-modal` is what keeps the
 * keyboard and a screen reader in it. Call from a component's setup.
 */
export function modalLayer(
	{ panelId, triggerId, initialId }: ModalLayerOptions,
	options: {
		open: () => boolean;
		onClose: (reason: "escape" | "outside-pointer") => void;
		content: () => TemplateResult;
		dismissOnOutside?: boolean;
		dismissOnEscape?: boolean;
	},
): boolean {
	const { layers } = platform();
	if (layers === null) return false;
	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key !== "Escape" || options.dismissOnEscape === false) return;
		event.preventDefault();
		event.stopPropagation();
		options.onClose("escape");
	};
	followOpen(options.open, () => {
		const release = closeOutside(
			layers,
			panelId,
			null,
			options.dismissOnOutside === false
				? undefined
				: () => options.onClose("outside-pointer"),
		);
		const remove = openLayer(
			layers,
			panelId,
			() =>
				html`<div class="fixed inset-0" @keydown="${onKeyDown}">${options.content()}</div>`,
		);
		if (initialId === undefined) layers.focusIn(panelId);
		else platform().focus(initialId);
		return () => {
			release();
			remove();
			if (triggerId !== null) platform().focus(triggerId);
		};
	});
	return true;
}

/**
 * A panel's own class where there is no DOM: orbit rounds a box's corners all
 * alike or not at all, so a footer rounded at the bottom is cut by its panel.
 */
export function clippedPanel(): string {
	return platform().layers === null ? "" : "overflow-hidden";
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

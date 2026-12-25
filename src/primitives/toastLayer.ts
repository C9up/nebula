/**
 * Where toasts show when there is no DOM (an app drawn by orbit): a layer in
 * a corner of the window, as tall as what it holds.
 */
import { signal, type TemplateResult } from "@c9up/aurora";
import { followOpen, insideOpenLayers, openLayer } from "./layerSurface.js";
import { platform } from "./platform.js";

/** `max-w-sm`, and what is left between the region and the window's edges. */
const WIDTH = 384;
const MARGIN = 16;

export interface ToastLayerOptions {
	/** The `id` of the content's root. */
	id: string;
	/** There is something to show (reactive). */
	shown: () => boolean;
	content: () => TemplateResult;
	onClosed?: () => void;
	/** Default: the bottom right. */
	x?: "left" | "center" | "right";
	y?: "top" | "bottom";
	/** Default 384. */
	width?: number;
	/** From the window's edges. Default 16. */
	margin?: number;
	/**
	 * The content places its toasts itself, over the edge it is on: the layer
	 * is that edge, with no height.
	 */
	stacked?: boolean;
}

/** Call from a component's setup: the layer closes with it. */
export function toastLayer(options: ToastLayerOptions): void {
	const { id, x = "right", y = "bottom", margin = MARGIN } = options;
	const { layers } = platform();
	if (layers === null) return;
	const height = signal<number | null>(null);
	followOpen(options.shown, () => {
		// A press on a toast closes nothing of what is open.
		const leave = insideOpenLayers(id);
		const hide = openLayer(layers, id, options.content, () => {
			const tall = options.stacked === true ? 0 : height();
			if (tall === null) return null;
			const window = layers.windowSize();
			const width = Math.min(options.width ?? WIDTH, window.width - 2 * margin);
			const room = window.width - width;
			return {
				x: { left: margin, center: room / 2, right: room - margin }[x],
				y: y === "top" ? margin : window.height - tall - margin,
				width,
			};
		});
		const stop = layers.watchBox(id, (box) => {
			if (box !== null) height(box.height);
		});
		return () => {
			stop();
			hide();
			leave();
			height(null);
			options.onClosed?.();
		};
	});
}

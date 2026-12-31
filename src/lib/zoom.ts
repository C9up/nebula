/**
 * The arithmetic of an image that zooms inside a frame.
 *
 * Pure functions, no DOM. The view is a `Viewport` applied to a box that fills
 * the frame, from its top-left corner: `screen = local * zoom + (x, y)`. The
 * image is letterboxed in that box (`object-fit: contain`), so what must stay
 * in the frame is the painted picture, not the box.
 */

import {
	type Box,
	clamp,
	type Point,
	type Size,
	type Viewport,
	zoomAround,
} from "./canvasGeometry.js";

/** The whole image: what scale 1 shows. */
export const WHOLE: Viewport = { x: 0, y: 0, zoom: 1 };

/**
 * Where `object-fit: contain` paints a picture of `natural` size in `frame`.
 * The whole frame while either size is unknown.
 */
export function containBox(frame: Size, natural: Size): Box {
	if (natural.width <= 0 || natural.height <= 0)
		return { x: 0, y: 0, ...frame };
	const ratio = Math.min(
		frame.width / natural.width,
		frame.height / natural.height,
	);
	const width = natural.width * ratio;
	const height = natural.height * ratio;
	return {
		x: (frame.width - width) / 2,
		y: (frame.height - height) / 2,
		width,
		height,
	};
}

/**
 * The nearest view the frame accepts: a scale from 1 to `maxScale`, and on each
 * axis a picture larger than the frame covers it, a smaller one sits centred.
 */
export function boundView(
	view: Viewport,
	frame: Size,
	natural: Size,
	maxScale: number,
): Viewport {
	const zoom = clamp(view.zoom, 1, Math.max(1, maxScale));
	const picture = containBox(frame, natural);
	const axis = (
		offset: number,
		start: number,
		length: number,
		room: number,
	): number => {
		const scaled = length * zoom;
		if (scaled <= room) return (room - scaled) / 2 - start * zoom;
		return clamp(offset, room - (start + length) * zoom, -start * zoom);
	};
	return {
		x: axis(view.x, picture.x, picture.width, frame.width),
		y: axis(view.y, picture.y, picture.height, frame.height),
		zoom,
	};
}

/** Scale by `factor` around a point of the frame, then keep the bounds. */
export function zoomView(
	view: Viewport,
	factor: number,
	point: Point,
	frame: Size,
	natural: Size,
	maxScale: number,
): Viewport {
	return boundView(
		zoomAround(view, factor, point, 1, Math.max(1, maxScale)),
		frame,
		natural,
		maxScale,
	);
}

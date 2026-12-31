/**
 * QrCode — a text to scan with a phone.
 *
 * No shadcn equivalent. The symbol is computed by `lib/qr.ts`, which needs no
 * DOM, so the server draws it too.
 *
 * Its colours are written into the SVG rather than taken from the theme, and
 * kept under forced colours: scanners expect dark modules on a light ground,
 * with a quiet zone around them, whatever the page looks like.
 */

import { component, html, memo } from "@c9up/aurora";
import { cn } from "../lib/cn.js";
import { type Reactive, read } from "../lib/props.js";
import { encodeQr, type QrLevel, type QrMatrix } from "../lib/qr.js";

/** The margin the standard asks around the symbol, in modules. */
const QUIET = 4;

/** One path for every dark module, a run of a row at a time. */
function pathOf({ size, isDark }: QrMatrix): string {
	let path = "";
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			if (!isDark(x, y)) continue;
			const start = x;
			while (isDark(x + 1, y)) x++;
			const width = x - start + 1;
			path += `M${start + QUIET} ${y + QUIET}h${width}v1h-${width}z`;
		}
	}
	return path;
}

export interface QrCodeProps {
	/** What the code says. One too long for the level throws. */
	value: Reactive<string>;
	/** The accessible name: what scanning it does. */
	label: Reactive<string>;
	/** Error correction. Default `"M"`. */
	level?: Reactive<QrLevel>;
	/** Sizes it; `size-40` by default. */
	class?: Reactive<string>;
}

export const QrCode = component<QrCodeProps>((props) => {
	const drawn = memo(() => {
		const matrix = encodeQr(read(props.value), { level: read(props.level) });
		return { side: matrix.size + QUIET * 2, path: pathOf(matrix) };
	});
	// `width` and `height` hold the size until the stylesheet is there.
	return html`<svg
		data-slot="qr-code"
		role="img"
		aria-label="${() => read(props.label)}"
		viewBox="${() => `0 0 ${drawn().side} ${drawn().side}`}"
		width="160"
		height="160"
		shape-rendering="crispEdges"
		class="${() => cn("size-40 shrink-0 forced-color-adjust-none", read(props.class))}"
	><rect width="100%" height="100%" fill="#ffffff"></rect><path fill="#000000" d="${() => drawn().path}"></path></svg>`;
});

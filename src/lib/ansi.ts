/**
 * ANSI escape codes of a terminal's output, read into styled runs of text.
 *
 *   parseAnsi("\x1b[1;31merror\x1b[0m: not found")
 *   // [{ text: "error", fg: 1, bold: true }, { text: ": not found" }]
 *
 * The colours become classes, never a `style` attribute, so a page under a
 * Content-Security-Policy without `'unsafe-inline'` shows them: the 16 base
 * colours follow the theme (lighter in dark mode), the 240 extended ones are
 * the xterm palette (`lib/ansiPalette.ts`), and an RGB colour takes the
 * nearest of those. Bold, dim, italic, underline, strike-through and inverse
 * are read; every other sequence (cursor moves, erasing, titles, links) is
 * dropped, so the text keeps only what a reader sees.
 *
 * A carriage return rewrites its line, as a progress bar does: only what
 * follows the last one is kept. A style does not run on into the next line;
 * each line is read on its own.
 */

import { ANSI_BACKGROUND, ANSI_TEXT } from "./ansiPalette.js";

/** A style: colours are palette indexes, 0 to 255. */
export interface AnsiStyle {
	fg?: number;
	bg?: number;
	bold?: boolean;
	dim?: boolean;
	italic?: boolean;
	underline?: boolean;
	strike?: boolean;
	inverse?: boolean;
}

/** A run of text in one style. */
export interface AnsiSpan extends AnsiStyle {
	text: string;
}

// ESC, then a CSI (`[` … final byte), an OSC (`]` … BEL or ST), or one byte.
const ESCAPE =
	// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI codes start with ESC.
	/\u001b(?:\[([0-?]*)[ -/]*([@-~])|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-Z\\-_])/g;

/** What a terminal leaves on screen: the text after the last carriage return. */
function lastWrite(text: string): string {
	const line = text.endsWith("\r") ? text.slice(0, -1) : text;
	const at = line.lastIndexOf("\r");
	return at === -1 ? line : line.slice(at + 1);
}

/** The text without its escape codes. */
export function stripAnsi(text: string): string {
	return lastWrite(text).replace(ESCAPE, "");
}

const CUBE = [0, 95, 135, 175, 215, 255] as const;

/** The nearest palette colour of an RGB one: the cube or the greys. */
export function rgbToAnsi(red: number, green: number, blue: number): number {
	const level = (value: number): number => {
		let best = 0;
		for (let index = 1; index < CUBE.length; index++) {
			if (
				Math.abs((CUBE[index] ?? 0) - value) <
				Math.abs((CUBE[best] ?? 0) - value)
			)
				best = index;
		}
		return best;
	};
	const [r, g, b] = [level(red), level(green), level(blue)];
	const cube = [CUBE[r] ?? 0, CUBE[g] ?? 0, CUBE[b] ?? 0];
	const grey = Math.min(
		23,
		Math.max(0, Math.round(((red + green + blue) / 3 - 8) / 10)),
	);
	const shade = 8 + grey * 10;
	const distance = (x: number, y: number, z: number): number =>
		(x - red) ** 2 + (y - green) ** 2 + (z - blue) ** 2;
	return distance(shade, shade, shade) <
		distance(cube[0] ?? 0, cube[1] ?? 0, cube[2] ?? 0)
		? 232 + grey
		: 16 + 36 * r + 6 * g + b;
}

const clampColour = (value: number): number | undefined =>
	Number.isInteger(value) && value >= 0 && value <= 255 ? value : undefined;

/** Apply one SGR sequence (`1;31`, `38;5;208`, `38:2::255:0:0`) to a style. */
function applySgr(style: AnsiStyle, parameters: string): AnsiStyle {
	let next: AnsiStyle = { ...style };
	const list = parameters === "" ? ["0"] : parameters.split(";");
	/** An extended colour, from `5;n` or `2;r;g;b`. */
	const extended = (values: readonly number[]): number | undefined => {
		if (values[0] === 5) return clampColour(values[1] ?? -1);
		if (values[0] === 2) {
			// `38:2::r:g:b` carries a colour space id first: take the last three.
			const [red, green, blue] = values.slice(-3);
			if (
				values.length < 4 ||
				red === undefined ||
				green === undefined ||
				blue === undefined
			)
				return undefined;
			return rgbToAnsi(red, green, blue);
		}
		return undefined;
	};
	for (let index = 0; index < list.length; index++) {
		const parameter = list[index] ?? "";
		if (parameter.includes(":")) {
			const values = parameter
				.split(":")
				.map((value) => (value === "" ? 0 : Number(value)));
			const code = values[0];
			if (code === 38) next.fg = extended(values.slice(1));
			else if (code === 48) next.bg = extended(values.slice(1));
			else if (code === 4) next.underline = (values[1] ?? 1) > 0;
			continue;
		}
		const code = parameter === "" ? 0 : Number(parameter);
		if (code === 38 || code === 48) {
			const mode = Number(list[index + 1]);
			const take = mode === 5 ? 2 : mode === 2 ? 4 : 1;
			const values = list.slice(index + 1, index + 1 + take).map(Number);
			const colour = extended(values);
			if (code === 38) next.fg = colour;
			else next.bg = colour;
			index += take;
			continue;
		}
		if (code === 0) {
			next = {};
		} else if (code === 1) next.bold = true;
		else if (code === 2) next.dim = true;
		else if (code === 3) next.italic = true;
		else if (code === 4 || code === 21) next.underline = true;
		else if (code === 7) next.inverse = true;
		else if (code === 9) next.strike = true;
		else if (code === 22) {
			delete next.bold;
			delete next.dim;
		} else if (code === 23) delete next.italic;
		else if (code === 24) delete next.underline;
		else if (code === 27) delete next.inverse;
		else if (code === 29) delete next.strike;
		else if (code >= 30 && code <= 37) next.fg = code - 30;
		else if (code === 39) delete next.fg;
		else if (code >= 40 && code <= 47) next.bg = code - 40;
		else if (code === 49) delete next.bg;
		else if (code >= 90 && code <= 97) next.fg = code - 90 + 8;
		else if (code >= 100 && code <= 107) next.bg = code - 100 + 8;
	}
	if (next.fg === undefined) delete next.fg;
	if (next.bg === undefined) delete next.bg;
	return next;
}

const sameStyle = (a: AnsiStyle, b: AnsiStyle): boolean =>
	a.fg === b.fg &&
	a.bg === b.bg &&
	a.bold === b.bold &&
	a.dim === b.dim &&
	a.italic === b.italic &&
	a.underline === b.underline &&
	a.strike === b.strike &&
	a.inverse === b.inverse;

/** A line of terminal output, as runs of text in one style each. */
export function parseAnsi(text: string): AnsiSpan[] {
	const line = lastWrite(text);
	const spans: AnsiSpan[] = [];
	let style: AnsiStyle = {};
	let from = 0;
	const push = (piece: string): void => {
		if (piece === "") return;
		const last = spans.at(-1);
		if (last !== undefined && sameStyle(last, style)) last.text += piece;
		else spans.push({ ...style, text: piece });
	};
	for (const match of line.matchAll(ESCAPE)) {
		push(line.slice(from, match.index));
		from = match.index + match[0].length;
		if (match[2] === "m") style = applySgr(style, match[1] ?? "");
	}
	push(line.slice(from));
	return spans;
}

/** The 16 base colours as text, themed: darker on light, lighter on dark. */
const BASE_TEXT = [
	"text-neutral-900 dark:text-neutral-500",
	"text-red-700 dark:text-red-400",
	"text-green-700 dark:text-green-400",
	"text-yellow-700 dark:text-yellow-300",
	"text-blue-700 dark:text-blue-400",
	"text-fuchsia-700 dark:text-fuchsia-400",
	"text-cyan-700 dark:text-cyan-400",
	"text-neutral-500 dark:text-neutral-200",
	"text-neutral-500 dark:text-neutral-400",
	"text-red-500 dark:text-red-300",
	"text-green-500 dark:text-green-300",
	"text-yellow-500 dark:text-yellow-200",
	"text-blue-500 dark:text-blue-300",
	"text-fuchsia-500 dark:text-fuchsia-300",
	"text-cyan-500 dark:text-cyan-300",
	"text-neutral-400 dark:text-white",
] as const;

const BASE_BACKGROUND = [
	"bg-neutral-900",
	"bg-red-600",
	"bg-green-600",
	"bg-yellow-500",
	"bg-blue-600",
	"bg-fuchsia-600",
	"bg-cyan-600",
	"bg-neutral-300",
	"bg-neutral-600",
	"bg-red-400",
	"bg-green-400",
	"bg-yellow-300",
	"bg-blue-400",
	"bg-fuchsia-400",
	"bg-cyan-400",
	"bg-white",
] as const;

const textClass = (colour: number): string =>
	(colour < 16 ? BASE_TEXT[colour] : ANSI_TEXT[colour - 16]) ?? "";
const backgroundClass = (colour: number): string =>
	(colour < 16 ? BASE_BACKGROUND[colour] : ANSI_BACKGROUND[colour - 16]) ?? "";

/** The classes of a style; empty for plain text. */
export function ansiClass(style: AnsiStyle): string {
	const classes: string[] = [];
	const fg = style.inverse ? style.bg : style.fg;
	const bg = style.inverse ? style.fg : style.bg;
	if (fg !== undefined) classes.push(textClass(fg));
	else if (style.inverse) classes.push("text-background");
	if (bg !== undefined) classes.push(backgroundClass(bg));
	else if (style.inverse) classes.push("bg-foreground");
	if (style.bold) classes.push("font-bold");
	if (style.dim) classes.push("opacity-60");
	if (style.italic) classes.push("italic");
	// Both set `text-decoration-line`: one class for the pair.
	if (style.underline && style.strike)
		classes.push("[text-decoration-line:underline_line-through]");
	else if (style.underline) classes.push("underline");
	else if (style.strike) classes.push("line-through");
	return classes.join(" ");
}

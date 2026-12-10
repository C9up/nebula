/**
 * Colour parsing, conversion and formatting — pure functions, no DOM.
 *
 * ColorPicker keeps its colour as HSV (what its area and hue bar move) and
 * writes it out in one of four CSS syntaxes. Everything in between lives here,
 * so it can be tested without rendering anything.
 *
 * Channels stay floats through every conversion and are rounded only when a
 * colour is written out: a hue of 210 moved through the keyboard formats as
 * `hsl(210 …)`, not as whatever the nearest 8-bit RGB colour converts back to.
 *
 * The syntaxes read are CSS Color 4's: `#rgb`, `#rgba`, `#rrggbb`,
 * `#rrggbbaa` (the `#` may be left out), `rgb()`/`rgba()`, `hsl()`/`hsla()`
 * with commas or spaces and an optional `/ alpha`, and `oklch()`. Named
 * colours (`rebeccapurple`) are not: a table of 148 names is weight a picker
 * does not need. An oklch colour outside sRGB is clipped into it, channel by
 * channel; it is not gamut-mapped.
 */

/** The syntaxes a colour is written out in. */
export type ColorFormat = "hex" | "rgb" | "hsl" | "oklch";

/** sRGB: `r`, `g`, `b` from 0 to 255 (floats allowed), `a` from 0 to 1. */
export interface Rgba {
	readonly r: number;
	readonly g: number;
	readonly b: number;
	readonly a: number;
}

/** `h` in degrees (0–360), `s` and `v` in percent (0–100), `a` from 0 to 1. */
export interface Hsva {
	readonly h: number;
	readonly s: number;
	readonly v: number;
	readonly a: number;
}

/** `l` from 0 to 1, `c` the chroma (about 0–0.4), `h` in degrees, `a` from 0 to 1. */
export interface Oklch {
	readonly l: number;
	readonly c: number;
	readonly h: number;
	readonly a: number;
}

const clamp = (value: number, min: number, max: number): number =>
	Math.min(Math.max(value, min), max);

/** A hue brought into [0, 360). */
const wrapHue = (hue: number): number => ((hue % 360) + 360) % 360;

// ─── parsing ──────────────────────────────────────────────────────────

interface Token {
	readonly value: number;
	readonly unit: string;
}

const NUMBER =
	/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|deg|grad|rad|turn)?$/;

function token(text: string): Token | undefined {
	if (text === "none") return { value: 0, unit: "" };
	const match = NUMBER.exec(text);
	if (match === null) return undefined;
	return { value: Number(match[1]), unit: match[2] ?? "" };
}

/** A hue: a bare number is degrees, as in CSS. */
function angle(part: Token): number | undefined {
	switch (part.unit) {
		case "":
		case "deg":
			return part.value;
		case "grad":
			return part.value * 0.9;
		case "rad":
			return (part.value * 180) / Math.PI;
		case "turn":
			return part.value * 360;
		default:
			return undefined;
	}
}

/** A value whose percentage means `hundred` (a bare number is taken as is). */
function scaled(part: Token, hundred: number): number | undefined {
	if (part.unit === "%") return (part.value / 100) * hundred;
	return part.unit === "" ? part.value : undefined;
}

function alphaOf(part: Token | undefined): number | undefined {
	if (part === undefined) return 1;
	const value = scaled(part, 1);
	return value === undefined ? undefined : clamp(value, 0, 1);
}

const HEX = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/;

function parseHex(text: string): Rgba | undefined {
	const match = HEX.exec(text);
	const digits = match?.[1];
	if (digits === undefined) return undefined;
	const full =
		digits.length <= 4
			? [...digits].map((digit) => digit + digit).join("")
			: digits;
	const channel = (index: number): number =>
		Number.parseInt(full.slice(index * 2, index * 2 + 2), 16);
	return {
		r: channel(0),
		g: channel(1),
		b: channel(2),
		a: full.length === 8 ? channel(3) / 255 : 1,
	};
}

const FUNCTION = /^(rgba?|hsla?|oklch)\(\s*(.*?)\s*\)$/;

/** The three channels and the alpha of a functional notation, as tokens. */
function argumentsOf(
	body: string,
): { channels: Token[]; alpha: Token | undefined } | undefined {
	let parts: string[];
	let alphaText: string | undefined;
	if (body.includes(",")) {
		parts = body.split(",").map((part) => part.trim());
		if (parts.length === 4) alphaText = parts.pop();
	} else {
		const [channels = "", alpha, ...rest] = body.split("/");
		if (rest.length > 0) return undefined;
		parts = channels.trim().split(/\s+/);
		alphaText = alpha?.trim();
	}
	if (parts.length !== 3) return undefined;
	const channels: Token[] = [];
	for (const part of parts) {
		const parsed = token(part);
		if (parsed === undefined) return undefined;
		channels.push(parsed);
	}
	if (alphaText === undefined) return { channels, alpha: undefined };
	const alpha = token(alphaText);
	return alpha === undefined ? undefined : { channels, alpha };
}

/**
 * Read a colour written in any of the four syntaxes. `undefined` for text
 * that is not one — the caller decides what an invalid entry means.
 */
export function parseColor(text: string): Rgba | undefined {
	const input = text.trim().toLowerCase();
	const hex = parseHex(input);
	if (hex !== undefined) return hex;

	const match = FUNCTION.exec(input);
	const name = match?.[1];
	const body = match?.[2];
	if (name === undefined || body === undefined) return undefined;
	const args = argumentsOf(body);
	if (args === undefined) return undefined;
	const [first, second, third] = args.channels;
	if (first === undefined || second === undefined || third === undefined)
		return undefined;
	const a = alphaOf(args.alpha);
	if (a === undefined) return undefined;

	if (name === "rgb" || name === "rgba") {
		const r = scaled(first, 255);
		const g = scaled(second, 255);
		const b = scaled(third, 255);
		if (r === undefined || g === undefined || b === undefined) return undefined;
		return {
			r: clamp(r, 0, 255),
			g: clamp(g, 0, 255),
			b: clamp(b, 0, 255),
			a,
		};
	}

	if (name === "hsl" || name === "hsla") {
		const h = angle(first);
		// A bare number is a percentage here, as CSS Color 4 reads it.
		const s = scaled(second, 100);
		const l = scaled(third, 100);
		if (h === undefined || s === undefined || l === undefined) return undefined;
		return hslToRgba(h, clamp(s, 0, 100), clamp(l, 0, 100), a);
	}

	// oklch: L is 0–1 or a percentage, C's 100% is 0.4.
	const l = scaled(first, 1);
	const c = scaled(second, 0.4);
	const h = angle(third);
	if (l === undefined || c === undefined || h === undefined) return undefined;
	return oklchToRgba({ l: clamp(l, 0, 1), c: Math.max(c, 0), h, a });
}

// ─── conversions ──────────────────────────────────────────────────────

/**
 * HSV of an sRGB colour. A grey has no hue and a black no saturation either:
 * `previous` keeps the ones the caller had, so a picker's hue bar does not
 * jump to red when its colour is dragged into the black corner.
 */
export function rgbaToHsva(
	color: Rgba,
	previous: Pick<Hsva, "h" | "s"> = { h: 0, s: 0 },
): Hsva {
	const r = color.r / 255;
	const g = color.g / 255;
	const b = color.b / 255;
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	const delta = max - min;
	const v = max * 100;
	if (max === 0) return { h: previous.h, s: previous.s, v: 0, a: color.a };
	const s = (delta / max) * 100;
	if (delta === 0) return { h: previous.h, s: 0, v, a: color.a };
	let h: number;
	if (max === r) h = ((g - b) / delta) % 6;
	else if (max === g) h = (b - r) / delta + 2;
	else h = (r - g) / delta + 4;
	return { h: wrapHue(h * 60), s, v, a: color.a };
}

/** sRGB of an HSV colour, channels left as floats. */
export function hsvaToRgba(color: Hsva): Rgba {
	const h = wrapHue(color.h) / 60;
	const s = clamp(color.s, 0, 100) / 100;
	const v = clamp(color.v, 0, 100) / 100;
	const channel = (n: number): number => {
		const k = (n + h) % 6;
		return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
	};
	return { r: channel(5), g: channel(3), b: channel(1), a: color.a };
}

function hslToRgba(h: number, s: number, l: number, a: number): Rgba {
	const light = l / 100;
	const saturation = s / 100;
	const v = light + saturation * Math.min(light, 1 - light);
	const sv = v === 0 ? 0 : 2 * (1 - light / v);
	return hsvaToRgba({ h, s: sv * 100, v: v * 100, a });
}

/** `h` (degrees), `s` and `l` (percent) of an sRGB colour. */
function rgbaToHsl(color: Rgba): { h: number; s: number; l: number } {
	const { h, s, v } = rgbaToHsva(color);
	const value = v / 100;
	const light = value * (1 - s / 200);
	const saturation =
		light === 0 || light === 1
			? 0
			: (value - light) / Math.min(light, 1 - light);
	return { h, s: saturation * 100, l: light * 100 };
}

const toLinear = (channel: number): number => {
	const c = channel / 255;
	return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

const fromLinear = (linear: number): number => {
	const c =
		linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
	return clamp(c, 0, 1) * 255;
};

/** OKLCH of an sRGB colour (Bjorn Ottosson's matrices). */
export function rgbaToOklch(color: Rgba): Oklch {
	const r = toLinear(color.r);
	const g = toLinear(color.g);
	const b = toLinear(color.b);
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
	const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
	const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
	const c = Math.hypot(A, B);
	// Below this the hue is rounding noise: a grey says 0, as CSS's `none`.
	const h = c < 0.0001 ? 0 : wrapHue((Math.atan2(B, A) * 180) / Math.PI);
	return { l: L, c, h, a: color.a };
}

/** sRGB of an OKLCH colour, clipped into sRGB channel by channel. */
export function oklchToRgba(color: Oklch): Rgba {
	const hue = (color.h * Math.PI) / 180;
	const A = color.c * Math.cos(hue);
	const B = color.c * Math.sin(hue);
	const l = (color.l + 0.3963377774 * A + 0.2158037573 * B) ** 3;
	const m = (color.l - 0.1055613458 * A - 0.0638541728 * B) ** 3;
	const s = (color.l - 0.0894841775 * A - 1.291485548 * B) ** 3;
	return {
		r: fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
		g: fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
		b: fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
		a: color.a,
	};
}

// ─── formatting ───────────────────────────────────────────────────────

/** At most `digits` decimals, trailing zeros dropped: `0.5`, not `0.500`. */
function decimal(value: number, digits: number): string {
	const rounded = Number(value.toFixed(digits));
	return String(Object.is(rounded, -0) ? 0 : rounded);
}

const byte = (channel: number): number => Math.round(clamp(channel, 0, 255));

const hexByte = (value: number): string => value.toString(16).padStart(2, "0");

/** ` / 0.5` for a translucent colour, nothing for an opaque one. */
function alphaSuffix(a: number): string {
	const alpha = decimal(clamp(a, 0, 1), 3);
	return alpha === "1" ? "" : ` / ${alpha}`;
}

/**
 * Write a colour out. Hex is `#rrggbb`, or `#rrggbbaa` when translucent; the
 * functional notations use CSS Color 4's space-separated syntax, with
 * ` / alpha` only when translucent: `rgb(59 130 246 / 0.5)`,
 * `hsl(217.2 91.2% 59.8%)`, `oklch(62.31% 0.188 259.81)`. Each keeps enough
 * decimals to read back as the same 8-bit colour.
 */
export function formatColor(color: Rgba, format: ColorFormat): string {
	switch (format) {
		case "rgb":
			return `rgb(${byte(color.r)} ${byte(color.g)} ${byte(color.b)}${alphaSuffix(color.a)})`;
		case "hsl": {
			const { h, s, l } = rgbaToHsl(color);
			return `hsl(${decimal(h, 1)} ${decimal(s, 1)}% ${decimal(l, 1)}%${alphaSuffix(color.a)})`;
		}
		case "oklch": {
			const { l, c, h } = rgbaToOklch(color);
			return `oklch(${decimal(l * 100, 2)}% ${decimal(c, 4)} ${decimal(h, 2)}${alphaSuffix(color.a)})`;
		}
		default: {
			const alpha = Math.round(clamp(color.a, 0, 1) * 255);
			return `#${hexByte(byte(color.r))}${hexByte(byte(color.g))}${hexByte(byte(color.b))}${alpha === 255 ? "" : hexByte(alpha)}`;
		}
	}
}

/** The same colour once rounded to 8 bits per channel and an alpha in 1/255ths. */
export function sameColor(a: Rgba, b: Rgba): boolean {
	return (
		byte(a.r) === byte(b.r) &&
		byte(a.g) === byte(b.g) &&
		byte(a.b) === byte(b.b) &&
		Math.round(clamp(a.a, 0, 1) * 255) === Math.round(clamp(b.a, 0, 1) * 255)
	);
}

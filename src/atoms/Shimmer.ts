/**
 * Shimmer — a text a light passes over, while the model thinks or writes.
 *
 *   Shimmer({ children: "Thinking…" })
 *   Shimmer({ as: "span", duration: 3, children: "Searching the docs" })
 *
 * The text itself is the part, as Vercel's: one element carrying the words.
 * It is plain text to a screen reader, read once where it stands: the light
 * is a background clipped to the glyphs, not a live region, so nothing is
 * announced again on each pass. A status that changes belongs in a live
 * region around it.
 *
 * The light is the `shimmer` utility of shadcn's stylesheet, the one Trace
 * draws a running step with (Task, Plan, ChainOfThought). `duration` and
 * `spread` reach it as the custom properties `--shimmer-duration` and
 * `--shimmer-spread`, set through the CSSOM once the script runs, never as a
 * `style` attribute in the server's markup. Until then the stylesheet's own
 * values apply: a 2 s pass, a band of about 3ch + 40px.
 *
 * Under `prefers-reduced-motion` the text stands still in its own colour:
 * the utility drops the animation and the gradient, and
 * `motion-reduce:shimmer-none` says so again for engines that miss the
 * media query inside it.
 *
 * The props follow Vercel's AI Elements `shimmer.tsx`
 * (https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc.,
 * Apache License 2.0). Changed: the light is CSS, not `motion`, and `as`
 * takes a tag name among `p`, `span` and `div`, since an aurora template
 * cannot choose its tag at run time.
 *
 * Vercel's `Loader` is gone from AI Elements (its page now leads to shadcn's
 * Spinner), so nebula has no Loader: a `Spinner` with its label is the
 * indicator.
 */

import { component, html } from "@c9up/aurora";
import { cn } from "../lib/cn.js";
import { type Reactive, read, readOr } from "../lib/props.js";

export interface ShimmerProps {
	/** The text. A string, so the band can follow its length. */
	children: Reactive<string>;
	/** The element. Default `"p"`, as Vercel's. */
	as?: "p" | "span" | "div";
	/** One pass, in seconds. Default `2`. */
	duration?: Reactive<number>;
	/**
	 * The band's half-width, in pixels per character of the text. Default
	 * `2`: a 20-character text gets a 40px band on each side of the light.
	 */
	spread?: Reactive<number>;
	class?: Reactive<string>;
}

/** A positive finite number, or the fallback. */
function positive(value: number, fallback: number): number {
	return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * The custom properties for a `.style` binding: plain numbers the function
 * formats itself, so no text from outside reaches the declaration.
 */
export function shimmerStyle(
	text: string,
	duration: number,
	spread: number,
): string {
	const seconds = positive(duration, 2);
	const band = Math.max(text.length, 1) * positive(spread, 2);
	return `--shimmer-duration:${seconds}s;--shimmer-spread:${band}px`;
}

export const Shimmer = component<ShimmerProps>((props) => {
	const text = (): string => readOr(props.children, "");
	const style = (): string =>
		shimmerStyle(text(), readOr(props.duration, 2), readOr(props.spread, 2));
	const classes = (): string =>
		cn(
			"relative inline-block text-muted-foreground shimmer motion-reduce:shimmer-none",
			read(props.class),
		);

	switch (props.as) {
		case "span":
			return html`<span
				data-slot="shimmer"
				class="${classes}"
				.style="${style}"
			>${text}</span>`;
		case "div":
			return html`<div
				data-slot="shimmer"
				class="${classes}"
				.style="${style}"
			>${text}</div>`;
		default:
			return html`<p
				data-slot="shimmer"
				class="${classes}"
				.style="${style}"
			>${text}</p>`;
	}
});

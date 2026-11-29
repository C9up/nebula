/**
 * Enter and exit animations for overlays.
 *
 * These are shadcn's own class strings, verbatim, and they come from the same
 * place shadcn's do: `tw-animate-css`, which registers `animate-in` /
 * `animate-out` and the `fade-*` / `zoom-*` / `slide-*` modifiers through
 * `@theme inline` and `@utility`.
 *
 * nebula used to declare four bespoke keyframes and reference them through
 * ARBITRARY animation values (`animate-[nebula-zoom-out_120ms_ease-in]`), to
 * avoid the plugin. That is what made a missing stylesheet fatal rather than
 * cosmetic: Tailwind compiles an arbitrary value unconditionally, so the
 * `animation` property was always set while the keyframes behind it might exist
 * nowhere — the browser then never fires `animationend` and every closed
 * overlay stays in the document. With a theme-registered utility the class
 * simply is not emitted when the theme is absent, the element animates not at
 * all, and closing is instant. That is the whole reason upstream registers
 * rather than inlines, and it is why the deviation is gone.
 *
 * The durations are shadcn's too, which means asymmetric by way of the sheet
 * variants only; everything else takes `tw-animate-css`'s defaults.
 */

import type { Side } from "../primitives/floating.js";

/**
 * Popovers, menus, selects — scale up from the anchor.
 *
 * shadcn's dialog and popover string. `motion-reduce:animate-none` is ours and
 * stays: it also makes `onExitFinished` see no animation and remove the node at
 * once, so reduced motion gets an instant close with no branch in the component.
 */
export const zoomInOut =
	"data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95 motion-reduce:animate-none";

/**
 * The entrance offset every anchored surface shares.
 *
 * shadcn puts these four on popover, dropdown, select, tooltip, hover card,
 * menubar and context-menu content alike, so the surface slides in from the
 * edge it is anchored against and the motion points back at whatever opened
 * it. `data-side` is written by `autoPosition` after any flip, so a menu that
 * flipped above its trigger slides the other way without a second class.
 */
export const slideInFromSide =
	"data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2";

/** Backdrops and tooltips — no movement, just opacity. */
export const fadeInOut =
	"data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 motion-reduce:animate-none";

/**
 * The slide of each edge, written out: Tailwind reads the source as text, and
 * a class assembled at runtime (`slide-in-from-${side}`) is a class it never
 * sees. That is how every Sheet and Drawer lost its slide, in the prebuilt
 * stylesheet and in an app's own build alike.
 */
const SLIDES: Record<Side, string> = {
	top: "data-[state=open]:slide-in-from-top data-[state=closed]:slide-out-to-top",
	right:
		"data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right",
	bottom:
		"data-[state=open]:slide-in-from-bottom data-[state=closed]:slide-out-to-bottom",
	left: "data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left",
};

/**
 * Sheet — a panel sliding in from an edge.
 *
 * shadcn's sheet: `tw-animate-css`'s slide by the panel's own size, entering
 * in 500ms and leaving in 300 — a surface appearing wants to be noticed, one
 * dismissed wants to be out of the way.
 */
export function slideFrom(side: Side): string {
	return `data-[state=open]:animate-in data-[state=closed]:animate-out ${SLIDES[side]} data-[state=open]:duration-500 data-[state=closed]:duration-300 motion-reduce:animate-none`;
}

/**
 * Drawer — the same slide on vaul's timing: half a second each way, on the
 * curve iOS sheets use. The backdrop takes the same timing, so the two move
 * as one.
 */
export const drawerTiming =
	"duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:animate-none";

/** Drawer's panel: its slide and timing, entering and leaving alike. */
export function drawerSlide(side: Side): string {
	return `data-[state=open]:animate-in data-[state=closed]:animate-out ${SLIDES[side]} ${drawerTiming}`;
}

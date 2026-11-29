/**
 * Enter and exit animations for overlays.
 *
 * These are shadcn's radix-nova class strings, verbatim, and they come from the
 * same place shadcn's do: `tw-animate-css`, which registers `animate-in` /
 * `animate-out` and the `fade-*` / `zoom-*` / `slide-*` modifiers through
 * `@theme inline` and `@utility`. `data-open:` and `data-closed:` are
 * shadcn's custom variants; they match `data-state`, which every surface here
 * writes on each animated part.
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
 * Durations are not here: nova writes them on each surface (`duration-100`
 * on most), so they sit in the components' own class strings.
 */

import type { Side } from "../primitives/floating.js";

/**
 * Popovers, menus, selects, dialogs — fade and scale from 95%.
 *
 * `motion-reduce:animate-none` is ours and stays: it also makes
 * `onExitFinished` see no animation and remove the node at once, so reduced
 * motion gets an instant close with no branch in the component.
 */
export const zoomInOut =
	"data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 motion-reduce:animate-none";

/**
 * The entrance offset every anchored surface shares.
 *
 * nova puts these four on popover, dropdown, select, tooltip, hover card,
 * menubar and context-menu content alike, so the surface slides in from the
 * edge it is anchored against and the motion points back at whatever opened
 * it. `data-side` is written by `autoPosition` after any flip, so a menu that
 * flipped above its trigger slides the other way without a second class.
 */
export const slideInFromSide =
	"data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2";

/** Backdrops and toasts — no movement, just opacity. */
export const fadeInOut =
	"data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 motion-reduce:animate-none";

/**
 * nova's sheet motion for each edge, written out: Tailwind reads the source as
 * text, and a class assembled at runtime (`slide-in-from-${side}`) is a class
 * it never sees.
 *
 * A fade plus a 2.5rem slide (`-10`), not a slide by the panel's whole size.
 */
const SHEET_SLIDES: Record<Side, string> = {
	top: "data-open:animate-in data-open:fade-in-0 data-open:slide-in-from-top-10 data-closed:animate-out data-closed:fade-out-0 data-closed:slide-out-to-top-10 motion-reduce:animate-none",
	right:
		"data-open:animate-in data-open:fade-in-0 data-open:slide-in-from-right-10 data-closed:animate-out data-closed:fade-out-0 data-closed:slide-out-to-right-10 motion-reduce:animate-none",
	bottom:
		"data-open:animate-in data-open:fade-in-0 data-open:slide-in-from-bottom-10 data-closed:animate-out data-closed:fade-out-0 data-closed:slide-out-to-bottom-10 motion-reduce:animate-none",
	left: "data-open:animate-in data-open:fade-in-0 data-open:slide-in-from-left-10 data-closed:animate-out data-closed:fade-out-0 data-closed:slide-out-to-left-10 motion-reduce:animate-none",
};

/**
 * A panel entering from an edge, as nova's Sheet does.
 *
 * `SheetContent` writes nova's string itself, keyed on its `data-side`; this
 * gives the same motion to a surface of your own that has no `data-side`.
 */
export function slideFrom(side: Side): string {
	return SHEET_SLIDES[side];
}

/**
 * Drawer's full-size slide of each edge. nova's drawer is vaul, which moves the
 * panel by its own size; these keyframes do the same without vaul.
 */
const DRAWER_SLIDES: Record<Side, string> = {
	top: "data-open:slide-in-from-top data-closed:slide-out-to-top",
	right: "data-open:slide-in-from-right data-closed:slide-out-to-right",
	bottom: "data-open:slide-in-from-bottom data-closed:slide-out-to-bottom",
	left: "data-open:slide-in-from-left data-closed:slide-out-to-left",
};

/**
 * Drawer timing: vaul's half a second each way, on the curve iOS sheets use.
 * The backdrop takes the same timing, so the two move as one.
 */
export const drawerTiming =
	"duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:animate-none";

/** Drawer's panel: its slide and timing, entering and leaving alike. */
export function drawerSlide(side: Side): string {
	return `data-open:animate-in data-closed:animate-out ${DRAWER_SLIDES[side]} ${drawerTiming}`;
}

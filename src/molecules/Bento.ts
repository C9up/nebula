/**
 * Bento — a grid of tiles of different sizes.
 *
 *   BentoGrid({ columns: 3, children: html`
 *     ${BentoItem({ colSpan: 2, href: "/files", children: () => html`
 *       ${BentoItemMedia({ children: preview })}
 *       ${BentoItemHeader({ children: html`
 *         ${BentoItemIcon({ children: FolderIcon() })}
 *         ${BentoItemTitle({ children: "Save your files" })}
 *         ${BentoItemDescription({ children: "Saved as you type." })}
 *       ` })}
 *       ${BentoItemFooter({ children: "Learn more" })}
 *     ` })}
 *   ` })
 *
 * shadcn ships no bento grid. The shape follows Magic UI's BentoGrid: a grid
 * with fixed-height rows, and a tile with a visual on top, an icon, a title and
 * a description below it, and an action that slides in on hover. The tile here
 * is split into parts, as Card is, instead of taking its content as props.
 *
 * The grid has one column until it is 36rem wide (`@xl`), then `columns`,
 * and from 56rem (`@4xl`) the `wide` values if given. Magic UI's demo has the
 * same two steps: every tile full width, then `lg:col-span-1`/`lg:col-span-2`.
 * The grid reads its OWN width, through a container query, not the window's:
 * a grid in a sidebar layout, a dialog or a docs frame gets the columns it has
 * room for, as nova's FieldGroup does with `@container/field-group`, where a
 * window breakpoint (Magic UI's `lg:`) keeps three cramped columns in a narrow
 * panel of a wide screen. Spans act from 36rem, where there are columns to
 * span: a span in a one-column grid would add implicit columns and squeeze
 * the layout. Tiles are placed in DOM order with no `order-*` and no dense
 * packing, so the reading order is the order on screen.
 *
 * A tile with `href` is an `<a>`, one with `onClick` a `<button>`, both named
 * by their title and described by their description. Inside a button the
 * parts render as `<span>`s and the title loses its heading: a button may only
 * hold phrasing content, and a heading inside it is not announced as one. This
 * is why `BentoItem` takes its parts in `() =>`: they read the tile's element
 * from its context.
 *
 * The footer is hidden until the tile is hovered or holds the focus, so a
 * keyboard user who tabs into it sees it. It stays in the tab order, and it is
 * always shown on a touch screen (`pointer-coarse`), which cannot hover.
 *
 * Adapted from Magic UI's bento-grid (https://github.com/magicuidesign/magicui):
 *
 * MIT License
 *
 * Copyright (c) Magic UI
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

import { component, createContext, html, inject, provide } from "@c9up/aurora";
import { type Parts, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import type { StyledProps } from "../lib/styled.js";

export type BentoColumns = 1 | 2 | 3 | 4 | 5 | 6;
export type BentoRowSpan = 1 | 2 | 3 | 4;
export type BentoRowHeight = "auto" | "sm" | "md" | "lg";
export type BentoGap = 2 | 3 | 4 | 6 | 8;

// Every class is written out: Tailwind reads this file as text, and a class
// assembled at runtime (`col-span-${n}`) is one it never sees.
const COLUMNS: Record<BentoColumns, string> = {
	1: "@xl/bento-grid:grid-cols-1",
	2: "@xl/bento-grid:grid-cols-2",
	3: "@xl/bento-grid:grid-cols-3",
	4: "@xl/bento-grid:grid-cols-4",
	5: "@xl/bento-grid:grid-cols-5",
	6: "@xl/bento-grid:grid-cols-6",
};

/** `lg` is Magic UI's 22rem; `auto` sizes each row to its tallest tile. */
const ROW_HEIGHTS: Record<BentoRowHeight, string> = {
	auto: "auto-rows-auto",
	sm: "auto-rows-[12rem]",
	md: "auto-rows-[16rem]",
	lg: "auto-rows-[22rem]",
};

const GAPS: Record<BentoGap, string> = {
	2: "gap-2",
	3: "gap-3",
	4: "gap-4",
	6: "gap-6",
	8: "gap-8",
};

const COL_SPANS: Record<BentoColumns, string> = {
	1: "@xl/bento-grid:col-span-1",
	2: "@xl/bento-grid:col-span-2",
	3: "@xl/bento-grid:col-span-3",
	4: "@xl/bento-grid:col-span-4",
	5: "@xl/bento-grid:col-span-5",
	6: "@xl/bento-grid:col-span-6",
};

const ROW_SPANS: Record<BentoRowSpan, string> = {
	1: "@xl/bento-grid:row-span-1",
	2: "@xl/bento-grid:row-span-2",
	3: "@xl/bento-grid:row-span-3",
	4: "@xl/bento-grid:row-span-4",
};

// The `wide` step, from 56rem. Emitted after the `@xl` classes, so it wins.
const WIDE_COLUMNS: Record<BentoColumns, string> = {
	1: "@4xl/bento-grid:grid-cols-1",
	2: "@4xl/bento-grid:grid-cols-2",
	3: "@4xl/bento-grid:grid-cols-3",
	4: "@4xl/bento-grid:grid-cols-4",
	5: "@4xl/bento-grid:grid-cols-5",
	6: "@4xl/bento-grid:grid-cols-6",
};

const WIDE_COL_SPANS: Record<BentoColumns, string> = {
	1: "@4xl/bento-grid:col-span-1",
	2: "@4xl/bento-grid:col-span-2",
	3: "@4xl/bento-grid:col-span-3",
	4: "@4xl/bento-grid:col-span-4",
	5: "@4xl/bento-grid:col-span-5",
	6: "@4xl/bento-grid:col-span-6",
};

const WIDE_ROW_SPANS: Record<BentoRowSpan, string> = {
	1: "@4xl/bento-grid:row-span-1",
	2: "@4xl/bento-grid:row-span-2",
	3: "@4xl/bento-grid:row-span-3",
	4: "@4xl/bento-grid:row-span-4",
};

/** The grid from 56rem: what changes there. */
export interface BentoGridWide {
	columns?: BentoColumns;
}

/** A tile from 56rem: what changes there. */
export interface BentoItemWide {
	colSpan?: BentoColumns;
	rowSpan?: BentoRowSpan;
}

/** The class of an optional value, or nothing. */
function pick<K extends PropertyKey>(
	table: Record<K, string>,
	key: K | undefined,
): string | undefined {
	return key === undefined ? undefined : table[key];
}

export interface BentoGridProps extends StyledProps {
	/** Columns once the grid is 36rem wide; one column below. Default `3`. */
	columns?: Reactive<BentoColumns>;
	/** Columns from 56rem. Without it, `columns` holds there too. */
	wide?: Reactive<BentoGridWide>;
	/** The height of each row. Default `"lg"` (22rem). */
	rowHeight?: Reactive<BentoRowHeight>;
	/** The space between tiles, in spacing steps. Default `4`. */
	gap?: Reactive<BentoGap>;
}

/**
 * Two elements: a container query cannot read the element it styles, so the
 * outer one is the container whose width the grid and its tiles read. `class`
 * and `id` go on the outer one, which is the box a page sizes and places.
 */
export const BentoGrid = component<BentoGridProps>(
	(props) => html`<div
		data-slot="bento-grid"
		id="${props.id}"
		class="${() => cn("@container/bento-grid w-full", read(props.class))}"
	><div
		data-slot="bento-grid-layout"
		class="${() =>
			cn(
				"grid grid-cols-1",
				COLUMNS[readOr(props.columns, 3)],
				pick(WIDE_COLUMNS, read(props.wide)?.columns),
				ROW_HEIGHTS[readOr(props.rowHeight, "lg")],
				GAPS[readOr(props.gap, 4)],
			)}"
	>${slot(props.children)}</div></div>`,
);

/** The element a tile is rendered as. */
export type BentoItemElement = "div" | "a" | "button";

interface BentoItemApi {
	readonly element: BentoItemElement;
	/** Minted only for a link or button tile, which its title names. */
	readonly titleId: string | undefined;
	readonly descriptionId: string | undefined;
	title(id: string): void;
	description(id: string): void;
}

// A default, so a part used outside a tile renders as in a plain one.
const BentoItemContext = createContext<BentoItemApi>("BentoItem", {
	element: "div",
	titleId: undefined,
	descriptionId: undefined,
	title() {},
	description() {},
});

export interface BentoItemProps {
	/** The parts, in `() =>`: they read the tile's element from its context. */
	children?: Parts;
	/** Columns spanned once the grid is 36rem wide. Default `1`. */
	colSpan?: Reactive<BentoColumns>;
	/** Rows spanned once the grid is 36rem wide. Default `1`. */
	rowSpan?: Reactive<BentoRowSpan>;
	/** Spans from 56rem. What it leaves out keeps `colSpan` and `rowSpan`. */
	wide?: Reactive<BentoItemWide>;
	/** Makes the tile an `<a>` to this address. Wins over `onClick`. */
	href?: string;
	/** Makes the tile a `<button>`. */
	onClick?: (event: MouseEvent) => void;
	class?: Reactive<string>;
	id?: string;
}

const ITEM =
	"group/bento-item relative flex flex-col justify-end overflow-hidden rounded-xl bg-card pb-4 text-sm text-card-foreground ring-1 ring-foreground/10";

/** A link or button tile: nova's focus ring replaces the 1px ring. */
const INTERACTIVE =
	"cursor-pointer text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/** Magic UI's hover tint, over the whole tile. */
const OVERLAY =
	"pointer-events-none absolute inset-0 transition-colors duration-300 group-hover/bento-item:bg-foreground/3 motion-reduce:transition-none";

export const BentoItem = component<BentoItemProps>((props) => {
	const element: BentoItemElement =
		props.href !== undefined
			? "a"
			: props.onClick !== undefined
				? "button"
				: "div";
	const named = element !== "div";
	let labelledBy: string | undefined;
	let describedBy: string | undefined;
	provide<BentoItemApi>(BentoItemContext, {
		element,
		titleId: named ? uid("bento-item-title") : undefined,
		descriptionId: named ? uid("bento-item-description") : undefined,
		title(id) {
			labelledBy = id;
		},
		description(id) {
			describedBy = id;
		},
	});
	// Built before the template, so the title and the description have
	// registered their ids when the attributes below are written.
	const content = props.children?.();
	const classes = (): string =>
		cn(
			ITEM,
			named && INTERACTIVE,
			COL_SPANS[readOr(props.colSpan, 1)],
			ROW_SPANS[readOr(props.rowSpan, 1)],
			pick(WIDE_COL_SPANS, read(props.wide)?.colSpan),
			pick(WIDE_ROW_SPANS, read(props.wide)?.rowSpan),
			read(props.class),
		);
	const overlay = html`<span
		data-slot="bento-item-overlay"
		aria-hidden="true"
		class="${OVERLAY}"
	></span>`;
	if (element === "a") {
		return html`<a
			data-slot="bento-item"
			id="${props.id}"
			href="${props.href}"
			aria-labelledby="${labelledBy}"
			aria-describedby="${describedBy}"
			class="${classes}"
		>${content}${overlay}</a>`;
	}
	if (element === "button") {
		return html`<button
			type="button"
			data-slot="bento-item"
			id="${props.id}"
			aria-labelledby="${labelledBy}"
			aria-describedby="${describedBy}"
			class="${classes}"
			@click="${props.onClick}"
		>${content}${overlay}</button>`;
	}
	return html`<div
		data-slot="bento-item"
		id="${props.id}"
		class="${classes}"
	>${content}${overlay}</div>`;
});

export interface BentoItemMediaProps extends StyledProps {
	/**
	 * What the visual shows, for a screen reader. Without it the media is
	 * decorative and hidden from assistive technology, so it must hold
	 * nothing focusable.
	 */
	label?: string;
	/**
	 * Fades the visual out towards the text below it, so what overflows the
	 * tile dissolves instead of being cut. Default `true`.
	 */
	fade?: Reactive<boolean>;
}

const MEDIA =
	"relative block min-h-0 flex-1 overflow-hidden *:[img]:size-full *:[img]:object-cover";

/**
 * Magic UI masks each background towards the bottom
 * (`to_top,transparent_10%,#000_100%`). Its backgrounds sit under the text;
 * this media sits above it, so only its last 2rem fade: a fixed band, so a
 * short media on a phone keeps its visual readable instead of half faded.
 */
const FADE = "[mask-image:linear-gradient(to_top,transparent,#000_2rem)]";

export const BentoItemMedia = component<BentoItemMediaProps>((props) => {
	const tile = inject(BentoItemContext);
	const labelled = props.label !== undefined;
	const classes = (): string =>
		cn(MEDIA, readOr(props.fade, true) && FADE, read(props.class));
	if (tile.element === "button") {
		return html`<span
			data-slot="bento-item-media"
			id="${props.id}"
			role="${labelled ? "img" : undefined}"
			aria-label="${props.label}"
			aria-hidden="${labelled ? undefined : "true"}"
			class="${classes}"
		>${slot(props.children)}</span>`;
	}
	return html`<div
		data-slot="bento-item-media"
		id="${props.id}"
		role="${labelled ? "img" : undefined}"
		aria-label="${props.label}"
		aria-hidden="${labelled ? undefined : "true"}"
		class="${classes}"
	>${slot(props.children)}</div>`;
});

// Only the media gives way when a row is short.
const HEADER = "relative z-10 flex shrink-0 flex-col gap-1 px-4 pt-4";

/** A `<div>`, or a `<span>` inside a button tile, which takes phrasing only. */
export const BentoItemHeader = component<StyledProps>((props) => {
	const tile = inject(BentoItemContext);
	const classes = (): string => cn(HEADER, read(props.class));
	if (tile.element === "button") {
		return html`<span data-slot="bento-item-header" id="${props.id}" class="${classes}">${slot(props.children)}</span>`;
	}
	return html`<div data-slot="bento-item-header" id="${props.id}" class="${classes}">${slot(props.children)}</div>`;
});

/** Decorative: the title says what the tile is. */
export const BentoItemIcon = component<StyledProps>(
	(props) => html`<span
		data-slot="bento-item-icon"
		id="${props.id}"
		aria-hidden="true"
		class="${() =>
			cn(
				"mb-2 inline-flex size-12 origin-left text-muted-foreground transition-transform duration-300 ease-out group-hover/bento-item:scale-75 motion-reduce:transition-none rtl:origin-right [&_svg:not([class*='size-'])]:size-full",
				read(props.class),
			)}"
	>${slot(props.children)}</span>`,
);

export type BentoHeadingLevel = 2 | 3 | 4 | 5 | 6;

export interface BentoItemTitleProps extends StyledProps {
	/** The heading level, read once. Default `3`, as Magic UI's `<h3>`. */
	level?: BentoHeadingLevel;
}

const TITLE =
	"block font-heading text-lg leading-snug font-medium text-foreground";

export const BentoItemTitle = component<BentoItemTitleProps>((props) => {
	const tile = inject(BentoItemContext);
	const id = props.id ?? tile.titleId;
	if (id !== undefined) tile.title(id);
	const classes = (): string => cn(TITLE, read(props.class));
	const content = slot(props.children);
	if (tile.element === "button") {
		return html`<span data-slot="bento-item-title" id="${id}" class="${classes}">${content}</span>`;
	}
	switch (props.level ?? 3) {
		case 2:
			return html`<h2 data-slot="bento-item-title" id="${id}" class="${classes}">${content}</h2>`;
		case 4:
			return html`<h4 data-slot="bento-item-title" id="${id}" class="${classes}">${content}</h4>`;
		case 5:
			return html`<h5 data-slot="bento-item-title" id="${id}" class="${classes}">${content}</h5>`;
		case 6:
			return html`<h6 data-slot="bento-item-title" id="${id}" class="${classes}">${content}</h6>`;
		default:
			return html`<h3 data-slot="bento-item-title" id="${id}" class="${classes}">${content}</h3>`;
	}
});

const DESCRIPTION = "block max-w-lg text-sm text-muted-foreground";

export const BentoItemDescription = component<StyledProps>((props) => {
	const tile = inject(BentoItemContext);
	const id = props.id ?? tile.descriptionId;
	if (id !== undefined) tile.description(id);
	const classes = (): string => cn(DESCRIPTION, read(props.class));
	if (tile.element === "button") {
		return html`<span data-slot="bento-item-description" id="${id}" class="${classes}">${slot(props.children)}</span>`;
	}
	return html`<p data-slot="bento-item-description" id="${id}" class="${classes}">${slot(props.children)}</p>`;
});

/**
 * Folded to no height until the tile is hovered or holds the focus. The tile
 * stacks its parts at its bottom edge, so the footer unfolding lifts the
 * header, which is Magic UI's hover effect without moving anything by hand.
 *
 * Folded, not removed: the action stays in the tab order, and focusing it
 * unfolds it (`group-focus-within`). A touch screen cannot hover, so there it
 * is always unfolded (`pointer-coarse`).
 *
 * Folded by default and unfolded by the variants, never the other way round:
 * Tailwind emits `pointer-fine:` after `group-hover:`, so a folding variant
 * would win over the hover that unfolds it.
 */
const FOOTER =
	"relative z-10 grid shrink-0 grid-rows-[0fr] opacity-0 transition-[grid-template-rows,opacity] duration-300 ease-out group-focus-within/bento-item:grid-rows-[1fr] group-focus-within/bento-item:opacity-100 group-hover/bento-item:grid-rows-[1fr] group-hover/bento-item:opacity-100 motion-reduce:transition-none pointer-coarse:grid-rows-[1fr] pointer-coarse:opacity-100";

/** The visible row. Its padding keeps a focus ring inside the clip. */
const FOOTER_ROW = "flex items-center gap-2 px-4 pt-3 pb-1";

/** `class` goes on the row that holds the action, `id` on the footer. */
export const BentoItemFooter = component<StyledProps>((props) => {
	const tile = inject(BentoItemContext);
	const row = (): string => cn(FOOTER_ROW, read(props.class));
	if (tile.element === "button") {
		return html`<span data-slot="bento-item-footer" id="${props.id}" class="${FOOTER}"
			><span class="min-h-0 overflow-hidden"
				><span class="${row}">${slot(props.children)}</span></span
			></span>`;
	}
	return html`<div data-slot="bento-item-footer" id="${props.id}" class="${FOOTER}"
		><div class="min-h-0 overflow-hidden"
			><div class="${row}">${slot(props.children)}</div></div
		></div>`;
});

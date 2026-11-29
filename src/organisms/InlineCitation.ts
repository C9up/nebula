/**
 * InlineCitation — a source in the sentence it supports, opening on hover.
 *
 *   html`<p>Next.js streams a route in chunks. ${InlineCitationCard({
 *     children: () => html`
 *       ${InlineCitationCardTrigger({ sources: [url] })}
 *       ${InlineCitationCardBody({
 *         children: InlineCitationSource({ title, description, url }),
 *       })}
 *     `,
 *   })}</p>`
 *
 * The part names and props follow Vercel's AI Elements
 * (`inline-citation.tsx`, Copyright 2023 Vercel, Inc., Apache License 2.0,
 * http://www.apache.org/licenses/LICENSE-2.0). This file changes how each part
 * renders, as shadcn's recipe does: the card is a HoverCard, and its trigger a
 * Button instead of a Badge, so a keyboard can reach it. Focusing the button
 * opens the card, as hovering it does.
 *
 * Vercel's carousel parts wrap embla. Here they are a small pager of their
 * own: one source shown at a time, the others `hidden`, with previous and next
 * buttons and an "n/m" index. nebula's Carousel scrolls a strip and does not
 * say which slide is current, which the index needs.
 *
 * As with Sources, only an `http:` or `https:` URL becomes a link.
 */

import {
	component,
	createContext,
	html,
	inject,
	provide,
	signal,
} from "@c9up/aurora";
import { Button } from "../atoms/Button.js";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { ArrowLeftIcon, ArrowRightIcon } from "../lib/icons.js";
import { type Reactive, read } from "../lib/props.js";
import { styledDiv, styledSpan } from "../lib/styled.js";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "./HoverCard.js";
import { webHost, webHref } from "./Sources.js";

/** The sentence and its citation, which highlights the text on hover. */
export const InlineCitation = styledSpan(
	"inline-citation",
	"group/inline-citation inline items-center gap-1",
);

/** The cited text. */
export const InlineCitationText = styledSpan(
	"inline-citation-text",
	"transition-colors group-hover/inline-citation:bg-accent",
);

export interface InlineCitationCardProps {
	open?: Reactive<boolean>;
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	/** Milliseconds before the card opens. 10 by default, as shadcn's demo. */
	openDelay?: number;
	/** Milliseconds before it closes once the pointer leaves. 100 by default. */
	closeDelay?: number;
	/** The trigger and the body, built in `() =>`. */
	children?: Parts;
}

export const InlineCitationCard = component<InlineCitationCardProps>((props) =>
	HoverCard({
		open: props.open,
		defaultOpen: props.defaultOpen,
		onOpenChange: props.onOpenChange,
		openDelay: props.openDelay ?? 10,
		closeDelay: props.closeDelay ?? 100,
		children: props.children,
	}),
);

/** "nextjs.org", "nextjs.org +2", or "unknown" without a web URL. */
function citationLabel(sources: readonly string[]): string {
	const host = webHost(sources[0])?.replace(/^www\./, "");
	if (host === undefined) return "unknown";
	return sources.length > 1 ? `${host} +${sources.length - 1}` : host;
}

export interface InlineCitationCardTriggerProps {
	/** The cited URLs. The first one's host is the label. */
	sources?: Reactive<readonly string[]>;
	/** Replaces the label. */
	children?: Slot;
	class?: Reactive<string>;
}

/** A small secondary button named after the first source's host. */
export const InlineCitationCardTrigger =
	component<InlineCitationCardTriggerProps>((props) =>
		HoverCardTrigger({
			children: Button({
				variant: "secondary",
				size: "xs",
				class: props.class,
				children:
					props.children ?? (() => citationLabel(read(props.sources) ?? [])),
			}),
		}),
	);

export interface InlineCitationCardBodyProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** The card. Its content is read once, when the card is built. */
export const InlineCitationCardBody = component<InlineCitationCardBodyProps>(
	(props) =>
		HoverCardContent({
			class: () => cn("flex w-64 flex-col gap-1", read(props.class)),
			children: props.children,
		}),
);

export interface InlineCitationSourceProps {
	title?: Reactive<string | undefined>;
	/** The page. Its host is the link's text. */
	url?: Reactive<string | undefined>;
	description?: Reactive<string | undefined>;
	/** After the description, before the link. */
	children?: Slot;
	/** Read after the link by a screen reader. */
	newTabLabel?: string;
	class?: Reactive<string>;
}

/** A source's title, what it says, and a link to it. */
export const InlineCitationSource = component<InlineCitationSourceProps>(
	(props) => {
		const newTab = props.newTabLabel ?? " (opens in a new tab)";
		return html`<div
			data-slot="inline-citation-source"
			class="${() => cn("flex flex-col gap-1", read(props.class))}"
		>${() => {
			const title = read(props.title);
			return title === undefined
				? null
				: html`<div data-slot="inline-citation-source-title" class="font-medium">${title}</div>`;
		}}${() => {
			const description = read(props.description);
			return description === undefined
				? null
				: html`<p data-slot="inline-citation-source-description" class="text-muted-foreground">${description}</p>`;
		}}${slot(props.children)}${() => {
			const url = read(props.url);
			const href = webHref(url);
			if (href === undefined) return null;
			return html`<a
				data-slot="inline-citation-source-link"
				href="${href}"
				target="_blank"
				rel="noreferrer"
				class="text-xs text-muted-foreground underline-offset-4 hover:underline"
			>${webHost(href)?.replace(/^www\./, "")}<span class="sr-only">${newTab}</span></a>`;
		}}</div>`;
	},
);

/** A quote from the source. */
export const InlineCitationQuote = component<{
	children?: Slot;
	class?: Reactive<string>;
}>(
	(props) =>
		html`<blockquote
			data-slot="inline-citation-quote"
			class="${() => cn("border-l-2 pl-3 text-sm text-muted-foreground italic", read(props.class))}"
		>${slot(props.children)}</blockquote>`,
);

interface CitationPagerApi {
	readonly index: () => number;
	readonly count: () => number;
	go(step: 1 | -1): void;
	claim(): number;
}

const CitationPagerContext = createContext<CitationPagerApi>(
	"InlineCitationCarousel",
);

export interface InlineCitationCarouselProps {
	/** What a screen reader calls the pager. "Sources" by default. */
	label?: string;
	class?: Reactive<string>;
	/** The header and the content, built in `() =>`. */
	children?: Parts;
}

/** Several sources behind one citation, one shown at a time. */
export const InlineCitationCarousel = component<InlineCitationCarouselProps>(
	(props) => {
		const index = signal(0);
		let slides = 0;
		const go = (step: 1 | -1): void => {
			const next = index() + step;
			if (next >= 0 && next < slides) index(next);
		};
		provide<CitationPagerApi>(CitationPagerContext, {
			index: () => index(),
			count: () => slides,
			go,
			claim() {
				slides += 1;
				return slides - 1;
			},
		});
		const onKeyDown = (event: KeyboardEvent): void => {
			if (event.key === "ArrowLeft") {
				event.preventDefault();
				go(-1);
			} else if (event.key === "ArrowRight") {
				event.preventDefault();
				go(1);
			}
		};
		return html`<div
			data-slot="inline-citation-carousel"
			role="region"
			aria-roledescription="carousel"
			aria-label="${props.label ?? "Sources"}"
			class="${() => cn("w-full", read(props.class))}"
			@keydown="${onKeyDown}"
		>${props.children?.()}</div>`;
	},
);

/** The slides. */
export const InlineCitationCarouselContent = styledDiv(
	"inline-citation-carousel-content",
	"w-full",
);

export interface InlineCitationCarouselItemProps {
	children?: Slot;
	/** The slide's name from its position. "2 of 6" by default. */
	label?: (position: number, count: number) => string;
	class?: Reactive<string>;
}

/** One source. Hidden unless it is the current one. */
export const InlineCitationCarouselItem =
	component<InlineCitationCarouselItemProps>((props) => {
		const pager = inject(CitationPagerContext);
		const position = pager.claim();
		const label = props.label ?? ((at, count) => `${at} of ${count}`);
		return html`<div
			data-slot="inline-citation-carousel-item"
			role="group"
			aria-roledescription="slide"
			aria-label="${() => label(position + 1, pager.count())}"
			?hidden="${() => pager.index() !== position}"
			class="${() => cn("flex w-full flex-col gap-2 p-4", read(props.class))}"
		>${slot(props.children)}</div>`;
	});

/** The bar over the slides, for the buttons and the index. */
export const InlineCitationCarouselHeader = styledDiv(
	"inline-citation-carousel-header",
	"flex items-center justify-between gap-2 rounded-t-md bg-secondary p-2",
);

export interface InlineCitationCarouselIndexProps {
	/** Replaces the "2/6" text. */
	children?: Slot;
	class?: Reactive<string>;
}

/** "2/6". Announced when it changes. */
export const InlineCitationCarouselIndex =
	component<InlineCitationCarouselIndexProps>((props) => {
		const pager = inject(CitationPagerContext);
		return html`<div
			data-slot="inline-citation-carousel-index"
			aria-live="polite"
			class="${() =>
				cn(
					"flex flex-1 items-center justify-end px-3 py-1 text-xs text-muted-foreground",
					read(props.class),
				)}"
		>${props.children === undefined ? () => `${pager.index() + 1}/${pager.count()}` : slot(props.children)}</div>`;
	});

export interface InlineCitationCarouselButtonProps {
	/** The button's name. "Previous" or "Next" by default. */
	label?: string;
	class?: Reactive<string>;
}

export const InlineCitationCarouselPrev =
	component<InlineCitationCarouselButtonProps>((props) => {
		const pager = inject(CitationPagerContext);
		return Button({
			variant: "ghost",
			size: "icon-xs",
			label: props.label ?? "Previous",
			class: props.class,
			disabled: () => pager.index() === 0,
			onClick: () => pager.go(-1),
			children: ArrowLeftIcon({ class: "rtl:rotate-180" }),
		});
	});

export const InlineCitationCarouselNext =
	component<InlineCitationCarouselButtonProps>((props) => {
		const pager = inject(CitationPagerContext);
		return Button({
			variant: "ghost",
			size: "icon-xs",
			label: props.label ?? "Next",
			class: props.class,
			disabled: () => pager.index() >= pager.count() - 1,
			onClick: () => pager.go(1),
			children: ArrowRightIcon({ class: "rtl:rotate-180" }),
		});
	});

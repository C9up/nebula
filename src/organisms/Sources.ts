/**
 * Sources — the pages an answer used, folded under one line.
 *
 *   Sources({ children: () => html`
 *     ${SourcesTrigger({ count: 3 })}
 *     ${SourcesContent({ children: sources.map((source) =>
 *       Source({ href: source.url, title: source.title }),
 *     ) })}
 *   ` })
 *
 * The part names and props follow Vercel's AI Elements (`sources.tsx`,
 * Copyright 2023 Vercel, Inc., Apache License 2.0,
 * http://www.apache.org/licenses/LICENSE-2.0). This file changes how each part
 * renders: it is built on nebula's Trace, as shadcn's recipe is.
 *
 * A source comes from the model's output, so its URL is not trusted: only an
 * `http:` or `https:` URL becomes a link. A `javascript:` URL in a link would
 * run in the page on a click.
 */

import { component, html } from "@c9up/aurora";
import type { Parts, Slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { ArrowUpRightIcon, GlobeIcon } from "../lib/icons.js";
import { type Reactive, read } from "../lib/props.js";
import {
	Trace,
	TraceCollapsible,
	TraceCollapsibleContent,
	TraceCollapsibleTrigger,
	TraceIcon,
	TraceLine,
	TraceTitle,
} from "../molecules/Trace.js";
import { controllable } from "../primitives/controllable.js";

/** The URL as a link target, or `undefined` when it is not a web page. */
export function webHref(url: string | undefined): string | undefined {
	if (url === undefined) return undefined;
	try {
		const parsed = new URL(url);
		return parsed.protocol === "https:" || parsed.protocol === "http:"
			? parsed.href
			: undefined;
	} catch {
		return undefined;
	}
}

/** The host of a web URL, or `undefined` when it is not one. */
export function webHost(url: string | undefined): string | undefined {
	const href = webHref(url);
	return href === undefined ? undefined : new URL(href).hostname;
}

interface SourcesBase {
	defaultOpen?: boolean;
	class?: Reactive<string>;
	/** The trigger and the content, built in `() =>`. */
	children?: Parts;
}

/** As TraceCollapsible, a controlled `open` comes with its `onOpenChange`. */
export type SourcesProps = SourcesBase &
	(
		| { open?: undefined; onOpenChange?: (open: boolean) => void }
		| { open: Reactive<boolean>; onOpenChange: (open: boolean) => void }
	);

export const Sources = component<SourcesProps>((props) => {
	const state = controllable<boolean>({
		value: props.open,
		initial: props.defaultOpen ?? false,
		onChange: props.onOpenChange,
	});
	return Trace({
		class: () => cn(read(props.class)),
		children: TraceCollapsible({
			open: () => state.current(),
			onOpenChange: (open) => state.set(open),
			children: props.children,
		}),
	});
});

export interface SourcesTriggerProps {
	/** How many sources the content lists, for the default title. */
	count?: Reactive<number>;
	/** The title. Defaults to "Used 3 sources". */
	children?: Slot;
	/** The glyph before the title. A globe by default. */
	icon?: Slot;
	class?: Reactive<string>;
}

/** The line that opens the list. Its title says how many sources there are. */
export const SourcesTrigger = component<SourcesTriggerProps>((props) =>
	TraceCollapsibleTrigger({
		class: props.class,
		children: TraceLine({
			children: html`${TraceIcon({ children: props.icon ?? GlobeIcon() })}${TraceTitle(
				{
					children:
						props.children ?? (() => `Used ${read(props.count) ?? 0} sources`),
				},
			)}`,
		}),
	}),
);

export interface SourcesContentProps {
	/** The `Source` links. */
	children?: Slot;
	/** On the inner box, which carries the rule and the indent. */
	class?: Reactive<string>;
}

export const SourcesContent = component<SourcesContentProps>((props) =>
	TraceCollapsibleContent({
		class: props.class,
		children: Trace({ children: props.children }),
	}),
);

export interface SourceProps {
	/** The page. Only an `http:` or `https:` URL becomes a link. */
	href?: Reactive<string | undefined>;
	/** The page's name. Defaults to the URL's host. */
	title?: Reactive<string | undefined>;
	/** Replaces the line's content: the title and the arrow. */
	children?: Slot;
	/** Read after the title by a screen reader. */
	newTabLabel?: string;
	class?: Reactive<string>;
}

/** One page, as a link that opens in a new tab. */
export const Source = component<SourceProps>((props) => {
	const href = (): string | undefined => webHref(read(props.href));
	const title = (): string =>
		read(props.title) ?? webHost(read(props.href)) ?? read(props.href) ?? "";
	const newTab = props.newTabLabel ?? " (opens in a new tab)";
	return html`<a
		data-slot="source"
		href="${href}"
		target="_blank"
		rel="noreferrer"
		class="${() => cn(read(props.class))}"
	>${TraceLine({
		children:
			props.children ??
			html`${TraceTitle({
				children: html`${title}${() =>
					href() === undefined
						? null
						: html`<span class="sr-only">${newTab}</span>`}`,
			})}${TraceIcon({ children: ArrowUpRightIcon() })}`,
	})}</a>`;
});

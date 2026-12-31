/**
 * PdfView — the pages of a document as images, asked for as they come near.
 *
 *   PdfView({
 *     label: "Lease",
 *     pages: [{ width: 595, height: 842 }, { width: 595, height: 842 }],
 *     loadPage: (index) => `/documents/12/pages/${index}.png`,
 *   })
 *
 * nebula reads no PDF: the application gives each page's size and, on demand,
 * the address of its image.
 *
 * Each page's place is held by an empty `<svg>` of the page's size, which the
 * server can render: an `aspect-ratio` would be a `style` attribute, which a
 * Content-Security-Policy blocks. The image is laid over it, so nothing moves
 * when it arrives.
 *
 * An `IntersectionObserver` asks for the pages near the viewport. Its root is
 * the nearest ancestor that scrolls, else the document: `rootMargin` grows the
 * root only, so with the default root a scrolling panel would preload nothing.
 * A page that goes away before its answer is aborted, and asked again when it
 * comes back; a page that has its address keeps it.
 *
 * A new `pages` array is another document: every page starts again, and the
 * answers still on their way are ignored. Keep the same array while the
 * document is the same.
 */

import {
	component,
	each,
	html,
	memo,
	on,
	onMount,
	onUnmount,
	type ReadSignal,
	ref,
	signal,
	untrack,
} from "@c9up/aurora";
import { Button } from "../atoms/Button.js";
import { cn } from "../lib/cn.js";
import { fill } from "../lib/fill.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";

/** A page's size, in any unit: only the proportion counts. */
export interface PdfViewPage {
	readonly width: number;
	readonly height: number;
}

export interface PdfViewLabels {
	/** Names a page. Default `"Page {page} of {count}"`. */
	page: string;
	/** Default `"This page could not be shown."`. */
	failed: string;
	/** Default `"Retry"`. */
	retry: string;
}

const LABELS: PdfViewLabels = {
	page: "Page {page} of {count}",
	failed: "This page could not be shown.",
	retry: "Retry",
};

export interface PdfViewProps {
	pages: Reactive<readonly PdfViewPage[]>;
	/**
	 * The address of page `index` (from 0). `signal` aborts when the answer is
	 * no longer wanted. Making and revoking an object URL is the caller's.
	 */
	loadPage: (
		index: number,
		options: { signal: AbortSignal },
	) => string | Promise<string>;
	/** The list's accessible name. */
	label: Reactive<string>;
	/**
	 * How far ahead pages are asked for, above and below: a CSS length, or a
	 * percentage of the visible height. Default `"100%"`.
	 */
	margin?: string;
	labels?: Partial<PdfViewLabels>;
	/** On the list. */
	class?: Reactive<string>;
	/** On each page, for its width, border or background. */
	pageClass?: string;
}

/** The nearest element, from `start` up, that scrolls its content. */
function scrollerOf(start: Element): Element | Document {
	const doc = start.ownerDocument;
	for (
		let element: Element | null = start;
		element !== null && element !== doc.body && element !== doc.documentElement;
		element = element.parentElement
	) {
		const { overflowY } = getComputedStyle(element);
		// `overflow: auto` on a box as tall as its content scrolls nothing.
		if (
			(overflowY === "auto" || overflowY === "scroll") &&
			element.scrollHeight > element.clientHeight
		)
			return element;
	}
	return doc;
}

/** A percentage is of the visible height: resolved here, not by `rootMargin`. */
function verticalMargin(margin: string, root: Element | Document): string {
	const percent = /^\s*(\d*\.?\d+)%\s*$/.exec(margin)?.[1];
	if (percent === undefined) return margin;
	const height =
		root instanceof Element ? root.clientHeight : window.innerHeight;
	return `${Math.round((height * Number(percent)) / 100)}px`;
}

/** Told whether its page is near the viewport; returns how to stop. */
type Watch = (element: Element, near: (isNear: boolean) => void) => () => void;

interface Entry extends PdfViewPage {
	readonly key: string;
	readonly index: number;
	readonly count: number;
}

export const PdfView = component<PdfViewProps>((props) => {
	const labels = { ...LABELS, ...props.labels };
	const listRef = ref<HTMLOListElement>();

	let list: readonly PdfViewPage[] | undefined;
	let generation = 0;
	const entries = memo((): readonly Entry[] => {
		const next = read(props.pages);
		if (next !== list) {
			list = next;
			generation += 1;
		}
		return next.map(({ width, height }, index) => ({
			key: `${generation}-${index}`,
			index,
			count: next.length,
			width,
			height,
		}));
	});

	const watched = new Map<Element, (isNear: boolean) => void>();
	let observer: IntersectionObserver | undefined;
	let resizes: ResizeObserver | undefined;
	let current: { root: Element | Document; margin: string } | undefined;
	const observes = typeof IntersectionObserver === "function";

	/** (Re)build the observer when what scrolls, or its height, changed. */
	function observe(): void {
		const element = untrack(() => listRef());
		if (element === null || !observes) return;
		const root = scrollerOf(element);
		const margin = verticalMargin(props.margin ?? "100%", root);
		if (current?.root === root && current.margin === margin) return;
		if (current?.root instanceof Element && current.root !== element)
			resizes?.unobserve(current.root);
		current = { root, margin };
		if (root instanceof Element) resizes?.observe(root);
		observer?.disconnect();
		observer = new IntersectionObserver(
			(records) => {
				for (const record of records)
					watched.get(record.target)?.(record.isIntersecting);
			},
			{ root, rootMargin: `${margin} 0px` },
		);
		for (const page of watched.keys()) observer.observe(page);
	}

	/** Whether the pages just added are still to be looked at. */
	let arriving = false;

	const watch: Watch = (element, near) => {
		watched.set(element, near);
		// More pages may make something scroll that did not, without a resize: a
		// list of a fixed height keeps its size.
		if (!arriving) {
			arriving = true;
			queueMicrotask(() => {
				arriving = false;
				if (observer !== undefined) observe();
			});
		}
		// Without the observer (jsdom), every page is near.
		if (!observes) near(true);
		observer?.observe(element);
		return () => {
			watched.delete(element);
			observer?.unobserve(element);
		};
	};

	on("window", "resize", observe);
	onMount(() => {
		const element = listRef();
		if (element === null) return;
		// A list that grows may make its ancestor scroll.
		if (typeof ResizeObserver === "function") {
			resizes = new ResizeObserver(observe);
			resizes.observe(element);
		}
		observe();
	});
	onUnmount(() => {
		observer?.disconnect();
		observer = undefined;
		resizes?.disconnect();
	});

	return html`<ol
		ref=${listRef}
		role="list"
		data-slot="pdf-view"
		aria-label="${() => read(props.label)}"
		class="${() => cn("m-0 flex list-none flex-col gap-3 p-0", read(props.class))}"
	>${each(
		entries,
		(entry) => entry.key,
		(entry) =>
			Page({
				entry,
				labels,
				watch,
				loadPage: props.loadPage,
				class: props.pageClass,
			}),
	)}</ol>`;
});

type State =
	| { readonly status: "idle" | "loading" | "failed" }
	| { readonly status: "ready"; readonly src: string };

const Page = component<{
	entry: ReadSignal<Entry>;
	labels: PdfViewLabels;
	watch: Watch;
	loadPage: PdfViewProps["loadPage"];
	class?: string;
}>((props) => {
	// A page belongs to one document: its entry never changes.
	const { index, count, width, height } = untrack(() => props.entry());
	const name = fill(props.labels.page, {
		page: String(index + 1),
		count: String(count),
	});
	const messageId = uid("pdf-view-error");
	const item = ref<HTMLLIElement>();
	const state = signal<State>({ status: "idle" });
	let request: AbortController | undefined;
	let stop: (() => void) | undefined;

	async function load(): Promise<void> {
		const own = new AbortController();
		request = own;
		state({ status: "loading" });
		try {
			const src = await props.loadPage(index, { signal: own.signal });
			if (!own.signal.aborted) state({ status: "ready", src });
		} catch {
			if (!own.signal.aborted) state({ status: "failed" });
		}
	}

	function near(isNear: boolean): void {
		const { status } = untrack(() => state());
		if (isNear && status === "idle") void load();
		else if (!isNear && status === "loading") {
			request?.abort();
			state({ status: "idle" });
		}
	}

	function retry(): void {
		// The button goes away: the focus stays on its page.
		item()?.focus({ preventScroll: true });
		void load();
	}

	onMount(() => {
		const element = item();
		if (element !== null) stop = props.watch(element, near);
	});
	onUnmount(() => {
		stop?.();
		request?.abort();
	});

	const content = () => {
		const now = state();
		if (now.status === "ready")
			return html`<img
				data-slot="pdf-view-image"
				src="${now.src}"
				alt="${name}"
				class="absolute inset-0 size-full object-contain"
				@error="${() => state({ status: "failed" })}"
			/>`;
		if (now.status !== "failed")
			return html`<span class="sr-only">${name}</span>`;
		return html`<div
			data-slot="pdf-view-error"
			class="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-sm"
		><p id="${messageId}" role="alert"><span class="sr-only">${name}. </span>${props.labels.failed}</p>${Button(
			{
				variant: "outline",
				size: "sm",
				dataSlot: "pdf-view-retry",
				onClick: retry,
				children: props.labels.retry,
			},
		)}</div>`;
	};

	return html`<li
		ref=${item}
		data-slot="pdf-view-page"
		data-state="${() => state().status}"
		tabindex="-1"
		class="${cn(
			"relative w-full shrink-0 overflow-hidden rounded-sm bg-muted outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
			props.class,
		)}"
	><svg
		xmlns="http://www.w3.org/2000/svg"
		data-slot="pdf-view-place"
		aria-hidden="true"
		width="${width}"
		height="${height}"
		viewBox="0 0 ${width} ${height}"
		class="block h-auto w-full"
	></svg>${content}</li>`;
});

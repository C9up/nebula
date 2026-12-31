/**
 * QuoteSelection — a button beside a selected passage, to answer it.
 *
 *   QuoteSelection({
 *     onQuote: ({ text }) => draft(`${toMarkdownQuote(text)}\n\n`),
 *     children: html`<p>${answer}</p>`,
 *   })
 *
 * The button is in a portal, so nothing around the content clips it or moves
 * when it appears. It is placed with `resolvePosition` and not `autoPosition`,
 * which follows an element: a selection is only a rectangle.
 *
 * A mouse shows it on release; a keyboard or a finger on the selection
 * handles, once the selection has stopped changing.
 */

import { component, html, onMount, ref, signal, untrack } from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import { type Child, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { fill } from "../lib/fill.js";
import { type Reactive, read } from "../lib/props.js";
import {
	type DismissableLayer,
	dismissable,
} from "../primitives/dismissable.js";
import { type Rect, resolvePosition } from "../primitives/floating.js";
import { allowFocusIn } from "../primitives/focusTrap.js";
import { type Portal, portal } from "../primitives/portal.js";

export interface Quote {
	/** The selected text, as it reads. */
	text: string;
	/** A copy of the selection's range: it outlives the selection. */
	range: Range;
}

export interface QuoteSelectionProps {
	/** The content that can be quoted. */
	children?: Slot;
	onQuote: (quote: Quote) => void;
	/** The button's text. Default `"Quote"`. */
	label?: string;
	/** In place of the quote glyph; a function, built each time the button shows. */
	icon?: () => Child;
	/** Longer passages are cut to this many characters, then `…`. */
	maxLength?: number;
	/**
	 * Said politely when the button appears. `{label}` is the button's text.
	 * Default `"{label} button available. Press Tab to reach it."`.
	 */
	announcement?: string;
	class?: Reactive<string>;
}

/** A passage as a Markdown blockquote. */
export function toMarkdownQuote(text: string): string {
	return text
		.replace(/\r\n?/g, "\n")
		.trim()
		.split("\n")
		.map((line) => (line.trim() === "" ? ">" : `> ${line}`))
		.join("\n");
}

/** Under a finger's selection hang the system's handles. */
const GAP = { fine: 8, coarse: 32 };
const PADDING = 8;
/** How long a selection made without a mouse must hold still. */
const PAUSE_MS = 300;

/** Lucide's `quote`. */
const quoteIcon = () =>
	html`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" data-icon="inline-start"><path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z" /><path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z" /></svg>`;

function inField(node: Node): boolean {
	const element = node instanceof Element ? node : node.parentElement;
	return element !== null && element.closest("input, textarea") !== null;
}

/** The selection's range, if the whole of what it says is inside `root`. */
function rangeInside(root: HTMLElement): Range | null {
	const selection = document.getSelection();
	if (selection === null || selection.rangeCount === 0) return null;
	if (selection.isCollapsed) return null;
	// A field keeps its own selection, which the document's only points near.
	const active = document.activeElement;
	if (active !== null && root.contains(active) && inField(active)) return null;
	const range = selection.getRangeAt(0).cloneRange();
	if (!root.contains(range.startContainer) || inField(range.startContainer))
		return null;
	if (!root.contains(range.endContainer)) {
		// A triple click on the last block ends at the start of what follows:
		// nothing outside is actually selected.
		const past = range.cloneRange();
		past.setStart(root, root.childNodes.length);
		if (past.toString().trim() !== "") return null;
		range.setEnd(root, root.childNodes.length);
	}
	return range.toString().trim() === "" ? null : range;
}

/**
 * The part of the range that can be seen: within the viewport and every box
 * around it that clips. `null` when none of it is.
 */
function visibleRect(range: Range): Rect | null {
	const box = range.getBoundingClientRect();
	let { left, top, right, bottom } = box;
	let node: Node | null = range.commonAncestorContainer;
	while (node !== null && node !== document.body) {
		if (node instanceof Element) {
			const style = getComputedStyle(node);
			if (
				[style.overflowX, style.overflowY].some(
					(value) => value !== "" && value !== "visible",
				)
			) {
				const clip = node.getBoundingClientRect();
				left = Math.max(left, clip.left);
				top = Math.max(top, clip.top);
				right = Math.min(right, clip.right);
				bottom = Math.min(bottom, clip.bottom);
			}
		}
		node = node.parentNode;
	}
	left = Math.max(left, 0);
	top = Math.max(top, 0);
	right = Math.min(right, window.innerWidth);
	bottom = Math.min(bottom, window.innerHeight);
	if (right <= left || bottom <= top) return null;
	return { x: left, y: top, width: right - left, height: bottom - top };
}

export const QuoteSelection = component<QuoteSelectionProps>((props) => {
	const label = props.label ?? "Quote";
	const announcement = fill(
		props.announcement ?? "{label} button available. Press Tab to reach it.",
		{ label },
	);
	const announced = signal("");
	const root = ref<HTMLDivElement>();

	interface Shown {
		readonly mount: Portal;
		readonly button: HTMLButtonElement;
		readonly layer: DismissableLayer;
		readonly disallowFocus: () => void;
		readonly observer: MutationObserver;
	}
	let shown: Shown | null = null;
	let quote: Quote | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	/** A mouse or a pen is held down: the selection is still being drawn. */
	let drawing = false;
	/** Closed with Escape, until the selection changes. */
	let dismissed = false;
	/** Tab has been through the button: the next ones are the page's. */
	let passed = false;
	/** Where the focus was before the button took it. */
	let origin: HTMLElement | null = null;

	function hide(): void {
		const current = shown;
		if (current === null) return;
		shown = null;
		const focused = document.activeElement === current.button;
		current.observer.disconnect();
		current.layer.remove();
		current.disallowFocus();
		current.mount.close();
		if (focused) origin?.focus({ preventScroll: true });
	}

	/** The selection is over: the next one is announced again. */
	function end(): void {
		clearTimeout(timer);
		quote = null;
		hide();
		announced("");
	}

	function place(): void {
		if (shown === null || quote === null) return;
		const { host } = shown.mount;
		const anchor = visibleRect(quote.range);
		host.hidden = anchor === null;
		if (anchor === null) return;
		const coarse =
			typeof matchMedia === "function" &&
			matchMedia("(pointer: coarse)").matches;
		const size = shown.button.getBoundingClientRect();
		const viewport = {
			width: window.innerWidth,
			height: window.innerHeight,
		};
		const { x, y } = resolvePosition(anchor, size, viewport, {
			placement: "bottom",
			offset: coarse ? GAP.coarse : GAP.fine,
			padding: PADDING,
		});
		const lowest = viewport.height - size.height - PADDING;
		host.style.left = `${Math.round(x)}px`;
		host.style.top = `${Math.round(Math.max(PADDING, Math.min(y, lowest)))}px`;
	}

	function show(content: HTMLElement): void {
		const mount = portal(
			html`<button
				type="button"
				data-slot="quote-selection-button"
				class="${buttonVariants({ variant: "outline", size: "sm", class: "bg-popover text-popover-foreground shadow-md dark:bg-popover" })}"
				@pointerdown="${(event: Event) => event.preventDefault()}"
				@mousedown="${(event: Event) => event.preventDefault()}"
				@click="${press}"
				@keydown="${onButtonKeyDown}"
			>${props.icon === undefined ? quoteIcon() : slot(props.icon)}${label}</button>`,
		);
		const button = mount.host.querySelector("button");
		if (button === null) {
			mount.close();
			return;
		}
		mount.host.setAttribute("data-slot", "quote-selection-portal");
		mount.host.className = "fixed z-50 w-max";
		const observer = new MutationObserver(() => evaluate());
		observer.observe(content, {
			subtree: true,
			childList: true,
			characterData: true,
		});
		shown = {
			mount,
			button,
			observer,
			// Escape closes the button before any dialog around it.
			layer: dismissable({
				element: () => button,
				outsideFocus: true,
				onDismiss: (reason) => {
					if (reason !== "escape") return;
					dismissed = true;
					hide();
				},
			}),
			disallowFocus: allowFocusIn(button),
		};
		announced(announcement);
	}

	/** Read the selection and show, move or remove the button accordingly. */
	function evaluate(): void {
		clearTimeout(timer);
		const content = untrack(root);
		if (content === null || drawing) return;
		const range = rangeInside(content);
		if (range === null) {
			end();
			return;
		}
		const selected = document.getSelection()?.toString() ?? "";
		const max = props.maxLength;
		const text =
			max !== undefined && selected.length > max
				? `${selected.slice(0, max).trimEnd()}…`
				: selected;
		quote = { text, range };
		if (dismissed) return;
		if (shown === null) show(content);
		place();
	}

	function press(): void {
		const chosen = quote;
		if (chosen === null) return;
		end();
		document.getSelection()?.removeAllRanges();
		props.onQuote(chosen);
	}

	function onButtonKeyDown(event: KeyboardEvent): void {
		if (event.key !== "Tab" || shown === null) return;
		passed = true;
		// The button is at the end of the body: go on from where the person was.
		if (origin === null) shown.button.blur();
		else {
			origin.focus({ preventScroll: true });
			if (event.shiftKey) event.preventDefault();
		}
	}

	function onKeyDown(event: KeyboardEvent): void {
		if (event.key !== "Tab" || event.shiftKey || event.defaultPrevented) return;
		if (event.ctrlKey || event.metaKey || event.altKey) return;
		const content = untrack(root);
		if (shown === null || shown.mount.host.hidden || passed) return;
		const active = document.activeElement;
		if (active === shown.button) return;
		if (active !== document.body && !content?.contains(active)) return;
		event.preventDefault();
		origin =
			active instanceof HTMLElement && active !== document.body ? active : null;
		shown.button.focus({ preventScroll: true });
	}

	function onSelectionChange(): void {
		dismissed = false;
		passed = false;
		clearTimeout(timer);
		if (drawing) {
			// A new drag starts by dropping the old selection: the next one is
			// announced again.
			if (document.getSelection()?.isCollapsed !== false) announced("");
			return;
		}
		const content = untrack(root);
		if (content === null || rangeInside(content) === null) end();
		else timer = setTimeout(evaluate, PAUSE_MS);
	}

	function onPointerDown(event: PointerEvent): void {
		// A finger's drag scrolls; it selects through the handles only.
		if (event.pointerType === "touch" || event.button !== 0) return;
		if (event.target === shown?.button) return;
		if (event.target instanceof Node && shown?.button.contains(event.target))
			return;
		drawing = true;
		clearTimeout(timer);
		hide();
	}

	function onPointerEnd(): void {
		if (!drawing) return;
		drawing = false;
		// The browser settles the selection after the release.
		clearTimeout(timer);
		timer = setTimeout(evaluate);
	}

	onMount(() => {
		const stopping = new AbortController();
		const { signal: abort } = stopping;
		const capture = { capture: true, signal: abort };
		document.addEventListener("selectionchange", onSelectionChange, {
			signal: abort,
		});
		document.addEventListener("pointerdown", onPointerDown, capture);
		document.addEventListener("pointerup", onPointerEnd, capture);
		document.addEventListener("pointercancel", onPointerEnd, capture);
		document.addEventListener("dragend", onPointerEnd, capture);
		document.addEventListener("keydown", onKeyDown, { signal: abort });
		window.addEventListener("blur", onPointerEnd, { signal: abort });
		window.addEventListener("scroll", place, capture);
		window.addEventListener("resize", place, { signal: abort });
		return () => {
			stopping.abort();
			end();
		};
	});

	return html`<div
		ref=${root}
		data-slot="quote-selection"
		class="${() => cn(read(props.class))}"
	>${slot(props.children)}</div><span aria-live="polite" class="sr-only">${announced}</span>`;
});

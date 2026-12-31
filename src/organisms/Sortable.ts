/**
 * Sortable — a list to put in order by its handles.
 *
 *   Sortable({
 *     label: "Steps",
 *     items: steps,
 *     itemKey: (step) => step.id,
 *     itemLabel: (step) => step.name,
 *     onMove: ({ from, to }) => steps(moveItem(steps(), from, to)),
 *   })
 *
 * shadcn has none. `Kanban` moves cards between columns; this is the plain
 * list, on the same `heldDrag`.
 *
 * **Controlled.** A move calls `onMove` with the two ranks; the list never
 * moves an item itself. The caller updates `items` (at once, or once the server
 * agrees) or does not, and the item stays where it was.
 *
 * **Only the handle drags.** The rest of a row scrolls under a finger and may
 * hold links, fields and buttons. So the handle can take the finger at once,
 * with no long press.
 *
 * **Without dragging** (WCAG 2.5.7): the handle is a button, and the arrows
 * move its item by one, Home and End to an end of the list. There is no mode
 * to enter: each press is a move of its own, undone by the opposite key.
 *
 * **Announced once done.** A screen reader is told the new rank when `items`
 * shows it, not when the move is asked for: a refused move says nothing.
 */

import {
	component,
	each,
	effect,
	html,
	type ReadSignal,
	ref,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import type { Child } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { fill } from "../lib/fill.js";
import { GripVerticalIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import {
	type HeldPoint,
	heldDrag,
	scrollNearEdge,
	verticalScroller,
} from "../primitives/heldDrag.js";

/** An item put somewhere else. */
export interface SortableChange<T> {
	item: T;
	/** Its rank before, from 0. */
	from: number;
	/** Its rank once moved, from 0. */
	to: number;
}

/**
 * The words the list writes itself. `{label}`, `{position}` and `{count}` are
 * replaced where they appear.
 */
export interface SortableLabels {
	/** The name of a handle. */
	handle: string;
	/** How a screen reader is told to use a handle. */
	keyboardHint: string;
	/** Announced once an item has moved. */
	moved: string;
}

const DEFAULT_LABELS: SortableLabels = {
	handle: "Move {label}",
	keyboardHint: "Arrow up and arrow down move the item, Home and End too.",
	moved: "{label}: {position} of {count}.",
};

export interface SortableProps<T> {
	/** The list's accessible name. */
	label: Reactive<string>;
	items: Reactive<readonly T[]>;
	/** Identifies an item across moves. */
	itemKey: (item: T) => string;
	/** Names an item: read with its handle, and announced when it moves. */
	itemLabel: (item: T) => string;
	/** An item put somewhere else. */
	onMove: (change: SortableChange<T>) => void;
	/** What a row shows after its handle. Default: its label. */
	renderItem?: (item: ReadSignal<T>) => Child;
	/** Leaves the order as it is. */
	disabled?: Reactive<boolean>;
	labels?: Partial<SortableLabels>;
	class?: Reactive<string>;
	/** Classes of each row. */
	itemClass?: string;
}

/** The list with the item of rank `from` moved to rank `to`. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
	const next = [...list];
	next.splice(to, 0, ...next.splice(from, 1));
	return next;
}

/** How long a moved item may take to show, for a server that answers. */
const SETTLE_WITHIN = 5000;

/** The line where a held item would land, above the element that carries it. */
const DROP_LINE =
	"data-drop:before:bg-primary data-drop:before:absolute data-drop:before:inset-x-0 data-drop:before:-top-px data-drop:before:h-0.5 data-drop:before:rounded-full data-drop:before:content-['']";

export function Sortable<T>(props: SortableProps<T>): TemplateResult {
	// A component around the body, for its hooks; generic props are closed over
	// rather than passed, as in `Tree`.
	return component(() => body(props))();
}

function body<T>(props: SortableProps<T>): TemplateResult {
	const labels: SortableLabels = { ...DEFAULT_LABELS, ...props.labels };
	const hintId = uid("sortable-hint");
	const list = ref<HTMLElement>();
	const announcement = signal("");
	/** The item held by a pointer, and the rank it would take. */
	const held = signal<{ key: string; to: number } | null>(null);

	const items = (): readonly T[] => read(props.items);
	const isDisabled = (): boolean => readOr(props.disabled, false);
	const rankOf = (key: string): number =>
		items().findIndex((item) => props.itemKey(item) === key);

	/** The rows, the held one included. Direct children: a row may hold a list. */
	const rows = (): HTMLElement[] =>
		[...(list()?.children ?? [])].filter(
			(row): row is HTMLElement =>
				row instanceof HTMLElement && row.dataset.slot === "sortable-item",
		);

	// ─── moving ──────────────────────────────────────────────────────

	/** A move asked for, until `items` shows it. */
	let asked: { key: string; to: number; until: number } | null = null;

	function move(key: string, to: number): void {
		const from = rankOf(key);
		const item = items()[from];
		if (item === undefined || to === from || to < 0 || to >= items().length)
			return;
		asked = { key, to, until: Date.now() + SETTLE_WITHIN };
		props.onMove({ item, from, to });
	}

	effect(() => {
		const all = items();
		const disabled = isDisabled();
		untrack(() => {
			// What is held may leave while it is: another person removed it.
			const now = held();
			if (now !== null && (disabled || rankOf(now.key) === -1)) {
				drag.stop();
				held(null);
			}
			settle(all);
		});
	});

	/** Announce the move asked for once it shows, and keep the focus on it. */
	function settle(all: readonly T[]): void {
		if (asked === null) return;
		const { key, to, until } = asked;
		const item = all[to];
		if (Date.now() > until) asked = null;
		if (asked === null || item === undefined || props.itemKey(item) !== key)
			return;
		asked = null;
		announcement(
			fill(labels.moved, {
				label: props.itemLabel(item),
				position: String(to + 1),
				count: String(all.length),
			}),
		);
		// A row that moves in the document loses the focus. Someone who went on to
		// something else meanwhile is left there.
		queueMicrotask(() => {
			const active = document.activeElement;
			if (active !== null && active !== document.body) return;
			const row = rows().find((one) => one.dataset.key === key);
			row
				?.querySelector<HTMLElement>(':scope > [data-slot="sortable-handle"]')
				?.focus();
		});
	}

	// ─── pointer ─────────────────────────────────────────────────────

	/** The key of the item the pointer went down on. */
	let pressed: string | null = null;

	const drag = heldDrag({
		copySlot: "sortable-copy",
		copyClass: "list-none",
		onLift: () => {
			const from = pressed === null ? -1 : rankOf(pressed);
			if (pressed === null || from === -1 || isDisabled()) return false;
			held({ key: pressed, to: from });
			return true;
		},
		onMove: follow,
		onFrame: (point) => {
			const element = list();
			return (
				element !== null &&
				scrollNearEdge(verticalScroller(element), point, "y")
			);
		},
		onDrop: () => {
			const now = held();
			held(null);
			if (now !== null) move(now.key, now.to);
		},
		onCancel: () => {
			held(null);
		},
	});

	/** The rank under the pointer: past an end of the list, that end. */
	function follow({ y }: HeldPoint): void {
		const now = held();
		if (now === null) return;
		const above = rows().filter((row) => {
			if (row.dataset.key === now.key) return false;
			const rect = row.getBoundingClientRect();
			return rect.top + rect.height / 2 < y;
		});
		if (above.length !== now.to) held({ ...now, to: above.length });
	}

	function onPointerDown(item: T, event: PointerEvent): void {
		const handle = event.currentTarget;
		if (isDisabled() || !(handle instanceof HTMLElement)) return;
		const row = handle.parentElement;
		if (row === null || drag.isPressed()) return;
		pressed = props.itemKey(item);
		drag.start(event, row);
	}

	// ─── keyboard ────────────────────────────────────────────────────

	function onKeyDown(item: T, event: KeyboardEvent): void {
		if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)
			return;
		const key = props.itemKey(item);
		const targets: Readonly<Record<string, number>> = {
			ArrowUp: rankOf(key) - 1,
			ArrowDown: rankOf(key) + 1,
			Home: 0,
			End: items().length - 1,
		};
		const to = targets[event.key];
		if (to === undefined) return;
		event.preventDefault();
		if (held() === null && !isDisabled()) move(key, to);
	}

	// ─── rendering ───────────────────────────────────────────────────

	/** The key of the row to mark, `null` for the end of the list, or nothing. */
	const marked = (): string | null | undefined => {
		const now = held();
		if (now === null || rankOf(now.key) === now.to) return undefined;
		const others = items().filter((item) => props.itemKey(item) !== now.key);
		const next = others[now.to];
		return next === undefined ? null : props.itemKey(next);
	};

	return html`<div
		data-slot="sortable"
		data-dragging="${() => (held() === null ? undefined : "")}"
		class="${() => cn("relative min-w-0 data-dragging:[&_*]:cursor-grabbing", read(props.class))}"
	>
		<span id="${hintId}" hidden>${labels.keyboardHint}</span>
		<div role="status" aria-live="polite" class="sr-only">${() => announcement()}</div>
		<ul
			ref=${list}
			role="list"
			data-slot="sortable-list"
			aria-label="${() => read(props.label)}"
			class="m-0 flex list-none flex-col p-0"
		>
			${each(
				items,
				props.itemKey,
				(item) => html`<li
					data-slot="sortable-item"
					data-key="${() => props.itemKey(item())}"
					data-held="${() => (held()?.key === props.itemKey(item()) ? "" : undefined)}"
					data-drop="${() => (marked() === props.itemKey(item()) ? "" : undefined)}"
					class="${cn(
						"relative flex items-center gap-1 bg-background text-sm data-held:opacity-50",
						DROP_LINE,
						props.itemClass,
					)}"
				><button
						type="button"
						data-slot="sortable-handle"
						aria-label="${() => fill(labels.handle, { label: props.itemLabel(item()) })}"
						aria-describedby="${hintId}"
						?disabled="${isDisabled}"
						class="flex size-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground outline-none select-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 pointer-coarse:size-11 [&_svg]:size-4"
						@pointerdown="${(event: PointerEvent) => onPointerDown(item(), event)}"
						@keydown="${(event: KeyboardEvent) => onKeyDown(item(), event)}"
						@contextmenu="${(event: Event) => {
							// The long press of a finger that holds, not a request for a menu.
							if (drag.isTouched()) event.preventDefault();
						}}"
					>${GripVerticalIcon()}</button><div
						data-slot="sortable-content"
						class="min-w-0 flex-1"
					>${props.renderItem === undefined ? () => props.itemLabel(item()) : props.renderItem(item)}</div></li>`,
			)}
			<li
				role="presentation"
				data-slot="sortable-end"
				data-drop="${() => (marked() === null ? "" : undefined)}"
				class="${cn("relative h-0", DROP_LINE)}"
			></li>
		</ul>
	</div>`;
}

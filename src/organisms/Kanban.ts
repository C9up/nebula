/**
 * Kanban — columns of cards that move from one to the next.
 *
 * shadcn has no board; the usual ones are built on a drag-and-drop library.
 * This one keeps to what a board of tasks needs: a few columns, cards that
 * move between them and within them, by finger, mouse, keyboard or menu alike.
 *
 * **Columns and cards are data.** A card names its column; the order of
 * `cards` is their order in it. A card whose column is not shown is not drawn.
 *
 * **Controlled.** A drop calls `onMove` with where the card landed; the board
 * never moves it itself. The caller updates `cards` (at once, or once the
 * server agrees) or does not, and the card stays where it was. A refused move
 * therefore needs no undo.
 *
 * **Sorted boards.** When the order inside a column is not the reader's to
 * choose (it follows a date, a name), `reorder: false` leaves only the column
 * to pick: the whole column lights up, and no place is promised in it.
 *
 * **Touch.** A board is mostly cards, so a card must not stop a finger that
 * scrolls. A long press picks one up; a finger that moves sooner scrolls, as
 * anywhere on the page. Near an edge, what is held scrolls the column, the
 * board or the page.
 *
 * **What is held stays in the document.** The card is dimmed where it was, a
 * copy follows the pointer, and a line marks where it would land. Moving the
 * node itself would end the gesture on a touch screen, whose events go to the
 * element first touched, and would drop the focus of a keyboard.
 *
 * **Keyboard.** One card is tabbable. The arrows walk the cards — up and down
 * within a column, left and right to the next column that has some — Home and
 * End reach the ends of the column, Enter activates a card, Space picks it up.
 * Picked up, the arrows move it, Enter or Space drops it, Escape puts it back.
 * Every step is announced, and the focus follows the card to its new column.
 *
 * **Without dragging.** Each card that can move has a menu of the columns it
 * can go to (WCAG 2.5.7). `moveMenu: false` removes it, for an application
 * that offers the same in a menu of its own through `renderActions`.
 */

import {
	component,
	each,
	effect,
	html,
	onUnmount,
	type ReadSignal,
	signal,
} from "@c9up/aurora";
import type { Child } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { MoreHorizontalIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { forward } from "../primitives/direction.js";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuTrigger,
} from "./DropdownMenu.js";

/**
 * What a column's mark says. One meaning each, never decoration: an app maps
 * its own states onto these.
 */
export type KanbanTone =
	| "default"
	| "primary"
	| "success"
	| "warning"
	| "danger"
	| "muted";

export interface KanbanColumn {
	key: string;
	label: string;
	/** A coloured mark before the label. None without it. */
	tone?: KanbanTone;
	/** The number beside the label, when more cards exist than are given. */
	count?: number;
}

export interface KanbanCard {
	key: string;
	/** The key of its column. */
	column: string;
	/** Names the card, for a screen reader as well as on the board. */
	title: string;
	detail?: string;
	/** `false` for a card that stays where it is. */
	movable?: boolean;
}

/** A place on the board: a column, and the card it comes before in it. */
export interface KanbanPlace {
	column: string;
	/** The key of the card that follows, `null` at the end of the column. */
	before: string | null;
}

/** Where a card was dropped. */
export interface KanbanChange extends KanbanPlace {
	card: KanbanCard;
	/** Its rank in the column, from 0, the moved card itself left out. */
	index: number;
}

/**
 * The words the board writes itself. `{title}`, `{column}`, `{position}` and
 * `{count}` are replaced where they appear.
 */
export interface KanbanLabels {
	/** How a screen reader is told to use a card that can move. */
	keyboardHint: string;
	/** Announced when a card is picked up. */
	grabbed: string;
	/** Announced at each step while it is held. */
	moved: string;
	/** The same with `reorder: false`, where a place has no meaning. */
	movedColumn: string;
	/** Announced when it is dropped somewhere else. */
	dropped: string;
	/** Announced when it is put back. */
	cancelled: string;
	/** A column without cards. */
	empty: string;
	/** The button that opens the menu of a card. */
	move: string;
	/** The title of that menu. */
	moveTo: string;
}

const DEFAULT_LABELS: KanbanLabels = {
	keyboardHint:
		"Arrow keys go from card to card. Enter opens one, Space picks it up.",
	grabbed:
		"{title} picked up. Arrow keys move it, Enter drops it, Escape puts it back.",
	moved: "{title}: {column}, {position} of {count}.",
	movedColumn: "{title}: {column}.",
	dropped: "{title} moved to {column}.",
	cancelled: "{title} put back.",
	empty: "No cards",
	move: "Move {title}",
	moveTo: "Move to",
};

export interface KanbanProps {
	/** The board's accessible name. */
	label: string;
	columns: Reactive<readonly KanbanColumn[]>;
	cards: Reactive<readonly KanbanCard[]>;
	/** `false` when the order inside a column is not the reader's to choose. */
	reorder?: boolean;
	/** The menu that moves a card without dragging it. Default `true`. */
	moveMenu?: boolean;
	labels?: Partial<KanbanLabels>;
	class?: Reactive<string>;
	/** Classes of each column: its width, first of all. */
	columnClass?: string;
	/**
	 * Classes of each list of cards: its height. Default `"max-h-[40rem]"`, a
	 * list that scrolls on its own. Give `""` to let the columns take their full
	 * height in a page that scrolls already.
	 */
	listClass?: string;
	/** Whether a card may go to another column. Default: any. */
	canMove?: (card: KanbanCard, column: KanbanColumn) => boolean;
	/** A card dropped somewhere else. Without it, no card moves. */
	onMove?: (change: KanbanChange) => void;
	/** A card chosen: clicked, or Enter. */
	onActivate?: (card: KanbanCard) => void;
	/**
	 * The content of a card, instead of its title and detail. The card is a
	 * button when it can be chosen or moved: put controls in `renderActions`.
	 */
	renderCard?: (card: ReadSignal<KanbanCard>) => Child;
	/** Controls at the corner of a card, beside its menu. */
	renderActions?: (card: ReadSignal<KanbanCard>) => Child;
	/** Controls at the end of a column's header: a button that adds a card. */
	renderColumnActions?: (column: ReadSignal<KanbanColumn>) => Child;
}

// ─── places (pure) ───────────────────────────────────────────────────

/** The cards of a column in their order, one left out. */
export function cardsIn(
	cards: readonly KanbanCard[],
	column: string,
	except?: string,
): KanbanCard[] {
	return cards.filter((c) => c.column === column && c.key !== except);
}

/** Where a card is now. */
export function placeOf(
	cards: readonly KanbanCard[],
	card: KanbanCard,
): KanbanPlace {
	const list = cardsIn(cards, card.column);
	const at = list.findIndex((c) => c.key === card.key);
	return { column: card.column, before: list[at + 1]?.key ?? null };
}

/** The rank of a place in its column, the moved card left out. */
export function rankOf(
	cards: readonly KanbanCard[],
	place: KanbanPlace,
	moved: string,
): number {
	const list = cardsIn(cards, place.column, moved);
	const at = list.findIndex((c) => c.key === place.before);
	return at === -1 ? list.length : at;
}

/** The place of a given rank in a column, kept within it. */
export function placeAtRank(
	cards: readonly KanbanCard[],
	column: string,
	rank: number,
	moved: string,
): KanbanPlace {
	const list = cardsIn(cards, column, moved);
	const kept = Math.min(Math.max(rank, 0), list.length);
	return { column, before: list[kept]?.key ?? null };
}

/**
 * How far to scroll in one frame when a point nears an end of a span: nothing
 * in the middle, faster and faster within `EDGE` pixels of an end.
 */
export function edgeSpeed(point: number, start: number, end: number): number {
	const edge = Math.min(EDGE, (end - start) / 4);
	if (edge <= 0) return 0;
	if (point < start + edge)
		return -MAX_SPEED * Math.min(1, (start + edge - point) / edge);
	if (point > end - edge)
		return MAX_SPEED * Math.min(1, (point - end + edge) / edge);
	return 0;
}

const EDGE = 56;
const MAX_SPEED = 14;
/** How long a finger rests on a card before picking it up, in milliseconds. */
const LONG_PRESS = 250;
/** How far a pointer moves before it means something, in pixels. */
const MOUSE_SLOP = 4;
const TOUCH_SLOP = 8;
/** How long the board waits for a moved card to take the focus back to it. */
const REFOCUS_WITHIN = 5000;

/** Replace `{name}` placeholders. */
function fill(
	template: string,
	values: Readonly<Record<string, string>>,
): string {
	return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
		Object.hasOwn(values, name) ? (values[name] ?? whole) : whole,
	);
}

/** The element that scrolls when the page does. */
function page(): Element {
	return document.scrollingElement ?? document.documentElement;
}

/** The closest element around `element` that scrolls up and down, the page last. */
function verticalScroller(element: Element): Element {
	for (
		let at: Element | null = element;
		at !== null && at !== document.body;
		at = at.parentElement
	) {
		if (at.scrollHeight <= at.clientHeight + 1) continue;
		const overflow = getComputedStyle(at).overflowY;
		if (overflow === "auto" || overflow === "scroll") return at;
	}
	return page();
}

const TONES: Record<KanbanTone, string> = {
	default: "bg-foreground/40",
	primary: "bg-primary",
	success: "bg-emerald-600 dark:bg-emerald-400",
	warning: "bg-amber-600 dark:bg-amber-400",
	danger: "bg-destructive",
	muted: "bg-muted-foreground/40",
};

/** The line where a held card would land, above the element that carries it. */
const DROP_LINE =
	"data-drop:before:bg-primary data-drop:before:absolute data-drop:before:inset-x-0 data-drop:before:-top-[5px] data-drop:before:h-0.5 data-drop:before:rounded-full data-drop:before:content-['']";

/** A card being held, and where it would land. */
interface Draft extends KanbanPlace {
	key: string;
	/**
	 * The rank the arrows ask for. A shorter column gives less, and the card
	 * finds its rank again in the next one.
	 */
	rank: number;
}

/** A pointer that went down on a card. */
interface Gesture {
	readonly key: string;
	readonly pointer: number;
	readonly touch: boolean;
	readonly element: HTMLElement;
	/** Where it went down. */
	readonly fromX: number;
	readonly fromY: number;
	/** Where it is. */
	x: number;
	y: number;
	/** The copy that follows it, once the card is held. */
	copy: HTMLElement | null;
	/** From the corner of the card to the point it was taken by. */
	offsetX: number;
	offsetY: number;
	timer: ReturnType<typeof setTimeout> | undefined;
	frame: number | undefined;
	stop: () => void;
}

// ─── component ───────────────────────────────────────────────────────

export const Kanban = component<KanbanProps>((props) => {
	const labels: KanbanLabels = { ...DEFAULT_LABELS, ...props.labels };
	const reorder = props.reorder !== false;
	const boardId = uid("kanban-board");
	const hintId = uid("kanban-hint");

	const columns = (): readonly KanbanColumn[] => read(props.columns);
	const cards = (): readonly KanbanCard[] => read(props.cards);

	/** The card the keyboard is on; the only tabbable one. */
	const cursor = signal<string | null>(null);
	/** The card being held, by keyboard or pointer, and where it would land. */
	const draft = signal<Draft | null>(null);
	/** Held by the keyboard (as opposed to the pointer). */
	const grabbed = signal(false);
	const announcement = signal("");

	const columnIndex = (key: string): number =>
		columns().findIndex((c) => c.key === key);
	const columnLabel = (key: string): string =>
		columns().find((c) => c.key === key)?.label ?? key;
	const current = (key: string): KanbanCard | undefined =>
		cards().find((c) => c.key === key);
	/** The cards that are drawn, column after column. */
	const drawn = (): KanbanCard[] =>
		columns().flatMap((c) => cardsIn(cards(), c.key));

	const isMovable = (card: KanbanCard): boolean =>
		props.onMove !== undefined && card.movable !== false;
	const mayGo = (card: KanbanCard, column: KanbanColumn): boolean =>
		column.key === card.column || (props.canMove?.(card, column) ?? true);
	/** The other columns a card may go to. */
	const targets = (card: KanbanCard): KanbanColumn[] =>
		isMovable(card)
			? columns().filter((c) => c.key !== card.column && mayGo(card, c))
			: [];

	function say(
		template: string,
		values: Readonly<Record<string, string>>,
	): void {
		announcement(fill(template, values));
	}

	const board = (): HTMLElement | null => document.getElementById(boardId);

	/** An element of the board by its slot and key; keys are the caller's text. */
	function find(slot: string, key: string): HTMLElement | undefined {
		return [
			...(board()?.querySelectorAll<HTMLElement>(`[data-slot="${slot}"]`) ??
				[]),
		].find((element) => element.dataset.key === key);
	}

	// ─── holding a card ──────────────────────────────────────────────

	const isHome = (card: KanbanCard, place: KanbanPlace): boolean =>
		place.column === card.column &&
		(!reorder || rankOf(cards(), place, card.key) === homeRank(card));
	const homeRank = (card: KanbanCard): number =>
		rankOf(cards(), placeOf(cards(), card), card.key);
	/** What is held when `card` is picked up: itself, where it is. */
	const homeDraft = (card: KanbanCard): Draft => ({
		key: card.key,
		rank: homeRank(card),
		...placeOf(cards(), card),
	});

	/** Tell the caller, unless the card is back where it was. */
	function move(card: KanbanCard, place: KanbanPlace): void {
		if (isHome(card, place)) {
			say(labels.cancelled, { title: card.title });
			return;
		}
		say(labels.dropped, {
			title: card.title,
			column: columnLabel(place.column),
		});
		const { column } = place;
		const kept = { column, before: reorder ? place.before : null };
		props.onMove?.({
			card,
			...kept,
			index: rankOf(cards(), kept, card.key),
		});
	}

	function drop(): void {
		const held = draft();
		draft(null);
		grabbed(false);
		const card = held === null ? undefined : current(held.key);
		if (held !== null && card !== undefined) move(card, held);
	}

	function putBack(): void {
		const held = draft();
		draft(null);
		grabbed(false);
		const card = held === null ? undefined : current(held.key);
		if (card !== undefined) say(labels.cancelled, { title: card.title });
	}

	// ─── focus ───────────────────────────────────────────────────────

	/** A card moved without a pointer: the focus goes along to its column. */
	let refocus: { key: string; column: string; until: number } | null = null;

	function followFocus(key: string, column: string): void {
		cursor(key);
		refocus = { key, column, until: Date.now() + REFOCUS_WITHIN };
	}

	function restoreFocus(): void {
		if (refocus === null) return;
		const { key, column, until } = refocus;
		const active = document.activeElement;
		const isLost = active === null || active === document.body;
		const hasMoved = current(key)?.column === column;
		// The card may wait for a server before it moves. A reader who went on
		// to something else meanwhile is left there.
		const isElsewhere = !isLost && board()?.contains(active) !== true;
		if (hasMoved || isElsewhere || Date.now() > until) refocus = null;
		if (isLost && Date.now() <= until) find("kanban-card", key)?.focus();
	}

	effect(() => {
		// What is held may leave while it is: another person moved it.
		const all = cards();
		const held = draft();
		if (held !== null && !all.some((c) => c.key === held.key)) {
			endGesture();
			draft(null);
			grabbed(false);
		}
		if (refocus !== null) queueMicrotask(restoreFocus);
	});

	function focusCard(key: string): void {
		cursor(key);
		queueMicrotask(() => find("kanban-card", key)?.focus());
	}

	// ─── keyboard ────────────────────────────────────────────────────

	/** The card the arrows lead to from `card`, or `undefined`. */
	function neighbour(
		card: KanbanCard,
		key: string,
		element: Element | null,
	): KanbanCard | undefined {
		const list = cardsIn(cards(), card.column);
		const at = list.findIndex((c) => c.key === card.key);
		if (key === "Home") return list[0];
		if (key === "End") return list[list.length - 1];
		if (key === "ArrowUp") return list[at - 1];
		if (key === "ArrowDown") return list[at + 1];
		if (key !== "ArrowLeft" && key !== "ArrowRight") return undefined;
		const direction = forward(key, element);
		const all = columns();
		for (
			let index = columnIndex(card.column) + direction;
			index >= 0 && index < all.length;
			index += direction
		) {
			const next = cardsIn(cards(), all[index]?.key ?? "");
			if (next.length > 0) return next[Math.min(at, next.length - 1)];
		}
		return undefined;
	}

	function onCardKeyDown(card: KanbanCard, e: KeyboardEvent): void {
		// Keys typed in what the caller put in the card are the caller's.
		if (e.target !== e.currentTarget) return;
		const held = draft();
		if (grabbed() && held !== null) {
			heldKeyDown(card, held, e);
			return;
		}
		if (e.key === "Enter") {
			e.preventDefault();
			props.onActivate?.(card);
			return;
		}
		if (e.key === " ") {
			e.preventDefault();
			if (isMovable(card)) {
				draft(homeDraft(card));
				grabbed(true);
				say(labels.grabbed, { title: card.title });
			} else {
				props.onActivate?.(card);
			}
			return;
		}
		const element = e.currentTarget instanceof Element ? e.currentTarget : null;
		const next = neighbour(card, e.key, element);
		if (next !== undefined || /^(Arrow|Home$|End$)/.test(e.key))
			e.preventDefault();
		if (next !== undefined) focusCard(next.key);
	}

	function heldKeyDown(card: KanbanCard, held: Draft, e: KeyboardEvent): void {
		if (e.key === "Escape") {
			// A dialog around the board stays open: Escape was for the card.
			e.preventDefault();
			e.stopPropagation();
			putBack();
			return;
		}
		if (e.key === "Enter" || e.key === " ") {
			e.preventDefault();
			followFocus(card.key, held.column);
			drop();
			return;
		}
		if (e.key === "Tab") {
			putBack();
			return;
		}
		if (!e.key.startsWith("Arrow")) return;
		e.preventDefault();
		let { rank } = held;
		let next: KanbanPlace | undefined;
		if (e.key === "ArrowUp" || e.key === "ArrowDown") {
			if (!reorder) return;
			rank = rankOf(cards(), held, card.key) + (e.key === "ArrowUp" ? -1 : 1);
			next = placeAtRank(cards(), held.column, rank, card.key);
			rank = rankOf(cards(), next, card.key);
		} else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
			const element =
				e.currentTarget instanceof Element ? e.currentTarget : null;
			const direction = forward(e.key, element);
			const all = columns();
			let index = columnIndex(held.column) + direction;
			// Over the columns that would refuse it.
			while (all[index] !== undefined) {
				const column = all[index];
				if (column !== undefined && mayGo(card, column)) {
					next = placeAtRank(cards(), column.key, rank, card.key);
					break;
				}
				index += direction;
			}
		}
		if (next === undefined) return;
		draft({ key: card.key, rank, ...next });
		say(reorder ? labels.moved : labels.movedColumn, {
			title: card.title,
			column: columnLabel(next.column),
			position: String(rankOf(cards(), next, card.key) + 1),
			count: String(cardsIn(cards(), next.column, card.key).length + 1),
		});
		showPlace(next);
	}

	/** Bring where the held card would land into view. */
	function showPlace(place: KanbanPlace): void {
		const target =
			reorder && place.before !== null
				? find("kanban-item", place.before)
				: find(reorder ? "kanban-end" : "kanban-column", place.column);
		target?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}

	// ─── pointer ─────────────────────────────────────────────────────

	let gesture: Gesture | null = null;
	/** A drag may end in a click on the card: that click is not a choice. */
	let swallowClick = false;

	/** The place under a point of the page, or `null` off the board. */
	function placeAt(card: KanbanCard, x: number, y: number): KanbanPlace | null {
		const root = board();
		if (root === null) return null;
		const area = root.getBoundingClientRect();
		if (x < area.left || x > area.right || y < area.top || y > area.bottom)
			return null;
		// The nearest one across: between two columns, one of them is meant.
		let best: { element: HTMLElement; distance: number } | undefined;
		for (const element of root.querySelectorAll<HTMLElement>(
			'[data-slot="kanban-column"]',
		)) {
			const rect = element.getBoundingClientRect();
			const distance = Math.max(rect.left - x, x - rect.right, 0);
			if (best === undefined || distance < best.distance)
				best = { element, distance };
		}
		const column = columns().find((c) => c.key === best?.element.dataset.key);
		if (best === undefined || column === undefined || !mayGo(card, column))
			return null;
		if (!reorder) return { column: column.key, before: null };
		for (const item of best.element.querySelectorAll<HTMLElement>(
			'[data-slot="kanban-item"]',
		)) {
			if (item.dataset.key === card.key) continue;
			const rect = item.getBoundingClientRect();
			if (y < rect.top + rect.height / 2)
				return { column: column.key, before: item.dataset.key ?? null };
		}
		return { column: column.key, before: null };
	}

	function onPointerDown(card: KanbanCard, e: PointerEvent): void {
		if (e.button !== 0 || !e.isPrimary || !isMovable(card)) return;
		if (gesture !== null || grabbed()) return;
		const element = e.currentTarget;
		if (!(element instanceof HTMLElement)) return;
		const touch = e.pointerType === "touch";
		const rect = element.getBoundingClientRect();

		// On the window: the card may be redrawn while it is held, and a finger
		// goes on sending its events to where it first landed.
		window.addEventListener("pointermove", onPointerMove);
		window.addEventListener("pointerup", onPointerUp);
		window.addEventListener("pointercancel", onPointerCancel);
		window.addEventListener("keydown", onWindowKeyDown, true);
		// Only a listener that is not passive can keep the page from scrolling
		// under what is held, and it has to be there before the finger moves.
		document.addEventListener("touchmove", onTouch, { passive: false });
		document.addEventListener("touchend", onTouch, { passive: false });

		gesture = {
			key: card.key,
			pointer: e.pointerId,
			touch,
			element,
			fromX: e.clientX,
			fromY: e.clientY,
			x: e.clientX,
			y: e.clientY,
			copy: null,
			offsetX: e.clientX - rect.left,
			offsetY: e.clientY - rect.top,
			timer: touch ? setTimeout(lift, LONG_PRESS) : undefined,
			frame: undefined,
			stop: () => {
				window.removeEventListener("pointermove", onPointerMove);
				window.removeEventListener("pointerup", onPointerUp);
				window.removeEventListener("pointercancel", onPointerCancel);
				window.removeEventListener("keydown", onWindowKeyDown, true);
				document.removeEventListener("touchmove", onTouch);
				document.removeEventListener("touchend", onTouch);
			},
		};
	}

	/** The card is held: a copy of it follows the pointer from here on. */
	function lift(): void {
		const card = gesture === null ? undefined : current(gesture.key);
		if (gesture === null || card === undefined) {
			endGesture();
			return;
		}
		const rect = gesture.element.getBoundingClientRect();
		const copy = gesture.element.cloneNode(true);
		if (!(copy instanceof HTMLElement)) return;
		for (const element of [copy, ...copy.querySelectorAll("*")])
			element.removeAttribute("id");
		for (const name of [
			"role",
			"tabindex",
			"aria-label",
			"aria-describedby",
			"data-key",
		])
			copy.removeAttribute(name);
		copy.dataset.slot = "kanban-copy";
		copy.setAttribute("aria-hidden", "true");
		copy.inert = true;
		copy.classList.add(
			"pointer-events-none",
			"fixed",
			"top-0",
			"left-0",
			"z-50",
			"rotate-1",
			"shadow-lg",
		);
		copy.style.width = `${rect.width}px`;
		document.body.append(copy);
		gesture.copy = copy;
		gesture.timer = undefined;
		if (gesture.touch) navigator.vibrate?.(8);
		draft(homeDraft(card));
		follow();
		gesture.frame = requestAnimationFrame(scrollNearEdges);
	}

	/** Draw what is held under the pointer, and mark where it would land. */
	function follow(): void {
		if (gesture === null || gesture.copy === null) return;
		const { copy, x, y, offsetX, offsetY } = gesture;
		copy.style.transform = `translate(${x - offsetX}px, ${y - offsetY}px)`;
		const card = current(gesture.key);
		const held = draft();
		if (card === undefined || held === null) return;
		// Off the board, or over a column that refuses it: dropping puts it back.
		const place = placeAt(card, x, y) ?? placeOf(cards(), card);
		if (place.column !== held.column || place.before !== held.before)
			draft({ ...held, ...place });
	}

	function scrollNearEdges(): void {
		if (gesture === null || gesture.copy === null) return;
		const { x, y } = gesture;
		const root = board();
		const column = find("kanban-list", draft()?.column ?? "");
		if (root !== null && column !== undefined) {
			const across = root.getBoundingClientRect();
			const left = root.scrollLeft;
			root.scrollLeft += edgeSpeed(x, across.left, across.right);
			const scroller = verticalScroller(column);
			const top = scroller.scrollTop;
			const isPage = scroller === page();
			const rect = scroller.getBoundingClientRect();
			scroller.scrollTop += edgeSpeed(
				y,
				isPage ? 0 : Math.max(0, rect.top),
				isPage ? window.innerHeight : Math.min(window.innerHeight, rect.bottom),
			);
			// The pointer is still, but what is under it moved.
			if (root.scrollLeft !== left || scroller.scrollTop !== top) follow();
		}
		gesture.frame = requestAnimationFrame(scrollNearEdges);
	}

	/** Forget the pointer. Whether the card is dropped is the caller's to say. */
	function endGesture(): boolean {
		if (gesture === null) return false;
		const { copy, timer, frame, stop } = gesture;
		gesture = null;
		clearTimeout(timer);
		if (frame !== undefined) cancelAnimationFrame(frame);
		stop();
		copy?.remove();
		return copy !== null;
	}

	function onPointerMove(e: PointerEvent): void {
		if (gesture === null || e.pointerId !== gesture.pointer) return;
		gesture.x = e.clientX;
		gesture.y = e.clientY;
		if (gesture.copy === null) {
			const distance = Math.hypot(
				e.clientX - gesture.fromX,
				e.clientY - gesture.fromY,
			);
			// A finger that moves before the long press is scrolling.
			if (gesture.touch) {
				if (distance > TOUCH_SLOP) endGesture();
				return;
			}
			if (distance < MOUSE_SLOP) return;
			lift();
		}
		follow();
	}

	function onPointerUp(e: PointerEvent): void {
		if (gesture === null || e.pointerId !== gesture.pointer) return;
		if (!endGesture()) return;
		swallowClick = true;
		setTimeout(() => {
			swallowClick = false;
		}, 0);
		drop();
	}

	function onPointerCancel(e: PointerEvent): void {
		if (gesture === null || e.pointerId !== gesture.pointer) return;
		if (endGesture()) putBack();
	}

	function onTouch(e: TouchEvent): void {
		if (gesture !== null && gesture.copy !== null && e.cancelable)
			e.preventDefault();
	}

	function onWindowKeyDown(e: KeyboardEvent): void {
		if (e.key !== "Escape" || gesture === null || gesture.copy === null) return;
		e.preventDefault();
		e.stopPropagation();
		endGesture();
		putBack();
	}

	function onCardClick(card: KanbanCard): void {
		if (swallowClick) {
			swallowClick = false;
			return;
		}
		cursor(card.key);
		props.onActivate?.(card);
	}

	onUnmount(() => {
		endGesture();
	});

	// ─── rendering ───────────────────────────────────────────────────

	/** The tabbable card: the cursor, else the first drawn. */
	const tabbable = (): string | null => {
		const all = drawn();
		const at = cursor();
		if (at !== null && all.some((c) => c.key === at)) return at;
		return all[0]?.key ?? null;
	};

	/** The place to mark: none while the card would land where it is. */
	const marked = (): KanbanPlace | null => {
		const held = draft();
		const card = held === null ? undefined : current(held.key);
		return held === null || card === undefined || isHome(card, held)
			? null
			: held;
	};
	const isMarked = (column: string, before: string | null): boolean => {
		const place = marked();
		return (
			reorder &&
			place !== null &&
			place.column === column &&
			place.before === before
		);
	};

	function renderMenu(card: ReadSignal<KanbanCard>): Child {
		return DropdownMenu({
			children: () => html`
				${DropdownMenuTrigger({
					label: () => fill(labels.move, { title: card().title }),
					class:
						"text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring/50 flex size-7 items-center justify-center rounded-md outline-none focus-visible:ring-3 [&_svg]:size-4",
					children: MoreHorizontalIcon(),
				})}
				${DropdownMenuContent({
					align: "end",
					children: () => html`
						${DropdownMenuLabel({ children: labels.moveTo })}
						${each(
							() => targets(card()),
							(column) => column.key,
							(column) =>
								DropdownMenuItem({
									children: () => column().label,
									onSelect: () => {
										const to = column().key;
										followFocus(card().key, to);
										move(card(), { column: to, before: null });
									},
								}),
						)}
					`,
				})}
			`,
		});
	}

	function renderItem(card: ReadSignal<KanbanCard>): Child {
		const isHeld = (): boolean => draft()?.key === card().key;
		const isButton = (): boolean =>
			props.onActivate !== undefined || isMovable(card());
		const hasMenu = (): boolean =>
			props.moveMenu !== false && targets(card()).length > 0;
		const name = (): string =>
			[card().title, card().detail]
				.filter((part) => part !== undefined && part !== "")
				.join(", ");
		const content = (): Child =>
			props.renderCard === undefined
				? html`<span class="block font-medium break-words">${() => card().title}</span>
					${() => (card().detail === undefined ? null : html`<span class="text-muted-foreground block break-words">${() => card().detail}</span>`)}`
				: props.renderCard(card);
		return html`<li
			data-slot="kanban-item"
			data-key="${() => card().key}"
			data-drop="${() => (isMarked(card().column, card().key) ? "" : undefined)}"
			class="${cn("group/kanban-item relative", DROP_LINE)}"
		>
			<div
				data-slot="kanban-card"
				data-key="${() => card().key}"
				data-held="${() => (isHeld() ? "" : undefined)}"
				role="${() => (isButton() ? "button" : undefined)}"
				tabindex="${() => (isButton() ? (tabbable() === card().key ? 0 : -1) : undefined)}"
				aria-label="${() => (isButton() ? name() : undefined)}"
				aria-describedby="${() => (isButton() ? hintId : undefined)}"
				aria-pressed="${() => (isHeld() && grabbed() ? "true" : undefined)}"
				class="${() =>
					cn(
						"bg-card text-card-foreground rounded-md border p-3 text-sm shadow-xs outline-none",
						"focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-3",
						isButton() ? "cursor-pointer" : "",
						// A long press would select the text, or open the callout of iOS.
						isMovable(card()) ? "select-none [-webkit-touch-callout:none]" : "",
						hasMenu() ? "pe-10" : "",
						isHeld() ? "opacity-50" : "",
						isHeld() && grabbed() ? "ring-primary ring-2" : "",
					)}"
				@click="${() => onCardClick(card())}"
				@focus="${() => cursor(card().key)}"
				@blur="${() => {
					if (grabbed() && isHeld()) putBack();
				}}"
				@keydown="${(e: KeyboardEvent) => onCardKeyDown(card(), e)}"
				@pointerdown="${(e: PointerEvent) => onPointerDown(card(), e)}"
				@contextmenu="${(e: Event) => {
					if (gesture?.touch === true) e.preventDefault();
				}}"
				@dragstart="${(e: Event) => {
					// A picture or a link in the card would start a drag of its own.
					if (isMovable(card())) e.preventDefault();
				}}"
			>${content}</div>
			<div data-slot="kanban-actions" class="absolute end-1.5 top-1.5 flex items-center">
				${props.renderActions === undefined ? null : props.renderActions(card)}
				${() => (hasMenu() ? renderMenu(card) : null)}
			</div>
		</li>`;
	}

	function renderColumn(column: ReadSignal<KanbanColumn>): Child {
		const labelId = uid("kanban-column");
		const own = (): KanbanCard[] => cardsIn(cards(), column().key);
		const isOver = (): boolean => marked()?.column === column().key;
		return html`<div
			data-slot="kanban-column"
			data-key="${() => column().key}"
			data-over="${() => (isOver() ? "" : undefined)}"
			role="group"
			aria-labelledby="${labelId}"
			class="${cn(
				"bg-muted/50 flex w-[85%] shrink-0 snap-center flex-col rounded-lg border sm:w-64 sm:grow",
				"data-over:border-primary data-over:bg-primary/5",
				props.columnClass,
			)}"
		>
			<div data-slot="kanban-column-header" class="flex min-h-11 items-center gap-2 px-3 py-1.5 text-sm">
				${() => {
					const tone = column().tone;
					return tone === undefined
						? null
						: html`<span aria-hidden="true" class="${cn("size-2 shrink-0 rounded-full", TONES[tone])}"></span>`;
				}}
				<span id="${labelId}" class="truncate font-medium">${() => column().label}</span>
				<span data-slot="kanban-count" class="text-muted-foreground tabular-nums">${() => column().count ?? own().length}</span>
				<div class="ms-auto flex items-center">${props.renderColumnActions === undefined ? null : props.renderColumnActions(column)}</div>
			</div>
			<ul
				role="list"
				data-slot="kanban-list"
				data-key="${() => column().key}"
				class="${cn("flex flex-col gap-2 p-2 pt-1.5 pb-1", props.listClass === "" ? "" : "overflow-y-auto", props.listClass ?? "max-h-[40rem]")}"
			>
				${each(own, (c) => c.key, renderItem)}
				<li
					role="presentation"
					data-slot="kanban-end"
					data-key="${() => column().key}"
					data-drop="${() => (isMarked(column().key, null) ? "" : undefined)}"
					class="${cn("text-muted-foreground relative min-h-1 text-center text-sm", DROP_LINE)}"
				>${() => (own().length === 0 ? html`<span class="block py-3">${labels.empty}</span>` : null)}</li>
			</ul>
		</div>`;
	}

	return html`<div
		data-slot="kanban"
		role="group"
		aria-label="${props.label}"
		class="${() => cn("relative min-w-0", read(props.class))}"
	>
		<span id="${hintId}" hidden>${labels.keyboardHint}</span>
		<div role="status" aria-live="polite" class="sr-only">${() => announcement()}</div>
		<div
			id="${boardId}"
			data-slot="kanban-board"
			data-dragging="${() => (draft() !== null && !grabbed() ? "" : undefined)}"
			class="flex snap-x snap-mandatory items-start gap-3 overflow-x-auto p-1 data-dragging:snap-none data-dragging:[&_*]:cursor-grabbing sm:snap-none"
		>${each(columns, (c) => c.key, renderColumn)}</div>
	</div>`;
});

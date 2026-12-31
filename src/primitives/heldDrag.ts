/// <reference lib="dom" />
/**
 * Held drag — an element picked up, and a copy of it that follows the pointer.
 *
 * What `Kanban` and `Sortable` have in common: when a press becomes a drag,
 * what is drawn under the pointer, how the page scrolls near an edge, and the
 * ways out. Where the element would land, and what a drop means, is the
 * component's: this knows nothing of columns or ranks.
 *
 * **The element stays in the document.** Moving the node itself would end the
 * gesture on a touch screen, whose events go to the element first touched, and
 * would drop the focus of a keyboard. A copy is drawn instead.
 *
 * **Touch.** With `longPress`, a finger that rests picks the element up, and
 * one that moves sooner scrolls, as anywhere on the page: for an element that
 * is held by its whole surface. Without it the drag starts at once, for a
 * handle, which needs `touch-action: none` in its classes.
 *
 * Call `heldDrag` during a component's setup: it lets go of what is held when
 * the component goes away.
 */

import { onUnmount } from "@c9up/aurora";

/** A point of the window, in pixels. */
export interface HeldPoint {
	readonly x: number;
	readonly y: number;
}

export interface HeldDragOptions {
	/** The `data-slot` of the copy. */
	copySlot: string;
	/** Classes added to the copy, on top of the element's own. */
	copyClass?: string;
	/** How long a finger rests before it picks up, in ms. None: at once. */
	longPress?: number;
	/** The element is held. `false` refuses, and nothing starts. */
	onLift: () => boolean;
	/** The pointer moved, or what is under it did. Called once on the lift too. */
	onMove: (point: HeldPoint) => void;
	/**
	 * Called at each frame while the element is held: scroll what should, with
	 * `scrollNearEdge`, and say whether anything moved.
	 */
	onFrame?: (point: HeldPoint) => boolean;
	/** The pointer let go. */
	onDrop: () => void;
	/** Escape, or the browser took the pointer back. */
	onCancel: () => void;
}

export interface HeldDrag {
	/** A pointer went down: `element` is what would be picked up. */
	start: (event: PointerEvent, element: HTMLElement) => void;
	/** Whether a pointer is down, the element held or not yet. */
	isPressed: () => boolean;
	/** The same, for a finger. */
	isTouched: () => boolean;
	/** Let go without a word: no `onDrop`, no `onCancel`. */
	stop: () => void;
	/**
	 * Whether this click is only the end of a drag. Ask it first in the
	 * element's click handler, and ignore the click when it is.
	 */
	endsDrag: () => boolean;
}

/** How far a pointer moves before it means something, in pixels. */
const MOUSE_SLOP = 4;
const TOUCH_SLOP = 8;
const EDGE = 56;
const MAX_SPEED = 14;
/** What names or identifies the element, and must not be there twice. */
const OWN_ATTRIBUTES = [
	"role",
	"tabindex",
	"aria-label",
	"aria-describedby",
	"data-key",
];

/** A pointer that went down on an element. */
interface Gesture {
	readonly pointer: number;
	readonly touch: boolean;
	/** Whether a finger must rest first. */
	readonly rests: boolean;
	readonly element: HTMLElement;
	/** Where it went down. */
	readonly from: HeldPoint;
	/** Where it is. */
	at: HeldPoint;
	/** From the corner of the element to the point it was taken by. */
	offset: HeldPoint;
	/** The copy that follows it, once the element is held. */
	copy: HTMLElement | null;
	timer: ReturnType<typeof setTimeout> | undefined;
	frame: number | undefined;
}

export function heldDrag(options: HeldDragOptions): HeldDrag {
	let gesture: Gesture | null = null;
	let swallowClick = false;

	function listen(): void {
		// On the window: the element may be redrawn while it is held, and a finger
		// goes on sending its events to where it first landed.
		window.addEventListener("pointermove", onPointerMove);
		window.addEventListener("pointerup", onPointerUp);
		window.addEventListener("pointercancel", onPointerCancel);
		window.addEventListener("keydown", onKeyDown, true);
		// Only a listener that is not passive can keep the page from scrolling
		// under what is held, and it has to be there before the finger moves.
		document.addEventListener("touchmove", onTouch, { passive: false });
		document.addEventListener("touchend", onTouch, { passive: false });
	}

	function unlisten(): void {
		window.removeEventListener("pointermove", onPointerMove);
		window.removeEventListener("pointerup", onPointerUp);
		window.removeEventListener("pointercancel", onPointerCancel);
		window.removeEventListener("keydown", onKeyDown, true);
		document.removeEventListener("touchmove", onTouch);
		document.removeEventListener("touchend", onTouch);
	}

	function start(event: PointerEvent, element: HTMLElement): void {
		if (event.button !== 0 || !event.isPrimary || gesture !== null) return;
		const touch = event.pointerType === "touch";
		const rests = touch && options.longPress !== undefined;
		const rect = element.getBoundingClientRect();
		const from = { x: event.clientX, y: event.clientY };
		listen();
		gesture = {
			pointer: event.pointerId,
			touch,
			rests,
			element,
			from,
			at: from,
			offset: { x: from.x - rect.left, y: from.y - rect.top },
			copy: null,
			timer: rests ? setTimeout(lift, options.longPress) : undefined,
			frame: undefined,
		};
	}

	/** The element is held: a copy of it follows the pointer from here on. */
	function lift(): void {
		const held = gesture;
		if (held === null) return;
		if (!options.onLift()) {
			end();
			return;
		}
		const copy = copyOf(held.element);
		if (copy === null) {
			end();
			options.onCancel();
			return;
		}
		copy.dataset.slot = options.copySlot;
		if (options.copyClass !== undefined)
			copy.classList.add(...options.copyClass.split(" "));
		document.body.append(copy);
		held.copy = copy;
		held.timer = undefined;
		if (held.touch) navigator.vibrate?.(8);
		follow();
		// `onMove` is the component's: it may have let go already.
		if (gesture === held && options.onFrame !== undefined)
			held.frame = requestAnimationFrame(onFrame);
	}

	function follow(): void {
		if (gesture === null || gesture.copy === null) return;
		const { copy, at, offset } = gesture;
		copy.style.transform = `translate(${at.x - offset.x}px, ${at.y - offset.y}px)`;
		options.onMove(at);
	}

	function onFrame(): void {
		if (gesture === null) return;
		// The pointer is still, but what is under it may have moved.
		if (options.onFrame?.(gesture.at) === true) follow();
		if (gesture !== null) gesture.frame = requestAnimationFrame(onFrame);
	}

	/** Forget the pointer, and say whether the element was held. */
	function end(): boolean {
		if (gesture === null) return false;
		const { copy, timer, frame } = gesture;
		gesture = null;
		clearTimeout(timer);
		if (frame !== undefined) cancelAnimationFrame(frame);
		unlisten();
		copy?.remove();
		return copy !== null;
	}

	function onPointerMove(event: PointerEvent): void {
		if (gesture === null || event.pointerId !== gesture.pointer) return;
		gesture.at = { x: event.clientX, y: event.clientY };
		if (gesture.copy !== null) {
			follow();
			return;
		}
		const distance = Math.hypot(
			gesture.at.x - gesture.from.x,
			gesture.at.y - gesture.from.y,
		);
		if (gesture.rests) {
			// A finger that moves before the long press is scrolling.
			if (distance > TOUCH_SLOP) end();
		} else if (distance >= MOUSE_SLOP) {
			lift();
		}
	}

	function onPointerUp(event: PointerEvent): void {
		if (gesture === null || event.pointerId !== gesture.pointer) return;
		if (!end()) return;
		swallowClick = true;
		setTimeout(() => {
			swallowClick = false;
		}, 0);
		options.onDrop();
	}

	function onPointerCancel(event: PointerEvent): void {
		if (gesture === null || event.pointerId !== gesture.pointer) return;
		if (end()) options.onCancel();
	}

	function onTouch(event: TouchEvent): void {
		if (gesture !== null && gesture.copy !== null && event.cancelable)
			event.preventDefault();
	}

	function onKeyDown(event: KeyboardEvent): void {
		if (event.key !== "Escape" || gesture === null || gesture.copy === null)
			return;
		// A dialog around the element stays open: Escape was for what is held.
		event.preventDefault();
		event.stopPropagation();
		end();
		options.onCancel();
	}

	onUnmount(() => {
		end();
	});

	return {
		start,
		isPressed: () => gesture !== null,
		isTouched: () => gesture?.touch === true,
		stop: () => {
			end();
		},
		endsDrag: () => {
			const ends = swallowClick;
			swallowClick = false;
			return ends;
		},
	};
}

/** The element as it looks, for the eye only. */
function copyOf(element: HTMLElement): HTMLElement | null {
	const { width } = element.getBoundingClientRect();
	const copy = element.cloneNode(true);
	if (!(copy instanceof HTMLElement)) return null;
	for (const one of [copy, ...copy.querySelectorAll("*")])
		one.removeAttribute("id");
	for (const name of OWN_ATTRIBUTES) copy.removeAttribute(name);
	copy.setAttribute("aria-hidden", "true");
	copy.inert = true;
	copy.classList.add(
		"pointer-events-none",
		"fixed",
		"top-0",
		"left-0",
		"z-50",
		"shadow-lg",
	);
	copy.style.width = `${width}px`;
	return copy;
}

// ─── scrolling near an edge ──────────────────────────────────────────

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

/** The element that scrolls when the page does. */
function page(): Element {
	return document.scrollingElement ?? document.documentElement;
}

/** The closest element around `element` that scrolls up and down, the page last. */
export function verticalScroller(element: Element): Element {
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

/**
 * Scroll `scroller` by one step when `point` is near one of its ends, along
 * one axis. Returns whether it moved.
 */
export function scrollNearEdge(
	scroller: Element,
	point: HeldPoint,
	axis: "x" | "y",
): boolean {
	const rect = scroller.getBoundingClientRect();
	if (axis === "x") {
		const before = scroller.scrollLeft;
		scroller.scrollLeft += edgeSpeed(point.x, rect.left, rect.right);
		return scroller.scrollLeft !== before;
	}
	const isPage = scroller === page();
	const before = scroller.scrollTop;
	scroller.scrollTop += edgeSpeed(
		point.y,
		isPage ? 0 : Math.max(0, rect.top),
		isPage ? window.innerHeight : Math.min(window.innerHeight, rect.bottom),
	);
	return scroller.scrollTop !== before;
}

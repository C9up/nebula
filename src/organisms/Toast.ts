/// <reference lib="dom" />
/**
 * Toast — transient notifications, shadcn's `toast` on Base UI's Toast.
 *
 *     // Once, in the app's layout.
 *     Toaster({})
 *
 *     // Anywhere in the browser.
 *     const id = toast.add({
 *       title: 'Event created',
 *       description: 'Sunday, December 3 at 9:00 AM',
 *       actionProps: { children: 'Undo', onClick: () => toast.close(id) },
 *     })
 *     toast.add({ type: 'success', description: 'Event has been created.' })
 *     toast.promise(save(), {
 *       loading: 'Creating event…',
 *       success: (event) => `${event.name} created.`,
 *       error: 'Could not create event.',
 *     })
 *
 * The model is Base UI's, read from its published source. A manager
 * (`createToastManager`; `toast` is the default one) is a plain event source,
 * callable from anywhere with no reference to the region. A `ToastProvider`
 * subscribes to it and owns the list: the timers, the limit, the stack. The
 * parts render what the provider holds. `Toaster` is shadcn's assembly of all
 * of it, and `useToastManager` reaches the provider from a part of your own.
 *
 * What Base UI does is done here the same way: three toasts visible, five
 * seconds on screen, a `loading` toast with no timer, the timers held while
 * the pointer or the keyboard is in the region and while the window is in the
 * background, the stack that fans out on hover, swipe down or right to
 * dismiss, Escape to close the focused toast, F6 to reach the region, and the
 * focus handed back where it was.
 *
 * NAMED DEVIATIONS, all deliberate:
 *
 * - **CSP: the CSS variables go through the CSSOM.** Base UI writes
 *   `--toast-index`, `--toast-offset-y`, `--toast-height`,
 *   `--toast-frontmost-height` and `--toast-swipe-movement-x/y` in a `style`
 *   prop, which ends up as a `style` attribute. A Content-Security-Policy
 *   without `'unsafe-inline'` blocks that attribute; it does not block
 *   `element.style.setProperty`. So nebula never writes a `style` attribute:
 *   each variable is set with `setProperty` once the element is mounted, and
 *   the markup carries none.
 * - **Server render: an empty viewport, in place.** shadcn's `Toaster` puts
 *   the viewport in a portal, which renders nothing on the server. Here the
 *   viewport renders where `Toaster` is written, empty, so the live region
 *   exists before the first toast does and the page hydrates onto it. Toasts
 *   are client-side. `ToastPortal` is there for a layout that clips a fixed
 *   element.
 * - **A toast raised before its provider mounts is kept.** Base UI's manager
 *   drops an event no provider listens to, so a toast raised while the page
 *   is being built is lost. In the browser it is held and shown once the
 *   provider mounts. On the server nothing is held: one process renders every
 *   user's pages.
 * - **`actionProps` is `{ children, onClick, class, disabled, label }`**, not
 *   every prop of a React button. `class` where React says `className`.
 * - **Anchored toasts** (`positionerProps`, `ToastPositioner`) are Base UI's,
 *   placed with nebula's popover positioning (flip, shift, follows the
 *   anchor on scroll and resize). shadcn's file does not use them, Sonner has
 *   no equivalent. `anchor` also takes a function; `ToastArrow`, `sticky`,
 *   `collisionBoundary`, `collisionAvoidance` and `positionMethod` are not
 *   ported (a toast is always `fixed`, kept `collisionPadding` from the
 *   viewport). A toast with `positionerProps` is not part of the stack: give
 *   it a manager of its own, as Base UI asks.
 * - **`data` is typed by the manager**: `createToastManager<Data>()` types
 *   `data` of `add`, `update` and `promise`. Without a type argument it is
 *   `any`, as in Base UI, so existing code keeps compiling.
 * - **The props of a provider are read once**, at setup.
 * - **`Toaster` takes `label` and `closeLabel`**, the region's and the close
 *   button's accessible names, so they can be translated. shadcn's list is
 *   fixed inside `Toaster`, with no other way in.
 * - **`data-swipe-ignore`** marks an element a swipe does not start from.
 *   Base UI also reads an attribute named after itself.
 * - **F6 is aurora's `hotkey`**, so it stays quiet while the person types in a
 *   field or an input method composes a character. Base UI's fires from a field
 *   too.
 *
 * THE SWIPE STAYS HAND-WRITTEN, not aurora's `@pan` or `@swipe`, because they
 * would not decide the same way as Base UI:
 *
 * - it follows the finger from the first pixel, `@pan` from 10px;
 * - it dismisses on 40px of travel whatever the speed, and a pull back of 10px
 *   cancels it, which needs the pointer's own movements;
 * - a press on a button, a link or a field never starts a swipe, and a pan
 *   does not say what it started on;
 * - `@pan` sets `touch-action: none` and cancels the click after 10px, on the
 *   buttons of the toast too.
 *
 * The offset the finger drags is written as variables and `transform` through
 * the CSSOM, not through a `MotionValue`: the stylesheet composes it with the
 * stack and transitions it back, and a `MotionValue` updated at each move cost
 * more in Chromium, not less.
 */

import {
	batch,
	component,
	createContext,
	debounce,
	each,
	effect,
	hotkey,
	html,
	inject,
	memo,
	on,
	onMount,
	onUnmount,
	provide,
	type ReadSignal,
	ref,
	type Signal,
	signal,
	untrack,
} from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import { type Child, type Parts, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import {
	CircleCheckIcon,
	InfoIcon,
	LoaderIcon,
	OctagonXIcon,
	TriangleAlertIcon,
	XIcon,
} from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import {
	type Align,
	autoPosition,
	type Placement,
	type Side,
} from "../primitives/floating.js";
import { portalOnMount } from "../primitives/portal.js";

// ─── Types ───────────────────────────────────────────────────────────

/** `high` is announced at once; `low` waits for the reader. */
export type ToastPriority = "low" | "high";

export type ToastSwipeDirection = "up" | "down" | "left" | "right";

/** The action button of a toast, given with the toast. */
export interface ToastActionOptions {
	children?: Child;
	onClick?: (event: MouseEvent) => void;
	class?: string;
	disabled?: boolean;
	/** `aria-label`, when the visible text is not enough. */
	label?: string;
}

/** Base UI's default for a manager with no type argument: `data` is not checked. */
// biome-ignore lint/suspicious/noExplicitAny: that is the point
export type UntypedData = any;

/** The element an anchored toast sits next to. A function is read on mount. */
export type ToastAnchor = Element | null | (() => Element | null);

export type ToastPositionerSide = Side | "inline-start" | "inline-end";

/** Where an anchored toast goes, as Base UI's `positionerProps`. */
export interface ToastManagerPositionerProps {
	/** The element to sit next to. Without one the toast sits at the bottom centre. */
	anchor?: ToastAnchor;
	/** Preferred side; it flips when it does not fit. Default `top`. */
	side?: ToastPositionerSide;
	/** Default `center`. */
	align?: Align;
	/** Gap between the anchor and the toast, in px. Default `0`. */
	sideOffset?: number;
	/** Slide along the alignment axis, in px. Default `0`. */
	alignOffset?: number;
	/** Clearance kept from the viewport edge, in px. Default `5`. */
	collisionPadding?: number;
}

/**
 * A toast as the provider holds it. `Data` is the type of `data`; Base UI's
 * default, `any`, keeps code that never typed it compiling.
 */
export interface ToastObject<Data = UntypedData> {
	id: string;
	title?: Child;
	/** Styles the toast and picks `ToastIcon`'s glyph. */
	type?: string;
	description?: Child;
	/** Milliseconds before it closes on its own. `0` keeps it. Default `5000`. */
	timeout?: number;
	/** Default `low`. */
	priority?: ToastPriority;
	transitionStatus?: "starting" | "ending";
	/** Counts the updates, upserts included. */
	updateKey?: number;
	/** Over the provider's `limit`: hidden and inert. */
	limited?: boolean;
	/** The measured height, in pixels. */
	height?: number;
	/** Called when the toast starts closing. */
	onClose?: () => void;
	/** Called once its exit animation has finished and it has left the list. */
	onRemove?: () => void;
	actionProps?: ToastActionOptions;
	/** Placed next to an element, out of the stack. See `ToastPositioner`. */
	positionerProps?: ToastManagerPositionerProps;
	data?: Data;
}

export interface ToastManagerAddOptions<Data = UntypedData>
	extends Omit<
		ToastObject<Data>,
		"id" | "height" | "limited" | "updateKey" | "transitionStatus"
	> {
	/** Adding under an id already shown updates that toast and restarts its timer. */
	id?: string;
}

export type ToastManagerUpdateOptions<Data = UntypedData> = Partial<
	Omit<
		ToastObject<Data>,
		"id" | "height" | "transitionStatus" | "limited" | "updateKey"
	>
>;

/** The new values, or a function of the toast as it is. */
export type ToastUpdate<Data = UntypedData> =
	| ToastManagerUpdateOptions<Data>
	| ((previous: ToastObject<Data>) => ToastManagerUpdateOptions<Data>);

/** A string is the description. */
export interface ToastManagerPromiseOptions<Value, Data = UntypedData> {
	loading: string | ToastManagerUpdateOptions<Data>;
	success:
		| string
		| ToastManagerUpdateOptions<Data>
		| ((result: Value) => string | ToastManagerUpdateOptions<Data>);
	error:
		| string
		| ToastManagerUpdateOptions<Data>
		| ((error: unknown) => string | ToastManagerUpdateOptions<Data>);
}

export interface ToastManager<Data = UntypedData> {
	/** Show a toast. Returns its id. */
	add(options: ToastManagerAddOptions<Data>): string;
	/** Close one toast, or every toast when no id is given. */
	close(toastId?: string): void;
	update(toastId: string, updates: ToastUpdate<Data>): void;
	/**
	 * One toast from `loading` to `success` or `error`. Returns a promise that
	 * settles as `promise` does, once the toast has been updated.
	 */
	promise<Value>(
		promise: Promise<Value>,
		options: ToastManagerPromiseOptions<Value, Data>,
	): Promise<Value>;
}

export interface UseToastManagerReturnValue<Data = UntypedData>
	extends ToastManager<Data> {
	/** The toasts, newest first. */
	readonly toasts: ReadSignal<readonly ToastObject<Data>[]>;
}

// ─── Store ───────────────────────────────────────────────────────────

const DEFAULT_TIMEOUT = 5000;
const DEFAULT_LIMIT = 3;
/** Events held for a provider that has not mounted yet. */
const PENDING_LIMIT = 100;
const SWIPE_THRESHOLD = 40;
const REVERSE_CANCEL_THRESHOLD = 10;
const OPPOSITE_DIRECTION_DAMPING_FACTOR = 0.5;
const MIN_DRAG_THRESHOLD = 1;
/** A press on one of these is a press, never the start of a swipe. */
const SWIPE_IGNORE =
	'button,a,input,textarea,[role="button"],[data-swipe-ignore]';

let toastCount = 0;

function nextToastId(): string {
	toastCount += 1;
	return `toast-${toastCount}`;
}

/**
 * A toast's countdown. It runs on a plain `setTimeout` and not on aurora's
 * `timeout`: that one ends with whatever scope is running when it is started,
 * and `toast.add` is callable from anywhere, so a toast raised in a page's
 * `onMount` would lose its countdown when that page leaves. The store clears
 * its own timers, when the provider unmounts at the latest.
 */
interface Timer {
	timeout: ReturnType<typeof setTimeout> | undefined;
	start: number;
	delay: number;
	remaining: number;
	callback: () => void;
}

interface ToastMetadata {
	readonly value: ToastObject;
	readonly domIndex: number;
	/** `-1` while it leaves: the toasts behind it close the gap at once. */
	readonly visibleIndex: number;
	/** The heights of the toasts in front of it, for the fanned-out stack. */
	readonly offsetY: number;
}

function createToastMetadata(
	toasts: readonly ToastObject[],
): ReadonlyMap<string, ToastMetadata> {
	const metadata = new Map<string, ToastMetadata>();
	let visibleIndex = 0;
	let offsetY = 0;
	toasts.forEach((value, domIndex) => {
		const ending = value.transitionStatus === "ending";
		metadata.set(value.id, {
			value,
			domIndex,
			visibleIndex: ending ? -1 : visibleIndex,
			offsetY,
		});
		offsetY += value.height ?? 0;
		if (!ending) visibleIndex += 1;
	});
	return metadata;
}

/**
 * Mark the toasts past `limit` as limited, newest first. A toast whose flag
 * does not change keeps its object, so its row does not update.
 */
function applyLimited(
	toasts: readonly ToastObject[],
	limit: number,
): ToastObject[] {
	let active = 0;
	return toasts.map((entry) => {
		if (entry.transitionStatus === "ending") return entry;
		const limited = active >= limit;
		active += 1;
		return entry.limited === limited ? entry : { ...entry, limited };
	});
}

function resolvePromiseOptions<Value>(
	options:
		| string
		| ToastManagerUpdateOptions
		| ((value: Value) => string | ToastManagerUpdateOptions),
	value: Value,
): ToastManagerUpdateOptions {
	if (typeof options === "string") return { description: options };
	if (typeof options === "function") {
		const resolved = options(value);
		return typeof resolved === "string" ? { description: resolved } : resolved;
	}
	return options;
}

function activeElementOf(doc: Document): Element | null {
	let active = doc.activeElement;
	while (active?.shadowRoot?.activeElement) {
		active = active.shadowRoot.activeElement;
	}
	return active;
}

/**
 * Whether the focus shows, as Base UI asks it: a click inside the region is
 * not keyboard navigation and must not hold the stack open. An engine that
 * cannot answer is taken to say yes, as Base UI does.
 */
function isFocusVisible(element: Element | null): boolean {
	if (element === null) return true;
	try {
		return element.matches(":focus-visible");
	} catch {
		return true;
	}
}

/**
 * The window itself, rather than an element blurring or focusing inside it.
 * Not `=== window`: jsdom hands the listener a different object for it.
 */
function isWindowTarget(target: EventTarget | null, win: Window): boolean {
	return target === win || (target !== null && !(target instanceof Node));
}

function contains(parent: Element | null, child: EventTarget | null): boolean {
	return parent !== null && child instanceof Node && parent.contains(child);
}

/** The provider's state: the list, the timers, and what holds them. */
class ToastStore {
	readonly toasts = signal<readonly ToastObject[]>([]);
	readonly hovering = signal(false);
	readonly focused = signal(false);
	readonly windowFocused = signal(true);
	/** Where the focus was before F6 moved it into the region. */
	readonly prevFocusElement = signal<HTMLElement | null>(null);
	readonly metadata: ReadSignal<ReadonlyMap<string, ToastMetadata>>;
	viewport: HTMLElement | null = null;
	readonly #timeout: number;
	readonly #limit: number;
	readonly #timers = new Map<string, Timer>();
	readonly #elements = new Map<string, HTMLElement>();
	#paused = false;

	constructor(timeout: number, limit: number) {
		this.#timeout = timeout;
		this.#limit = limit;
		this.metadata = memo(() => createToastMetadata(this.toasts()));
	}

	readonly expanded = (): boolean => this.hovering() || this.focused();

	readonly expandedOrOutOfFocus = (): boolean =>
		this.expanded() || !this.windowFocused();

	toast(id: string): ToastObject | undefined {
		return this.metadata().get(id)?.value;
	}

	domIndex(id: string): number {
		return this.metadata().get(id)?.domIndex ?? -1;
	}

	visibleIndex(id: string): number {
		return this.metadata().get(id)?.visibleIndex ?? -1;
	}

	offsetY(id: string): number {
		return this.metadata().get(id)?.offsetY ?? 0;
	}

	register(id: string, element: HTMLElement): void {
		this.#elements.set(id, element);
	}

	unregister(id: string, element: HTMLElement): void {
		if (this.#elements.get(id) === element) this.#elements.delete(id);
	}

	/** The one place a countdown is stopped by hand, for the reason on `Timer`. */
	#stop(timer: Timer | undefined): void {
		if (timer === undefined) return;
		clearTimeout(timer.timeout);
		timer.timeout = undefined;
	}

	dispose(): void {
		for (const timer of this.#timers.values()) this.#stop(timer);
		this.#timers.clear();
	}

	readonly addToast = (options: ToastManagerAddOptions): string =>
		untrack(() => {
			const id = options.id || nextToastId();
			if (options.id) {
				const existing = this.toast(options.id);
				if (existing !== undefined) {
					if (existing.transitionStatus === "ending") {
						this.removeToast(options.id, true);
					} else {
						this.updateToastInternal(options.id, options, true, true);
						return options.id;
					}
				}
			}
			const entry: ToastObject = {
				...options,
				id,
				updateKey: 0,
				transitionStatus: "starting",
			};
			// The timer before the list: writing the list mounts the row at once,
			// and the row's first measure updates the toast, which would schedule
			// a timer of its own that this one then orphaned.
			const duration = entry.timeout ?? this.#timeout;
			if (entry.type !== "loading" && duration > 0) {
				this.#scheduleTimer(id, duration, () => this.closeToast(id));
			}
			this.#setToasts(applyLimited([entry, ...this.toasts()], this.#limit));
			if (this.expandedOrOutOfFocus()) this.pauseTimers();
			return id;
		});

	readonly updateToast = (id: string, updates: ToastUpdate): void =>
		untrack(() => {
			const previous = this.toast(id);
			// An update the store would ignore never runs its updater.
			if (previous === undefined || previous.transitionStatus === "ending") {
				return;
			}
			this.updateToastInternal(
				id,
				typeof updates === "function" ? updates(previous) : updates,
				false,
				true,
			);
		});

	updateToastInternal(
		id: string,
		updates: Partial<ToastObject>,
		resetTimer = false,
		markUpdated = false,
	): void {
		untrack(() => {
			const previous = this.toast(id);
			// A toast already closing takes no update: a promise settling late
			// must not hold back the dismissal.
			if (previous === undefined || previous.transitionStatus === "ending") {
				return;
			}
			const next: ToastObject = {
				...previous,
				...updates,
				...(markUpdated && { updateKey: (previous.updateKey ?? 0) + 1 }),
			};
			// Timers first, then the list, for the reason given in `addToast`.
			this.#updateTimer(previous, next, updates, resetTimer);
			this.#setToasts(
				this.toasts().map((entry) => (entry.id === id ? next : entry)),
			);
		});
	}

	#updateTimer(
		previous: ToastObject,
		next: ToastObject,
		updates: Partial<ToastObject>,
		resetTimer: boolean,
	): void {
		const id = next.id;
		const nextTimeout = next.timeout ?? this.#timeout;
		const previousTimeout = previous.timeout ?? this.#timeout;
		const timeoutUpdated = Object.hasOwn(updates, "timeout");
		const shouldHaveTimer =
			next.transitionStatus !== "ending" &&
			next.type !== "loading" &&
			nextTimeout > 0;
		const hasTimer = this.#timers.has(id);
		if (!shouldHaveTimer && hasTimer) {
			this.#clearTimer(id);
			return;
		}
		if (
			shouldHaveTimer &&
			(!hasTimer ||
				previousTimeout !== nextTimeout ||
				timeoutUpdated ||
				previous.type === "loading" ||
				resetTimer)
		) {
			this.#clearTimer(id);
			this.#scheduleTimer(id, nextTimeout, () => this.closeToast(id));
			if (this.expandedOrOutOfFocus()) this.pauseTimers();
		}
	}

	readonly closeToast = (toastId?: string): void =>
		untrack(() => {
			const closeAll = toastId === undefined;
			const current = this.toasts();
			let closing: readonly ToastObject[];
			if (closeAll) {
				closing = current;
				this.#clearTimers();
			} else {
				const entry = this.toast(toastId);
				if (entry === undefined) return;
				closing = [entry];
				this.#clearTimer(toastId);
			}
			const ending = current.map((entry) =>
				closeAll || entry.id === toastId
					? { ...entry, transitionStatus: "ending" as const, height: 0 }
					: entry,
			);
			const next = applyLimited(ending, this.#limit);
			this.#setToasts(
				next,
				!next.some((entry) => entry.transitionStatus !== "ending"),
			);
			for (const entry of closing) {
				if (entry.transitionStatus !== "ending") entry.onClose?.();
			}
			this.#handleFocusManagement(toastId);
		});

	/** Take a closed toast out of the list, once its exit has played. */
	removeToast(id: string, skipOnRemove = false): void {
		untrack(() => {
			const index = this.domIndex(id);
			if (index === -1) return;
			const current = this.toasts();
			const entry = current[index];
			if (!skipOnRemove) entry?.onRemove?.();
			this.#setToasts(current.filter((_, at) => at !== index));
		});
	}

	readonly promiseToast = <Value>(
		promise: Promise<Value>,
		options: ToastManagerPromiseOptions<Value>,
	): Promise<Value> => {
		const id = this.addToast({
			...resolvePromiseOptions(options.loading, undefined),
			type: "loading",
		});
		return promise
			.then((result) => {
				const success = resolvePromiseOptions(options.success, result);
				this.updateToast(id, {
					...success,
					type: "success",
					timeout: success.timeout,
				});
				return result;
			})
			.catch((error: unknown) => {
				const failure = resolvePromiseOptions(options.error, error);
				this.updateToast(id, {
					...failure,
					type: "error",
					timeout: failure.timeout,
				});
				return Promise.reject(error);
			});
	};

	pauseTimers(): void {
		if (this.#paused) return;
		this.#paused = true;
		for (const timer of this.#timers.values()) {
			// A timer added while paused has no countdown running yet: its
			// `remaining` is still the whole delay.
			if (timer.timeout === undefined) continue;
			this.#stop(timer);
			// From `remaining`, not from the delay: pausing again and again must
			// not give the toast more time.
			timer.remaining = Math.max(
				timer.remaining - (Date.now() - timer.start),
				0,
			);
		}
	}

	resumeTimers(): void {
		if (!this.#paused) return;
		this.#paused = false;
		for (const [id, timer] of this.#timers) {
			timer.remaining = timer.remaining > 0 ? timer.remaining : timer.delay;
			this.#stop(timer);
			timer.timeout = setTimeout(() => {
				this.#timerFired(id);
				timer.callback();
			}, timer.remaining);
			timer.start = Date.now();
		}
	}

	restoreFocusToPrevElement(): void {
		untrack(() => this.prevFocusElement())?.focus({ preventScroll: true });
	}

	focusToast(id: string): void {
		this.#elements.get(id)?.focus();
	}

	/** A touch outside the region ends the interaction that held the timers. */
	readonly handleDocumentPointerDown = (event: PointerEvent): void => {
		if (event.pointerType !== "touch") return;
		if (contains(this.viewport, event.target)) return;
		this.resumeTimers();
		batch(() => {
			this.hovering(false);
			this.focused(false);
		});
	};

	#scheduleTimer(id: string, delay: number, callback: () => void): void {
		const start = Date.now();
		const active = !untrack(this.expandedOrOutOfFocus);
		const timer: Timer = {
			timeout: undefined,
			start,
			delay,
			remaining: delay,
			callback,
		};
		if (active) {
			timer.timeout = setTimeout(() => {
				this.#timerFired(id);
				callback();
			}, delay);
		}
		this.#timers.set(id, timer);
	}

	#clearTimers(): void {
		for (const timer of this.#timers.values()) this.#stop(timer);
		this.#timers.clear();
		this.#paused = false;
	}

	#clearTimer(id: string): void {
		this.#stop(this.#timers.get(id));
		this.#timers.delete(id);
		this.#resetPausedIfIdle();
	}

	#timerFired(id: string): void {
		this.#timers.delete(id);
		this.#resetPausedIfIdle();
	}

	/** No timer left to hold: a new toast's timer must be pausable again. */
	#resetPausedIfIdle(): void {
		if (this.#timers.size === 0) this.#paused = false;
	}

	#setToasts(
		next: readonly ToastObject[],
		clearInteraction = next.length === 0,
	): void {
		batch(() => {
			this.toasts(next);
			if (clearInteraction) {
				this.hovering(false);
				this.focused(false);
			}
		});
	}

	/**
	 * A toast closed while the keyboard was in the region: the focus moves to
	 * the next toast still there, or the previous one, or back where it was
	 * before the region took it.
	 */
	#handleFocusManagement(toastId: string | undefined): void {
		const viewport = this.viewport;
		if (viewport === null) return;
		const active = activeElementOf(viewport.ownerDocument);
		if (!contains(viewport, active) || !isFocusVisible(active)) return;
		if (toastId === undefined) {
			this.restoreFocusToPrevElement();
			return;
		}
		const toasts = this.toasts();
		const index = this.domIndex(toastId);
		const scan = (from: number, step: number): ToastObject | undefined => {
			for (let at = from; at >= 0 && at < toasts.length; at += step) {
				const entry = toasts[at];
				if (entry !== undefined && entry.transitionStatus !== "ending") {
					return entry;
				}
			}
			return undefined;
		};
		const next = scan(index + 1, 1) ?? scan(index - 1, -1);
		if (next === undefined) this.restoreFocusToPrevElement();
		else this.focusToast(next.id);
	}
}

// ─── Manager ─────────────────────────────────────────────────────────

type ToastEvent = (store: ToastStore) => void;

interface Channel {
	readonly stores: Set<ToastStore>;
	readonly pending: ToastEvent[];
}

/** Each manager's listeners, out of reach of the code that holds the manager. */
const channels = new WeakMap<ToastManager, Channel>();

function subscribe(manager: ToastManager, store: ToastStore): () => void {
	const channel = channels.get(manager);
	if (channel === undefined) return () => {};
	channel.stores.add(store);
	for (const event of channel.pending.splice(0)) event(store);
	return () => {
		channel.stores.delete(store);
	};
}

/**
 * A manager: `add`, `close`, `update` and `promise`, callable from anywhere.
 * Give it to a `Toaster` (or a `ToastProvider`) as `toastManager`.
 */
export function createToastManager<Data = UntypedData>(): ToastManager<Data> {
	const channel: Channel = { stores: new Set(), pending: [] };

	function emit(event: ToastEvent): void {
		if (channel.stores.size > 0) {
			for (const store of channel.stores) event(store);
			return;
		}
		// No document: the server, rendering every user's pages in one process.
		// Held there, one user's toast would reach the next user's page.
		if (typeof document === "undefined") return;
		channel.pending.push(event);
		if (channel.pending.length > PENDING_LIMIT) channel.pending.shift();
	}

	const manager: ToastManager<Data> = {
		add(options) {
			const id = options.id || nextToastId();
			emit((store) => {
				store.addToast({ ...options, id });
			});
			return id;
		},
		close(toastId) {
			emit((store) => store.closeToast(toastId));
		},
		update(toastId, updates) {
			emit((store) => store.updateToast(toastId, updates));
		},
		promise(promise, options) {
			if (channel.stores.size === 0) {
				// Held for later: the caller already has `promise` and handles it,
				// so the chain built when the provider mounts reports nothing.
				emit((store) => {
					store.promiseToast(promise, options).catch(() => {});
				});
				return promise;
			}
			let handled = promise;
			emit((store) => {
				handled = store.promiseToast(promise, options);
			});
			return handled;
		},
	};
	channels.set(manager, channel);
	return manager;
}

/** The default manager, the one `Toaster` listens to unless given another. */
export const toast: ToastManager = createToastManager();

// ─── Provider ────────────────────────────────────────────────────────

const ToastContext = createContext<ToastStore>("ToastProvider");

export interface ToastProviderProps {
	/** Milliseconds a toast stays when it does not say. Default `5000`. */
	timeout?: number;
	/** How many toasts are shown at once. Default `3`. */
	limit?: number;
	/** The manager it listens to. */
	toastManager?: ToastManager;
	children?: Parts;
}

/** Holds the toasts. Renders no element of its own. */
export const ToastProvider = component<ToastProviderProps>((props) => {
	const store = provide(
		ToastContext,
		new ToastStore(
			props.timeout ?? DEFAULT_TIMEOUT,
			props.limit ?? DEFAULT_LIMIT,
		),
	);
	// On mount, never during setup: setup also runs on the server, where no
	// toast belongs.
	onMount(() => {
		const manager = props.toastManager;
		const unsubscribe =
			manager === undefined ? undefined : subscribe(manager, store);
		return () => {
			unsubscribe?.();
			store.dispose();
		};
	});
	return html`${props.children?.()}`;
});

/**
 * The provider's toasts and its methods, for a list of your own. Call it in
 * the setup of a component inside the provider.
 */
export function useToastManager<
	Data = UntypedData,
>(): UseToastManagerReturnValue<Data> {
	const store = inject(ToastContext);
	return {
		toasts: store.toasts,
		add: store.addToast,
		close: store.closeToast,
		update: store.updateToast,
		promise: store.promiseToast,
	};
}

// ─── Portal ──────────────────────────────────────────────────────────

export interface ToastPortalProps {
	children?: Slot;
	/** Where to mount. Defaults to `document.body`. */
	container?: () => Element | null;
}

/** Mounts its children at the end of `<body>`, once in the browser. */
export const ToastPortal = component<ToastPortalProps>((props) => {
	portalOnMount(html`${slot(props.children)}`, {
		container: props.container,
		slot: "toast-portal",
	});
	return html``;
});

// ─── Viewport ────────────────────────────────────────────────────────

/** A present-or-absent data attribute. */
function flag(on: boolean): string | undefined {
	return on ? "" : undefined;
}

const viewportClasses =
	"pointer-events-none fixed inset-x-4 bottom-4 z-50 mx-auto w-auto max-w-sm outline-none sm:right-4 sm:left-auto sm:mx-0 sm:w-full";

export interface ToastViewportProps {
	children?: Slot;
	/** The region's accessible name. Default `"Notifications"`. */
	label?: string;
	class?: Reactive<string>;
}

/**
 * The region the toasts stack in: a polite live region, mounted empty.
 *
 * `data-nebula-live` exempts it from the `aria-hidden` a modal puts on its
 * siblings, so a toast raised while a dialog is open is still announced.
 */
export const ToastViewport = component<ToastViewportProps>((props) => {
	const store = inject(ToastContext);
	const region = ref<HTMLDivElement>();
	const isEmpty = memo(() => store.toasts().length === 0);
	const transitioning = memo(() =>
		store.toasts().some((entry) => entry.transitionStatus === "ending"),
	);
	const highPriority = memo(
		() => store.toasts().filter((entry) => entry.priority === "high"),
		{
			equals: (a, b) =>
				a.length === b.length && a.every((entry, at) => entry === b[at]),
		},
	);
	const showAlerts = memo(() => !store.focused() && highPriority().length > 0);
	const showGuards = memo(
		() => !isEmpty() && store.prevFocusElement() !== null,
	);
	let handlingFocusGuard = false;
	let readyForMouseLeave = false;
	let touchActive = false;

	/** Collapse, unless a toast is still leaving or a finger is still down. */
	function flushMouseLeave(): void {
		untrack(() => {
			if (transitioning() || touchActive || !readyForMouseLeave) return;
			store.hovering(false);
			if (!store.expandedOrOutOfFocus()) store.resumeTimers();
			readyForMouseLeave = false;
		});
	}

	function onMouseEnter(): void {
		store.pauseTimers();
		store.hovering(true);
		readyForMouseLeave = false;
	}

	function onMouseLeave(): void {
		readyForMouseLeave = true;
		flushMouseLeave();
	}

	function onPointerDown(event: PointerEvent): void {
		if (event.pointerType === "touch") touchActive = true;
	}

	function onPointerEnd(event: PointerEvent): void {
		if (event.pointerType !== "touch") return;
		touchActive = false;
		flushMouseLeave();
	}

	/** Only keyboard focus holds the stack open; a click inside does not. */
	function onFocus(): void {
		if (handlingFocusGuard) {
			handlingFocusGuard = false;
			return;
		}
		if (untrack(() => store.focused())) return;
		if (isFocusVisible(activeElementOf(document))) {
			store.focused(true);
			store.pauseTimers();
		}
	}

	function onBlur(event: FocusEvent): void {
		if (
			!untrack(() => store.focused()) ||
			contains(store.viewport, event.relatedTarget)
		) {
			return;
		}
		store.focused(false);
		if (!untrack(store.expandedOrOutOfFocus)) store.resumeTimers();
	}

	/**
	 * Tab from the region lands on the first toast that can hold focus; any
	 * other way onto a guard sends the focus back where it was.
	 */
	function onFocusGuard(event: FocusEvent): void {
		handlingFocusGuard = true;
		const first =
			event.relatedTarget === store.viewport
				? untrack(() => store.toasts()).find(
						(entry) =>
							entry.transitionStatus !== "ending" && entry.limited !== true,
					)
				: undefined;
		if (first === undefined) store.restoreFocusToPrevElement();
		else store.focusToast(first.id);
	}

	onMount(() => {
		const viewport = untrack(region);
		if (viewport === null) return;
		store.viewport = viewport;
		const stopHeight = effect(() => {
			const height = store.toasts()[0]?.height;
			if (height) {
				viewport.style.setProperty("--toast-frontmost-height", `${height}px`);
			} else viewport.style.removeProperty("--toast-frontmost-height");
		});
		const stopFlush = effect(() => {
			transitioning();
			flushMouseLeave();
		});
		// After the focus event the viewport handles. A burst of them counts once,
		// and a call still waiting is dropped with the viewport.
		const markWindowFocused = debounce(() => store.windowFocused(true), 0);
		// Only while there are toasts: an empty region listens to nothing.
		const stopListeners = effect(() => {
			if (isEmpty()) return;
			const win = viewport.ownerDocument.defaultView ?? window;
			const doc = viewport.ownerDocument;
			const reachRegion = (event: KeyboardEvent): void => {
				if (event.target === viewport) return;
				event.preventDefault();
				const active = activeElementOf(doc);
				store.prevFocusElement(active instanceof HTMLElement ? active : null);
				viewport.focus({ preventScroll: true });
				store.pauseTimers();
				store.focused(true);
			};
			const onWindowBlur = (event: FocusEvent): void => {
				if (!isWindowTarget(event.target, win)) return;
				store.windowFocused(false);
				store.pauseTimers();
			};
			const onWindowFocus = (event: FocusEvent): void => {
				if (event.relatedTarget) return;
				const target = event.target;
				if (
					isWindowTarget(target, win) ||
					!contains(viewport, target) ||
					!isFocusVisible(activeElementOf(doc))
				) {
					store.resumeTimers();
				}
				markWindowFocused();
			};
			// All four end with this run of the effect.
			// Not prevented by `hotkey`: F6 on the region itself is the browser's.
			// Fires from a text field too, as Base UI's does: F6 is how a person
			// typing in a field reaches the notifications, and it types nothing.
			hotkey("f6", reachRegion, { prevent: false, typing: true });
			on(win, "blur", onWindowBlur, { capture: true });
			on(win, "focus", onWindowFocus, { capture: true });
			on(doc, "pointerdown", store.handleDocumentPointerDown, {
				capture: true,
			});
		});
		return () => {
			stopHeight();
			stopFlush();
			stopListeners();
			if (store.viewport === viewport) store.viewport = null;
		};
	});

	const guard = (): Child =>
		showGuards()
			? html`<span
					tabindex="0"
					aria-hidden="true"
					data-focus-guard
					class="sr-only"
					@focus="${onFocusGuard}"
				></span>`
			: null;

	// A high-priority toast is hidden from the reader and said here instead,
	// as an alert, while the keyboard is not in the region.
	const alerts = (): Child =>
		showAlerts()
			? html`<div class="sr-only">${each(
					highPriority,
					(entry) => entry.id,
					(entry) =>
						html`<div role="alert" aria-atomic="true"><div>${() =>
							entry()
								.title}</div><div>${() => entry().description}</div></div>`,
				)}</div>`
			: null;

	return html`${guard}<div
		ref=${region}
		data-slot="toast-viewport"
		data-nebula-live
		tabindex="-1"
		role="region"
		aria-live="polite"
		aria-atomic="false"
		aria-relevant="additions text"
		aria-label="${props.label ?? "Notifications"}"
		data-expanded="${() => flag(store.expanded())}"
		class="${() => cn(viewportClasses, read(props.class))}"
		@mouseenter="${onMouseEnter}"
		@mousemove="${onMouseEnter}"
		@mouseleave="${onMouseLeave}"
		@focusin="${onFocus}"
		@focusout="${onBlur}"
		@keydown.shift.tab.self.prevent="${() => store.restoreFocusToPrevElement()}"
		@click="${onFocus}"
		@pointerdown="${onPointerDown}"
		@pointerup="${onPointerEnd}"
		@pointercancel="${onPointerEnd}"
	>${guard}${slot(props.children)}${guard}</div>${alerts}`;
});

// ─── Toast ───────────────────────────────────────────────────────────

interface ToastRootApi {
	readonly store: ToastStore;
	readonly record: () => ToastObject;
	readonly titleId: Signal<string | undefined>;
	readonly descriptionId: Signal<string | undefined>;
	/** Measure the toast's natural height into the store. */
	recalculateHeight(): void;
	readonly visibleIndex: () => number;
	readonly expanded: () => boolean;
}

const ToastRootContext = createContext<ToastRootApi>("Toast");

/** Whether a `Toast` sits in a `ToastPositioner`, and so is not part of the stack. */
const ToastPositionerContext = createContext<boolean>("ToastPositioner", false);

interface Point {
	readonly x: number;
	readonly y: number;
}

interface Transform extends Point {
	readonly scale: number;
}

const ORIGIN: Transform = { x: 0, y: 0, scale: 1 };

/** Translation and scale of the element's computed `transform`. */
function elementTransform(element: Element): Transform {
	const transform = getComputedStyle(element).transform;
	if (!transform || transform === "none") return ORIGIN;
	const matrix = /matrix(?:3d)?\(([^)]+)\)/.exec(transform);
	const values = matrix?.[1]?.split(", ").map(Number.parseFloat) ?? [];
	if (values.length === 6) {
		const [a = 1, b = 0, , , x = 0, y = 0] = values;
		return { x, y, scale: Math.sqrt(a * a + b * b) };
	}
	if (values.length === 16) {
		return { x: values[12] ?? 0, y: values[13] ?? 0, scale: values[0] ?? 1 };
	}
	return ORIGIN;
}

function displacement(
	direction: ToastSwipeDirection,
	deltaX: number,
	deltaY: number,
): number {
	switch (direction) {
		case "up":
			return -deltaY;
		case "down":
			return deltaY;
		case "left":
			return -deltaX;
		case "right":
			return deltaX;
	}
}

/** Run `done` once the element's own finite animations have finished. */
function afterAnimations(
	element: HTMLElement,
	done: () => void,
	aborted: () => boolean,
): void {
	if (typeof element.getAnimations !== "function") {
		done();
		return;
	}
	const finite = (): Animation[] =>
		element.getAnimations().filter((animation) => {
			const timing = animation.effect?.getTiming();
			return (
				timing?.duration !== Number.POSITIVE_INFINITY &&
				timing?.iterations !== Number.POSITIVE_INFINITY
			);
		});
	const run = (): void => {
		Promise.all(finite().map((animation) => animation.finished)).then(
			() => {
				if (!aborted()) done();
			},
			() => {
				if (aborted()) return;
				// Cancelled because a property it animated changed: wait for the
				// transition that replaced it.
				const pending = finite().some(
					(animation) =>
						animation.pending || animation.playState !== "finished",
				);
				if (pending) run();
				else done();
			},
		);
	};
	run();
}

const toastClasses = [
	"rounded-2xl group/toast pointer-events-auto absolute right-0 bottom-0 z-[calc(1000-var(--toast-index))] w-full origin-bottom border bg-popover text-popover-foreground shadow-lg will-change-transform outline-none select-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
	"[--gap:0.75rem] [--height:var(--toast-frontmost-height,var(--toast-height))] [--offset-y:calc(var(--toast-offset-y)*-1+calc(var(--toast-index)*var(--gap)*-1)+var(--toast-swipe-movement-y))] [--peek:0.75rem] [--scale:calc(max(0,1-(var(--toast-index)*0.1)))] [--shrink:calc(1-var(--scale))]",
	"h-(--height) [transform:translateX(var(--toast-swipe-movement-x))_translateY(calc(var(--toast-swipe-movement-y)-(var(--toast-index)*var(--peek))-(var(--shrink)*var(--height))))_scale(var(--scale))] [transition:transform_500ms_cubic-bezier(0.22,1,0.36,1),opacity_500ms,height_150ms]",
	"after:absolute after:top-full after:left-0 after:h-[calc(var(--gap)+1px)] after:w-full after:content-['']",
	"data-expanded:h-(--toast-height) data-expanded:[transform:translateX(var(--toast-swipe-movement-x))_translateY(var(--offset-y))]",
	"data-limited:opacity-0 data-starting-style:[transform:translateY(150%)]",
	"[&[data-ending-style]:not([data-limited]):not([data-swipe-direction])]:[transform:translateY(150%)]",
	"data-ending-style:data-[swipe-direction=down]:[transform:translateY(calc(var(--toast-swipe-movement-y)+150%))]",
	"data-ending-style:data-[swipe-direction=left]:[transform:translateX(calc(var(--toast-swipe-movement-x)-150%))_translateY(var(--offset-y))]",
	"data-ending-style:data-[swipe-direction=right]:[transform:translateX(calc(var(--toast-swipe-movement-x)+150%))_translateY(var(--offset-y))]",
	"data-ending-style:data-[swipe-direction=up]:[transform:translateY(calc(var(--toast-swipe-movement-y)-150%))]",
	"data-expanded:data-ending-style:data-[swipe-direction=down]:[transform:translateY(calc(var(--toast-swipe-movement-y)+150%))]",
	"data-expanded:data-ending-style:data-[swipe-direction=left]:[transform:translateX(calc(var(--toast-swipe-movement-x)-150%))_translateY(var(--offset-y))]",
	"data-expanded:data-ending-style:data-[swipe-direction=right]:[transform:translateX(calc(var(--toast-swipe-movement-x)+150%))_translateY(var(--offset-y))]",
	"data-expanded:data-ending-style:data-[swipe-direction=up]:[transform:translateY(calc(var(--toast-swipe-movement-y)-150%))]",
];

/**
 * An anchored toast is its own box: no stack to fan out, so no variables and
 * no swipe offset, only a fade and a small zoom out of the anchor.
 */
const anchoredToastClasses = [
	"rounded-2xl group/toast pointer-events-auto relative w-max max-w-sm origin-(--nebula-transform-origin) border bg-popover text-popover-foreground shadow-lg outline-none select-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
	"[transition:opacity_150ms,transform_150ms]",
	"data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0",
];

export interface ToastProps {
	/** The toast to render: a row of `useToastManager().toasts`. */
	toast: Reactive<ToastObject>;
	/** Where a swipe dismisses it. `[]` turns swiping off. Default `['down', 'right']`. */
	swipeDirection?: ToastSwipeDirection | readonly ToastSwipeDirection[];
	class?: Reactive<string>;
	children?: Parts;
}

/**
 * One toast. Its parts read it from here, so `children` is a function.
 *
 * The stack is CSS: the classes read the variables this part sets on the
 * element (through the CSSOM, see the head of the file), and the
 * `data-starting-style` / `data-ending-style` attributes it holds while the
 * toast comes in and goes out.
 */
export const Toast = component<ToastProps>((props) => {
	const store = inject(ToastContext);
	const anchored = inject(ToastPositionerContext);
	const record = (): ToastObject => read(props.toast);
	const root = ref<HTMLDivElement>();
	const directions: readonly ToastSwipeDirection[] =
		props.swipeDirection === undefined
			? ["down", "right"]
			: typeof props.swipeDirection === "string"
				? [props.swipeDirection]
				: props.swipeDirection;
	const swipeEnabled = directions.length > 0;
	const hasHorizontal =
		directions.includes("left") || directions.includes("right");
	const hasVertical = directions.includes("up") || directions.includes("down");

	const titleId = signal<string | undefined>(undefined);
	const descriptionId = signal<string | undefined>(undefined);
	const swipeDirection = signal<ToastSwipeDirection | undefined>(undefined);
	const swiping = signal(false);
	const dragOffset = signal<Point>(ORIGIN);
	const initialTransform = signal<Transform>(ORIGIN);
	const ending = memo(() => record().transitionStatus === "ending");
	const starting = memo(() => record().transitionStatus === "starting");
	const highPriority = (): boolean => record().priority === "high";

	let ready = false;
	let realSwipe = false;
	let lockedDirection: "horizontal" | "vertical" | null = null;
	let dragStart: Point = ORIGIN;
	let initialRef: Transform = ORIGIN;
	let intended: ToastSwipeDirection | undefined;
	let maxDisplacement = 0;
	let cancelled = false;
	let cancelBaseline: Point = ORIGIN;
	let firstMove = false;
	let dragRef: Point = ORIGIN;
	let activePointer: number | null = null;
	let dragAbort: AbortController | null = null;

	// Untracked: an effect that measures must not run again because of the element.
	const element = (): HTMLElement | null => untrack(root);

	function setDrag(next: Point): void {
		dragRef = next;
		dragOffset(next);
	}

	function recalculateHeight(): void {
		// Before the root has set its variables, a measure would clear
		// `data-starting-style` with no stack to transition from.
		if (!ready) return;
		const node = element();
		if (node === null) return;
		const previous = node.style.height;
		node.style.height = "auto";
		const height = node.offsetHeight;
		node.style.height = previous;
		const current = untrack(record);
		if (current.height === height && current.transitionStatus === undefined) {
			return;
		}
		store.updateToastInternal(current.id, {
			height,
			transitionStatus: undefined,
		});
	}

	function damp(deltaX: number, deltaY: number): Point {
		const soften = (delta: number): number =>
			delta > 0
				? delta ** OPPOSITE_DIRECTION_DAMPING_FACTOR
				: -(Math.abs(delta) ** OPPOSITE_DIRECTION_DAMPING_FACTOR);
		const dampX =
			(deltaX > 0 && !directions.includes("right")) ||
			(deltaX < 0 && !directions.includes("left"));
		const dampY =
			(deltaY > 0 && !directions.includes("down")) ||
			(deltaY < 0 && !directions.includes("up"));
		return {
			x: dampX ? soften(deltaX) : deltaX,
			y: dampY ? soften(deltaY) : deltaY,
		};
	}

	function onSwipeEnd(event: PointerEvent): void {
		if (event.pointerId !== activePointer) return;
		activePointer = null;
		dragAbort?.abort();
		dragAbort = null;
		swiping(false);
		realSwipe = false;
		lockedDirection = null;
		const start = initialRef;
		if (event.type === "pointercancel" || cancelled) {
			setDrag({ x: start.x, y: start.y });
			swipeDirection(undefined);
			return;
		}
		const deltaX = dragRef.x - start.x;
		const deltaY = dragRef.y - start.y;
		const dismissed = directions.find(
			(direction) => displacement(direction, deltaX, deltaY) > SWIPE_THRESHOLD,
		);
		if (dismissed === undefined) {
			setDrag({ x: start.x, y: start.y });
			swipeDirection(undefined);
			return;
		}
		swipeDirection(dismissed);
		store.closeToast(untrack(record).id);
	}

	function onPointerDown(event: PointerEvent): void {
		if (!swipeEnabled || event.button !== 0) return;
		if (event.pointerType === "touch") store.pauseTimers();
		const target = event.target;
		if (target instanceof Element && target.closest(SWIPE_IGNORE) !== null) {
			return;
		}
		const node = event.currentTarget;
		if (!(node instanceof HTMLElement)) return;
		cancelled = false;
		intended = undefined;
		maxDisplacement = 0;
		activePointer = event.pointerId;
		dragStart = { x: event.clientX, y: event.clientY };
		cancelBaseline = dragStart;
		const transform = elementTransform(node);
		initialRef = transform;
		initialTransform(transform);
		setDrag({ x: transform.x, y: transform.y });
		store.hovering(true);
		swiping(true);
		realSwipe = false;
		lockedDirection = null;
		firstMove = true;
		dragAbort?.abort();
		const abort = new AbortController();
		dragAbort = abort;
		const doc = node.ownerDocument;
		doc.addEventListener("pointerup", onSwipeEnd, { signal: abort.signal });
		doc.addEventListener("pointercancel", onSwipeEnd, { signal: abort.signal });
		try {
			node.setPointerCapture(event.pointerId);
		} catch {
			// A pointer the engine does not know (a synthetic event) cannot be
			// captured; the document listeners still end the swipe.
		}
	}

	function onPointerMove(event: PointerEvent): void {
		if (event.pointerId !== activePointer) return;
		// Keeps Safari from selecting text along the drag.
		event.preventDefault();
		if (firstMove) {
			// iOS reports the first move late: start from where it is now.
			dragStart = { x: event.clientX, y: event.clientY };
			firstMove = false;
		}
		const { clientX, clientY } = event;
		const movementX = event.movementX ?? 0;
		const movementY = event.movementY ?? 0;
		if (
			(movementY < 0 && clientY > cancelBaseline.y) ||
			(movementY > 0 && clientY < cancelBaseline.y)
		) {
			cancelBaseline = { x: cancelBaseline.x, y: clientY };
		}
		if (
			(movementX < 0 && clientX > cancelBaseline.x) ||
			(movementX > 0 && clientX < cancelBaseline.x)
		) {
			cancelBaseline = { x: clientX, y: cancelBaseline.y };
		}
		const deltaX = clientX - dragStart.x;
		const deltaY = clientY - dragStart.y;
		const cancelDeltaX = clientX - cancelBaseline.x;
		const cancelDeltaY = clientY - cancelBaseline.y;

		if (!realSwipe && Math.hypot(deltaX, deltaY) >= MIN_DRAG_THRESHOLD) {
			realSwipe = true;
			// Locking only means something when both axes can swipe.
			if (hasHorizontal && hasVertical) {
				lockedDirection =
					Math.abs(deltaX) > Math.abs(deltaY) ? "horizontal" : "vertical";
			}
		}

		if (intended === undefined) {
			let candidate: ToastSwipeDirection | undefined;
			if (lockedDirection === "vertical") {
				if (deltaY > 0) candidate = "down";
				else if (deltaY < 0) candidate = "up";
			} else if (lockedDirection === "horizontal") {
				if (deltaX > 0) candidate = "right";
				else if (deltaX < 0) candidate = "left";
			} else if (Math.abs(deltaX) >= Math.abs(deltaY)) {
				candidate = deltaX > 0 ? "right" : "left";
			} else {
				candidate = deltaY > 0 ? "down" : "up";
			}
			if (candidate !== undefined && directions.includes(candidate)) {
				intended = candidate;
				maxDisplacement = displacement(candidate, deltaX, deltaY);
				swipeDirection(candidate);
			}
		} else {
			const current = displacement(intended, cancelDeltaX, cancelDeltaY);
			if (current > SWIPE_THRESHOLD) {
				cancelled = false;
				swipeDirection(intended);
			} else if (
				!(directions.includes("left") && directions.includes("right")) &&
				!(directions.includes("up") && directions.includes("down")) &&
				maxDisplacement - current >= REVERSE_CANCEL_THRESHOLD
			) {
				// Pulled back: the user changed their mind.
				cancelled = true;
			}
		}

		const damped = damp(deltaX, deltaY);
		let x = initialRef.x;
		let y = initialRef.y;
		if (lockedDirection !== "vertical" && hasHorizontal) x += damped.x;
		if (lockedDirection !== "horizontal" && hasVertical) y += damped.y;
		setDrag({ x, y });
	}

	function closeOnEscape(): void {
		const node = element();
		if (node === null || !contains(node, activeElementOf(node.ownerDocument))) {
			return;
		}
		store.closeToast(untrack(record).id);
	}

	provide<ToastRootApi>(ToastRootContext, {
		store,
		record,
		titleId,
		descriptionId,
		recalculateHeight,
		visibleIndex: () => (anchored ? 0 : store.visibleIndex(record().id)),
		expanded: store.expanded,
	});

	onMount(() => {
		const node = element();
		if (node === null) return;
		const id = untrack(record).id;
		store.register(id, node);
		// The variables Base UI writes in a `style` prop, set through the CSSOM:
		// a strict `style-src` blocks a `style` attribute, never `setProperty`.
		const stopVariables = effect(() => {
			const current = record();
			const style = node.style;
			const index =
				current.transitionStatus === "ending"
					? store.domIndex(current.id)
					: store.visibleIndex(current.id);
			style.setProperty("--toast-index", String(index));
			style.setProperty("--toast-offset-y", `${store.offsetY(current.id)}px`);
			if (current.height) {
				style.setProperty("--toast-height", `${current.height}px`);
			} else style.removeProperty("--toast-height");
			const offset = dragOffset();
			const start = initialTransform();
			style.setProperty("--toast-swipe-movement-x", `${offset.x - start.x}px`);
			style.setProperty("--toast-swipe-movement-y", `${offset.y - start.y}px`);
			if (swiping()) {
				// Held where the finger is, rather than snapping to the stack.
				style.setProperty("transition", "none");
				style.setProperty(
					"transform",
					`translateX(${offset.x}px) translateY(${offset.y}px) scale(${start.scale})`,
				);
			} else {
				style.removeProperty("transition");
				style.removeProperty("transform");
			}
		});
		ready = true;
		// The measure forces a style pass while `data-starting-style` is still
		// on, so the entrance transitions from it once the measure clears it.
		// Again when a toast re-added under the same id starts over in this row.
		const stopStart = effect(() => {
			if (!starting()) return;
			untrack(() => {
				swipeDirection(undefined);
				initialTransform(ORIGIN);
				setDrag(ORIGIN);
				recalculateHeight();
			});
		});
		const stopEnd = effect(() => {
			if (!ending()) return;
			let aborted = false;
			// After the attribute is written, so the exit transition exists.
			queueMicrotask(() => {
				if (aborted) return;
				afterAnimations(
					node,
					() => store.removeToast(id),
					() => aborted,
				);
			});
			return () => {
				aborted = true;
			};
		});
		// A touch drag must not scroll the page; only a listener that is not
		// passive can stop it.
		const onTouchMove = (event: TouchEvent): void => {
			if (activePointer === null || !contains(node, event.target)) return;
			event.preventDefault();
		};
		if (swipeEnabled) {
			on(node, "touchmove", onTouchMove, { passive: false });
		}
		return () => {
			stopVariables();
			stopStart();
			stopEnd();
			dragAbort?.abort();
			store.unregister(id, node);
		};
	});

	return html`<div
		ref=${root}
		data-slot="toast"
		role="${() => (highPriority() ? "alertdialog" : "dialog")}"
		tabindex="0"
		aria-modal="false"
		aria-labelledby="${titleId}"
		aria-describedby="${descriptionId}"
		aria-hidden="${() => (highPriority() && !store.focused() ? "true" : undefined)}"
		data-type="${() => record().type}"
		data-expanded="${() => flag(store.expanded())}"
		data-limited="${() => flag(record().limited === true)}"
		data-swiping="${() => flag(swiping())}"
		data-swipe-direction="${swipeDirection}"
		data-starting-style="${() => flag(starting())}"
		data-ending-style="${() => flag(ending())}"
		inert="${() => flag(record().limited === true)}"
		class="${() => cn(...(anchored ? anchoredToastClasses : toastClasses), read(props.class))}"
		@pointerdown="${onPointerDown}"
		@pointermove="${swipeEnabled ? onPointerMove : undefined}"
		@pointerup="${swipeEnabled ? onSwipeEnd : undefined}"
		@pointercancel="${swipeEnabled ? onSwipeEnd : undefined}"
		@keydown.escape="${closeOnEscape}"
	>${props.children?.()}</div>`;
});

// ─── Positioner ──────────────────────────────────────────────────────

const POSITIONER_PADDING = 5;

function resolveAnchor(anchor: ToastAnchor | undefined): HTMLElement | null {
	const element = typeof anchor === "function" ? anchor() : anchor;
	return element instanceof HTMLElement ? element : null;
}

function placementFor(side: ToastPositionerSide, align: Align): Placement {
	// `autoPosition` mirrors a physical side for a right-to-left anchor, so the
	// inline sides are the physical ones of a left-to-right page.
	const physical: Side =
		side === "inline-end" ? "right" : side === "inline-start" ? "left" : side;
	return align === "center" ? physical : `${physical}-${align}`;
}

export interface ToastPositionerProps
	extends Omit<ToastManagerPositionerProps, never> {
	/** The toast to place: a row of `useToastManager().toasts`. */
	toast: Reactive<ToastObject>;
	class?: Reactive<string>;
	/** A `Toast` (or `ToastContent`) of this same toast. */
	children?: Parts;
}

/**
 * Places an anchored toast next to its anchor: Base UI's `Toast.Positioner`.
 * Each placement prop falls back to the toast's `positionerProps`, so
 * `toast.add({ positionerProps: { anchor: button } })` is enough. The toast
 * flips to the other side when its own does not fit, slides to stay on screen
 * and follows the anchor on scroll and resize, with the popover positioning of
 * nebula. The box is `fixed` and placed by script, so the markup carries no
 * `style` attribute.
 *
 * Timers, close, the `onClose` callback and the exit transition are the
 * provider's, the same as for a stacked toast.
 */
export const ToastPositioner = component<ToastPositionerProps>((props) => {
	const record = (): ToastObject => read(props.toast);
	const box = ref<HTMLDivElement>();
	const setting = <K extends keyof ToastManagerPositionerProps>(
		key: K,
	): ToastManagerPositionerProps[K] =>
		props[key] !== undefined ? props[key] : record().positionerProps?.[key];
	provide(ToastPositionerContext, true);

	onMount(() => {
		const node = untrack(box);
		if (node === null) return;
		let placed: ReturnType<typeof autoPosition> | undefined;
		const stop = effect(() => {
			const anchor = resolveAnchor(setting("anchor"));
			const placement = placementFor(
				setting("side") ?? "top",
				setting("align") ?? "center",
			);
			const offset = setting("sideOffset") ?? 0;
			const alignOffset = setting("alignOffset") ?? 0;
			const padding = setting("collisionPadding") ?? POSITIONER_PADDING;
			if (anchor === null || !anchor.isConnected) {
				// Nothing to sit next to: the bottom centre, where a toast is seen.
				node.style.position = "fixed";
				node.style.left = "50%";
				node.style.top = "";
				node.style.bottom = "1rem";
				node.style.transform = "translateX(-50%)";
				return;
			}
			node.style.bottom = "";
			node.style.transform = "";
			placed = autoPosition(anchor, node, {
				placement,
				offset,
				alignOffset,
				padding,
			});
			return () => {
				placed?.stop();
				placed = undefined;
			};
		});
		return stop;
	});

	return html`<div
		ref=${box}
		data-slot="toast-positioner"
		class="${() => cn("pointer-events-none z-50 w-max max-w-[calc(100vw-1rem)]", read(props.class))}"
	>${props.children?.()}</div>`;
});

// ─── Parts ───────────────────────────────────────────────────────────

/** What renders something: not `null`, `undefined`, a boolean or `""`. */
function isRenderable(child: Child): boolean {
	if (child === null || child === undefined || typeof child === "boolean") {
		return false;
	}
	if (child === "") return false;
	if (Array.isArray(child)) return child.some(isRenderable);
	return true;
}

export interface ToastContentProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** The toast's content; it re-measures the toast whenever it changes. */
export const ToastContent = component<ToastContentProps>((props) => {
	const root = inject(ToastRootContext);
	const content = ref<HTMLDivElement>();
	onMount(() => {
		root.recalculateHeight();
		const node = untrack(content);
		if (
			node === null ||
			typeof ResizeObserver !== "function" ||
			typeof MutationObserver !== "function"
		) {
			return;
		}
		const resize = new ResizeObserver(() => root.recalculateHeight());
		const mutation = new MutationObserver(() => root.recalculateHeight());
		resize.observe(node);
		mutation.observe(node, {
			childList: true,
			subtree: true,
			characterData: true,
		});
		return () => {
			resize.disconnect();
			mutation.disconnect();
		};
	});
	return html`<div
		ref=${content}
		data-slot="toast-content"
		data-expanded="${() => flag(root.expanded())}"
		data-behind="${() => flag(root.visibleIndex() > 0)}"
		class="${() =>
			cn(
				"flex h-full items-center gap-3 overflow-hidden p-4 transition-opacity duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] data-behind:opacity-0 data-expanded:opacity-100",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`;
});

export interface ToastTitleProps {
	/** Replaces the toast's `title`. */
	children?: Slot;
	id?: string;
	class?: Reactive<string>;
}

/**
 * Register a label part's id with its toast while it renders something, so
 * `aria-labelledby` / `aria-describedby` never point at nothing.
 */
function labelPart(
	id: string,
	target: Signal<string | undefined>,
	content: () => Child,
): ReadSignal<boolean> {
	const shown = memo(() => isRenderable(content()));
	effect(() => {
		target(shown() ? id : undefined);
	});
	onUnmount(() => {
		if (untrack(() => target()) === id) target(undefined);
	});
	return shown;
}

/** The toast's title, an `<h2>`. Renders nothing when there is none. */
export const ToastTitle = component<ToastTitleProps>((props) => {
	const root = inject(ToastRootContext);
	const id = props.id ?? uid("toast-title");
	const given = props.children === undefined ? undefined : slot(props.children);
	const content = (): Child =>
		given === undefined ? root.record().title : given();
	const shown = labelPart(id, root.titleId, content);
	return html`${() =>
		shown()
			? html`<h2
					id="${id}"
					data-slot="toast-title"
					data-type="${() => root.record().type}"
					class="${() => cn("text-sm font-medium", read(props.class))}"
				>${content}</h2>`
			: null}`;
});

export interface ToastDescriptionProps {
	/** Replaces the toast's `description`. */
	children?: Slot;
	id?: string;
	class?: Reactive<string>;
}

/** The toast's description, a `<p>`. Renders nothing when there is none. */
export const ToastDescription = component<ToastDescriptionProps>((props) => {
	const root = inject(ToastRootContext);
	const id = props.id ?? uid("toast-description");
	const given = props.children === undefined ? undefined : slot(props.children);
	const content = (): Child =>
		given === undefined ? root.record().description : given();
	const shown = labelPart(id, root.descriptionId, content);
	return html`${() =>
		shown()
			? html`<p
					id="${id}"
					data-slot="toast-description"
					data-type="${() => root.record().type}"
					class="${() => cn("text-sm text-muted-foreground", read(props.class))}"
				>${content}</p>`
			: null}`;
});

export interface ToastActionProps {
	/** Used when the toast's `actionProps` gives no `children`. */
	children?: Slot;
	onClick?: (event: MouseEvent) => void;
	disabled?: Reactive<boolean>;
	class?: Reactive<string>;
}

/**
 * The toast's action, an outline `sm` button. Renders nothing without a
 * label. It does not close the toast: its `onClick` does, if it should.
 */
export const ToastAction = component<ToastActionProps>((props) => {
	const root = inject(ToastRootContext);
	const given = props.children === undefined ? undefined : slot(props.children);
	const action = (): ToastActionOptions | undefined =>
		root.record().actionProps;
	const content = (): Child => action()?.children ?? given?.();
	const shown = memo(() => isRenderable(content()));
	return html`${() =>
		shown()
			? html`<button
					type="button"
					data-slot="toast-action"
					data-type="${() => root.record().type}"
					aria-label="${() => action()?.label}"
					?disabled="${() =>
						(read(props.disabled) ?? false) || action()?.disabled === true}"
					class="${() =>
						buttonVariants({
							variant: "outline",
							size: "sm",
							class: cn("shrink-0", read(props.class), action()?.class),
						})}"
					@click="${(event: MouseEvent) => {
						action()?.onClick?.(event);
						props.onClick?.(event);
					}}"
				>${content}</button>`
			: null}`;
});

export interface ToastCloseProps {
	/** Replaces the cross. */
	children?: Slot;
	/** The accessible name. Default `"Close toast"`. */
	label?: string;
	disabled?: Reactive<boolean>;
	class?: Reactive<string>;
}

/**
 * Closes the toast. A ghost `icon-sm` button with a cross.
 *
 * Hidden from the reader while the stack is collapsed and it does not hold
 * the focus, as Base UI does: a collapsed stack shows one toast, and its
 * cross would be read for each toast behind it.
 */
export const ToastClose = component<ToastCloseProps>((props) => {
	const root = inject(ToastRootContext);
	const hasFocus = signal(false);
	return html`<button
		type="button"
		data-slot="toast-close"
		data-type="${() => root.record().type}"
		aria-label="${props.label ?? "Close toast"}"
		aria-hidden="${() => (!root.expanded() && !hasFocus() ? "true" : undefined)}"
		?disabled="${() => read(props.disabled) ?? false}"
		class="${() =>
			buttonVariants({
				variant: "ghost",
				size: "icon-sm",
				class: cn(
					"relative shrink-0 text-muted-foreground after:absolute after:-inset-2 after:content-[''] hover:text-foreground",
					read(props.class),
				),
			})}"
		@click="${() => root.store.closeToast(untrack(root.record).id)}"
		@focus="${() => hasFocus(true)}"
		@blur="${() => hasFocus(false)}"
	>${props.children === undefined ? XIcon({}) : slot(props.children)}</button>`;
});

export interface ToastIconProps {
	/** The toast's `type`: `success`, `info`, `warning`, `error` or `loading`. */
	type: Reactive<string | undefined>;
}

function iconFor(type: string | undefined): Child {
	switch (type) {
		case "success":
			return CircleCheckIcon({});
		case "info":
			return InfoIcon({});
		case "warning":
			return TriangleAlertIcon({});
		case "error":
			return OctagonXIcon({ class: "text-destructive" });
		case "loading":
			return LoaderIcon({ class: "animate-spin" });
		default:
			return null;
	}
}

/** shadcn's glyph for a toast's type. Renders nothing for any other type. */
export const ToastIcon = component<ToastIconProps>((props) => {
	const type = memo(() => read(props.type));
	return html`${() => {
		const icon = iconFor(type());
		if (icon === null) return null;
		return html`<span
			data-slot="toast-icon"
			class="shrink-0 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4"
		>${icon}</span>`;
	}}`;
});

// ─── Toaster ─────────────────────────────────────────────────────────

const ToastList = component<{ closeLabel?: string }>((props) => {
	const { toasts } = useToastManager();
	return html`${each(
		toasts,
		(entry) => entry.id,
		(entry) => {
			const row = (): Child =>
				Toast({
					toast: entry,
					children: () =>
						ToastContent({
							children: html`${ToastIcon({ type: () => entry().type })}<div
										class="flex min-w-0 flex-1 flex-col gap-1"
									>${ToastTitle({})}${ToastDescription({})}</div>${ToastAction({})}${ToastClose({ label: props.closeLabel })}`,
						}),
				});
			// Chosen when the row is made: a toast is anchored or stacked for its life.
			return untrack(() => entry().positionerProps) === undefined
				? row()
				: ToastPositioner({ toast: entry, children: row });
		},
	)}`;
});

export interface ToasterProps {
	/** The manager it listens to. Default: `toast`. */
	toastManager?: ToastManager;
	/** Milliseconds a toast stays when it does not say. Default `5000`. */
	timeout?: number;
	/** How many toasts are shown at once. Default `3`. */
	limit?: number;
	/** The region's accessible name. Default `"Notifications"`. */
	label?: string;
	/** Each close button's accessible name. Default `"Close toast"`. */
	closeLabel?: string;
	/** Merged into the viewport's classes. */
	class?: Reactive<string>;
	/** Content that calls `useToastManager`, inside the provider. */
	children?: Parts;
}

/**
 * The provider, the viewport and shadcn's toast layout: icon, title and
 * description, action, close. Mount it once, near the root of the app.
 */
export const Toaster = component<ToasterProps>((props) =>
	ToastProvider({
		toastManager: props.toastManager ?? toast,
		timeout: props.timeout,
		limit: props.limit,
		children: () =>
			html`${props.children?.()}${ToastViewport({
				label: props.label,
				class: props.class,
				children: ToastList({ closeLabel: props.closeLabel }),
			})}`,
	}),
);

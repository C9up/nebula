/**
 * Drawer — a panel from an edge that you can swipe away.
 *
 * shadcn's drawer is vaul's, and this follows vaul's behaviour, read from its
 * source (1.1.2):
 *
 * - Half a second each way on the curve iOS sheets use, for the panel and the
 *   backdrop alike (`drawerTiming`).
 * - Drag the panel toward its edge and it follows the finger while the
 *   backdrop fades with it. Dragged the other way, it resists: the distance
 *   is damped, and a strip of the panel's colour past its edge keeps a gap
 *   from showing.
 * - Released fast (0.4 px/ms) or past a quarter of its size, it closes from
 *   where it is; short of that, it springs back.
 * - A drag never starts from a field, from a `[data-drawer-no-drag]` part,
 *   over selected text, from a list scrolled away from its top, nor while the
 *   entrance still plays: those presses belong to the content.
 *
 * Everything the drag does, the close button, Escape and the backdrop already
 * do: a gesture must never be the only way out of a modal surface.
 *
 * The drag is read from pointer events here, not from aurora's `@pan`/`@swipe`,
 * which would not keep vaul's decisions:
 *
 * - A pan starts past 10 px, the panel follows from the first pixel, and a
 *   flick shorter than that still closes.
 * - `vx`/`vy` are the speed over the last 100 ms; vaul's is the distance over
 *   the whole press, so a slow drag ended by a flick, or a fast one held
 *   before the release, would be decided the other way.
 * - Whether a press may drag depends on the element it started on (a field,
 *   `[data-drawer-no-drag]`, a list scrolled down), which a gesture event does
 *   not say.
 *
 * The offset is written to `style.transform`, not bound to a `MotionValue`: a
 * binding rebuilds a Web Animation at each move, measured at about three times
 * the script time and more dropped frames on a throttled CPU. It also animates
 * `translate`, which would add to the `transform` of the snap points, the
 * nested scale and the exit keyframes instead of replacing it.
 */

import {
	component,
	createContext,
	debounce,
	effect,
	html,
	inject,
	on,
	onMount,
	provide,
	type Ref,
	ref,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import type { Child, Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import {
	overlayAt,
	resolveFadeIndex,
	type SnapGeometry,
	type SnapPoint,
	settle,
	snapGeometry,
} from "../lib/drawerSnap.js";
import { uid } from "../lib/id.js";
import { drawerSlide, drawerTiming } from "../lib/motion.js";
import { type Reactive, read } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import { focusableWithin } from "../primitives/focusable.js";
import { modalSurface } from "../primitives/modalSurface.js";
import { dialogBackdropClasses } from "./Dialog.js";

export type DrawerDirection = "top" | "right" | "bottom" | "left";

/** vaul's: a release this fast closes, however short the drag (px/ms). */
const VELOCITY_THRESHOLD = 0.4;
/** vaul's: dragged past this share of its size, the panel closes. */
const CLOSE_THRESHOLD = 0.25;
/** vaul's: while the entrance plays, a vertical press scrolls, never drags. */
const ENTRANCE_MS = 500;

/**
 * shadcn's placement per edge, keyed on vaul's `data-vaul-drawer-direction`.
 * `touch-none`, `outline-none`, `transition-transform` and the `after:` strip
 * are vaul's own stylesheet, which shadcn gets from the library.
 */
const panelBaseClasses =
	"group/drawer-content fixed z-50 flex h-auto flex-col bg-popover text-sm text-popover-foreground data-[vaul-drawer-direction=bottom]:inset-x-0 data-[vaul-drawer-direction=bottom]:bottom-0 data-[vaul-drawer-direction=bottom]:mt-24 data-[vaul-drawer-direction=bottom]:max-h-[80vh] data-[vaul-drawer-direction=bottom]:rounded-t-xl data-[vaul-drawer-direction=bottom]:border-t data-[vaul-drawer-direction=left]:inset-y-0 data-[vaul-drawer-direction=left]:left-0 data-[vaul-drawer-direction=left]:w-3/4 data-[vaul-drawer-direction=left]:rounded-r-xl data-[vaul-drawer-direction=left]:border-r data-[vaul-drawer-direction=right]:inset-y-0 data-[vaul-drawer-direction=right]:right-0 data-[vaul-drawer-direction=right]:w-3/4 data-[vaul-drawer-direction=right]:rounded-l-xl data-[vaul-drawer-direction=right]:border-l data-[vaul-drawer-direction=top]:inset-x-0 data-[vaul-drawer-direction=top]:top-0 data-[vaul-drawer-direction=top]:mb-24 data-[vaul-drawer-direction=top]:max-h-[80vh] data-[vaul-drawer-direction=top]:rounded-b-xl data-[vaul-drawer-direction=top]:border-b data-[vaul-drawer-direction=left]:sm:max-w-sm data-[vaul-drawer-direction=right]:sm:max-w-sm touch-none outline-none transition-transform after:absolute after:bg-inherit";

/** vaul's strip of the panel's colour past its edge. */
const PANEL_CLASSES: Record<DrawerDirection, string> = {
	top: "after:inset-x-0 after:bottom-full after:h-[200%]",
	bottom: "after:inset-x-0 after:top-full after:h-[200%]",
	right: "after:inset-y-0 after:left-full after:w-[200%]",
	left: "after:inset-y-0 after:right-full after:w-[200%]",
};

/** vaul's damping for a drag away from the edge. */
function dampen(distance: number): number {
	return 8 * (Math.log(distance + 1) - 2);
}

function isField(element: Element): boolean {
	return (
		element.closest(
			"input, textarea, select, [contenteditable]:not([contenteditable='false'])",
		) !== null
	);
}

/** What a snapping drawer tells its handle: the point it is at, in words. */
export interface SnapPointInfo {
	/** Position in `snapPoints`, from 0. */
	readonly index: number;
	readonly count: number;
	readonly point: SnapPoint;
	/** The panel's visible size, in pixels. */
	readonly size: number;
	/** The same as a share of the viewport, from 0 to 1. */
	readonly fraction: number;
}

interface RegisteredContent {
	readonly body: Child;
	readonly showHandle: boolean;
	readonly disableDrag: boolean;
	readonly handleLabel: string;
	readonly snapPointLabel?: (info: SnapPointInfo) => string;
	readonly class?: Reactive<string>;
}

/** What a nested drawer asks of the one it opened over. */
interface NestedHooks {
	/** A nested drawer opened (`true`) or closed. */
	change(open: boolean): void;
	/** It is dragged toward closing: 0 at rest, 1 once it has gone. */
	drag(closed: number): void;
	/** It was released and stays open. */
	hold(): void;
}

interface DrawerApi {
	readonly titleId: string;
	readonly descriptionId: string;
	readonly open: () => boolean;
	readonly nested: NestedHooks;
	setOpen(next: boolean): void;
	/** A trigger announcing its button: where the focus returns. */
	declareTrigger(button: Ref<HTMLElement>): void;
	/** Open from one of the triggers, which then gets the focus back. */
	openFrom(button: Ref<HTMLElement>): void;
	declareTitle(): void;
	declareDescription(): void;
	register(content: RegisteredContent): void;
}

const DrawerContext = createContext<DrawerApi>("Drawer");

export interface DrawerProps {
	open?: Reactive<boolean>;
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	/** The edge it comes from, and swipes back to. Default `"bottom"`. */
	direction?: DrawerDirection;
	/**
	 * Heights the drawer stops at, smallest first: a fraction of the viewport
	 * (`0.5`) or a size in pixels as a string (`"355px"`), as vaul reads them.
	 * The panel is as large as the largest, and starts at the first.
	 */
	snapPoints?: Reactive<readonly SnapPoint[]>;
	/** The point the drawer is at, one of `snapPoints`. Controls it while set. */
	activeSnapPoint?: Reactive<SnapPoint | null>;
	/** Told of every change of the point, by drag, by key or by the app. */
	setActiveSnapPoint?: (point: SnapPoint | null) => void;
	/**
	 * The first point that shows the backdrop in full; those before it show
	 * none. Defaults to the last, as vaul does.
	 */
	fadeFromIndex?: number;
	/**
	 * A fast release does not skip points: it moves to the next one at most.
	 * For drawers whose points all matter alike.
	 */
	snapToSequentialPoint?: boolean;
	children?: Parts;
}

/** vaul's: how far a drawer recedes while another opens over it (px). */
const NESTED_DISPLACEMENT = 16;

/** Keys that move the handle to a point, by the edge the panel comes from. */
const OPEN_KEY: Record<DrawerDirection, string> = {
	bottom: "ArrowUp",
	top: "ArrowDown",
	right: "ArrowLeft",
	left: "ArrowRight",
};
const CLOSE_KEY: Record<DrawerDirection, string> = {
	bottom: "ArrowDown",
	top: "ArrowUp",
	right: "ArrowRight",
	left: "ArrowLeft",
};

export const Drawer = component<DrawerProps>((props) =>
	buildDrawer(props, undefined),
);

/**
 * A drawer opened from inside another one, vaul's `NestedRoot`. Place it in
 * the content of the drawer it opens over: that drawer recedes and shrinks
 * while this one is open, and follows it as it is dragged away. Escape and the
 * backdrop close this one first; focus stays inside it.
 */
export const DrawerNestedRoot = component<DrawerProps>((props) =>
	buildDrawer(props, inject(DrawerContext)),
);

function buildDrawer(
	props: DrawerProps,
	parent: DrawerApi | undefined,
): TemplateResult {
	const panelRef = ref<HTMLElement>();
	const overlayRef = ref<HTMLElement>();
	let trigger: Ref<HTMLElement> | undefined;
	/** The press under way, from `pointerdown` to its release. */
	let press: Press | undefined;
	const titleId = uid("drawer-title");
	const descriptionId = uid("drawer-description");
	const direction = props.direction ?? "bottom";
	const vertical = direction === "top" || direction === "bottom";
	// +1 when closing moves the panel toward larger coordinates.
	const sign = direction === "bottom" || direction === "right" ? 1 : -1;
	let hasTitle = false;
	let hasDescription = false;
	let content: RegisteredContent | undefined;
	let openedAt = 0;
	/** Nested drawers open over this one, and how receded it is: 0 to 1. */
	let nestedOpen = 0;
	let receded = 0;
	let nestedJustClosed = false;

	const state = controllable<boolean>({
		value: props.open,
		initial: props.defaultOpen ?? false,
		onChange: props.onOpenChange,
	});

	const initialPoints = read(props.snapPoints);
	const snap = controllable<SnapPoint | null>({
		value: props.activeSnapPoint,
		initial: initialPoints?.[0] ?? null,
		onChange: props.setActiveSnapPoint,
	});

	const points = (): readonly SnapPoint[] => read(props.snapPoints) ?? [];
	const dimension = (): number =>
		vertical ? window.innerHeight : window.innerWidth;
	const geometry = (): SnapGeometry => snapGeometry(points(), dimension());
	const fadeFrom = (): number =>
		resolveFadeIndex(props.fadeFromIndex, points().length);
	/** The point the drawer is at; an unknown one counts as the first. */
	const activeIndex = (): number => {
		const index = points().findIndex((point) => point === snap.current());
		return Math.max(index, 0);
	};

	/** Read without subscribing: no effect is to run again for the node alone. */
	const panelElement = (): HTMLElement | null => untrack(panelRef);
	const overlayElement = (): HTMLElement | null => untrack(overlayRef);

	/** The same click that closed a nested drawer is outside this one too. */
	const forgetNestedClose = debounce(() => {
		nestedJustClosed = false;
	}, 0);
	/** Reopened, a drawer starts from the first point again. */
	const restoreFirstPoint = debounce(() => {
		const first = points()[0];
		if (first === undefined) return;
		if (!state.current() && snap.current() !== first) snap.set(first);
	}, ENTRANCE_MS);

	/** The transform for a panel moved `shift` px, as far receded as `receded`. */
	function transformFor(shift: number): string {
		const move = (distance: number): string =>
			vertical
				? `translate3d(0, ${distance}px, 0)`
				: `translate3d(${distance}px, 0, 0)`;
		if (receded === 0) return shift === 0 ? "" : move(shift);
		const small = (window.innerWidth - NESTED_DISPLACEMENT) / window.innerWidth;
		const scale = 1 - receded * (1 - small);
		return `${move(shift)} scale(${scale}) ${move(-sign * NESTED_DISPLACEMENT * receded)}`;
	}

	/** Where the point the drawer is at parks the panel, in px of shift. */
	function restingShift(): number {
		const geo = geometry();
		return sign * (geo.offsets[activeIndex()] ?? 0);
	}

	/** Size the panel to the largest point and park it on the active one. */
	function layout(panel: HTMLElement): void {
		const geo = geometry();
		if (geo.sizes.length === 0) return;
		if (vertical) {
			panel.style.height = `${geo.largest}px`;
			panel.style.maxHeight = "none";
		} else {
			panel.style.width = `${geo.largest}px`;
			panel.style.maxWidth = "none";
		}
		const offset = geo.offsets[activeIndex()] ?? 0;
		panel.style.transform = transformFor(sign * offset);
		const overlay = overlayElement();
		if (overlay !== null) {
			overlay.style.opacity = String(overlayAt(offset, geo, fadeFrom()));
		}
	}

	/** Move to a point: told to the app, then the panel goes there. */
	function snapTo(index: number): void {
		const target = points()[index];
		if (target === undefined) return;
		if (target !== snap.current()) snap.set(target);
		const panel = panelElement();
		if (panel !== null) layout(panel);
	}

	const nested: NestedHooks = {
		change(open) {
			nestedOpen = Math.max(0, nestedOpen + (open ? 1 : -1));
			if (!open) {
				nestedJustClosed = true;
				forgetNestedClose();
			}
			receded = nestedOpen > 0 ? 1 : 0;
			const panel = panelElement();
			if (panel === null) return;
			panel.style.transition = "";
			panel.style.transform = transformFor(restingShift());
		},
		drag(closed) {
			receded = 1 - Math.min(1, Math.max(0, closed));
			const panel = panelElement();
			if (panel === null) return;
			panel.style.transition = "none";
			panel.style.transform = transformFor(restingShift());
		},
		hold() {
			receded = nestedOpen > 0 ? 1 : 0;
			const panel = panelElement();
			if (panel === null) return;
			panel.style.transition = "";
			panel.style.transform = transformFor(restingShift());
		},
	};

	/** Whether this press, moving this way, may drag the panel (vaul's rules). */
	function mayDrag(
		target: Element,
		panel: HTMLElement,
		closing: boolean,
		opening: boolean,
	): boolean {
		if (target.closest("[data-drawer-no-drag]") !== null) return false;
		// NAMED DEVIATION — vaul only spares a `<select>`. A press in any field
		// is the start of a text selection or a caret move, never a swipe.
		if (isField(target)) return false;
		if (!vertical) return true;
		if (performance.now() - openedAt < ENTRANCE_MS) return false;
		const selected = window.getSelection()?.toString() ?? "";
		if (selected.length > 0) return false;
		// Away from the edge, the press scrolls the content, unless there is a
		// larger point to drag the panel to.
		if (!closing && !opening) return false;
		let element: Element | null = target;
		while (element !== null && element !== panel.parentElement) {
			if (
				element.scrollHeight > element.clientHeight &&
				element.scrollTop !== 0
			) {
				return false;
			}
			element = element.parentElement;
		}
		return true;
	}

	function onPointerDown(event: PointerEvent): void {
		if (!event.isPrimary || event.button !== 0) return;
		const panel = panelElement();
		const target = event.target;
		if (panel === null || !(target instanceof Element)) return;
		const box = panel.getBoundingClientRect();
		const geo = geometry();
		// On the pressed element, as vaul: the drag goes on outside the panel,
		// and a click still lands where it was pressed.
		try {
			target.setPointerCapture(event.pointerId);
		} catch {
			// A pointer that is already gone has nothing to capture.
		}
		press = {
			pointerId: event.pointerId,
			panel,
			target,
			size: vertical ? box.height : box.width,
			start: vertical ? event.clientY : event.clientX,
			startedAt: performance.now(),
			geo,
			snapping: geo.sizes.length > 0,
			from: activeIndex(),
			fade: fadeFrom(),
			dragging: false,
			offset: 0,
		};
	}

	function onPointerMove(move: PointerEvent): void {
		if (press === undefined || move.pointerId !== press.pointerId) return;
		const { panel, target, size, start, geo, snapping, from, fade } = press;
		const overlay = overlayElement();
		const pointer = vertical ? move.clientY : move.clientX;
		const toward = (pointer - start) * sign;
		if (!press.dragging) {
			const canOpen = snapping && from < geo.sizes.length - 1;
			if (
				toward === 0 ||
				!mayDrag(target, panel, toward > 0, toward < 0 && canOpen)
			) {
				return;
			}
			press.dragging = true;
			panel.style.transition = "none";
			if (overlay !== null) overlay.style.transition = "none";
		}
		if (snapping) {
			// No damping among points: the panel stops at its largest.
			const position = Math.max(0, (geo.offsets[from] ?? 0) + toward);
			panel.style.transform = transformFor(sign * position);
			if (overlay !== null) {
				overlay.style.opacity = String(overlayAt(position, geo, fade));
			}
			const first = geo.offsets[0] ?? 0;
			const firstSize = geo.sizes[0] ?? 0;
			if (parent !== undefined && firstSize > 0) {
				parent.nested.drag(Math.max(0, position - first) / firstSize);
			}
			return;
		}
		const offset = toward > 0 ? toward : -Math.max(0, dampen(-toward));
		press.offset = offset;
		const shift = offset * sign;
		panel.style.transform = vertical
			? `translate3d(0, ${shift}px, 0)`
			: `translate3d(${shift}px, 0, 0)`;
		if (overlay !== null && size > 0) {
			overlay.style.opacity = String(1 - Math.max(0, offset) / size);
		}
		if (parent !== undefined && size > 0) {
			parent.nested.drag(Math.max(0, offset) / size);
		}
	}

	/** `pointerup` and `pointercancel` alike. */
	function onPointerUp(up: PointerEvent): void {
		if (press === undefined || up.pointerId !== press.pointerId) return;
		const { panel, target, size, start, startedAt, geo, snapping, from } =
			press;
		const { dragging, offset } = press;
		press = undefined;
		if (target.hasPointerCapture(up.pointerId)) {
			target.releasePointerCapture(up.pointerId);
		}
		if (!dragging) return;

		// The classes' transition again, so either outcome moves.
		const overlay = overlayElement();
		panel.style.transition = "";
		if (overlay !== null) overlay.style.transition = "";
		const end = vertical ? up.clientY : up.clientX;
		const moved = Math.abs(end - start);
		const velocity = moved / Math.max(1, performance.now() - startedAt);

		if (snapping) {
			const settled = settle({
				geometry: geo,
				active: from,
				dragged: -(end - start) * sign,
				velocity,
				dimension: dimension(),
				dismissible: true,
				sequential: props.snapToSequentialPoint === true,
				closeThreshold: CLOSE_THRESHOLD,
			});
			if (settled.kind === "close") {
				state.set(false);
				return;
			}
			parent?.nested.hold();
			snapTo(settled.index);
			return;
		}

		const closes =
			offset > 0 &&
			(velocity > VELOCITY_THRESHOLD || offset >= size * CLOSE_THRESHOLD);
		if (closes) {
			// The inline offset stays: the exit keyframes have only an end,
			// so the slide out starts where the finger let go.
			state.set(false);
			return;
		}
		parent?.nested.hold();
		panel.style.transform = "";
		if (overlay !== null) overlay.style.opacity = "";
	}

	// Compared by hand: which arrow opens depends on the edge the panel comes
	// from, so one handler answers six keys, which event modifiers cannot say.
	function onHandleKeyDown(event: KeyboardEvent): void {
		const count = points().length;
		if (count < 2) return;
		const current = activeIndex();
		let next: number;
		if (event.key === OPEN_KEY[direction] || event.key === "PageUp") {
			next = Math.min(count - 1, current + 1);
		} else if (event.key === CLOSE_KEY[direction] || event.key === "PageDown") {
			next = Math.max(0, current - 1);
		} else if (event.key === "Home") {
			next = 0;
		} else if (event.key === "End") {
			next = count - 1;
		} else {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		snapTo(next);
	}

	/** What the handle reads out: the point and the height it stands for. */
	function describe(): SnapPointInfo {
		const geo = geometry();
		const index = activeIndex();
		const size = geo.sizes[index] ?? 0;
		const total = dimension();
		return {
			index,
			count: geo.sizes.length,
			point: points()[index] ?? 0,
			size,
			fraction: total > 0 ? size / total : 0,
		};
	}

	function handleModel(registered: RegisteredContent): SnapHandle | undefined {
		if (points().length < 2) return undefined;
		return {
			label: registered.handleLabel,
			count: points().length,
			index: () => activeIndex(),
			text: () => {
				const info = describe();
				return registered.snapPointLabel !== undefined
					? registered.snapPointLabel(info)
					: `${Math.round(info.fraction * 100)}%`;
			},
			onKeyDown: onHandleKeyDown,
		};
	}

	provide<DrawerApi>(DrawerContext, {
		titleId,
		descriptionId,
		open: () => state.current(),
		nested,
		setOpen: (next) => state.set(next),
		declareTrigger(button) {
			trigger ??= button;
		},
		openFrom(button) {
			trigger = button;
			state.set(true);
		},
		declareTitle() {
			hasTitle = true;
		},
		declareDescription() {
			hasDescription = true;
		},
		register(registered) {
			content = registered;
		},
	});

	const parts = props.children?.();

	if (content !== undefined) {
		const registered = content;
		if (!hasTitle) {
			console.warn(
				"nebula: a Drawer has no DrawerTitle. It will be announced only as \u201cdialog\u201d.",
			);
		}
		// The point follows the app's `activeSnapPoint` and the points' own
		// changes, while the drawer is open.
		onMount(() => {
			const stop = effect(() => {
				snap.current();
				const snapping = points().length > 0;
				if (!state.current()) return;
				const panel = panelElement();
				if (panel !== null) layout(panel);
				// Ends with this run: closed, or unmounted, nothing listens.
				if (snapping) {
					on("window", "resize", () => {
						const current = panelElement();
						if (current !== null) layout(current);
					});
				}
			});
			return stop;
		});
		modalSurface({
			open: () => state.current(),
			onClose: (reason) => {
				// A click on a nested drawer's backdrop is outside this one as
				// well, and closes only the nested one.
				if (
					reason === "outside-pointer" &&
					(nestedOpen > 0 || nestedJustClosed)
				) {
					return;
				}
				state.set(false);
			},
			panel: () => panelRef(),
			returnFocus: () => trigger?.() ?? null,
			// The handle takes the first Tab stop of a drawer with points, but
			// the content comes first for focus.
			initialFocus: (panel) =>
				focusableWithin(panel).find(
					(candidate) =>
						candidate.getAttribute("data-slot") !== "drawer-handle",
				) ?? panel,
			onOpened: (panel) => {
				openedAt = performance.now();
				// Reopened mid-exit after a swipe: the offset it left goes.
				panel.style.removeProperty("transform");
				panel.style.removeProperty("transition");
				overlayElement()?.style.removeProperty("opacity");
				receded = nestedOpen > 0 ? 1 : 0;
				layout(panel);
				parent?.nested.change(true);
			},
			onClosed: () => {
				parent?.nested.change(false);
				restoreFirstPoint();
			},
			content: () =>
				renderSurface(registered, {
					panel: panelRef,
					overlay: overlayRef,
					direction,
					titleId: hasTitle ? titleId : undefined,
					descriptionId: hasDescription ? descriptionId : undefined,
					drag: registered.disableDrag
						? undefined
						: { onPointerDown, onPointerMove, onPointerUp },
					handle: handleModel(registered),
				}),
		});
	}

	return html`${parts}`;
}

export interface DrawerTriggerProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const DrawerTrigger = component<DrawerTriggerProps>((props) => {
	const drawer = inject(DrawerContext);
	const button = ref<HTMLElement>();
	drawer.declareTrigger(button);
	return html`<button
		type="button"
		data-slot="drawer-trigger"
		ref=${button}
		aria-haspopup="dialog"
		aria-expanded="${() => (drawer.open() ? "true" : "false")}"
		data-state="${() => (drawer.open() ? "open" : "closed")}"
		class="${() => cn(read(props.class))}"
		@click="${() => drawer.openFrom(button)}"
	>${slot(props.children)}</button>`;
});

export interface DrawerCloseProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const DrawerClose = component<DrawerCloseProps>((props) => {
	const drawer = inject(DrawerContext);
	return html`<button
		type="button"
		data-slot="drawer-close"
		class="${() => cn(read(props.class))}"
		@click="${() => drawer.setOpen(false)}"
	>${slot(props.children)}</button>`;
});

export interface DrawerOverlayProps {
	class?: Reactive<string>;
}

export const DrawerOverlay = component<DrawerOverlayProps>(
	(props) => html`<div
		data-slot="drawer-overlay"
		class="${() => cn(dialogBackdropClasses, "transition-opacity", drawerTiming, read(props.class))}"
	></div>`,
);

export interface DrawerContentProps {
	children?: Parts;
	/** The grab bar, on a bottom drawer. Decorative: see the Drawer's notes. */
	showHandle?: boolean;
	/** Turn off drag-to-dismiss — for a drawer holding a scrollable list. */
	disableDrag?: boolean;
	/**
	 * The name of the handle that moves between snap points. Default
	 * `"Drawer size"`.
	 */
	handleLabel?: string;
	/**
	 * What the handle reads out for a point. Default: the share of the
	 * viewport the panel shows, such as `"50%"`.
	 */
	snapPointLabel?: (info: SnapPointInfo) => string;
	class?: Reactive<string>;
}

export const DrawerContent = component<DrawerContentProps>((props) => {
	const drawer = inject(DrawerContext);
	drawer.register({
		body: props.children?.(),
		showHandle: props.showHandle !== false,
		disableDrag: props.disableDrag === true,
		handleLabel: props.handleLabel ?? "Drawer size",
		snapPointLabel: props.snapPointLabel,
		class: props.class,
	});
	return html``;
});

export interface DrawerSectionProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const DrawerHeader = component<DrawerSectionProps>(
	(props) => html`<div
		data-slot="drawer-header"
		class="${() =>
			cn(
				"flex flex-col gap-0.5 p-4 group-data-[vaul-drawer-direction=bottom]/drawer-content:text-center group-data-[vaul-drawer-direction=top]/drawer-content:text-center md:gap-0.5 md:text-left",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`,
);

export const DrawerFooter = component<DrawerSectionProps>(
	(props) => html`<div
		data-slot="drawer-footer"
		class="${() => cn("mt-auto flex flex-col gap-2 p-4", read(props.class))}"
	>${slot(props.children)}</div>`,
);

export const DrawerTitle = component<DrawerSectionProps>((props) => {
	const drawer = inject(DrawerContext);
	drawer.declareTitle();
	return html`<h2
		id="${drawer.titleId}"
		data-slot="drawer-title"
		class="${() =>
			cn(
				"font-heading text-base font-medium text-foreground",
				read(props.class),
			)}"
	>${slot(props.children)}</h2>`;
});

export const DrawerDescription = component<DrawerSectionProps>((props) => {
	const drawer = inject(DrawerContext);
	drawer.declareDescription();
	return html`<p
		id="${drawer.descriptionId}"
		data-slot="drawer-description"
		class="${() => cn("text-sm text-muted-foreground", read(props.class))}"
	>${slot(props.children)}</p>`;
});

interface DragHandlers {
	readonly onPointerDown: (event: PointerEvent) => void;
	readonly onPointerMove: (event: PointerEvent) => void;
	readonly onPointerUp: (event: PointerEvent) => void;
}

/** A press on the panel, and what was measured when it began. */
interface Press {
	readonly pointerId: number;
	readonly panel: HTMLElement;
	readonly target: Element;
	/** The panel's size along the drag. */
	readonly size: number;
	readonly start: number;
	readonly startedAt: number;
	readonly geo: SnapGeometry;
	readonly snapping: boolean;
	/** The point it started from. */
	readonly from: number;
	readonly fade: number;
	dragging: boolean;
	/** Without points: how far the panel moved toward its edge. */
	offset: number;
}

/** The handle of a drawer with snap points: a slider over its points. */
interface SnapHandle {
	readonly label: string;
	readonly count: number;
	readonly index: () => number;
	readonly text: () => string;
	readonly onKeyDown: (event: KeyboardEvent) => void;
}

interface SurfaceIds {
	readonly panel: Ref<HTMLElement>;
	readonly overlay: Ref<HTMLElement>;
	readonly direction: DrawerDirection;
	readonly titleId: string | undefined;
	readonly descriptionId: string | undefined;
	readonly drag: DragHandlers | undefined;
	readonly handle: SnapHandle | undefined;
}

/** Where the handle of a drawer with points sits, by edge. */
const SNAP_HANDLE_CLASSES: Record<DrawerDirection, string> = {
	bottom: "mx-auto mt-4 h-1 w-[100px] shrink-0",
	top: "mx-auto mb-4 h-1 w-[100px] shrink-0",
	left: "absolute inset-y-0 right-2 my-auto h-[100px] w-1",
	right: "absolute inset-y-0 left-2 my-auto h-[100px] w-1",
};

/**
 * The handle as a slider: reachable by Tab, moved by the arrows, and reading
 * the height it stands at. Hidden but still reachable when `showHandle` is off.
 */
function snapHandle(
	registered: RegisteredContent,
	direction: DrawerDirection,
	handle: SnapHandle,
): TemplateResult {
	const vertical = direction === "top" || direction === "bottom";
	return html`<div
		data-slot="drawer-handle"
		role="slider"
		tabindex="0"
		aria-label="${handle.label}"
		aria-orientation="${vertical ? "vertical" : "horizontal"}"
		aria-valuemin="0"
		aria-valuemax="${handle.count - 1}"
		aria-valuenow="${() => handle.index()}"
		aria-valuetext="${() => handle.text()}"
		class="${cn(
			"rounded-full bg-muted outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
			SNAP_HANDLE_CLASSES[direction],
			!registered.showHandle && "opacity-0 focus-visible:opacity-100",
		)}"
		@keydown="${handle.onKeyDown}"
	></div>`;
}

function renderSurface(
	registered: RegisteredContent,
	ids: SurfaceIds,
): TemplateResult {
	const snapped =
		ids.handle !== undefined
			? snapHandle(registered, ids.direction, ids.handle)
			: null;
	const handle =
		snapped === null && registered.showHandle && ids.direction === "bottom"
			? html`<div
					data-slot="drawer-handle"
					aria-hidden="true"
					class="mx-auto mt-4 hidden h-1 w-[100px] shrink-0 rounded-full bg-muted group-data-[vaul-drawer-direction=bottom]/drawer-content:block"
				></div>`
			: null;
	// A top drawer's edge is its bottom: the handle goes after the content.
	const leading = ids.direction === "top" ? null : snapped;
	const trailing = ids.direction === "top" ? snapped : null;
	return html`<div data-slot="drawer-portal" class="fixed inset-0 z-50">
		<div
			data-slot="drawer-overlay"
			ref=${ids.overlay}
			class="${cn(dialogBackdropClasses, "transition-opacity", drawerTiming)}"
		></div>
		<div
			data-slot="drawer-content"
			data-direction="${ids.direction}"
			data-vaul-drawer-direction="${ids.direction}"
			ref=${ids.panel}
			role="dialog"
			aria-modal="true"
			aria-labelledby="${ids.titleId}"
			aria-describedby="${ids.descriptionId}"
			tabindex="-1"
			class="${cn(
				panelBaseClasses,
				PANEL_CLASSES[ids.direction],
				drawerSlide(ids.direction),
				read(registered.class),
			)}"
			@pointerdown="${ids.drag?.onPointerDown}"
			@pointermove="${ids.drag?.onPointerMove}"
			@pointerup="${ids.drag?.onPointerUp}"
			@pointercancel="${ids.drag?.onPointerUp}"
		>${handle}${leading}${registered.body}${trailing}</div>
	</div>`;
}

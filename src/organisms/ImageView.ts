/**
 * ImageView — an image to zoom into and move around, inside a frame.
 *
 *   ImageView({ src: "/plans/ground-floor.png", alt: "Ground floor plan" })
 *
 * Scale 1 is the whole image in the frame, and it never goes below. The bounds
 * (`lib/zoom.ts`) keep the picture in its frame at any scale.
 *
 * Two fingers zoom around their middle and pan at once. One finger or the mouse
 * pans a zoomed image. Ctrl or Cmd with the wheel (a trackpad's pinch too)
 * zooms around the pointer; a plain wheel scrolls the page. A double click or
 * double tap goes from 1 to 2.5 around the point, and back. On the focused
 * frame: `+`, `-`, `0`, and the arrows once zoomed.
 *
 * At scale 1 one finger must still scroll the page, so `touch-action` follows
 * the scale: `pan-x pan-y` at 1, `none` once zoomed. A second finger at scale 1
 * would scroll too under `pan-x pan-y`, so its `touchmove` is cancelled.
 *
 * The double tap is read from the pointer events, for the mouse as for a
 * finger: `dblclick` is not sent alike for both, and listening to it as well
 * would toggle twice.
 *
 * Before the script the image shows whole, with no control that would do
 * nothing.
 */

import {
	component,
	effect,
	html,
	on,
	onMount,
	onUnmount,
	ref,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import {
	type Point,
	type Size,
	type Viewport,
	wheelFactor,
} from "../lib/canvasGeometry.js";
import { cn } from "../lib/cn.js";
import { MinusIcon, PlusIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { boundView, WHOLE, zoomView } from "../lib/zoom.js";

export interface ImageViewLabels {
	/** Default `"Zoom in"`. */
	zoomIn: string;
	/** Default `"Zoom out"`. */
	zoomOut: string;
	/** Default `"Whole image"`. */
	reset: string;
	/** Describes the focused frame. */
	hint: string;
}

const LABELS: ImageViewLabels = {
	zoomIn: "Zoom in",
	zoomOut: "Zoom out",
	reset: "Whole image",
	hint: "Plus and minus zoom, 0 shows the whole image, the arrow keys move a zoomed image.",
};

export interface ImageViewProps {
	src: Reactive<string>;
	/** Required: what the image shows. It also names the frame. */
	alt: Reactive<string>;
	/** Default `8`. */
	maxScale?: number;
	/** The zoom in, zoom out and whole image buttons. Default `true`. */
	controls?: boolean;
	labels?: Partial<ImageViewLabels>;
	/** Called with each new scale, during a gesture too. */
	onScaleChange?: (scale: number) => void;
	/** On the root, which gives the frame its size: `h-96 w-full` by default. */
	class?: Reactive<string>;
}

/** Each step of the keys and the buttons. */
const ZOOM_STEP = 1.5;
/** Where a double click or double tap goes. */
const TAP_SCALE = 2.5;
/** How far the arrows move, in pixels; four times that with Shift. */
const PAN_STEP = 50;
/** Two taps this close in time and place make a double tap. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_DISTANCE = 30;
/** A press that moves further than this is no tap. */
const TAP_SLOP = 8;
/** How long the scale holds still before it is said. */
const ANNOUNCE_MS = 300;

export const ImageView = component<ImageViewProps>((props) => {
	const labels = { ...LABELS, ...props.labels };
	const maxScale = Math.max(1, props.maxScale ?? 8);
	const hintId = uid("image-view-hint");
	const frameRef = ref<HTMLDivElement>();
	const imageRef = ref<HTMLImageElement>();

	const mounted = signal(false);
	const view = signal<Viewport>(WHOLE);
	const announced = signal("");
	const zoomed = (): boolean => view().zoom > 1;

	let frame: Size = { width: 0, height: 0 };
	let natural: Size = { width: 0, height: 0 };
	let announcing: ReturnType<typeof setTimeout> | undefined;

	function show(next: Viewport): void {
		const before = untrack(() => view());
		if (next.x === before.x && next.y === before.y && next.zoom === before.zoom)
			return;
		view(next);
		if (next.zoom === before.zoom) return;
		props.onScaleChange?.(next.zoom);
		// Restarted by each change, so a gesture is said once it rests.
		clearTimeout(announcing);
		announcing = setTimeout(
			() => announced(`${Math.round(next.zoom * 100)}%`),
			ANNOUNCE_MS,
		);
	}

	const center = (): Point => ({ x: frame.width / 2, y: frame.height / 2 });

	function zoomBy(factor: number, at: Point = center()): void {
		show(
			zoomView(
				untrack(() => view()),
				factor,
				at,
				frame,
				natural,
				maxScale,
			),
		);
	}

	function panBy(dx: number, dy: number): void {
		const current = untrack(() => view());
		show(
			boundView(
				{ x: current.x + dx, y: current.y + dy, zoom: current.zoom },
				frame,
				natural,
				maxScale,
			),
		);
	}

	const reset = (): void => show(WHOLE);

	function toggle(at: Point): void {
		if (untrack(zoomed)) reset();
		else zoomBy(TAP_SCALE, at);
	}

	/** The frame or the picture changed size: keep the view inside the bounds. */
	function measure(): void {
		const element = untrack(() => frameRef());
		if (element !== null)
			frame = { width: element.clientWidth, height: element.clientHeight };
		const image = untrack(() => imageRef());
		if (image !== null)
			natural = { width: image.naturalWidth, height: image.naturalHeight };
		show(
			boundView(
				untrack(() => view()),
				frame,
				natural,
				maxScale,
			),
		);
	}

	function framePoint(event: { clientX: number; clientY: number }): Point {
		const element = untrack(() => frameRef());
		if (element === null) return { x: 0, y: 0 };
		const rect = element.getBoundingClientRect();
		return {
			x: event.clientX - rect.left - element.clientLeft,
			y: event.clientY - rect.top - element.clientTop,
		};
	}

	// ─── pointers ────────────────────────────────────────────────────────

	/** The pointers down on the frame, at their last position. */
	const pointers = new Map<number, Point>();
	/** The press that may still be a tap. */
	let press: Point | undefined;
	let lastTap: { at: Point; time: number } | undefined;

	function onPointerDown(event: PointerEvent): void {
		if (!untrack(() => mounted())) return;
		if (event.pointerType === "mouse" && event.button !== 0) return;
		const point = framePoint(event);
		pointers.set(event.pointerId, point);
		press = pointers.size === 1 ? point : undefined;
		if (pointers.size > 1) lastTap = undefined;
		// A drag that leaves the frame goes on. At scale 1 nothing is dragged, but
		// a release outside must be heard, or the pointer would count as down.
		try {
			untrack(() => frameRef())?.setPointerCapture(event.pointerId);
		} catch {
			// A pointer already released cannot be captured.
			pointers.delete(event.pointerId);
		}
	}

	function onPointerMove(event: PointerEvent): void {
		const last = pointers.get(event.pointerId);
		if (last === undefined) return;
		const point = framePoint(event);
		pointers.set(event.pointerId, point);
		if (
			press !== undefined &&
			Math.hypot(point.x - press.x, point.y - press.y) > TAP_SLOP
		)
			press = undefined;
		if (pointers.size === 1) {
			if (untrack(zoomed)) panBy(point.x - last.x, point.y - last.y);
			return;
		}
		const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
		if (other === undefined) return;
		const before = Math.hypot(last.x - other.x, last.y - other.y);
		const after = Math.hypot(point.x - other.x, point.y - other.y);
		const middle = { x: (point.x + other.x) / 2, y: (point.y + other.y) / 2 };
		// The middle moved by half of this finger's move: moved first, then
		// scaled, and bounded once.
		const current = untrack(() => view());
		show(
			zoomView(
				{
					x: current.x + (point.x - last.x) / 2,
					y: current.y + (point.y - last.y) / 2,
					zoom: current.zoom,
				},
				before > 0 ? after / before : 1,
				middle,
				frame,
				natural,
				maxScale,
			),
		);
	}

	function onPointerUp(event: PointerEvent): void {
		if (!pointers.delete(event.pointerId)) return;
		const tap = press;
		press = undefined;
		if (tap === undefined || pointers.size > 0) return;
		if (
			lastTap !== undefined &&
			event.timeStamp - lastTap.time < DOUBLE_TAP_MS &&
			Math.hypot(tap.x - lastTap.at.x, tap.y - lastTap.at.y) <
				DOUBLE_TAP_DISTANCE
		) {
			lastTap = undefined;
			toggle(tap);
			return;
		}
		lastTap = { at: tap, time: event.timeStamp };
	}

	/** The browser took the pointer to scroll the page: no tap. */
	function onPointerCancel(event: PointerEvent): void {
		pointers.delete(event.pointerId);
		press = undefined;
		lastTap = undefined;
	}

	function onWheel(event: WheelEvent): void {
		if (!event.ctrlKey && !event.metaKey) return;
		event.preventDefault();
		zoomBy(wheelFactor(event), framePoint(event));
	}

	// ─── keyboard ────────────────────────────────────────────────────────

	function onKeyDown(event: KeyboardEvent): void {
		if (!untrack(() => mounted())) return;
		if (event.altKey || event.ctrlKey || event.metaKey) return;
		const step = event.shiftKey ? PAN_STEP * 4 : PAN_STEP;
		const actions: Record<string, () => void> = {
			"+": () => zoomBy(ZOOM_STEP),
			"=": () => zoomBy(ZOOM_STEP),
			"-": () => zoomBy(1 / ZOOM_STEP),
			_: () => zoomBy(1 / ZOOM_STEP),
			"0": reset,
		};
		// At scale 1 the arrows are the page's. They show what is that way.
		if (untrack(zoomed)) {
			actions.ArrowLeft = () => panBy(step, 0);
			actions.ArrowRight = () => panBy(-step, 0);
			actions.ArrowUp = () => panBy(0, step);
			actions.ArrowDown = () => panBy(0, -step);
		}
		const action = actions[event.key];
		if (action === undefined) return;
		event.preventDefault();
		action();
	}

	// Not passive: both cancel what the browser would do.
	on(frameRef, "wheel", onWheel, { passive: false });
	on(
		frameRef,
		"touchmove",
		(event) => {
			if (event.touches.length > 1) event.preventDefault();
		},
		{ passive: false },
	);

	let observer: ResizeObserver | undefined;
	onMount(() => {
		const element = frameRef();
		if (element === null) return;
		mounted(true);
		// Another image starts whole; its size comes with its `load`.
		let shown = untrack(() => read(props.src));
		const stop = effect(() => {
			const src = read(props.src);
			if (src === shown) return;
			shown = src;
			natural = { width: 0, height: 0 };
			pointers.clear();
			press = undefined;
			lastTap = undefined;
			untrack(reset);
		});
		if (typeof ResizeObserver === "function") {
			observer = new ResizeObserver(measure);
			observer.observe(element);
		}
		// The image may have loaded before the script ran.
		measure();
		return stop;
	});
	onUnmount(() => {
		observer?.disconnect();
		clearTimeout(announcing);
	});

	const buttonClass = buttonVariants({
		variant: "secondary",
		size: "icon-sm",
		// Kept focusable at a bound: a disabled button would drop the focus.
		class: "aria-disabled:opacity-50",
	});
	const button = (
		slot: string,
		label: string,
		icon: TemplateResult,
		atBound: () => boolean,
		action: () => void,
	) => html`<button
		type="button"
		data-slot="${slot}"
		class="${buttonClass}"
		aria-label="${label}"
		aria-disabled="${() => String(atBound())}"
		@click="${action}"
	>${icon}</button>`;

	return html`<div
		data-slot="image-view"
		class="${() => cn("relative h-96 w-full", read(props.class))}"
	><div
		ref=${frameRef}
		data-slot="image-view-frame"
		role="${() => (mounted() ? "group" : undefined)}"
		tabindex="${() => (mounted() ? "0" : undefined)}"
		aria-label="${() => (mounted() ? read(props.alt) : undefined)}"
		aria-describedby="${() => (mounted() ? hintId : undefined)}"
		data-zoomed="${() => (zoomed() ? "" : undefined)}"
		class="${() =>
			cn(
				"size-full select-none overflow-clip rounded-lg bg-muted outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
				mounted() &&
					(zoomed()
						? "touch-none cursor-grab active:cursor-grabbing"
						: // One class: `cn` takes `touch-pan-x touch-pan-y` for a conflict.
							"[touch-action:pan-x_pan-y]"),
			)}"
		@pointerdown="${onPointerDown}"
		@pointermove="${onPointerMove}"
		@pointerup="${onPointerUp}"
		@pointercancel="${onPointerCancel}"
		@keydown="${onKeyDown}"
	><img
		ref=${imageRef}
		data-slot="image-view-image"
		src="${() => read(props.src)}"
		alt="${() => read(props.alt)}"
		draggable="false"
		class="pointer-events-none block size-full origin-top-left object-contain"
		.style="${() => {
			const { x, y, zoom } = view();
			return mounted()
				? `transform:translate(${x}px,${y}px) scale(${zoom})`
				: "";
		}}"
		@load="${measure}"
	/></div>${() =>
		mounted()
			? html`<p id="${hintId}" class="sr-only">${labels.hint}</p><span
					data-slot="image-view-status"
					role="status"
					class="sr-only"
				>${announced}</span>`
			: null}${() =>
		mounted() && props.controls !== false
			? html`<div data-slot="image-view-controls" class="absolute end-2 bottom-2 flex gap-1">${button(
					"image-view-zoom-out",
					labels.zoomOut,
					MinusIcon(),
					() => view().zoom <= 1,
					() => zoomBy(1 / ZOOM_STEP),
				)}${button(
					"image-view-zoom-in",
					labels.zoomIn,
					PlusIcon(),
					() => view().zoom >= maxScale,
					() => zoomBy(ZOOM_STEP),
				)}${button(
					"image-view-reset",
					labels.reset,
					FitIcon(),
					() => view().zoom <= 1,
					reset,
				)}</div>`
			: null}</div>`;
});

/** Four corners: lucide's `maximize`. */
function FitIcon() {
	return html`<svg
		xmlns="http://www.w3.org/2000/svg"
		width="24"
		height="24"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
	><path d="M8 3H5a2 2 0 0 0-2 2v3" /><path d="M21 8V5a2 2 0 0 0-2-2h-3" /><path d="M3 16v3a2 2 0 0 0 2 2h3" /><path d="M16 21h3a2 2 0 0 0 2-2v-3" /></svg>`;
}

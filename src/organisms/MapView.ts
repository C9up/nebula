/**
 * MapView — places on a map, over the tiles the application chooses.
 *
 *   MapView({
 *     label: "Our shops",
 *     places: [{ id: "geneva", name: "Geneva", lat: 46.204, lng: 6.143 }],
 *     tiles: {
 *       url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
 *       attribution: "© OpenStreetMap contributors",
 *     },
 *     onValueChange: (id) => open(id),
 *   })
 *
 * shadcn has none. Not named `Map`: importing it would hide JavaScript's own
 * `Map` from the file.
 *
 * **Tiles.** nebula names no server. The tiles in view are asked for and no
 * other, and that is all the server learns: the places stay in the page. The
 * attribution is required, as every provider asks, and always shows.
 *
 * **The view.** Every place is framed until the person moves the map, so
 * places that load later, or a frame that changes size, are framed too. The
 * world always covers the frame.
 *
 * **Moving.** One finger or the mouse drags, two fingers zoom around their
 * middle, a double click or double tap zooms in, Ctrl or Cmd with the wheel (a
 * trackpad's pinch too) zooms around the pointer. A plain wheel scrolls the
 * page, as over `Canvas` and `ImageView`.
 *
 * **Keyboard.** Two Tab stops. On the map the arrows move it; on the places
 * they go from one to the next, in the order given, and the map follows. `+`,
 * `-` and `0` (every place) work on both.
 *
 * Before the script there is no size to compute a map from: the places are a
 * plain list.
 */

import {
	component,
	each,
	effect,
	html,
	memo,
	on,
	onMount,
	onUnmount,
	type ReadSignal,
	ref,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import { type Point, type Size, wheelFactor } from "../lib/canvasGeometry.js";
import type { Child } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { fill } from "../lib/fill.js";
import { MaximizeIcon, MinusIcon, PlusIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import {
	boundCamera,
	type Camera,
	fitCamera,
	type Insets,
	type PlacedTile,
	panCamera,
	placeTile,
	project,
	revealPoint,
	toFrame,
	unproject,
	visibleTiles,
	type ZoomRange,
	zoomCamera,
} from "../lib/mercator.js";
import { type Reactive, read } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import { forward } from "../primitives/direction.js";

export interface MapViewPlace {
	/** Unique on the map: what `value` and `onValueChange` speak of. */
	id: string;
	name: string;
	/** Degrees, north positive. */
	lat: number;
	/** Degrees, east positive. */
	lng: number;
	/** Under the name, and read after it. */
	description?: string;
	/** Drawn in the pin, instead of a dot. */
	icon?: () => Child;
}

export interface MapViewTiles {
	/**
	 * The address of a tile: a template with `{z}`, `{x}` and `{y}`, or a
	 * function for any other scheme.
	 */
	url: string | ((tile: { z: number; x: number; y: number }) => string);
	/** Who the tiles come from. A function draws links. */
	attribution: string | (() => Child);
	/** The first zoom the server has. Default `0`. */
	minZoom?: number;
	/** The last zoom the server has. Default `19`. */
	maxZoom?: number;
	/** The side of a tile, in CSS pixels: `256`, the default, or `512`. */
	tileSize?: number;
}

/** What the map shows: the place at its middle, and the zoom. */
export interface MapViewPosition {
	lat: number;
	lng: number;
	/** `0` is the whole world 256 pixels wide; each step doubles it. */
	zoom: number;
}

export interface MapViewLabels {
	/** Default `"Zoom in"`. */
	zoomIn: string;
	/** Default `"Zoom out"`. */
	zoomOut: string;
	/** Default `"All places"`. */
	reset: string;
	/** Announced once a zoom rests. Default `"Zoom {zoom}"`. */
	zoom: string;
	/** Describes the focused map. */
	hint: string;
}

const LABELS: MapViewLabels = {
	zoomIn: "Zoom in",
	zoomOut: "Zoom out",
	reset: "All places",
	zoom: "Zoom {zoom}",
	hint: "The arrow keys move the map, plus and minus zoom, 0 shows every place. Tab goes to the places, then the arrow keys go from one to the next.",
};

export interface MapViewProps {
	/** The map's accessible name. */
	label: Reactive<string>;
	/** In the order the keyboard goes through them. */
	places: Reactive<readonly MapViewPlace[]>;
	/** Follows a signal: the application may change the tiles at any time. */
	tiles: Reactive<MapViewTiles>;
	/** The selected place's `id`, `null` for none. Controlled. */
	value?: Reactive<string | null | undefined>;
	/** The place selected at first. Uncontrolled. */
	defaultValue?: string | null;
	/** A place was pressed; pressed again, it is no longer selected: `null`. */
	onValueChange?: (id: string | null) => void;
	/** Where the map starts. Default: every place. */
	defaultView?: MapViewPosition;
	/** Called with each new view, during a gesture too. */
	onViewChange?: (view: MapViewPosition) => void;
	/** The zoom in, zoom out and every place buttons. Default `true`. */
	controls?: boolean;
	labels?: Partial<MapViewLabels>;
	/** On the root, which gives the map its size: `h-96 w-full` by default. */
	class?: Reactive<string>;
}

/** What is drawn: the camera with the frame it is bound to, never one alone. */
interface View {
	readonly camera: Camera;
	readonly frame: Size;
}

interface DrawnTile extends PlacedTile {
	readonly key: string;
	readonly src: string;
	/** Of the level asked for, over the ones left from another. */
	readonly current: boolean;
}

/** One place alone is not shown closer than a neighbourhood. */
const FIT_MAX_ZOOM = 15;
/** How far the arrows move, in pixels; four times that with Shift. */
const PAN_STEP = 80;
/** A press that moves further than this drags. */
const DRAG_SLOP = 5;
/** Two taps this close in time and place make a double tap. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_DISTANCE = 30;
/** How long the zoom holds still before it is said. */
const ANNOUNCE_MS = 300;
/** The room a pin and its name take around their point. */
const PIN: Insets = { top: 56, right: 56, bottom: 64, left: 56 };

/** `PIN`, less on a frame too small for it. */
function insetsOf(frame: Size): Insets {
	const x = Math.min(PIN.left, frame.width / 4);
	return {
		top: Math.min(PIN.top, frame.height / 3),
		right: x,
		bottom: Math.min(PIN.bottom, frame.height / 3),
		left: x,
	};
}

export const MapView = component<MapViewProps>((props) => {
	const labels = { ...LABELS, ...props.labels };
	const hintId = uid("map-view-hint");
	const frameRef = ref<HTMLDivElement>();
	const listRef = ref<HTMLUListElement>();

	const mounted = signal(false);
	const announced = signal("");
	const selection = controllable<string | null>({
		value: props.value,
		initial: props.defaultValue ?? null,
		onChange: props.onValueChange,
	});

	/** A place with no real position cannot be drawn, nor framed. */
	const places = memo(() =>
		read(props.places).filter(
			({ lat, lng }) => Number.isFinite(lat) && Number.isFinite(lng),
		),
	);

	/** Read once per change: a function that builds its object anew each time
	 * would otherwise pass for other tiles at each move. */
	const source = memo(() => read(props.tiles));

	const start = props.defaultView;
	const view = signal<View>({
		camera:
			start === undefined
				? { x: 0.5, y: 0.5, zoom: 0 }
				: { ...project(start), zoom: start.zoom },
		frame: { width: 0, height: 0 },
	});
	/** Every place is framed until the person, or a selection, moves the map. */
	let framing = start === undefined;
	let announcing: ReturnType<typeof setTimeout> | undefined;

	const now = (): View => untrack(() => view());

	/** The zooms the tiles allow; a tile of 512 pixels is one zoom ahead. */
	function range(): ZoomRange {
		const tiles = untrack(() => source());
		const ahead = Math.log2((tiles.tileSize ?? 256) / 256);
		return {
			min: (tiles.minZoom ?? 0) + ahead,
			max: (tiles.maxZoom ?? 19) + ahead,
		};
	}

	function show(camera: Camera, frame: Size = now().frame): void {
		const before = now();
		const moved =
			camera.x !== before.camera.x ||
			camera.y !== before.camera.y ||
			camera.zoom !== before.camera.zoom;
		if (
			!moved &&
			frame.width === before.frame.width &&
			frame.height === before.frame.height
		)
			return;
		view({ camera, frame });
		if (moved)
			props.onViewChange?.({ ...unproject(camera), zoom: camera.zoom });
	}

	function zoomTo(zoom: number, at?: Point): void {
		const { camera, frame } = now();
		framing = false;
		show(
			zoomCamera(
				camera,
				zoom,
				at ?? { x: frame.width / 2, y: frame.height / 2 },
				frame,
				range(),
			),
		);
		if (now().camera.zoom === camera.zoom) return;
		// Restarted by each change, so a gesture is said once it rests.
		clearTimeout(announcing);
		announcing = setTimeout(
			() =>
				announced(
					fill(labels.zoom, { zoom: String(Math.round(now().camera.zoom)) }),
				),
			ANNOUNCE_MS,
		);
	}

	/** One zoom in or out, onto a whole one, where the tiles are sharp. */
	const step = (by: 1 | -1, at?: Point): void =>
		zoomTo(Math.round(now().camera.zoom + by), at);

	function panBy(dx: number, dy: number): void {
		const { camera, frame } = now();
		framing = false;
		show(panCamera(camera, dx, dy, frame, range()));
	}

	function framePlaces(frame: Size = now().frame): void {
		const points = untrack(() => places()).map(project);
		const zooms = range();
		const camera =
			points.length > 0
				? fitCamera(points, frame, insetsOf(frame), {
						min: zooms.min,
						max: Math.min(zooms.max, FIT_MAX_ZOOM),
					})
				: boundCamera(now().camera, frame, zooms);
		show(camera, frame);
	}

	function reset(): void {
		framing = true;
		framePlaces();
	}

	/** Bring a place into view, if it is not. */
	function reveal(id: string | undefined): void {
		const place = untrack(() => places()).find((each) => each.id === id);
		const { camera, frame } = now();
		if (place === undefined || frame.width === 0) return;
		const next = revealPoint(
			project(place),
			camera,
			frame,
			insetsOf(frame),
			range(),
		);
		if (next === camera) return;
		framing = false;
		show(next);
	}

	function measure(): void {
		const element = untrack(() => frameRef());
		if (element === null) return;
		const frame = { width: element.clientWidth, height: element.clientHeight };
		if (framing) framePlaces(frame);
		else show(boundCamera(now().camera, frame, range()), frame);
	}

	// ─── tiles ───────────────────────────────────────────────────────────

	const drawn = signal<readonly DrawnTile[]>([]);
	/** The tiles drawn that have their image, and those that will have none. */
	const loaded = new Set<string>();
	const failed = new Set<string>();
	let laid: MapViewTiles | undefined;
	let sourceCount = 0;
	let level = 0;

	/**
	 * Choose the tiles of a view. When the level changes, the tiles that have
	 * their image stay under the new ones until those are there: the map would
	 * go blank at each zoom.
	 */
	function lay({ camera, frame }: View, tiles: MapViewTiles): void {
		const before = untrack(() => drawn());
		if (tiles !== laid) {
			laid = tiles;
			sourceCount++;
			loaded.clear();
			failed.clear();
		}
		const ahead = Math.log2((tiles.tileSize ?? 256) / 256);
		level = Math.min(
			tiles.maxZoom ?? 19,
			Math.max(tiles.minZoom ?? 0, Math.round(camera.zoom - ahead)),
		);
		const known = new Map(before.map((tile) => [tile.key, tile]));
		const current = visibleTiles(level, camera, frame).map((tile) => {
			const key = `${sourceCount}/${tile.z}/${tile.column}/${tile.y}`;
			const { z, x, y } = tile;
			// Asked for once: a function may sign each address it gives.
			const src =
				known.get(key)?.src ??
				(typeof tiles.url === "function"
					? tiles.url({ z, x, y })
					: fill(tiles.url, { z: String(z), x: String(x), y: String(y) }));
			return { ...tile, key, src, current: true };
		});
		const waiting = current.some(
			({ key }) => !loaded.has(key) && !failed.has(key),
		);
		const left: DrawnTile[] = [];
		if (waiting)
			for (const tile of before) {
				if (tile.z === level || !loaded.has(tile.key)) continue;
				const placed = placeTile(tile.z, tile.column, tile.y, camera, frame);
				if (placed !== undefined)
					left.push({ ...tile, ...placed, current: false });
			}
		const next = [...left, ...current];
		const kept = new Set(next.map(({ key }) => key));
		for (const key of loaded) if (!kept.has(key)) loaded.delete(key);
		for (const key of failed) if (!kept.has(key)) failed.delete(key);
		drawn(next);
	}

	/** A tile has its image, or will not: the ones under it may go. */
	function settle(key: string, into: Set<string>): void {
		const tiles = untrack(() => drawn());
		if (!tiles.some((tile) => tile.key === key)) return;
		into.add(key);
		if (
			tiles.some(({ current }) => !current) &&
			tiles.every(
				(tile) => !tile.current || loaded.has(tile.key) || failed.has(tile.key),
			)
		)
			drawn(tiles.filter(({ current }) => current));
	}

	const renderTile = (tile: ReadSignal<DrawnTile>): TemplateResult => {
		const { key, src } = untrack(() => tile());
		return html`<img
			data-slot="map-view-tile"
			src="${src}"
			alt=""
			draggable="false"
			decoding="async"
			class="absolute top-0 left-0 max-w-none"
			.style="${() => {
				const { left, top, width, height, current } = tile();
				return `transform:translate(${left}px,${top}px);width:${width}px;height:${height}px;z-index:${current ? 1 : 0}`;
			}}"
			@load="${() => settle(key, loaded)}"
			@error="${() => settle(key, failed)}"
		/>`;
	};

	// ─── pointers ────────────────────────────────────────────────────────

	/** The pointers down on the map, at their last position. */
	const pointers = new Map<number, Point>();
	/** The press became a drag or a pinch: the click it ends with is no press. */
	let dragging = false;
	let lastTap: { at: Point; time: number } | undefined;

	function framePoint(event: { clientX: number; clientY: number }): Point {
		const rect = untrack(() => frameRef())?.getBoundingClientRect();
		return {
			x: event.clientX - (rect?.left ?? 0),
			y: event.clientY - (rect?.top ?? 0),
		};
	}

	const onPlace = (event: Event): boolean =>
		event.target instanceof Element &&
		event.target.closest('[data-slot="map-view-place"]') !== null;

	/**
	 * Follow the pointers past the frame. Not from the press: a captured
	 * pointer's click goes to the frame, and no place could be pressed.
	 */
	function startDrag(): void {
		dragging = true;
		lastTap = undefined;
		const element = untrack(() => frameRef());
		for (const id of pointers.keys())
			try {
				element?.setPointerCapture(id);
			} catch {
				// A pointer already released cannot be captured.
				pointers.delete(id);
			}
	}

	function onPointerDown(event: PointerEvent): void {
		if (event.pointerType === "mouse" && event.button !== 0) return;
		if (pointers.size === 0) dragging = false;
		pointers.set(event.pointerId, framePoint(event));
		if (pointers.size > 1) startDrag();
	}

	function onPointerMove(event: PointerEvent): void {
		const last = pointers.get(event.pointerId);
		if (last === undefined) return;
		if (event.buttons === 0) {
			// Released outside the frame before the drag began: never heard.
			pointers.delete(event.pointerId);
			return;
		}
		const point = framePoint(event);
		const dx = point.x - last.x;
		const dy = point.y - last.y;
		if (!dragging) {
			if (Math.hypot(dx, dy) <= DRAG_SLOP) return;
			startDrag();
		}
		pointers.set(event.pointerId, point);
		const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
		if (other === undefined) {
			panBy(dx, dy);
			return;
		}
		// The middle of the two moved by half of this finger's move.
		panBy(dx / 2, dy / 2);
		const before = Math.hypot(last.x - other.x, last.y - other.y);
		const after = Math.hypot(point.x - other.x, point.y - other.y);
		if (before > 0 && after > 0)
			zoomTo(now().camera.zoom + Math.log2(after / before), {
				x: (point.x + other.x) / 2,
				y: (point.y + other.y) / 2,
			});
	}

	function onPointerUp(event: PointerEvent): void {
		const at = pointers.get(event.pointerId);
		pointers.delete(event.pointerId);
		if (at === undefined || dragging || onPlace(event)) return;
		if (
			lastTap !== undefined &&
			event.timeStamp - lastTap.time < DOUBLE_TAP_MS &&
			Math.hypot(at.x - lastTap.at.x, at.y - lastTap.at.y) < DOUBLE_TAP_DISTANCE
		) {
			lastTap = undefined;
			step(1, at);
			return;
		}
		lastTap = { at, time: event.timeStamp };
	}

	function onPointerCancel(event: PointerEvent): void {
		pointers.delete(event.pointerId);
		lastTap = undefined;
	}

	// Not passive: it cancels the browser's own zoom.
	on(
		frameRef,
		"wheel",
		(event) => {
			if (!event.ctrlKey && !event.metaKey) return;
			event.preventDefault();
			zoomTo(
				now().camera.zoom + Math.log2(wheelFactor(event)),
				framePoint(event),
			);
		},
		{ passive: false },
	);
	on(
		frameRef,
		"click",
		(event) => {
			// `detail` is 0 for a click of the keyboard or of a screen reader.
			if (!dragging || event.detail === 0) return;
			event.preventDefault();
			event.stopPropagation();
		},
		{ capture: true },
	);

	// ─── places ──────────────────────────────────────────────────────────

	const lastFocused = signal<string | null>(null);
	/** The one place Tab goes to. */
	const tabStop = memo(() => {
		const ids = places().map(({ id }) => id);
		const found = [lastFocused(), selection.current()].find(
			(id) => id !== null && ids.includes(id),
		);
		return found ?? ids[0];
	});

	function focusPlace(index: number): void {
		const place = untrack(() => places())[index];
		const button = untrack(() => listRef())?.querySelectorAll<HTMLElement>(
			'[data-slot="map-view-place"]',
		)[index];
		if (place === undefined || button === undefined) return;
		button.focus({ preventScroll: true });
	}

	/** The keys that go from a place to another. `false` for any other key. */
	function movePlace(event: KeyboardEvent): boolean {
		const ids = untrack(() => places()).map(({ id }) => id);
		const index = ids.indexOf(untrack(() => lastFocused()) ?? "");
		const last = ids.length - 1;
		const target =
			event.key === "Home"
				? 0
				: event.key === "End"
					? last
					: event.key === "ArrowDown"
						? index + 1
						: event.key === "ArrowUp"
							? index - 1
							: event.key === "ArrowRight" || event.key === "ArrowLeft"
								? index +
									forward(event.key, untrack(() => frameRef()) ?? undefined)
								: undefined;
		if (target === undefined) return false;
		focusPlace(target > last ? 0 : target < 0 ? last : target);
		return true;
	}

	function onKeyDown(event: KeyboardEvent): void {
		if (!untrack(() => mounted())) return;
		if (event.altKey || event.ctrlKey || event.metaKey) return;
		if (onPlace(event) && movePlace(event)) {
			event.preventDefault();
			return;
		}
		const far = event.shiftKey ? PAN_STEP * 4 : PAN_STEP;
		const actions: Record<string, () => void> = {
			"+": () => step(1),
			"=": () => step(1),
			"-": () => step(-1),
			_: () => step(-1),
			"0": reset,
			// They show what is that way.
			ArrowLeft: () => panBy(far, 0),
			ArrowRight: () => panBy(-far, 0),
			ArrowUp: () => panBy(0, far),
			ArrowDown: () => panBy(0, -far),
		};
		if (!Object.hasOwn(actions, event.key)) return;
		event.preventDefault();
		actions[event.key]?.();
	}

	const renderPlace = (place: ReadSignal<MapViewPlace>): TemplateResult => {
		const { id } = untrack(() => place());
		const point = memo(() => project(place()));
		const selected = (): boolean => selection.current() === id;
		/** Where its point is, or `undefined` when none of its pin shows. */
		const at = memo((): Point | undefined => {
			const { camera, frame } = view();
			const { x, y } = toFrame(point(), camera, frame);
			return x < -PIN.left ||
				x > frame.width + PIN.right ||
				y < 0 ||
				y > frame.height + PIN.top
				? undefined
				: { x, y };
		});
		return html`<li
			class="${() =>
				cn(
					"absolute top-0 left-0 hover:z-10 focus-within:z-20",
					selected() && "z-10",
					// Out of view it waits in the middle, unseen: the browser scrolls
					// the page to what takes the focus, wherever that is.
					at() === undefined && "pointer-events-none opacity-0",
				)}"
			.style="${() => {
				const { frame } = view();
				const { x, y } = at() ?? { x: frame.width / 2, y: frame.height / 2 };
				return `transform:translate(${Math.round(x)}px,${Math.round(y)}px)`;
			}}"
		><button
			type="button"
			data-slot="map-view-place"
			data-selected="${() => (selected() ? "" : undefined)}"
			aria-pressed="${() => String(selected())}"
			aria-label="${() => {
				const { name, description } = place();
				return description === undefined ? name : `${name}, ${description}`;
			}}"
			tabindex="${() => (tabStop() === id ? "0" : "-1")}"
			class="group absolute bottom-0 left-0 flex h-11 w-10 -translate-x-1/2 cursor-pointer items-end justify-center pb-1.5 outline-none"
			@click="${() => selection.set(untrack(selected) ? null : id)}"
			@focus="${() => {
				lastFocused(id);
				// Not under a press: the pin would leave the pointer before its click.
				if (pointers.size === 0) reveal(id);
			}}"
		><span class="block origin-bottom transition-transform group-data-[selected]:scale-130 motion-reduce:transition-none"><span class="grid size-7 rotate-45 place-items-center rounded-full rounded-br-none border-2 border-background bg-primary text-primary-foreground shadow-md outline-offset-2 outline-ring group-focus-visible:outline-3"><span class="-rotate-45 [&_svg]:size-3.5">${() =>
			place().icon?.() ??
			html`<span class="block size-2 rounded-full bg-current"></span>`}</span></span></span><span
			data-slot="map-view-place-name"
			aria-hidden="true"
			class="pointer-events-none absolute top-full left-1/2 mt-1 hidden w-max max-w-48 -translate-x-1/2 rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md group-hover:block group-focus-visible:block group-data-[selected]:block"
		><span class="block truncate font-medium">${() => place().name}</span>${() => {
			const { description } = place();
			return description === undefined
				? null
				: html`<span class="block truncate text-muted-foreground">${description}</span>`;
		}}</span></button></li>`;
	};

	// ─── life ────────────────────────────────────────────────────────────

	let observer: ResizeObserver | undefined;
	onMount(() => {
		const element = frameRef();
		if (element === null) return;
		mounted(true);
		measure();
		const stops = [
			// Before the tiles: a new source may not have the zoom shown.
			effect(() => {
				source();
				untrack(measure);
			}),
			effect(() => {
				places();
				if (framing) untrack(framePlaces);
			}),
			effect(() => {
				const id = selection.current();
				if (id !== null) untrack(() => reveal(id));
			}),
			effect(() => {
				const shown = view();
				const tiles = source();
				untrack(() => lay(shown, tiles));
			}),
		];
		if (typeof ResizeObserver === "function") {
			observer = new ResizeObserver(measure);
			observer.observe(element);
		}
		return () => {
			for (const stop of stops) stop();
		};
	});
	onUnmount(() => {
		observer?.disconnect();
		clearTimeout(announcing);
	});

	const buttonClass = buttonVariants({
		variant: "secondary",
		size: "icon-sm",
		// Kept focusable at a bound: a disabled button would drop the focus.
		class: "shadow-sm aria-disabled:opacity-50 pointer-coarse:size-9",
	});
	const control = (
		slot: string,
		label: string,
		icon: TemplateResult,
		action: () => void,
		atBound?: () => boolean,
	) => html`<button
		type="button"
		data-slot="${slot}"
		class="${buttonClass}"
		aria-label="${label}"
		aria-disabled="${() => (atBound === undefined ? undefined : String(atBound()))}"
		@click="${action}"
	>${icon}</button>`;
	const atMost = (): boolean => {
		source();
		return view().camera.zoom >= range().max;
	};
	const atLeast = (): boolean => {
		source();
		const { camera, frame } = view();
		return (
			boundCamera({ ...camera, zoom: -1 }, frame, range()).zoom >= camera.zoom
		);
	};

	return html`<div
		data-slot="map-view"
		class="${() =>
			cn(
				"relative isolate h-96 w-full overflow-clip rounded-lg bg-muted has-[[data-slot=map-view-frame]:focus-visible]:ring-[3px] has-[[data-slot=map-view-frame]:focus-visible]:ring-ring/50",
				read(props.class),
			)}"
	><div
		ref=${frameRef}
		data-slot="map-view-frame"
		role="group"
		aria-label="${() => read(props.label)}"
		tabindex="${() => (mounted() ? "0" : undefined)}"
		aria-describedby="${() => (mounted() ? hintId : undefined)}"
		class="${() =>
			cn(
				"relative size-full outline-none",
				mounted()
					? "cursor-grab touch-none select-none overflow-clip active:cursor-grabbing"
					: "overflow-y-auto p-4",
			)}"
		@pointerdown="${onPointerDown}"
		@pointermove="${onPointerMove}"
		@pointerup="${onPointerUp}"
		@pointercancel="${onPointerCancel}"
		@keydown="${onKeyDown}"
	>${() =>
		mounted()
			? html`<div data-slot="map-view-tiles" aria-hidden="true" class="pointer-events-none absolute inset-0 isolate">${each(
					drawn,
					(tile) => tile.key,
					renderTile,
				)}</div><ul ref=${listRef} data-slot="map-view-places" role="list" class="absolute inset-0 isolate">${each(
					places,
					(place) => place.id,
					renderPlace,
				)}</ul>`
			: html`<ul data-slot="map-view-places" role="list" class="grid gap-2 text-sm">${each(
					places,
					(place) => place.id,
					(place) =>
						html`<li><span class="font-medium">${() => place().name}</span>${() => {
							const { description } = place();
							return description === undefined
								? null
								: html` <span class="text-muted-foreground">${description}</span>`;
						}}</li>`,
				)}</ul>`}</div>${() =>
		mounted()
			? html`<p id="${hintId}" hidden>${labels.hint}</p><span
					data-slot="map-view-status"
					role="status"
					class="sr-only"
				>${announced}</span><div
					data-slot="map-view-attribution"
					class="absolute end-0 bottom-0 max-w-full rounded-ss-md bg-background/85 px-1.5 py-0.5 text-[11px] text-foreground [&_a]:underline"
				>${() => {
					const { attribution } = source();
					return typeof attribution === "function"
						? attribution()
						: attribution;
				}}</div>`
			: null}${() =>
		mounted() && props.controls !== false
			? html`<div data-slot="map-view-controls" class="absolute end-2 top-2 flex flex-col gap-1">${control(
					"map-view-zoom-in",
					labels.zoomIn,
					PlusIcon(),
					() => step(1),
					atMost,
				)}${control(
					"map-view-zoom-out",
					labels.zoomOut,
					MinusIcon(),
					() => step(-1),
					atLeast,
				)}${control(
					"map-view-reset",
					labels.reset,
					MaximizeIcon(),
					reset,
				)}</div>`
			: null}</div>`;
});

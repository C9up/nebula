/**
 * ColorPicker — a colour in a popover, behind a button.
 *
 * shadcn has none; the parts are the ones every design tool shows. A square
 * where the colour's saturation runs left to right and its brightness bottom
 * to top, a hue bar and an opacity bar (both the `Slider` atom, so a native
 * range input with its keyboard and its announcements), a text field that
 * reads hex, `rgb()`, `hsl()` and `oklch()`, optional swatches, and an
 * eyedropper where the browser has one (`EyeDropper`, Chromium only today).
 *
 * The colour is held as HSV, because that is what the square and the hue bar
 * move: an RGB value would lose the hue in the black corner and on the grey
 * edge, and the hue bar would jump to red. It is written out in `format`
 * (`src/lib/color.ts` does the maths) and carried by a hidden input, so a
 * `<form>` posts `brand=#3b82f6`.
 *
 * BEFORE THE SCRIPT, the server renders a native `<input type="color">` under
 * the same `id` and `name`: the field can be filled and posted with no script
 * at all, as `#rrggbb` (the native control has no opacity and no other
 * syntax), with the swatches offered through a `<datalist>`. Once mounted the
 * picker takes its place and adopts a colour chosen there in the meantime.
 *
 * The square's hue and every thumb's position are set through a `.style`
 * binding, on the client: the server's markup carries no `style` attribute,
 * which a Content-Security-Policy without `'unsafe-inline'` would block.
 *
 * The popover stays open while a colour is adjusted — closing it on each
 * change would make a drag impossible. <kbd>Escape</kbd>, a click outside or
 * focus leaving it closes it, and focus returns to the trigger.
 */

import {
	component,
	effect,
	html,
	memo,
	onMount,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import { Input } from "../atoms/Input.js";
import { Slider } from "../atoms/Slider.js";
import { cn } from "../lib/cn.js";
import {
	type ColorFormat,
	formatColor,
	type Hsva,
	hsvaToRgba,
	parseColor,
	type Rgba,
	rgbaToHsva,
	sameColor,
} from "../lib/color.js";
import { uid } from "../lib/id.js";
import { slideInFromSide, zoomInOut } from "../lib/motion.js";
import { accessor, type Reactive, read, readOr } from "../lib/props.js";
import type { Rect } from "../primitives/floating.js";
import { floatingSurface } from "../primitives/floatingSurface.js";
import { layerState, layerSurface } from "../primitives/layerSurface.js";
import { platform, shownBox } from "../primitives/platform.js";

/** Every text the picker reads out, replaceable for another language. */
export interface ColorPickerLabels {
	/** The popup's name. Default `"Choose a color"`. */
	dialog: string;
	/** The saturation and brightness square. Default `"Saturation and brightness"`. */
	area: string;
	/** The square's value. Default `"saturation 80%, brightness 60%"`. */
	areaValue: (saturation: number, brightness: number) => string;
	/** The hue bar. Default `"Hue"`. */
	hue: string;
	/** The hue bar's value. Default `"hue 210°"`. */
	hueValue: (degrees: number) => string;
	/** The opacity bar. Default `"Opacity"`. */
	alpha: string;
	/** The opacity bar's value. Default `"opacity 50%"`. */
	alphaValue: (percent: number) => string;
	/** The text field. Default `"Color value"`. */
	input: string;
	/** The group of swatches. Default `"Swatches"`. */
	swatches: string;
	/** The eyedropper button. Default `"Pick a color from the screen"`. */
	eyeDropper: string;
}

const DEFAULT_LABELS: ColorPickerLabels = {
	dialog: "Choose a color",
	area: "Saturation and brightness",
	areaValue: (saturation, brightness) =>
		`saturation ${saturation}%, brightness ${brightness}%`,
	hue: "Hue",
	hueValue: (degrees) => `hue ${degrees}°`,
	alpha: "Opacity",
	alphaValue: (percent) => `opacity ${percent}%`,
	input: "Color value",
	swatches: "Swatches",
	eyeDropper: "Pick a color from the screen",
};

/** A preset colour: its CSS text, or that and a name to read out. */
export type ColorSwatch =
	string | { readonly value: string; readonly label: string };

export interface ColorPickerProps {
	/** The trigger's id, and before the script the native input's: a `<label for>` points here. */
	id?: string;
	/** The hidden input's `name`. Its value is the colour in `format`. */
	name?: string;
	/** Controlled: the colour shown, in any syntax `parseColor` reads. */
	value?: Reactive<string | undefined>;
	/** The colour an uncontrolled picker starts at. Default `"#000000"`. */
	defaultValue?: string;
	/** The syntax the value is written in. Default `"hex"`. */
	format?: Reactive<ColorFormat>;
	/**
	 * Offer the opacity bar. Default `true`; `false` keeps every value opaque
	 * (`#rrggbb`, never `#rrggbbaa`). Read once, at setup.
	 */
	alpha?: boolean;
	/** Preset colours, offered under the controls. */
	swatches?: Reactive<readonly ColorSwatch[]>;
	disabled?: Reactive<boolean>;
	/** Renders `aria-invalid` on the trigger. */
	invalid?: Reactive<boolean>;
	/** Names the elements describing the field, as `Field`'s `describedBy`. */
	describedBy?: Reactive<string | undefined>;
	/** The trigger's accessible name, when no `<label>` names it. */
	label?: Reactive<string | undefined>;
	labels?: Partial<ColorPickerLabels>;
	class?: Reactive<string>;
	/** Every change of the colour, written in `format`. */
	onValueChange?: (value: string) => void;
}

/** A checkerboard, under anything translucent. */
const CHECKERBOARD =
	"bg-white bg-[repeating-conic-gradient(#d4d4d4_0%_25%,#ffffff_0%_50%)] bg-size-[8px_8px]";

/** The popup: nova's popover surface, sized for the square. */
export const colorPickerSurface = cn(
	"z-50 flex w-64 origin-(--nebula-transform-origin) flex-col gap-3 rounded-lg bg-popover p-3 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden duration-100",
	slideInFromSide,
	zoomInOut,
);

/** The Slider, its track and range hidden: the bar drawn behind it shows instead. */
const BAR_SLIDER = cn(
	"relative [&_[data-slot=slider-range]]:hidden [&_[data-slot=slider-track]]:bg-transparent",
);

const clampPercent = (value: number): number =>
	Math.min(Math.max(value, 0), 100);

/** `rgb(r g b / a)` for a `.style` binding, the channels rounded. */
function cssColor(color: Rgba, alpha = color.a): string {
	return `rgb(${Math.round(color.r)} ${Math.round(color.g)} ${Math.round(color.b)} / ${alpha})`;
}

/** What `new EyeDropper()` gives, for the browsers that have one. */
interface EyeDropperLike {
	open(): Promise<unknown>;
}

function eyeDropperConstructor(): (new () => EyeDropperLike) | undefined {
	const candidate: unknown = Reflect.get(globalThis, "EyeDropper");
	return isConstructor(candidate) ? candidate : undefined;
}

function isConstructor(value: unknown): value is new () => EyeDropperLike {
	return typeof value === "function";
}

/** The `sRGBHex` of an EyeDropper result, when it is one. */
function pickedHex(result: unknown): string | undefined {
	if (typeof result !== "object" || result === null) return undefined;
	const hex: unknown = Reflect.get(result, "sRGBHex");
	return typeof hex === "string" ? hex : undefined;
}

const swatchValue = (swatch: ColorSwatch): string =>
	typeof swatch === "string" ? swatch : swatch.value;

/** Lucide's `pipette`. */
const PipetteIcon = (): TemplateResult =>
	html`<svg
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
	><path d="m2 22 1-1h3l9-9" /><path d="M3 21v-3l9-9" /><path
			d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"
		/></svg>`;

const BLACK: Rgba = { r: 0, g: 0, b: 0, a: 1 };

export const ColorPicker = component<ColorPickerProps>((props) => {
	const labels: ColorPickerLabels = { ...DEFAULT_LABELS, ...props.labels };
	const triggerId = props.id ?? uid("color-picker");
	const contentId = uid("color-picker-content");
	const listId = uid("color-picker-swatches");
	const valueId = uid("color-picker-value");
	const areaId = uid("color-picker-area");
	const thumbId = uid("color-picker-thumb");
	const { layers } = platform();
	const withAlpha = props.alpha !== false;
	const format = accessor<ColorFormat>(props.format, "hex");
	const disabled = accessor(props.disabled, false);
	const open = signal(false);
	// False on the server and during hydration: the native input shows until
	// the script has run.
	const mounted = signal(layers !== null);
	/** The text field holds something that is not a colour. */
	const draftInvalid = signal(false);

	const opaque = (color: Rgba): Rgba =>
		withAlpha ? color : { ...color, a: 1 };
	const start =
		parseColor(read(props.value) ?? props.defaultValue ?? "") ?? BLACK;
	const internal = signal<Hsva>(rgbaToHsva(opaque(start)));

	/**
	 * The colour shown: the caller's while controlled, ours otherwise. The
	 * internal value is kept while it is the same colour as the caller's —
	 * a hue on a grey, or a move too small to change the 8-bit colour, would
	 * otherwise be lost — and a caller that did not follow a change snaps the
	 * picker back, as a controlled Slider does.
	 */
	const current = memo<Hsva>(() => {
		const mine = internal();
		const external = read(props.value);
		if (external === undefined) return mine;
		const parsed = parseColor(external);
		if (parsed === undefined) return mine;
		const theirs = opaque(parsed);
		return sameColor(theirs, hsvaToRgba(mine))
			? mine
			: rgbaToHsva(theirs, mine);
	});
	const rgba = memo<Rgba>(() => hsvaToRgba(current()));
	const text = memo<string>(() => formatColor(rgba(), format()));
	/** What the native input holds: `#rrggbb`, its only syntax. */
	const hex = (): string => formatColor({ ...rgba(), a: 1 }, "hex");

	function set(next: Hsva): void {
		const before = text();
		const color: Hsva = withAlpha ? next : { ...next, a: 1 };
		internal(color);
		const after = formatColor(hsvaToRgba(color), format());
		if (after !== before) props.onValueChange?.(after);
	}

	/** Take a parsed colour, keeping the hue (and the opacity, if asked). */
	function take(color: Rgba, keepAlpha = false): void {
		const now = current();
		set(rgbaToHsva(keepAlpha ? { ...color, a: now.a } : color, now));
	}

	onMount(() => {
		if (layers !== null) return;
		// A colour chosen in the native input before the script ran is the
		// person's: adopt it rather than draw over it.
		const native = document.getElementById(triggerId);
		if (native instanceof HTMLInputElement && native.type === "color") {
			const chosen = parseColor(native.value);
			if (chosen !== undefined && native.value.toLowerCase() !== hex())
				take(chosen, true);
		}
		mounted(true);
	});

	const wired = layerSurface({
		anchor: () => triggerId,
		triggerId,
		panelId: contentId,
		open: () => open(),
		onClose: () => open(false),
		placement: "bottom-start",
		offset: 4,
		content: () => panel(),
		onShown: () => platform().focus(thumbId),
	});
	if (!wired)
		floatingSurface({
			anchor: () => document.getElementById(triggerId),
			open: () => open(),
			onClose: () => open(false),
			placement: "bottom-start",
			offset: 4,
			// Not modal, as DatePicker: focus goes in, and focus leaving closes it.
			autoFocus: true,
			outsideFocus: true,
			initialFocus: (content) =>
				content.querySelector<HTMLElement>("[data-slot=color-picker-thumb]"),
			content: () => panel(),
		});

	// ─── the square ─────────────────────────────────────────────────────
	let dragging = false;

	function setFrom(box: Rect | null, x: number, y: number): void {
		if (box === null || !(box.width > 0 && box.height > 0)) return;
		const s = clampPercent(((x - box.x) / box.width) * 100);
		const v = clampPercent(100 - ((y - box.y) / box.height) * 100);
		if (Number.isNaN(s) || Number.isNaN(v)) return;
		set({ ...current(), s, v });
	}

	function pointAt(event: PointerEvent, area: Element): void {
		setFrom(area.getBoundingClientRect(), event.clientX, event.clientY);
	}

	function onAreaDown(event: PointerEvent): void {
		const area = event.currentTarget;
		if (event.button !== 0 || !(area instanceof HTMLElement)) return;
		// No text selection, and the thumb keeps the focus it is given below.
		event.preventDefault();
		dragging = true;
		try {
			area.setPointerCapture(event.pointerId);
		} catch {
			// A synthetic pointer cannot be captured; the move still lands here.
		}
		pointAt(event, area);
		area
			.querySelector<HTMLElement>("[data-slot=color-picker-thumb]")
			?.focus({ preventScroll: true });
	}

	function onAreaMove(event: PointerEvent): void {
		const area = event.currentTarget;
		if (dragging && area instanceof Element) pointAt(event, area);
	}

	/** A press or a drag on the square, where there is no DOM. */
	function onAreaTouch(event: Event): void {
		const at = (key: string): number => Number(Reflect.get(event, key));
		if (Reflect.get(event, "phase") === "cancel") return;
		let box: Rect | null = null;
		layers?.watchBox(areaId, (now) => {
			box = now && shownBox(now);
		})();
		setFrom(box, at("pageX"), at("pageY"));
		platform().focus(thumbId);
	}

	/** Escape, where no `dismissable` listens to the document. */
	function onPanelKey(event: KeyboardEvent): void {
		if (layers === null || event.key !== "Escape") return;
		event.preventDefault();
		event.stopPropagation();
		open(false);
	}

	const stopDragging = (): void => {
		dragging = false;
	};

	function onThumbKey(event: KeyboardEvent): void {
		const step = event.shiftKey ? 10 : 1;
		const now = current();
		let { s, v } = now;
		switch (event.key) {
			case "ArrowLeft":
				s -= step;
				break;
			case "ArrowRight":
				s += step;
				break;
			case "ArrowDown":
				v -= step;
				break;
			case "ArrowUp":
				v += step;
				break;
			default:
				return;
		}
		event.preventDefault();
		set({ ...now, s: clampPercent(s), v: clampPercent(v) });
	}

	// ─── the text field ─────────────────────────────────────────────────
	/** Without a DOM, the field's text: what is typed, then the colour. */
	const draft = layers === null ? null : signal(text());
	if (draft !== null)
		onMount(() =>
			effect(() => {
				const now = text();
				untrack(() => draft(now));
			}),
		);

	function commitText(entry: string, event: Event): void {
		const parsed = parseColor(entry);
		if (parsed === undefined) {
			draftInvalid(true);
			return;
		}
		draftInvalid(false);
		take(parsed);
		// Written back even when the colour did not change: `#FFF` becomes
		// `#ffffff`, the canonical text.
		if (draft !== null) {
			draft(text());
			return;
		}
		const field = event.target;
		if (field instanceof HTMLInputElement) field.value = text();
	}

	async function pickFromScreen(): Promise<void> {
		const EyeDropper = eyeDropperConstructor();
		if (EyeDropper === undefined) return;
		try {
			const picked = pickedHex(await new EyeDropper().open());
			const color = picked === undefined ? undefined : parseColor(picked);
			if (color !== undefined) take(color, true);
		} catch {
			// Escape pressed, or the page lost the user activation: nothing picked.
		}
	}

	function swatchButton(swatch: ColorSwatch): TemplateResult | null {
		const color = parseColor(swatchValue(swatch));
		if (color === undefined) return null;
		const label =
			typeof swatch === "string" ? formatColor(color, format()) : swatch.label;
		return html`<button
				type="button"
				data-slot="color-picker-swatch"
				aria-label="${label}"
				aria-pressed="${() => (sameColor(color, rgba()) ? "true" : "false")}"
				class="${cn(
					"relative size-6 overflow-hidden rounded-md ring-1 ring-foreground/15 outline-none ring-inset focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:ring-2 aria-pressed:ring-foreground",
					CHECKERBOARD,
				)}"
				@click="${() => take(color)}"
			><span
					aria-hidden="true"
					class="absolute inset-0"
					.style="${`background-color:${cssColor(color)}`}"
				></span></button> `;
	}

	function panel(): TemplateResult {
		const swatches = (): readonly ColorSwatch[] => read(props.swatches) ?? [];
		const canPick = eyeDropperConstructor() !== undefined;
		return html`<div
			data-slot="color-picker-content"
			data-state="${layerState()}"
			id="${contentId}"
			@keydown="${onPanelKey}"
			role="dialog"
			aria-label="${labels.dialog}"
			class="${colorPickerSurface}"
		>
			<div
				id="${areaId}"
				data-slot="color-picker-area"
				class="relative h-36 w-full cursor-crosshair touch-none rounded-md select-none"
				.style="${() => `background-color:hsl(${current().h} 100% 50%)`}"
				@click="${layers === null ? undefined : onAreaTouch}"
				@pan="${layers === null ? undefined : onAreaTouch}"
				@pointerdown="${onAreaDown}"
				@pointermove="${onAreaMove}"
				@pointerup="${stopDragging}"
				@pointercancel="${stopDragging}"
				@lostpointercapture="${stopDragging}"
			>
				<div aria-hidden="true" class="absolute inset-0 rounded-md bg-linear-to-r from-white to-transparent"></div>
				<div aria-hidden="true" class="absolute inset-0 rounded-md bg-linear-to-b from-transparent to-black"></div>
				<div
					role="slider"
					id="${thumbId}"
					tabindex="0"
					data-slot="color-picker-thumb"
					aria-label="${labels.area}"
					aria-valuemin="0"
					aria-valuemax="100"
					aria-valuenow="${() => String(Math.round(current().s))}"
					aria-valuetext="${() =>
						labels.areaValue(Math.round(current().s), Math.round(current().v))}"
					class="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-sm ring-1 ring-black/20 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
					.style="${() => {
						const { s, v } = current();
						return `left:${s}%;top:${100 - v}%;background-color:${cssColor(rgba(), 1)}`;
					}}"
					@keydown="${onThumbKey}"
				></div>
			</div>
			<div class="flex items-center gap-3">
				${
					canPick
						? html`<button
								type="button"
								data-slot="color-picker-eye-dropper"
								aria-label="${labels.eyeDropper}"
								class="${buttonVariants({ variant: "outline", size: "icon" })}"
								@click="${() => void pickFromScreen()}"
							>${PipetteIcon()}</button>`
						: null
				}
				<div class="flex min-w-0 flex-1 flex-col gap-3">
					<div data-slot="color-picker-hue" class="relative h-3 w-full">
						<div
							aria-hidden="true"
							class="absolute inset-0 rounded-full bg-[linear-gradient(to_right,#ff0000_0%,#ffff00_17%,#00ff00_33%,#00ffff_50%,#0000ff_67%,#ff00ff_83%,#ff0000_100%)]"
						></div>
						${Slider({
							value: () => Math.round(current().h),
							min: 0,
							max: 360,
							label: labels.hue,
							valueText: labels.hueValue,
							class: BAR_SLIDER,
							onValueChange: (h) => set({ ...current(), h }),
						})}
					</div>
					${
						withAlpha
							? html`<div data-slot="color-picker-alpha" class="relative h-3 w-full">
									<div aria-hidden="true" class="${cn("absolute inset-0 overflow-hidden rounded-full", CHECKERBOARD)}">
										<div
											class="size-full"
											.style="${() => {
												const color = rgba();
												return `background-image:linear-gradient(to right, ${cssColor(color, 0)}, ${cssColor(color, 1)})`;
											}}"
										></div>
									</div>
									${Slider({
										value: () => Math.round(current().a * 100),
										min: 0,
										max: 100,
										label: labels.alpha,
										valueText: labels.alphaValue,
										class: BAR_SLIDER,
										onValueChange: (percent) =>
											set({ ...current(), a: percent / 100 }),
									})}
								</div>`
							: null
					}
				</div>
			</div>
			${Input({
				dataSlot: "color-picker-text",
				value: draft ?? text,
				label: labels.input,
				invalid: draftInvalid,
				spellcheck: false,
				autocapitalize: "off",
				autocomplete: "off",
				class: "font-mono",
				onInput: (entry) => {
					draft?.(entry);
					draftInvalid(false);
				},
				onChange: commitText,
				onKeyDown: (event) => {
					if (event.key !== "Enter") return;
					event.preventDefault();
					if (draft !== null) commitText(draft(), event);
					else if (event.target instanceof HTMLInputElement)
						commitText(event.target.value, event);
				},
			})}
			${() =>
				swatches().length === 0
					? null
					: html`<div
							role="group"
							data-slot="color-picker-swatches"
							aria-label="${labels.swatches}"
							class="flex flex-wrap gap-1.5"
						>${swatches().map(swatchButton)}</div>`}
		</div>`;
	}

	// ─── before the script: the native control ──────────────────────────
	function native(): TemplateResult {
		const presets = (read(props.swatches) ?? [])
			.map((swatch) => parseColor(swatchValue(swatch)))
			.filter((color) => color !== undefined)
			.map((color) => formatColor({ ...color, a: 1 }, "hex"));
		return html`<input
				type="color"
				data-slot="color-picker-native"
				id="${triggerId}"
				name="${props.name}"
				value="${hex}"
				list="${presets.length === 0 ? undefined : listId}"
				aria-label="${accessor(props.label, undefined)}"
				aria-describedby="${accessor(props.describedBy, undefined)}"
				aria-invalid="${() => (read(props.invalid) === true ? "true" : undefined)}"
				?disabled="${disabled}"
				class="h-8 w-14 cursor-pointer rounded-lg border border-input bg-transparent p-1 disabled:cursor-not-allowed disabled:opacity-50"
			/>${
				presets.length === 0
					? null
					: html`<datalist id="${listId}">${presets.map(
							(value) => html`<option value="${value}"></option>`,
						)}</datalist>`
			}`;
	}

	function picker(): TemplateResult {
		return html`<button
				type="button"
				id="${triggerId}"
				data-slot="color-picker-trigger"
				aria-haspopup="dialog"
				aria-expanded="${() => (open() ? "true" : "false")}"
				aria-controls="${() => (open() ? contentId : undefined)}"
				aria-label="${accessor(props.label, undefined)}"
				aria-describedby="${() =>
					[valueId, readOr(props.describedBy, undefined)]
						.filter((id) => id !== undefined && id !== "")
						.join(" ")}"
				aria-invalid="${() => (read(props.invalid) === true ? "true" : undefined)}"
				?disabled="${disabled}"
				class="${buttonVariants({
					variant: "outline",
					class: "w-full justify-start gap-2 px-2 font-normal",
				})}"
				@click="${() => open(!open())}"
			><span
					aria-hidden="true"
					class="${cn("relative size-4 shrink-0 overflow-hidden rounded-sm ring-1 ring-foreground/15 ring-inset", CHECKERBOARD)}"
				><span
						class="absolute inset-0"
						.style="${() => `background-color:${cssColor(rgba())}`}"
					></span></span><span
					id="${valueId}"
					data-slot="color-picker-value"
					class="truncate font-mono text-xs"
				>${text}</span></button><input
				type="hidden"
				name="${props.name}"
				.value="${text}"
			/>`;
	}

	return html`<div
		data-slot="color-picker"
		class="${() => cn("inline-flex", read(props.class))}"
	>${() => (mounted() ? picker() : native())}</div>`;
});

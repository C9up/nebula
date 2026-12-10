/**
 * Attachment — a file carried by a message.
 *
 * Two shapes from one component: an image renders as a thumbnail, anything
 * else as a chip with a name and a size. Splitting them into two components
 * would push the choice onto the caller, who usually has a MIME type and no
 * opinion.
 *
 * The size is formatted in binary units because that is what a file manager
 * shows for the same file — a "1.2 MB" here and a "1.1 MiB" there for one
 * upload reads as a bug.
 *
 * A removable attachment is a `<button>` beside the link, never a click
 * handler on the chip itself. Merging the two makes "open" and "delete" the
 * same gesture, distinguished only by where you land. The link is drawn over
 * the whole chip and the actions sit above it, so both stay reachable.
 *
 * Given `children` instead of a `name`, `Attachment` is a bare root for the
 * parts below — media, title, actions — assembled by hand.
 */

import { component, html } from "@c9up/aurora";
import { type ButtonVariants, buttonVariants } from "../atoms/Button.js";
import { type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { cva, type VariantProps } from "../lib/cva.js";
import { XIcon } from "../lib/icons.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { styledDiv } from "../lib/styled.js";

export const attachmentVariants = cva(
	"group/attachment relative flex w-fit max-w-full min-w-0 shrink-0 flex-wrap rounded-xl border bg-card text-card-foreground transition-colors focus-within:ring-1 focus-within:ring-ring/50 has-[>a,>button]:hover:bg-muted/50 data-[state=error]:border-destructive/30 data-[state=idle]:border-dashed",
	{
		variants: {
			size: {
				default:
					"gap-2 text-sm has-data-[slot=attachment-content]:px-2.5 has-data-[slot=attachment-content]:py-2 has-data-[slot=attachment-media]:p-2",
				sm: "gap-2.5 text-xs has-data-[slot=attachment-content]:px-2 has-data-[slot=attachment-content]:py-1.5 has-data-[slot=attachment-media]:p-1.5",
				xs: "gap-1.5 rounded-lg text-xs has-data-[slot=attachment-content]:px-1.5 has-data-[slot=attachment-content]:py-1 has-data-[slot=attachment-media]:p-1",
			},
			orientation: {
				horizontal: "min-w-40 items-center",
				vertical: "w-24 flex-col has-data-[slot=attachment-content]:w-30",
			},
		},
	},
);

export type AttachmentVariants = VariantProps<typeof attachmentVariants>;

/** Where the file is in its life. Drives the border, the shimmer, the tint. */
export type AttachmentState =
	| "idle"
	| "uploading"
	| "processing"
	| "error"
	| "done";

interface AttachmentCommonProps {
	/** Default `"done"`. Reactive, for a file whose upload moves on. */
	state?: Reactive<AttachmentState>;
	/** Default `"horizontal"`: media beside the text. */
	orientation?: "horizontal" | "vertical";
	class?: Reactive<string>;
}

/** A file described by its data; the chip is built from it. */
export interface AttachmentFileProps extends AttachmentCommonProps {
	name: string;
	/** Bytes. Omitted for something not yet uploaded. */
	size?: number;
	/** MIME type. Anything under `image/` renders as a thumbnail. */
	type?: string;
	/** Opens the file. Without it the chip is inert. */
	href?: string;
	/** Thumbnail source, for an image. Defaults to `href`. */
	previewSrc?: string;
	/** Shows a remove button. */
	onRemove?: () => void;
	/** The remove button's accessible name. Default `"Remove <name>"`. */
	removeLabel?: (name: string) => string;
	/**
	 * Writes the size. Default `formatBytes`, in English units ("1.2 MB").
	 * A French page passes `(bytes) => formatBytes(bytes, { locale: "fr",
	 * units: ["o", "Ko", "Mo", "Go", "To"] })`, which writes "1,2 Mo".
	 */
	formatSize?: (bytes: number) => string;
	children?: undefined;
}

/** A bare root, for an attachment assembled from its parts. */
export interface AttachmentRootProps extends AttachmentCommonProps {
	children: Slot;
	/** Default `"default"`. */
	size?: "default" | "sm" | "xs";
	name?: undefined;
}

export type AttachmentProps = AttachmentFileProps | AttachmentRootProps;

/** The unit names, from bytes to terabytes. */
export type ByteUnits = readonly [
	bytes: string,
	kilo: string,
	mega: string,
	giga: string,
	tera: string,
];

const ENGLISH_BYTE_UNITS: ByteUnits = ["B", "KB", "MB", "GB", "TB"];

export interface FormatBytesOptions {
	/** Writes the number: `"fr"` gives `"1,2"`. Default: a dot, `"1.2"`. */
	locale?: string;
	/**
	 * Default `["B", "KB", "MB", "GB", "TB"]`. French writes
	 * `["o", "Ko", "Mo", "Go", "To"]`.
	 */
	units?: ByteUnits;
}

/**
 * Human-readable byte count, binary units.
 *
 * Deliberately not `Intl.NumberFormat`'s `unit: "byte"` style: it only speaks
 * decimal units (kB, MB), which disagrees with every desktop file manager.
 */
export function formatBytes(
	bytes: number,
	options: FormatBytesOptions = {},
): string {
	if (!Number.isFinite(bytes) || bytes < 0) return "";
	const [byte, ...multiples] = options.units ?? ENGLISH_BYTE_UNITS;
	if (bytes < 1024) return `${bytes} ${byte}`;
	let value = bytes / 1024;
	let unit = 0;
	while (value >= 1024 && unit < multiples.length - 1) {
		value /= 1024;
		unit += 1;
	}
	// One decimal below 10, none above — "9.4 MB" is useful, "941.3 MB" is noise.
	const digits = value < 10 ? 1 : 0;
	const number =
		options.locale === undefined
			? value.toFixed(digits)
			: new Intl.NumberFormat(options.locale, {
					minimumFractionDigits: digits,
					maximumFractionDigits: digits,
					useGrouping: false,
				}).format(value);
	return `${number} ${multiples[unit]}`;
}

export const Attachment = component<AttachmentProps>((props) => {
	const state = (): AttachmentState => readOr(props.state, "done");
	const orientation = props.orientation ?? "horizontal";

	if (props.name === undefined) {
		const size = props.size ?? "default";
		return html`<div
			data-slot="attachment"
			data-state="${state}"
			data-size="${size}"
			data-orientation="${orientation}"
			class="${() => attachmentVariants({ size, orientation, class: read(props.class) })}"
		>${slot(props.children)}</div>`;
	}

	const file = props;
	const isImage = file.type?.startsWith("image/") === true;
	const preview = file.previewSrc ?? file.href;
	const asImage = isImage && preview !== undefined;

	const media = asImage
		? AttachmentMedia({
				variant: "image",
				children: html`<img src="${preview}" alt="${file.name}" loading="lazy" />`,
			})
		: AttachmentMedia({
				children: html`<span
					data-slot="attachment-icon"
					aria-hidden="true"
					class="text-[0.625rem] font-medium uppercase"
				>${extensionOf(file.name)}</span>`,
			});

	return html`<div
		data-slot="attachment"
		data-kind="${asImage ? "image" : "file"}"
		data-state="${state}"
		data-size="default"
		data-orientation="${orientation}"
		class="${() =>
			attachmentVariants({
				size: "default",
				orientation,
				class: read(props.class),
			})}"
	>
		${
			file.href === undefined
				? null
				: html`<a
					data-slot="attachment-trigger"
					href="${file.href}"
					class="absolute inset-0 z-10 outline-none"
				><span class="sr-only">${file.name}</span></a>`
		}
		${media}
		${AttachmentContent({
			children: html`${AttachmentTitle({ children: file.name })}${
				file.size === undefined
					? null
					: AttachmentDescription({
							class: "tabular-nums",
							children: (file.formatSize ?? formatBytes)(file.size),
						})
			}`,
		})}
		${
			file.onRemove === undefined
				? null
				: AttachmentActions({
						children: html`<button
							type="button"
							data-slot="attachment-remove"
							aria-label="${file.removeLabel?.(file.name) ?? `Remove ${file.name}`}"
							class="${buttonVariants({ variant: "ghost", size: "icon-xs" })}"
							@click="${() => file.onRemove?.()}"
						>${XIcon()}</button>`,
					})
		}
	</div>`;
});

/** A scrolling row of attachments, snapping to each one. */
export const AttachmentGroup = styledDiv(
	"attachment-group",
	"flex min-w-0 scroll-fade-x snap-x snap-mandatory scroll-px-1 scrollbar-none gap-3 overflow-x-auto overscroll-x-contain py-1 *:data-[slot=attachment]:flex-none *:data-[slot=attachment]:snap-start",
);

export const attachmentMediaVariants = cva(
	"relative flex aspect-square w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-foreground group-data-[orientation=vertical]/attachment:w-full group-data-[size=sm]/attachment:w-8 group-data-[size=xs]/attachment:w-7 group-data-[size=xs]/attachment:rounded-md group-data-[state=error]/attachment:bg-destructive/10 group-data-[state=error]/attachment:text-destructive group-data-[orientation=vertical]/attachment:*:data-[slot=spinner]:size-6! [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 group-data-[orientation=vertical]/attachment:[&_svg:not([class*='size-'])]:size-6 group-data-[size=xs]/attachment:[&_svg:not([class*='size-'])]:size-3.5",
	{
		variants: {
			variant: {
				icon: "",
				image:
					"opacity-60 group-data-[state=done]/attachment:opacity-100 group-data-[state=idle]/attachment:opacity-100 *:[img]:aspect-square *:[img]:w-full *:[img]:object-cover",
			},
		},
		defaultVariants: { variant: "icon" },
	},
);

export interface AttachmentMediaProps {
	children?: Slot;
	/** `"image"` crops a picture to the tile. Default `"icon"`. */
	variant?: "icon" | "image";
	class?: Reactive<string>;
}

/** The tile: an icon, a spinner, or a thumbnail. */
export const AttachmentMedia = component<AttachmentMediaProps>((props) => {
	const variant = props.variant ?? "icon";
	return html`<div
		data-slot="attachment-media"
		data-variant="${variant}"
		class="${() => attachmentMediaVariants({ variant, class: read(props.class) })}"
	>${slot(props.children)}</div>`;
});

export const AttachmentContent = styledDiv(
	"attachment-content",
	"max-w-full min-w-0 flex-1 leading-tight group-data-[orientation=vertical]/attachment:px-1",
);

export interface AttachmentTextProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** The file name. It shimmers while the file uploads or is processed. */
export const AttachmentTitle = component<AttachmentTextProps>(
	(props) => html`<span
		data-slot="attachment-title"
		class="${() =>
			cn(
				"block max-w-full min-w-0 truncate font-medium group-data-[state=processing]/attachment:shimmer group-data-[state=uploading]/attachment:shimmer",
				read(props.class),
			)}"
	>${slot(props.children)}</span>`,
);

/** A size, a type, a progress or an error, under the name. */
export const AttachmentDescription = component<AttachmentTextProps>(
	(props) => html`<span
		data-slot="attachment-description"
		class="${() =>
			cn(
				"mt-0.5 block min-w-0 truncate text-xs text-muted-foreground group-data-[state=error]/attachment:text-destructive/80",
				"max-w-full",
				read(props.class),
			)}"
	>${slot(props.children)}</span>`,
);

/** The buttons, above the trigger so they stay clickable. */
export const AttachmentActions = styledDiv(
	"attachment-actions",
	"relative z-20 flex shrink-0 items-center group-data-[orientation=vertical]/attachment:absolute group-data-[orientation=vertical]/attachment:top-3 group-data-[orientation=vertical]/attachment:right-3 group-data-[orientation=vertical]/attachment:gap-1",
);

export interface AttachmentActionProps {
	children?: Slot;
	/** Sets `aria-label`. Required in practice: the action is an icon. */
	label?: Reactive<string | undefined>;
	/** Default `"ghost"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"icon-xs"`. */
	size?: ButtonVariants["size"];
	disabled?: Reactive<boolean>;
	onClick?: (event: MouseEvent) => void;
	class?: Reactive<string>;
}

/** One action — remove, retry, download — drawn as a small ghost button. */
export const AttachmentAction = component<AttachmentActionProps>((props) => {
	const variant = props.variant ?? "ghost";
	const size = props.size ?? "icon-xs";
	return html`<button
		type="button"
		data-slot="attachment-action"
		data-variant="${variant}"
		data-size="${size}"
		aria-label="${() => read(props.label)}"
		?disabled="${() => read(props.disabled) === true}"
		class="${() => buttonVariants({ variant, size, class: read(props.class) })}"
		@click="${props.onClick}"
	>${slot(props.children)}</button>`;
});

export interface AttachmentTriggerProps {
	children?: Slot;
	/** Opens the file. Given, the trigger is a link; otherwise a button. */
	href?: string;
	/** Sets `aria-label`, for a trigger with no text of its own. */
	label?: Reactive<string | undefined>;
	onClick?: (event: MouseEvent) => void;
	class?: Reactive<string>;
}

/** Makes the whole chip one target, laid over it. */
export const AttachmentTrigger = component<AttachmentTriggerProps>((props) => {
	const classes = (): string =>
		cn("absolute inset-0 z-10 outline-none", read(props.class));
	if (props.href !== undefined) {
		return html`<a
			data-slot="attachment-trigger"
			href="${props.href}"
			aria-label="${() => read(props.label)}"
			class="${classes}"
			@click="${props.onClick}"
		>${slot(props.children)}</a>`;
	}
	return html`<button
		type="button"
		data-slot="attachment-trigger"
		aria-label="${() => read(props.label)}"
		class="${classes}"
		@click="${props.onClick}"
	>${slot(props.children)}</button>`;
});

/** The extension, for the icon tile. `"report.final.pdf"` → `"pdf"`. */
function extensionOf(name: string): string {
	const dot = name.lastIndexOf(".");
	if (dot <= 0 || dot === name.length - 1) return "?";
	return name.slice(dot + 1).slice(0, 4);
}

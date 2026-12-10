/**
 * GeneratedImage — an image a model produced, from its base64 bytes or a URL,
 * with the wait before it and the error instead of it.
 *
 *   GeneratedImage({
 *     base64: () => image()?.base64,
 *     mediaType: () => image()?.mediaType,
 *     alt: "A lighthouse at dusk, in watercolour",
 *     width: 1024,
 *     height: 1024,
 *     isGenerating: pending,
 *     error: failure,
 *     download: "lighthouse.png",
 *   })
 *
 * The image is nebula's `Image`, unoptimized: a `data:` URL is no file an
 * image endpoint could resize, so it is served as given. `width` and `height`
 * are the size asked of the model. They are the image's attributes, and the
 * placeholder's while it generates: a box of the same size with the same
 * classes, so nothing moves when the image takes its place. The placeholder's
 * box is an empty `<svg>` with those attributes, which the server can size
 * without a `style` attribute, under a `Skeleton` that pulses (still under
 * `prefers-reduced-motion`) and a `Shimmer` that says what is happening.
 *
 * A polite status, in the markup from the start, says "Generating image"
 * while it waits and nothing afterwards. The root carries no `aria-busy`,
 * which would hold that announcement back. An error is an alert: it shows in
 * place of the image and is read as it appears.
 *
 * A source comes from the model, so it is not trusted: `mediaType` must be an
 * `image/` type and `base64` base64, and `src` an `http:`, `https:` or
 * relative URL. A source that fails is not shown.
 *
 * The props follow Vercel's AI Elements `image.tsx`
 * (https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc.,
 * Apache License 2.0), which takes the AI SDK's `Experimental_GeneratedImage`
 * (`base64`, `mediaType`, `uint8Array`) and an `alt`. Renamed: Vercel's
 * `Image` is `GeneratedImage` here, as nebula's `Image` atom has the name.
 * Added: `src`, the size, the waiting and error states and the download.
 * Dropped: `uint8Array`, which Vercel's file ignores too.
 */

import { component, html, onMount, signal } from "@c9up/aurora";
import { Button, buttonVariants } from "../atoms/Button.js";
import { Image } from "../atoms/Image.js";
import { Shimmer } from "../atoms/Shimmer.js";
import { Skeleton } from "../atoms/Skeleton.js";
import { cn } from "../lib/cn.js";
import { CircleAlertIcon, DownloadIcon } from "../lib/icons.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { safeImageSrc } from "../lib/url.js";

/** The width and height of the placeholder when none is given. */
const DEFAULT_SIZE = 1024;

/** `image/png`, `image/svg+xml`: a media type an `<img>` may show. */
const IMAGE_TYPE = /^image\/[a-z0-9][a-z0-9.+-]*$/i;

/** Base64, with its padding. Whitespace is dropped before the check. */
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * The `data:` URL of base64 image bytes, or `undefined` when the type is not
 * an image type or the bytes are not base64.
 */
export function generatedImageSrc(
	base64: string | undefined,
	mediaType: string | undefined,
): string | undefined {
	if (base64 === undefined) return undefined;
	const type = (mediaType ?? "image/png").trim();
	const bytes = base64.replace(/\s+/g, "");
	if (!IMAGE_TYPE.test(type) || !BASE64.test(bytes)) return undefined;
	return `data:${type.toLowerCase()};base64,${bytes}`;
}

export interface GeneratedImageProps {
	/** The image's bytes in base64, as the AI SDK returns them. */
	base64?: Reactive<string | undefined>;
	/** Their media type. Default `"image/png"`. */
	mediaType?: Reactive<string | undefined>;
	/** A URL instead of the bytes. `base64` wins when both are given. */
	src?: Reactive<string | undefined>;
	/** Required: what the image shows. `""` for a decorative one. */
	alt: Reactive<string>;
	/**
	 * The width asked of the model, in pixels: the `width` attribute, and the
	 * placeholder's. The placeholder takes `1024` when it is left out.
	 */
	width?: Reactive<number | undefined>;
	/** The height asked of the model. The placeholder takes the width's. */
	height?: Reactive<number | undefined>;
	/** While `true`, the placeholder stands in for the image. */
	isGenerating?: Reactive<boolean>;
	/** Shown and read in place of the image. Wins over the image. */
	error?: Reactive<string | undefined>;
	/**
	 * Offers to save the image: `true`, or the file's name. Base64 bytes are
	 * saved by a button that appears once the script runs; a URL is a link,
	 * which opens the image rather than saving it when it is on another origin.
	 */
	download?: Reactive<boolean | string | undefined>;
	/** The status and the placeholder's text. Default `"Generating image"`. */
	generatingLabel?: Reactive<string>;
	/** The download link's text. Default `"Download"`. */
	downloadLabel?: Reactive<string>;
	/** On the image and the placeholder. */
	imageClass?: Reactive<string>;
	/** On the root. */
	class?: Reactive<string>;
}

/** The classes the image and the placeholder share, so they take one box. */
const BOX = "h-auto max-w-full overflow-hidden rounded-md";

export const GeneratedImage = component<GeneratedImageProps>((props) => {
	const generating = (): boolean => readOr(props.isGenerating, false);
	const error = (): string | undefined => {
		const message = read(props.error);
		return message === undefined || message === "" ? undefined : message;
	};
	const source = (): string | undefined => {
		const base64 = read(props.base64);
		if (base64 !== undefined) {
			return generatedImageSrc(base64, read(props.mediaType));
		}
		return safeImageSrc(read(props.src));
	};
	const width = (): number => read(props.width) ?? DEFAULT_SIZE;
	const height = (): number => read(props.height) ?? width();
	const label = (): string => readOr(props.generatingLabel, "Generating image");
	const fileName = (): string | undefined => {
		const download = read(props.download);
		if (download === undefined || download === false) return undefined;
		return download === true ? "" : download;
	};

	const placeholder = () => html`<div
		data-slot="generated-image-placeholder"
		class="${() => cn("relative w-fit", BOX, read(props.imageClass))}"
	><svg
		xmlns="http://www.w3.org/2000/svg"
		aria-hidden="true"
		width="${width}"
		height="${height}"
		viewBox="${() => `0 0 ${width()} ${height()}`}"
		class="${() => cn("block", BOX)}"
	></svg>${Skeleton({
		class: "absolute inset-0 size-full rounded-md motion-reduce:animate-none",
	})}<span
		aria-hidden="true"
		class="absolute inset-0 flex items-center justify-center p-4 text-center text-sm"
	>${Shimmer({ as: "span", children: label })}</span></div>`;

	const failure = (message: string) => html`<div
		data-slot="generated-image-error"
		role="alert"
		class="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
	>${CircleAlertIcon({ class: "mt-0.5 size-4 shrink-0" })}<span>${message}</span></div>`;

	// A `data:` URL is no address the page may link to (the template neutralises
	// it), so its bytes are saved from a button once the script runs; a web
	// address is a plain link, which works before it.
	const ready = signal(false);
	onMount(() => ready(true));
	const downloadLabel = (): string => readOr(props.downloadLabel, "Download");
	const downloadClass = buttonVariants({
		variant: "outline",
		size: "sm",
		class: "w-fit",
	});

	function save(src: string, name: string): void {
		const comma = src.indexOf(",");
		const type = src.slice("data:".length, src.indexOf(";"));
		const binary = atob(src.slice(comma + 1));
		const bytes = new Uint8Array(binary.length);
		for (let index = 0; index < binary.length; index++) {
			bytes[index] = binary.charCodeAt(index);
		}
		const url = URL.createObjectURL(new Blob([bytes], { type }));
		const link = document.createElement("a");
		link.href = url;
		link.download = name === "" ? "image" : name;
		document.body.append(link);
		link.click();
		link.remove();
		URL.revokeObjectURL(url);
	}

	const downloadControl = (src: string, name: string) => {
		if (!src.startsWith("data:")) {
			return html`<a
			data-slot="generated-image-download"
			href="${src}"
			download="${name}"
			class="${downloadClass}"
		>${DownloadIcon()}${downloadLabel}</a>`;
		}
		if (!ready()) return null;
		return Button({
			variant: "outline",
			size: "sm",
			class: "w-fit",
			dataSlot: "generated-image-download",
			onClick: () => save(src, name),
			children: () => html`${DownloadIcon()}${downloadLabel}`,
		});
	};

	const image = (src: string) =>
		html`${Image({
			src,
			alt: props.alt,
			width: props.width,
			height: props.height,
			unoptimized: true,
			class: () => cn("block", BOX, read(props.imageClass)),
		})}${() => {
			const name = fileName();
			return name === undefined ? null : downloadControl(src, name);
		}}`;

	return html`<div
		data-slot="generated-image"
		class="${() => cn("flex w-fit max-w-full flex-col gap-2", read(props.class))}"
	><span
		data-slot="generated-image-status"
		role="status"
		class="sr-only"
	>${() => (generating() && error() === undefined ? label() : "")}</span>${() => {
		const message = error();
		if (message !== undefined) return failure(message);
		if (generating()) return placeholder();
		const src = source();
		return src === undefined ? null : image(src);
	}}</div>`;
});

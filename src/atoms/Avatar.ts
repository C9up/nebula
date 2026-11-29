/**
 * Avatar — a user's picture, with a fallback when there is none.
 *
 *   Avatar({ children: () => html`
 *     ${AvatarImage({ src: user.photo, alt: user.name })}
 *     ${AvatarFallback({ children: initials })}
 *   ` })
 *
 * As Radix: the `<img>` is rendered only once the picture has loaded, and the
 * fallback shows whenever it has not: while it loads, when it failed, and when
 * there is no `AvatarImage` at all. The server's markup therefore carries the
 * initials, never an empty circle. A picture that usually loads fast can keep
 * the initials from flashing with `AvatarFallback({ delayMs: 600 })`, which
 * holds the fallback back for that long.
 *
 * That is what the context carries: the image reports its own load state up,
 * the fallback reads it, and neither knows the other exists.
 */

import {
	component,
	createContext,
	effect,
	html,
	inject,
	onMount,
	provide,
	signal,
} from "@c9up/aurora";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { type Reactive, read, readOr } from "../lib/props.js";

type LoadState = "absent" | "pending" | "loaded" | "failed";

interface AvatarApi {
	readonly state: () => LoadState;
	setState(next: LoadState): void;
}

const AvatarContext = createContext<AvatarApi>("Avatar");

export interface AvatarProps {
	size?: "sm" | "default" | "lg";
	class?: Reactive<string>;
	children?: Parts;
}

export const Avatar = component<AvatarProps>((props) => {
	// `absent` until an image says otherwise: an avatar with no `AvatarImage`
	// is a fallback-only avatar, and it must not wait for a load that will
	// never happen.
	const state = signal<LoadState>("absent");

	provide<AvatarApi>(AvatarContext, {
		state: () => state(),
		setState: (next) => state(next),
	});

	return html`<span
		data-slot="avatar"
		data-size="${props.size ?? "default"}"
		class="${() =>
			cn(
				"group/avatar relative flex size-8 shrink-0 rounded-full select-none after:absolute after:inset-0 after:rounded-full after:border after:border-border after:mix-blend-darken data-[size=lg]:size-10 data-[size=sm]:size-6 dark:after:mix-blend-lighten",
				read(props.class),
			)}"
	>${props.children?.()}</span>`;
});

export interface AvatarImageProps {
	src?: Reactive<string | undefined>;
	alt?: Reactive<string>;
	/**
	 * Sent with the request for the picture. `"no-referrer"` keeps the page's
	 * URL from a host the picture comes from — a user-supplied avatar URL.
	 */
	referrerPolicy?: ReferrerPolicy;
	crossOrigin?: "anonymous" | "use-credentials";
	class?: Reactive<string>;
}

/**
 * The picture, once it has loaded.
 *
 * As Radix's `useImageLoadingStatus`: the source is preloaded off-document,
 * with its referrer policy and CORS mode, and tried again whenever it
 * changes — a broken avatar replaced by a new upload shows the new one. The
 * `<img>` is rendered only once loaded, so a broken picture is never painted.
 */
export const AvatarImage = component<AvatarImageProps>((props) => {
	const avatar = inject(AvatarContext);

	const source = (): string | undefined => {
		const src = read(props.src);
		return src === undefined || src === "" ? undefined : src;
	};

	// Reported during setup, so the state is right before anything mounts.
	avatar.setState(source() === undefined ? "absent" : "pending");

	onMount(() =>
		effect(() => {
			const src = source();
			if (src === undefined) {
				avatar.setState("absent");
				return;
			}
			avatar.setState("pending");
			// A load still in flight for a source it has moved past must not
			// decide the state of the current one.
			let current = true;
			const settle = (next: LoadState): void => {
				if (current) avatar.setState(next);
			};
			const image = new Image();
			image.addEventListener("load", () => {
				settle(image.naturalWidth > 0 ? "loaded" : "failed");
			});
			image.addEventListener("error", () => settle("failed"));
			if (props.referrerPolicy !== undefined) {
				image.referrerPolicy = props.referrerPolicy;
			}
			image.crossOrigin = props.crossOrigin ?? null;
			image.src = src;
			if (image.complete && image.naturalWidth > 0) settle("loaded");
			return () => {
				current = false;
			};
		}),
	);

	return html`${() =>
		avatar.state() === "loaded"
			? html`<img
					data-slot="avatar-image"
					src="${source}"
					alt="${() => readOr(props.alt, "")}"
					referrerpolicy="${props.referrerPolicy}"
					crossorigin="${props.crossOrigin}"
					class="${() => cn("aspect-square size-full rounded-full object-cover", read(props.class))}"
				/>`
			: null}`;
});

export interface AvatarFallbackProps {
	children?: Slot;
	/**
	 * Wait this many milliseconds before showing the fallback, so a picture
	 * that loads quickly does not flash the initials first. Without it the
	 * fallback shows at once, on the server too.
	 */
	delayMs?: number;
	class?: Reactive<string>;
}

export const AvatarFallback = component<AvatarFallbackProps>((props) => {
	const avatar = inject(AvatarContext);
	// The delay only starts once mounted: the server renders no fallback for
	// a delayed one, as Radix's first render does not.
	const delayed = props.delayMs !== undefined;
	const canRender = signal(!delayed);
	if (delayed) {
		onMount(() => {
			const timer = setTimeout(() => canRender(true), props.delayMs);
			return () => clearTimeout(timer);
		});
	}
	const show = (): boolean => canRender() && avatar.state() !== "loaded";
	return html`${() =>
		show()
			? html`<span
					data-slot="avatar-fallback"
					class="${() =>
						cn(
							"bg-muted text-muted-foreground flex size-full items-center justify-center rounded-full text-sm group-data-[size=sm]/avatar:text-xs",
							read(props.class),
						)}"
				>${slot(props.children)}</span>`
			: null}`;
});

export interface AvatarBadgeProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** A status dot in the corner — online, unread, verified. */
export const AvatarBadge = component<AvatarBadgeProps>(
	(props) => html`<span
		data-slot="avatar-badge"
		class="${() =>
			cn(
				"bg-primary text-primary-foreground ring-background absolute right-0 bottom-0 z-10 inline-flex items-center justify-center rounded-full bg-blend-color ring-2 select-none",
				"group-data-[size=sm]/avatar:size-2 group-data-[size=sm]/avatar:[&>svg]:hidden",
				"group-data-[size=default]/avatar:size-2.5 group-data-[size=default]/avatar:[&>svg]:size-2",
				"group-data-[size=lg]/avatar:size-3 group-data-[size=lg]/avatar:[&>svg]:size-2",
				read(props.class),
			)}"
	>${slot(props.children)}</span>`,
);

export interface AvatarGroupProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** Overlapping avatars, each ringed so the stack reads as separate faces. */
export const AvatarGroup = component<AvatarGroupProps>(
	(props) => html`<div
		data-slot="avatar-group"
		class="${() =>
			cn(
				"group/avatar-group flex -space-x-2 *:data-[slot=avatar]:ring-2 *:data-[slot=avatar]:ring-background",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`,
);

/** The "+3" that closes a group. */
export const AvatarGroupCount = component<AvatarGroupProps>(
	(props) => html`<span
		data-slot="avatar-group-count"
		class="${() =>
			cn(
				"bg-muted text-muted-foreground ring-background relative flex size-8 shrink-0 items-center justify-center rounded-full text-sm ring-2 group-has-data-[size=lg]/avatar-group:size-10 group-has-data-[size=sm]/avatar-group:size-6 [&>svg]:size-4 group-has-data-[size=lg]/avatar-group:[&>svg]:size-5 group-has-data-[size=sm]/avatar-group:[&>svg]:size-3",
				read(props.class),
			)}"
	>${slot(props.children)}</span>`,
);

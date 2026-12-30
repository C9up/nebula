/**
 * WebPreview — a page in a frame, with an address bar, navigation buttons and
 * a console that unfolds: the preview of what a model built.
 *
 *   WebPreview({ defaultUrl: "https://example.com", children: () => html`
 *     ${WebPreviewNavigation({ children: html`
 *       ${WebPreviewNavigationButton({ tooltip: "Back", onClick: back, children: ArrowLeftIcon() })}
 *       ${WebPreviewUrl({})}
 *     ` })}
 *     ${WebPreviewBody({})}
 *     ${WebPreviewConsole({ logs })}
 *   ` })
 *
 * The parts share the address through `WebPreview`'s context, so they go in
 * `() =>`. The address bar loads what is typed on Enter, and only an `http:`
 * or `https:` URL: anything else marks the field invalid and says why.
 *
 * The frame is sandboxed. By default it may run scripts and nothing else: no
 * same origin, so the page cannot reach the host's cookies, storage or DOM;
 * no forms, popups or top navigation. It sends no referrer, and nothing of
 * the host page is posted to it. `sandbox` replaces the default for a page
 * that needs more; adding `allow-same-origin` to `allow-scripts` for a page
 * served from the host's own origin undoes the sandbox entirely.
 *
 * The parts and their props follow Vercel's AI Elements `web-preview.tsx`
 * (https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc.,
 * Apache License 2.0). Changed: the sandbox default, which Vercel's writes as
 * `allow-scripts allow-same-origin allow-forms allow-popups
 * allow-presentation`; the address check; a controlled `url` beside
 * `defaultUrl`; the console's level, written out for a screen reader rather than told by
 * colour alone; the texts, replaceable. Left out: a page given as HTML.
 * Aurora refuses a binding in `srcdoc`, which no escaping makes safe, so a
 * page the model wrote is served at an address, best on another origin.
 */

import {
	component,
	createContext,
	each,
	effect,
	html,
	inject,
	onMount,
	provide,
	ref,
	signal,
	untrack,
} from "@c9up/aurora";
import { Button, type ButtonVariants } from "../atoms/Button.js";
import { inputClasses } from "../atoms/Input.js";
import { type Child, type Parts, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { ChevronDownIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read, readOr } from "../lib/props.js";
import { webHref } from "../lib/url.js";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "../molecules/Collapsible.js";
import { controllable } from "../primitives/controllable.js";
import { Tooltip, TooltipContent, TooltipTrigger } from "./Tooltip.js";

/** What the frame may do by default: run its scripts, in an opaque origin. */
export const WEB_PREVIEW_SANDBOX = "allow-scripts";

interface WebPreviewApi {
	readonly url: () => string;
	setUrl(url: string): void;
}

const WebPreviewContext = createContext<WebPreviewApi>("WebPreview");

export interface WebPreviewProps {
	/** The address loaded first. Default `""`, an empty frame. */
	defaultUrl?: string;
	/** Controlled address. Comes with `onUrlChange`. */
	url?: Reactive<string | undefined>;
	/** Called with the address the reader loads. */
	onUrlChange?: (url: string) => void;
	class?: Reactive<string>;
	/** The navigation, the body and the console, built in `() =>`. */
	children?: Parts;
}

export const WebPreview = component<WebPreviewProps>((props) => {
	const state = controllable<string>({
		value: props.url,
		initial: props.defaultUrl ?? "",
		onChange: props.onUrlChange,
	});
	provide<WebPreviewApi>(WebPreviewContext, {
		url: () => state.current(),
		setUrl: (url) => state.set(url),
	});
	return html`<div
		data-slot="web-preview"
		class="${() =>
			cn(
				"flex size-full min-h-0 flex-col overflow-hidden rounded-lg border bg-card",
				read(props.class),
			)}"
	>${props.children?.()}</div>`;
});

export interface WebPreviewNavigationProps {
	/** The buttons and the address bar. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The bar over the frame. */
export const WebPreviewNavigation = component<WebPreviewNavigationProps>(
	(props) => html`<div
		data-slot="web-preview-navigation"
		class="${() =>
			cn("flex items-center gap-1 border-b p-2", read(props.class))}"
	>${slot(props.children)}</div>`,
);

interface NavigationButtonBase {
	onClick?: (event: MouseEvent) => void;
	disabled?: Reactive<boolean>;
	/** The glyph. */
	children?: Slot;
	/** Default `"ghost"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"icon-sm"`. */
	size?: ButtonVariants["size"];
	class?: Reactive<string>;
}

/**
 * A button of the bar, such as back, forward or reload. Its name is `label`,
 * or the tooltip's text: one of the two is required.
 */
export type WebPreviewNavigationButtonProps = NavigationButtonBase &
	(
		| { tooltip: string; label?: Reactive<string> }
		| { tooltip?: string; label: Reactive<string> }
	);

export const WebPreviewNavigationButton =
	component<WebPreviewNavigationButtonProps>((props) => {
		const button = () =>
			Button({
				dataSlot: "web-preview-navigation-button",
				variant: props.variant ?? "ghost",
				size: props.size ?? "icon-sm",
				label: () => read(props.label) ?? props.tooltip,
				disabled: props.disabled,
				onClick: props.onClick,
				class: () => cn("hover:text-foreground", read(props.class)),
				children: props.children,
			});
		const tooltip = props.tooltip;
		if (tooltip === undefined) return button();
		return Tooltip({
			children: () =>
				html`${TooltipTrigger({ children: button() })}${TooltipContent({
					children: tooltip,
				})}`,
		});
	});

export interface WebPreviewUrlProps {
	/** Controlled text of the field. Left out, it follows the address. */
	value?: Reactive<string>;
	/** Called with the text on every keystroke. */
	onChange?: (value: string, event: Event) => void;
	/** Called on every key, after Enter has loaded the address. */
	onKeyDown?: (event: KeyboardEvent) => void;
	/** The field's name. Default `"Address"`. */
	label?: Reactive<string>;
	/** Default `"Enter URL..."`, as Vercel's. */
	placeholder?: Reactive<string>;
	/**
	 * Said when Enter meets an address that is not `http:` or `https:`.
	 * Default `"Enter an http or https address."`.
	 */
	invalidMessage?: Reactive<string>;
	class?: Reactive<string>;
}

/** The address bar: a field that loads its address on Enter. */
export const WebPreviewUrl = component<WebPreviewUrlProps>((props) => {
	const preview = inject(WebPreviewContext);
	const id = uid("web-preview-url");
	const field = ref<HTMLInputElement>();
	const messageId = uid("web-preview-url-message");
	const invalid = signal(false);

	// No key modifier: the app's `onKeyDown` is called for every key, after
	// Enter has loaded the address.
	const load = (event: KeyboardEvent): void => {
		if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
			const href = webHref(event.target.value.trim());
			invalid(href === undefined);
			if (href !== undefined) {
				event.preventDefault();
				preview.setUrl(href);
			}
		}
		props.onKeyDown?.(event);
	};
	const input = (event: Event): void => {
		invalid(false);
		const target = event.target;
		props.onChange?.(
			target instanceof HTMLInputElement ? target.value : "",
			event,
		);
	};
	const classes = (): string =>
		cn(inputClasses, "h-8 flex-1 text-sm", read(props.class));
	const label = (): string => readOr(props.label, "Address");
	const placeholder = (): string => readOr(props.placeholder, "Enter URL...");
	const ariaInvalid = (): string | undefined =>
		invalid() ? "true" : undefined;
	const message = html`<span
		id="${messageId}"
		data-slot="web-preview-url-message"
		role="status"
		class="sr-only"
	>${() =>
		invalid()
			? readOr(props.invalidMessage, "Enter an http or https address.")
			: ""}</span>`;

	// Controlled: the field shows `value`, as Input does.
	const controlled = props.value;
	if (controlled !== undefined) {
		// What was typed before the script ran is kept by hydration: tell the
		// app, as for any keystroke.
		onMount(() => {
			const input = untrack(field);
			if (
				input?.hasAttribute("value") &&
				input.value !== input.defaultValue &&
				input.value !== untrack(() => readOr(controlled, ""))
			) {
				input.dispatchEvent(new Event("input", { bubbles: true }));
			}
		});
		return html`<input
			ref=${field}
			data-slot="web-preview-url"
			id="${id}"
			type="url"
			autocomplete="off"
			spellcheck="false"
			aria-label="${label}"
			aria-invalid="${ariaInvalid}"
			aria-describedby="${messageId}"
			placeholder="${placeholder}"
			.value="${() => readOr(controlled, "")}"
			class="${classes}"
			@input="${input}"
			@keydown="${load}"
		/>${message}`;
	}

	// Uncontrolled: the server writes the address as the field's `value`
	// attribute, which hydration does not write over what was typed. Once
	// mounted, a new address (back, forward, a link) replaces the text.
	onMount(() => {
		const input = untrack(field);
		if (input === null) return;
		let first = true;
		effect(() => {
			const url = preview.url();
			if (first) {
				first = false;
				return;
			}
			input.value = url;
			invalid(false);
		});
	});

	return html`<input
		ref=${field}
		data-slot="web-preview-url"
		id="${id}"
		type="url"
		autocomplete="off"
		spellcheck="false"
		aria-label="${label}"
		aria-invalid="${ariaInvalid}"
		aria-describedby="${messageId}"
		placeholder="${placeholder}"
		value="${untrack(() => preview.url())}"
		class="${classes}"
		@input="${input}"
		@keydown="${load}"
	/>${message}`;
});

export interface WebPreviewBodyProps {
	/** In place of the address: a page given as a URL. */
	src?: Reactive<string | undefined>;
	/** The frame's name. Default `"Preview"`. */
	title?: Reactive<string>;
	/** The frame's sandbox. Default {@link WEB_PREVIEW_SANDBOX}. */
	sandbox?: Reactive<string>;
	/** The features the frame may use, as `allow`. Default none. */
	allow?: Reactive<string | undefined>;
	/** Over the frame, such as a spinner while the page builds. */
	loading?: Slot;
	/** On the frame. */
	class?: Reactive<string>;
}

/** The frame. Only an `http:` or `https:` address is loaded. */
export const WebPreviewBody = component<WebPreviewBodyProps>((props) => {
	const preview = inject(WebPreviewContext);
	const src = (): string | undefined =>
		webHref(read(props.src) ?? preview.url());
	return html`<div
		data-slot="web-preview-body"
		class="relative min-h-0 flex-1"
	><iframe
		title="${() => readOr(props.title, "Preview")}"
		sandbox="${() => readOr(props.sandbox, WEB_PREVIEW_SANDBOX)}"
		allow="${() => read(props.allow)}"
		referrerpolicy="no-referrer"
		src="${src}"
		class="${() =>
			cn("block size-full border-0 bg-background", read(props.class))}"
	></iframe>${slot(props.loading)}</div>`;
});

/** One line the page wrote to its console. */
export interface WebPreviewLog {
	level: "log" | "warn" | "error";
	message: string;
	timestamp: Date;
}

/** What a screen reader hears before each line. */
export interface WebPreviewLevelLabels {
	log: string;
	warn: string;
	error: string;
}

const LEVEL_LABELS: WebPreviewLevelLabels = {
	log: "Log: ",
	warn: "Warning: ",
	error: "Error: ",
};

const LEVEL_CLASSES: Readonly<Record<WebPreviewLog["level"], string>> = {
	log: "text-foreground",
	warn: "text-yellow-600 dark:text-yellow-500",
	error: "text-destructive",
};

export interface WebPreviewConsoleProps {
	/** The lines, oldest first. */
	logs?: Reactive<readonly WebPreviewLog[]>;
	/** The trigger's text, and the log's name. Default `"Console"`. */
	label?: Reactive<string>;
	/** Shown with no lines. Default `"No console output"`. */
	emptyLabel?: Reactive<string>;
	/** Read before each line, as its colour shows it. */
	levelLabels?: Partial<WebPreviewLevelLabels>;
	/** A line's time. Default `toLocaleTimeString()`. */
	formatTime?: (date: Date) => string;
	/** Open at first. Default `false`. */
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	/** After the lines, inside the panel. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The page's console, folded under a bar at the bottom. */
export const WebPreviewConsole = component<WebPreviewConsoleProps>((props) => {
	const levels = { ...LEVEL_LABELS, ...props.levelLabels };
	const formatTime =
		props.formatTime ?? ((date: Date) => date.toLocaleTimeString());
	const label = (): string => readOr(props.label, "Console");
	// Kept by identity, so a new line is added to the log and the old ones
	// stay as they are: the log reads only what is new.
	const logs = (): readonly WebPreviewLog[] => readOr(props.logs, []);
	const line = (log: WebPreviewLog): Child => html`<div
		data-slot="web-preview-console-line"
		data-level="${log.level}"
		class="${cn("text-xs", LEVEL_CLASSES[log.level])}"
	><span class="sr-only">${levels[log.level]}</span><time
		datetime="${log.timestamp.toISOString()}"
		class="text-muted-foreground"
	>${formatTime(log.timestamp)}</time> ${log.message}</div>`;

	return Collapsible({
		dataSlot: "web-preview-console",
		defaultOpen: props.defaultOpen,
		onOpenChange: props.onOpenChange,
		class: () =>
			cn("border-t bg-muted/50 font-mono text-sm", read(props.class)),
		children: () =>
			html`${CollapsibleTrigger({
				dataSlot: "web-preview-console-trigger",
				class:
					"group/console-trigger flex w-full items-center justify-between p-4 text-left font-medium outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50",
				children: html`${label}${ChevronDownIcon({
					class:
						"size-4 transition-transform duration-200 motion-reduce:transition-none group-data-[state=open]/console-trigger:rotate-180",
				})}`,
			})}${CollapsibleContent({
				dataSlot: "web-preview-console-content",
				class: "px-4 pb-4",
				children: html`<div
					role="log"
					aria-label="${label}"
					class="max-h-48 space-y-1 overflow-y-auto"
				>${() =>
					logs().length === 0
						? html`<p class="text-muted-foreground">${() =>
								readOr(props.emptyLabel, "No console output")}</p>`
						: null}${each(
					logs,
					(log) => log,
					(log) => line(untrack(() => log())),
				)}${slot(props.children)}</div>`,
			})}`,
	});
});

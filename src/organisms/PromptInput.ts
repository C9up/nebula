/**
 * PromptInput — the field the person types into to message the agent.
 *
 *   PromptInput({ onSubmit: ({ text, files }) => send(text, files), children: () => html`
 *     ${PromptInputAttachments({})}
 *     ${PromptInputTextarea({ placeholder: "Ask the agent to change your code..." })}
 *     ${PromptInputFooter({ children: html`
 *       ${PromptInputButton({ label: "Attach files", onClick: openFiles, children: PlusIcon() })}
 *       ${PromptInputSubmit({ status, onStop: stop, class: "ml-auto" })}
 *     ` })}
 *   ` })
 *
 * A `<form>` around an Input Group: a textarea, a row of buttons under it,
 * and the attached files as Attachment chips above it. The form holds the
 * text and the files; the parts read them, so the send button knows when
 * there is nothing to send.
 *
 * - **Keyboard.** Enter sends, Shift+Enter adds a line. Enter while an input
 *   method is composing (Japanese, Chinese…) only ends the composition.
 *   Backspace in an empty field removes the last file.
 * - **Files.** A hidden file input, opened by `openFileDialog()`. Files are
 *   also taken from a paste and from a drop on the form (on the whole page
 *   with `globalDrop`). `accept`, `maxFiles` and `maxFileSize` filter them,
 *   and `onError` says what was left out.
 * - **Sending.** `onSubmit` gets the text and the files. The field and the
 *   files are cleared once it returns, or once its promise resolves; when it
 *   throws or rejects they stay, so the person can try again.
 * - **Before the script.** The form is a classic one until the page is
 *   hydrated: `method="post"` to `action`, the text under the textarea's
 *   `name`, and a send button that is not disabled for an empty field (the
 *   server refuses an empty message with its own reason). Once hydrated,
 *   `onSubmit` takes over.
 *
 * The part names and props follow Vercel's AI Elements (`prompt-input.tsx`,
 * Copyright 2023 Vercel, Inc., Apache License 2.0). Changed here: the parts
 * are aurora components with shadcn's look (round outline and send buttons,
 * `p-3` in the field). Not carried over: `PromptInputProvider` (the form's
 * `value` and `onValueChange` control the text instead), the referenced
 * sources, the screenshot action, and the thin wrappers around Select,
 * HoverCard, Tabs and Command — use nebula's own components in the footer.
 *
 * NAMED DEVIATION — Vercel turns each file into a `data:` URL before calling
 * `onSubmit`. Here `onSubmit` gets the `File` itself, with a `blob:` URL for
 * previews: an upload sends the file as it is, without holding a base64 copy
 * three times its size in memory.
 */

import {
	component,
	createContext,
	each,
	html,
	inject,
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
import { type ButtonVariants, buttonVariants } from "../atoms/Button.js";
import { type Child, type Parts, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import {
	dragHasFiles,
	matchesAccept,
	previewUrl,
	releasePreview,
} from "../lib/files.js";
import {
	ArrowUpIcon,
	FileTextIcon,
	LoaderCircleIcon,
	PaperclipIcon,
	PlusIcon,
	SquareIcon,
	XIcon,
} from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import {
	Attachment,
	AttachmentAction,
	AttachmentActions,
	AttachmentContent,
	AttachmentMedia,
	AttachmentTitle,
} from "../molecules/Attachment.js";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupTextarea,
	inputGroupButtonVariants,
} from "../molecules/InputGroup.js";
import { controllable } from "../primitives/controllable.js";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	type DropdownMenuProps,
	DropdownMenuTrigger,
} from "./DropdownMenu.js";
import { Tooltip, TooltipContent, TooltipTrigger } from "./Tooltip.js";

/** Where the conversation is, as the AI SDK's `ChatStatus` names it. */
export type PromptInputStatus = "ready" | "submitted" | "streaming" | "error";

/** One attached file. */
export interface PromptInputFile {
	readonly id: string;
	readonly file: File;
	readonly filename: string;
	readonly mediaType: string;
	/** A `blob:` URL for a preview. Revoked when the file is removed. */
	readonly url: string;
}

/** What `onSubmit` receives. */
export interface PromptInputMessage {
	readonly text: string;
	readonly files: readonly PromptInputFile[];
}

/** Why some files were not attached. */
export interface PromptInputError {
	readonly code: "max_files" | "max_file_size" | "accept";
	readonly message: string;
}

export interface PromptInputTextInput {
	readonly value: ReadSignal<string>;
	setInput(value: string): void;
	clear(): void;
}

export interface PromptInputAttachmentsApi {
	readonly files: ReadSignal<readonly PromptInputFile[]>;
	add(files: readonly File[] | FileList): void;
	remove(id: string): void;
	clear(): void;
	openFileDialog(): void;
}

export interface PromptInputController {
	readonly textInput: PromptInputTextInput;
	readonly attachments: PromptInputAttachmentsApi;
}

/**
 * What a menu of the field adds to it, for `PromptInputCommands`.
 *
 * @internal Not part of the package's surface.
 */
export interface PromptInputFieldMenu {
	/** Sees a key before the field does, and answers whether it was its own. */
	onKeyDown(event: KeyboardEvent): boolean;
	/** The field's ARIA attributes while the menu is open. */
	autocomplete(): "list" | undefined;
	controls(): string | undefined;
	activeDescendant(): string | undefined;
}

interface PromptInputApi extends PromptInputController {
	readonly menu: Signal<PromptInputFieldMenu | undefined>;
	readonly disabled: () => boolean;
	/** Whether the send button says a reply is generating. */
	readonly generating: () => boolean;
	/** The send button hands over its state; `undefined` when it goes away. */
	setGenerating(generating: (() => boolean) | undefined): void;
}

const PromptInputContext = createContext<PromptInputApi | undefined>(
	"PromptInput",
	undefined,
);

function useApi(part: string): PromptInputApi {
	const api = inject(PromptInputContext);
	if (api === undefined) {
		throw new Error(`${part} must be used within PromptInput.`);
	}
	return api;
}

/**
 * The text and the files of the enclosing `PromptInput`. Call it during a
 * component's setup, inside the form.
 */
export function usePromptInputController(): PromptInputController {
	const api = useApi("usePromptInputController");
	return { textInput: api.textInput, attachments: api.attachments };
}

/** The files of the enclosing `PromptInput`. */
export function usePromptInputAttachments(): PromptInputAttachmentsApi {
	return useApi("usePromptInputAttachments").attachments;
}

/**
 * The way in for a menu of the field.
 *
 * @internal Not part of the package's surface.
 */
export function usePromptInputFieldMenu(part: string): {
	readonly textInput: PromptInputTextInput;
	readonly disabled: () => boolean;
	readonly menu: Signal<PromptInputFieldMenu | undefined>;
} {
	const { textInput, disabled, menu } = useApi(part);
	return { textInput, disabled, menu };
}

export interface PromptInputProps {
	/** Called on send. Return a promise to keep the text until it resolves. */
	onSubmit: (
		message: PromptInputMessage,
		event: SubmitEvent,
	) => void | Promise<void>;
	/**
	 * How the browser posts the form before the page is hydrated, or when its
	 * script fails to load. Default `"post"`: a form with no method is a GET,
	 * and the message would land in the URL, the history and the logs.
	 */
	method?: "post" | "get";
	/** Where that post goes. Left out, it goes to the current page. */
	action?: string;
	/** The text, controlled. */
	value?: Reactive<string | undefined>;
	/** The starting text, uncontrolled. */
	defaultValue?: string;
	onValueChange?: (value: string) => void;
	/** The file types taken, as the file input's `accept`: `"image/*,.pdf"`. */
	accept?: string;
	/** Lets the file dialog pick several files. Default `false`. */
	multiple?: boolean;
	/** How many files the form holds at most. */
	maxFiles?: number;
	/** The largest file taken, in bytes. */
	maxFileSize?: number;
	/** Told when files were left out, and why. */
	onError?: (error: PromptInputError) => void;
	/** Takes files dropped anywhere on the page. Default `false`: the form only. */
	globalDrop?: boolean;
	disabled?: Reactive<boolean>;
	/** The hidden file input's name. Default `"Upload files"`. */
	fileInputLabel?: string;
	/** The parts, in a `() =>`. */
	children?: Parts;
	/** The form's classes. */
	class?: Reactive<string>;
	/** The Input Group's classes. */
	groupClass?: Reactive<string>;
}

export { matchesAccept };

/** The form, the hidden file input and the Input Group. */
export const PromptInput = component<PromptInputProps>((props) => {
	const fileInput = ref<HTMLInputElement>();
	const text = controllable<string>({
		value: props.value,
		initial: props.defaultValue ?? "",
		onChange: props.onValueChange,
	});
	const files = signal<readonly PromptInputFile[]>([]);

	function add(incoming: readonly File[] | FileList): void {
		const list = [...incoming];
		if (list.length === 0) return;
		const accepted = list.filter((file) => matchesAccept(file, props.accept));
		if (accepted.length === 0) {
			props.onError?.({
				code: "accept",
				message: "No files match the accepted types.",
			});
			return;
		}
		const max = props.maxFileSize;
		const sized =
			max === undefined
				? accepted
				: accepted.filter((file) => file.size <= max);
		if (sized.length === 0) {
			props.onError?.({
				code: "max_file_size",
				message: "All files exceed the maximum size.",
			});
			return;
		}
		const current = files();
		const room =
			props.maxFiles === undefined
				? sized.length
				: Math.max(0, props.maxFiles - current.length);
		if (sized.length > room) {
			props.onError?.({
				code: "max_files",
				message: "Too many files. Some were not added.",
			});
		}
		const taken = sized.slice(0, room).map(
			(file): PromptInputFile => ({
				id: uid("prompt-input-file"),
				file,
				filename: file.name,
				mediaType: file.type,
				url: previewUrl(file),
			}),
		);
		if (taken.length > 0) files([...current, ...taken]);
	}

	function remove(id: string): void {
		const found = files().find((file) => file.id === id);
		if (found === undefined) return;
		releasePreview(found.url);
		files(files().filter((file) => file.id !== id));
	}

	function clearFiles(): void {
		for (const file of files()) releasePreview(file.url);
		files([]);
	}

	// Not a signal: read only when Enter is pressed, never bound.
	let generating: (() => boolean) | undefined;
	const api: PromptInputApi = {
		menu: signal<PromptInputFieldMenu | undefined>(undefined),
		disabled: () => read(props.disabled) === true,
		generating: () => generating?.() === true,
		setGenerating: (next) => {
			generating = next;
		},
		textInput: {
			value: text.current,
			setInput: (value) => text.set(value),
			clear: () => text.set(""),
		},
		attachments: {
			files,
			add,
			remove,
			clear: clearFiles,
			openFileDialog: () => untrack(fileInput)?.click(),
		},
	};
	provide<PromptInputApi | undefined>(PromptInputContext, api);

	function onDragOver(event: DragEvent): void {
		if (dragHasFiles(event)) event.preventDefault();
	}
	function onDrop(event: DragEvent): void {
		if (dragHasFiles(event)) event.preventDefault();
		const dropped = event.dataTransfer?.files;
		if (dropped !== undefined && dropped.length > 0) add(dropped);
	}
	// `on` listens in the browser only, and lets go when the form unmounts.
	if (props.globalDrop === true) {
		on("document", "dragover", onDragOver);
		on("document", "drop", onDrop);
	}
	onUnmount(() => {
		for (const file of files()) releasePreview(file.url);
	});

	function onChange(event: Event): void {
		const input = event.currentTarget;
		if (!(input instanceof HTMLInputElement)) return;
		if (input.files !== null) add(input.files);
		// Reset, so picking a file that was just removed fires `change` again.
		input.value = "";
	}

	async function onSubmit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		const message: PromptInputMessage = {
			text: text.current(),
			files: files(),
		};
		try {
			await props.onSubmit(message, event);
		} catch {
			// Kept on failure, so the person can send it again.
			return;
		}
		// What was sent goes; what was typed or added while the promise ran stays.
		if (text.current() === message.text) text.set("");
		const sent = new Set(message.files.map((file) => file.id));
		for (const file of message.files) releasePreview(file.url);
		files(files().filter((file) => !sent.has(file.id)));
	}

	return html`<form
		data-slot="prompt-input"
		method="${props.method ?? "post"}"
		action="${props.action}"
		class="${() => cn("w-full", read(props.class))}"
		@submit="${onSubmit}"
		@dragover="${(event: DragEvent) => {
			if (props.globalDrop !== true) onDragOver(event);
		}}"
		@drop="${(event: DragEvent) => {
			if (props.globalDrop !== true) onDrop(event);
		}}"
	>
		<input
			ref=${fileInput}
			type="file"
			hidden
			tabindex="-1"
			aria-label="${props.fileInputLabel ?? "Upload files"}"
			accept="${props.accept}"
			?multiple="${props.multiple === true}"
			@change="${onChange}"
		/>
		${InputGroup({
			disabled: props.disabled,
			class: props.groupClass,
			children: props.children?.(),
		})}
	</form>`;
});

export interface PromptInputBodyProps {
	children?: Slot;
	class?: Reactive<string>;
}

/**
 * A wrapper that adds no box (`display: contents`), for grouping parts in
 * code. Leave the textarea and the addons as the group's own children when
 * you can: the group's height rules look at its direct children.
 */
export const PromptInputBody = component<PromptInputBodyProps>(
	(props) => html`<div
		data-slot="prompt-input-body"
		class="${() => cn("contents", read(props.class))}"
	>${slot(props.children)}</div>`,
);

export interface PromptInputTextareaProps {
	/** Default `"What would you like to know?"`. */
	placeholder?: Reactive<string>;
	/** The field's accessible name, when no visible label names it. */
	label?: Reactive<string | undefined>;
	/** Default `"message"`, for a native form post. */
	name?: string;
	id?: string;
	disabled?: Reactive<boolean>;
	/** Runs first; `preventDefault()` there skips Enter-to-send. */
	onKeyDown?: (event: KeyboardEvent) => void;
	class?: Reactive<string>;
}

/**
 * The field: an InputGroupTextarea. It grows with its text up to `max-h-48`,
 * then scrolls.
 */
export const PromptInputTextarea = component<PromptInputTextareaProps>(
	(props) => {
		const api = useApi("PromptInputTextarea");
		let composing = false;

		// Written by hand, not with key modifiers: the app's `onKeyDown` sees
		// every key first and may cancel Enter, and the field below takes one
		// handler.
		function onKeyDown(event: KeyboardEvent): void {
			props.onKeyDown?.(event);
			if (event.defaultPrevented) return;
			const field = event.currentTarget;
			if (!(field instanceof HTMLTextAreaElement)) return;
			// Before Enter's own rules: a menu takes Enter on a touch keyboard too.
			if (!composing && api.menu()?.onKeyDown(event) === true) return;
			if (event.key === "Enter") {
				if (composing || event.isComposing || event.shiftKey) return;
				// A touch keyboard has no Shift+Enter: its return key starts a line
				// and the button sends.
				if (globalThis.matchMedia?.("(pointer: coarse)").matches) return;
				event.preventDefault();
				// While a reply generates, Enter sends no second message; the send
				// button says whether there is something to send.
				if (api.generating()) return;
				const form = field.form;
				// The send button is content the app gives the form.
				const submit = form?.querySelector<HTMLButtonElement>(
					"button[type=submit]",
				);
				if (submit?.disabled === true) return;
				form?.requestSubmit();
				return;
			}
			if (event.key === "Backspace" && field.value === "") {
				const last = api.attachments.files().at(-1);
				if (last === undefined) return;
				event.preventDefault();
				api.attachments.remove(last.id);
			}
		}

		function onPaste(event: ClipboardEvent): void {
			const items = event.clipboardData?.items;
			if (items === undefined) return;
			const pasted: File[] = [];
			for (const item of items) {
				if (item.kind !== "file") continue;
				const file = item.getAsFile();
				if (file !== null) pasted.push(file);
			}
			if (pasted.length === 0) return;
			event.preventDefault();
			api.attachments.add(pasted);
		}

		return InputGroupTextarea({
			id: props.id,
			name: props.name ?? "message",
			placeholder: () =>
				read(props.placeholder) ?? "What would you like to know?",
			label: props.label,
			ariaAutocomplete: () => api.menu()?.autocomplete(),
			controls: () => api.menu()?.controls(),
			activeDescendant: () => api.menu()?.activeDescendant(),
			disabled: () => read(props.disabled) === true || api.disabled(),
			value: api.textInput.value,
			class: () => cn("max-h-48 p-3", read(props.class)),
			onInput: (value) => api.textInput.setInput(value),
			onKeyDown,
			onPaste,
			onCompositionStart: () => {
				composing = true;
			},
			onCompositionEnd: () => {
				composing = false;
			},
		});
	},
);

export interface PromptInputAddonProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** The row above the field, for the attached files. */
export const PromptInputHeader = component<PromptInputAddonProps>((props) =>
	InputGroupAddon({
		align: "block-start",
		class: () => cn("flex-wrap", read(props.class)),
		children: props.children,
	}),
);

/** The row under the field: the buttons. */
export const PromptInputFooter = component<PromptInputAddonProps>((props) =>
	InputGroupAddon({
		align: "block-end",
		class: props.class,
		children: props.children,
	}),
);

/** A cluster of buttons in the footer. */
export const PromptInputTools = component<PromptInputAddonProps>(
	(props) => html`<div
		data-slot="prompt-input-tools"
		class="${() => cn("flex min-w-0 items-center gap-1", read(props.class))}"
	>${slot(props.children)}</div>`,
);

export interface PromptInputAttachmentsProps {
	/** Draws one file. Default: a small Attachment chip with a remove button. */
	children?: (file: () => PromptInputFile) => Child;
	/** The remove button's name. Default `"Remove <name>"`. */
	removeLabel?: (name: string) => string;
	class?: Reactive<string>;
}

/**
 * The attached files, in the header row. With no file the row is not
 * rendered, so the field does not grow an empty band.
 */
export const PromptInputAttachments = component<PromptInputAttachmentsProps>(
	(props) => {
		const api = useApi("PromptInputAttachments");
		const files = api.attachments.files;
		const chip = (file: () => PromptInputFile): Child => {
			const current = file();
			const image =
				current.mediaType.startsWith("image/") && current.url !== "";
			return Attachment({
				size: "sm",
				children: html`
					${
						image
							? AttachmentMedia({
									variant: "image",
									children: html`<img src="${current.url}" alt="" />`,
								})
							: AttachmentMedia({ children: FileTextIcon() })
					}
					${AttachmentContent({
						children: AttachmentTitle({ children: current.filename }),
					})}
					${AttachmentActions({
						children: AttachmentAction({
							label:
								props.removeLabel?.(current.filename) ??
								`Remove ${current.filename}`,
							onClick: () => api.attachments.remove(current.id),
							children: XIcon(),
						}),
					})}
				`,
			});
		};
		const list = each(files, (file) => file.id, props.children ?? chip);
		return html`${() =>
			files().length === 0
				? null
				: PromptInputHeader({ class: props.class, children: list })}`;
	},
);

export interface PromptInputTooltip {
	content: Child;
	/** A key hint after the text, muted. */
	shortcut?: string;
	side?: "top" | "right" | "bottom" | "left";
}

export interface PromptInputButtonProps {
	children?: Slot;
	/** Sets `aria-label`. Required for an icon-only button. */
	label?: Reactive<string | undefined>;
	/** A tooltip on the button, on top unless `side` says otherwise. */
	tooltip?: string | PromptInputTooltip;
	/** Default `"ghost"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"icon-sm"`; `"sm"` for a button with text. */
	size?: ButtonVariants["size"];
	disabled?: Reactive<boolean>;
	onClick?: (event: MouseEvent) => void;
	class?: Reactive<string>;
}

/** A button in the footer, with an optional tooltip. */
export const PromptInputButton = component<PromptInputButtonProps>((props) => {
	const button = InputGroupButton({
		variant: props.variant ?? "ghost",
		size: props.size ?? "icon-sm",
		label: props.label,
		disabled: props.disabled,
		onClick: props.onClick,
		class: props.class,
		children: props.children,
	});
	const tooltip = props.tooltip;
	if (tooltip === undefined) return button;
	const content: PromptInputTooltip =
		typeof tooltip === "string" ? { content: tooltip } : tooltip;
	return Tooltip({
		children: () => html`
			${TooltipTrigger({ children: button })}
			${TooltipContent({
				side: content.side ?? "top",
				children: html`${content.content}${
					content.shortcut === undefined
						? null
						: html`<span class="ml-2 text-muted-foreground">${content.shortcut}</span>`
				}`,
			})}
		`,
	});
});

/** The menu of extra actions — add files, search the web… */
export const PromptInputActionMenu = component<DropdownMenuProps>((props) =>
	DropdownMenu(props),
);

export interface PromptInputActionMenuTriggerProps {
	/** Replaces the plus icon. */
	children?: Slot;
	/** The button's name (`aria-label`). Default `"Add context"`. */
	label?: string;
	/** Default `"outline"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"icon-sm"`. */
	size?: "xs" | "sm" | "icon-xs" | "icon-sm";
	/** Merged after `rounded-full`. */
	class?: Reactive<string>;
}

/** The round plus button that opens the action menu. */
export const PromptInputActionMenuTrigger =
	component<PromptInputActionMenuTriggerProps>((props) =>
		DropdownMenuTrigger({
			label: props.label ?? "Add context",
			class: () =>
				cn(
					buttonVariants({ variant: props.variant ?? "outline" }),
					inputGroupButtonVariants({ size: props.size ?? "icon-sm" }),
					"rounded-full",
					read(props.class),
				),
			children: props.children ?? (() => PlusIcon()),
		}),
	);

export interface PromptInputActionMenuContentProps {
	children?: Parts;
	/** Default `"start"`. */
	align?: "start" | "center" | "end";
	/** Default `"top"`: the field usually sits at the bottom of the page. */
	side?: "top" | "right" | "bottom" | "left";
	class?: Reactive<string>;
}

/** The action menu's panel. */
export const PromptInputActionMenuContent =
	component<PromptInputActionMenuContentProps>((props) =>
		DropdownMenuContent({
			align: props.align ?? "start",
			side: props.side ?? "top",
			class: props.class,
			children: props.children,
		}),
	);

/** One action in the menu. */
export const PromptInputActionMenuItem = DropdownMenuItem;

export interface PromptInputActionAddAttachmentsProps {
	/** Default `"Add photos or files"`. */
	label?: Slot;
}

/** The menu row that opens the file dialog. */
export const PromptInputActionAddAttachments =
	component<PromptInputActionAddAttachmentsProps>((props) => {
		const api = useApi("PromptInputActionAddAttachments");
		return DropdownMenuItem({
			onSelect: () => api.attachments.openFileDialog(),
			children: html`${PaperclipIcon()}${slot(props.label ?? "Add photos or files")}`,
		});
	});

export interface PromptInputSubmitProps {
	/** The conversation's state; it picks the icon and the button's job. */
	status?: Reactive<PromptInputStatus | undefined>;
	/** Called instead of sending while a reply is generating. */
	onStop?: () => void;
	/**
	 * Left out: disabled while there is neither text nor a file, and never
	 * while it is the stop button. That check waits for the script: rendered
	 * on the server, the button is enabled, so the form can be posted before
	 * hydration (the field's text is not known there until the person types).
	 */
	disabled?: Reactive<boolean>;
	/** The hidden name while idle. Default `"Send"`. */
	label?: string;
	/** The hidden name while generating. Default `"Stop"`. */
	stopLabel?: string;
	/** Default `"default"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"icon-sm"`. */
	size?: "xs" | "sm" | "icon-xs" | "icon-sm";
	/** Replaces the icon. */
	children?: Slot;
	/** Merged after `rounded-full`. */
	class?: Reactive<string>;
}

/**
 * The send button, an InputGroupButton. While a reply is generating and
 * `onStop` is given, it is the stop button: a `type="button"` whose click
 * stops, and does not send.
 */
export const PromptInputSubmit = component<PromptInputSubmitProps>((props) => {
	const api = useApi("PromptInputSubmit");
	const status = (): PromptInputStatus => read(props.status) ?? "ready";
	const generating = (): boolean =>
		status() === "submitted" || status() === "streaming";
	const stops = (): boolean => generating() && props.onStop !== undefined;
	api.setGenerating(generating);
	onUnmount(() => api.setGenerating(undefined));
	// False on the server and during hydration, where onMount has not run.
	const mounted = signal(false);
	onMount(() => mounted(true));
	const disabled = (): boolean => {
		if (api.disabled()) return true;
		if (props.disabled !== undefined) return read(props.disabled) === true;
		if (stops()) return false;
		if (!mounted()) return false;
		return (
			api.textInput.value().trim() === "" &&
			api.attachments.files().length === 0
		);
	};
	const icon = (): Child => {
		switch (status()) {
			case "submitted":
				return LoaderCircleIcon({ class: "animate-spin" });
			case "streaming":
				return SquareIcon({ class: "fill-current" });
			case "error":
				return XIcon();
			default:
				return ArrowUpIcon();
		}
	};
	function onClick(): void {
		if (stops()) props.onStop?.();
	}
	return InputGroupButton({
		type: () => (stops() ? "button" : "submit"),
		variant: props.variant ?? "default",
		size: props.size ?? "icon-sm",
		label: () =>
			generating() ? (props.stopLabel ?? "Stop") : (props.label ?? "Send"),
		disabled,
		onClick,
		class: () => cn("rounded-full", read(props.class)),
		children: props.children ?? icon,
	});
});

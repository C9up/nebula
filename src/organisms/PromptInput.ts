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
	onMount,
	onUnmount,
	provide,
	type ReadSignal,
	signal,
} from "@c9up/aurora";
import { type ButtonVariants, buttonVariants } from "../atoms/Button.js";
import { textareaClasses } from "../atoms/Textarea.js";
import { type Child, type Parts, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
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
	inputGroupButtonVariants,
	inputGroupControlClasses,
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

interface PromptInputApi extends PromptInputController {
	readonly disabled: () => boolean;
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

export interface PromptInputProps {
	/** Called on send. Return a promise to keep the text until it resolves. */
	onSubmit: (
		message: PromptInputMessage,
		event: SubmitEvent,
	) => void | Promise<void>;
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

/** Whether a file matches an `accept` list: MIME types, `type/*`, `.ext`. */
export function matchesAccept(file: File, accept: string | undefined): boolean {
	if (accept === undefined || accept.trim() === "") return true;
	const name = file.name.toLowerCase();
	return accept
		.split(",")
		.map((pattern) => pattern.trim().toLowerCase())
		.filter((pattern) => pattern !== "")
		.some((pattern) => {
			if (pattern.startsWith(".")) return name.endsWith(pattern);
			if (pattern.endsWith("/*")) {
				return file.type.toLowerCase().startsWith(pattern.slice(0, -1));
			}
			return file.type.toLowerCase() === pattern;
		});
}

function dropHasFiles(event: DragEvent): boolean {
	return event.dataTransfer?.types.includes("Files") === true;
}

/** A preview URL, or `""` where there is none (on the server, in tests). */
function blobUrl(file: File): string {
	if (typeof URL.createObjectURL !== "function") return "";
	try {
		return URL.createObjectURL(file);
	} catch {
		return "";
	}
}

function revoke(url: string): void {
	if (url !== "" && typeof URL.revokeObjectURL === "function") {
		URL.revokeObjectURL(url);
	}
}

/** The form, the hidden file input and the Input Group. */
export const PromptInput = component<PromptInputProps>((props) => {
	const fileInputId = uid("prompt-input-files");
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
				url: blobUrl(file),
			}),
		);
		if (taken.length > 0) files([...current, ...taken]);
	}

	function remove(id: string): void {
		const found = files().find((file) => file.id === id);
		if (found === undefined) return;
		revoke(found.url);
		files(files().filter((file) => file.id !== id));
	}

	function clearFiles(): void {
		for (const file of files()) revoke(file.url);
		files([]);
	}

	const api: PromptInputApi = {
		disabled: () => read(props.disabled) === true,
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
			openFileDialog: () => document.getElementById(fileInputId)?.click(),
		},
	};
	provide<PromptInputApi | undefined>(PromptInputContext, api);

	function onDragOver(event: DragEvent): void {
		if (dropHasFiles(event)) event.preventDefault();
	}
	function onDrop(event: DragEvent): void {
		if (dropHasFiles(event)) event.preventDefault();
		const dropped = event.dataTransfer?.files;
		if (dropped !== undefined && dropped.length > 0) add(dropped);
	}
	onMount(() => {
		if (props.globalDrop !== true) return;
		document.addEventListener("dragover", onDragOver);
		document.addEventListener("drop", onDrop);
	});
	onUnmount(() => {
		document.removeEventListener("dragover", onDragOver);
		document.removeEventListener("drop", onDrop);
		for (const file of files()) revoke(file.url);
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
		text.set("");
		// The files sent are revoked; a file added while the promise ran stays.
		const sent = new Set(message.files.map((file) => file.id));
		for (const file of message.files) revoke(file.url);
		files(files().filter((file) => !sent.has(file.id)));
	}

	return html`<form
		data-slot="prompt-input"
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
			id="${fileInputId}"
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
			// NAMED DEVIATION — nova's group dims itself `has-disabled:`, so any
			// disabled button in it — the send button, while the field is
			// empty — greyed the whole field. Here only a disabled field dims
			// it; the `disabled` prop still dims it through `data-disabled`.
			class: () =>
				cn(
					"has-disabled:bg-transparent has-disabled:opacity-100 dark:has-disabled:bg-input/30 has-[[data-slot=input-group-control]:disabled]:bg-input/50 has-[[data-slot=input-group-control]:disabled]:opacity-50 dark:has-[[data-slot=input-group-control]:disabled]:bg-input/80",
					read(props.groupClass),
				),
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
 * The field. It grows with its text up to `max-h-48`, then scrolls.
 *
 * Its own `<textarea>`, with InputGroupTextarea's classes and slot: nebula's
 * Textarea takes no keyboard, paste or composition handler, and the field
 * needs all three.
 */
export const PromptInputTextarea = component<PromptInputTextareaProps>(
	(props) => {
		const api = useApi("PromptInputTextarea");
		let composing = false;

		function onKeyDown(event: KeyboardEvent): void {
			props.onKeyDown?.(event);
			if (event.defaultPrevented) return;
			const field = event.currentTarget;
			if (!(field instanceof HTMLTextAreaElement)) return;
			if (event.key === "Enter") {
				if (composing || event.isComposing || event.shiftKey) return;
				event.preventDefault();
				const form = field.form;
				const submit = form?.querySelector<HTMLButtonElement>(
					"button[type=submit]",
				);
				// The send button says whether there is something to send, and
				// while a reply streams it is the stop button: Enter sends
				// neither an empty message nor a second one.
				if (submit?.disabled === true) return;
				if (submit?.dataset.generating === "true") return;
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

		return html`<textarea
			data-slot="input-group-control"
			id="${props.id}"
			name="${props.name ?? "message"}"
			placeholder="${() => read(props.placeholder) ?? "What would you like to know?"}"
			aria-label="${() => read(props.label)}"
			?disabled="${() => read(props.disabled) === true || api.disabled()}"
			.value="${() => api.textInput.value()}"
			class="${() =>
				cn(
					textareaClasses,
					inputGroupControlClasses,
					"max-h-48 resize-none p-3",
					read(props.class),
				)}"
			@input="${(event: Event) => {
				const field = event.currentTarget;
				if (field instanceof HTMLTextAreaElement) {
					api.textInput.setInput(field.value);
				}
			}}"
			@keydown="${onKeyDown}"
			@paste="${onPaste}"
			@compositionstart="${() => {
				composing = true;
			}}"
			@compositionend="${() => {
				composing = false;
			}}"
		></textarea>`;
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
	/** The button's hidden name. Default `"Add context"`. */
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
			class: () =>
				cn(
					buttonVariants({ variant: props.variant ?? "outline" }),
					inputGroupButtonVariants({ size: props.size ?? "icon-sm" }),
					"rounded-full",
					read(props.class),
				),
			children: html`${props.children === undefined ? PlusIcon() : slot(props.children)}<span
				class="sr-only"
			>${props.label ?? "Add context"}</span>`,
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
	 * while it is the stop button.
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
 * The send button. While a reply is generating and `onStop` is given, it is
 * the stop button: a click stops, and does not send.
 *
 * Its own `<button>` with InputGroupButton's classes: its job, and so its
 * name and its `data-status`, change with `status`, which InputGroupButton's
 * fixed props cannot follow.
 */
export const PromptInputSubmit = component<PromptInputSubmitProps>((props) => {
	const api = useApi("PromptInputSubmit");
	const variant = props.variant ?? "default";
	const size = props.size ?? "icon-sm";
	const status = (): PromptInputStatus => read(props.status) ?? "ready";
	const generating = (): boolean =>
		status() === "submitted" || status() === "streaming";
	const stops = (): boolean => generating() && props.onStop !== undefined;
	const disabled = (): boolean => {
		if (api.disabled()) return true;
		if (props.disabled !== undefined) return read(props.disabled) === true;
		if (stops()) return false;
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
	function onClick(event: MouseEvent): void {
		if (!stops()) return;
		// A submit button's click sends the form; cancelled, it only stops.
		event.preventDefault();
		props.onStop?.();
	}
	return html`<button
		type="submit"
		data-slot="button"
		data-variant="${variant}"
		data-size="${size}"
		data-status="${status}"
		data-generating="${() => (generating() ? "true" : "false")}"
		aria-label="${() => (generating() ? (props.stopLabel ?? "Stop") : (props.label ?? "Send"))}"
		?disabled="${disabled}"
		class="${() =>
			cn(
				buttonVariants({ variant }),
				inputGroupButtonVariants({ size }),
				"rounded-full",
				read(props.class),
			)}"
		@click="${onClick}"
	>${props.children === undefined ? icon : slot(props.children)}</button>`;
});

/**
 * FileDropzone — a field that takes files, dropped on it or picked in the
 * file dialog, and lists them as Attachment chips.
 *
 *   const ids = fieldIds()
 *   const error = signal<string | undefined>(undefined)
 *   Field({ ids, invalid: () => error() !== undefined, children: () => html`
 *     ${FieldLabel({ children: "Attachments" })}
 *     ${FileDropzone({
 *       id: ids.control,
 *       name: "attachments",
 *       describedBy: ids.describedBy,
 *       accept: "image/*,.pdf",
 *       multiple: true,
 *       maxSize: 10 * 1024 * 1024,
 *       onError: (rejected) => error(rejected?.message),
 *     })}
 *     ${FieldError({ children: error })}
 *   ` })
 *
 * The control is a real `<input type="file">`, named and reached with Tab like
 * any field. The zone is drawn around it; once the script runs, the input is
 * laid over the whole zone, transparent, so a click anywhere opens the dialog
 * and the keyboard opens it with Space or Enter, as the native input does.
 *
 * - **Before the script.** The server renders the input visible, in the zone,
 *   with its own "Choose files" button and the names it holds: a person who
 *   picks (or drops on it) before hydration sees what they chose, and the
 *   form posts the files. The form needs `enctype="multipart/form-data"`.
 *   Files chosen that early are taken into the list on mount.
 * - **Without `upload`.** The files go with the form. The input's own list is
 *   rewritten after every change (a `DataTransfer`), so it holds exactly the
 *   files shown: those picked in several goes and dropped, minus the ones
 *   refused or removed.
 * - **With `upload`.** Each file is sent as soon as it is taken, with a
 *   progress bar, a cancel button while it runs and a retry button when it
 *   fails. Once hydrated the file input loses its `name`, so the files are not
 *   posted a second time; a string `upload` resolves to (an id, a URL) is
 *   posted instead, in a hidden input under that `name`.
 * - **Refusals.** `accept`, `maxSize` and `maxFiles` are checked on every file,
 *   dropped or picked — the dialog filters by `accept`, a drop does not. The
 *   message goes to `onError`, for the `Field`'s `FieldError`; without
 *   `onError`, the dropzone shows it under itself.
 * - **Announcements.** A polite live region says when files are added or
 *   removed and when an upload ends or fails. A refusal is announced by the
 *   error's own `role="alert"`.
 *
 * Without `multiple`, the dropzone holds one file and a new one replaces it,
 * as the native input does.
 */

import {
	component,
	each,
	html,
	onMount,
	onUnmount,
	type Signal,
	signal,
	type TemplateResult,
} from "@c9up/aurora";
import { Progress } from "../atoms/Progress.js";
import { type Child, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import {
	dragHasFiles,
	matchesAccept,
	previewUrl,
	releasePreview,
} from "../lib/files.js";
import { FileTextIcon, RotateCwIcon, XIcon } from "../lib/icons.js";
import { byId, uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import {
	Attachment,
	AttachmentAction,
	AttachmentActions,
	AttachmentContent,
	AttachmentDescription,
	AttachmentMedia,
	AttachmentTitle,
	formatBytes,
} from "../molecules/Attachment.js";
import { platform } from "../primitives/platform.js";

/** Where one file is: waiting for the form, uploading, sent, or failed. */
export type FileDropzoneStatus = "idle" | "uploading" | "done" | "error";

/** What `upload` receives beside the file. */
export interface FileDropzoneUploadOptions {
	/** Aborted when the person cancels or removes the file. */
	readonly signal: AbortSignal;
	/** Reports how far the upload is, from `0` to `1`. */
	onProgress(fraction: number): void;
}

/**
 * Sends one file. A string it resolves to is posted with the form under the
 * dropzone's `name`; a rejection marks the file failed, with the error's
 * message.
 */
export type FileDropzoneUpload = (
	file: File,
	options: FileDropzoneUploadOptions,
) => Promise<unknown>;

/** Why a file was left out. */
export type FileDropzoneRejectionCode = "accept" | "max_size" | "max_files";

export interface FileDropzoneRejection {
	readonly file: File;
	readonly code: FileDropzoneRejectionCode;
}

/** The files left out by one drop or one pick, and the message saying why. */
export interface FileDropzoneError {
	readonly message: string;
	readonly rejections: readonly FileDropzoneRejection[];
}

/** Every text the dropzone writes or announces, for another language. */
export interface FileDropzoneLabels {
	/** In the zone. Default `"Drag files here, or click to browse"`. */
	prompt: string;
	/** In the zone while files are dragged over it. Default `"Drop files here"`. */
	dropping: string;
	/** A file's remove button. Default `"Remove <name>"`. */
	remove: (name: string) => string;
	/** An uploading file's cancel button. Default `"Cancel upload of <name>"`. */
	cancel: (name: string) => string;
	/** A failed file's retry button. Default `"Retry <name>"`. */
	retry: (name: string) => string;
	/** Under an uploading file; `null` before any progress. Default `"Uploading… 42%"`. */
	uploading: (percent: number | null) => string;
	/** A failure whose error carries no message. Default `"Upload failed"`. */
	uploadFailed: string;
	/** Announced. Default `"Added <name>"`, or `"Added 3 files"`. */
	added: (names: readonly string[]) => string;
	/** Announced. Default `"Removed <name>"`. */
	removed: (name: string) => string;
	/** Announced. Default `"<name> uploaded"`. */
	uploaded: (name: string) => string;
	/** Announced. Default `"Could not upload <name>: <message>"`. */
	failed: (name: string, message: string) => string;
	/** Files of a type not in `accept`. */
	rejectedType: (names: readonly string[]) => string;
	/** Files over `maxSize`, written by `formatSize`. */
	rejectedSize: (names: readonly string[], max: string) => string;
	/** Files beyond `maxFiles`. */
	rejectedCount: (max: number) => string;
}

function defaultLabels(multiple: boolean): FileDropzoneLabels {
	return {
		prompt: multiple
			? "Drag files here, or click to browse"
			: "Drag a file here, or click to browse",
		dropping: multiple ? "Drop files here" : "Drop the file here",
		remove: (name) => `Remove ${name}`,
		cancel: (name) => `Cancel upload of ${name}`,
		retry: (name) => `Retry ${name}`,
		uploading: (percent) =>
			percent === null ? "Uploading…" : `Uploading… ${percent}%`,
		uploadFailed: "Upload failed",
		added: (names) =>
			names.length === 1 ? `Added ${names[0]}` : `Added ${names.length} files`,
		removed: (name) => `Removed ${name}`,
		uploaded: (name) => `${name} uploaded`,
		failed: (name, message) => `Could not upload ${name}: ${message}`,
		rejectedType: (names) =>
			names.length === 1
				? `${names[0]} is not an accepted file type.`
				: `${names.length} files are not of an accepted type.`,
		rejectedSize: (names, max) =>
			names.length === 1
				? `${names[0]} is larger than ${max}.`
				: `${names.length} files are larger than ${max}.`,
		rejectedCount: (max) =>
			max === 1
				? "Only one file can be added."
				: `At most ${max} files can be added.`,
	};
}

export interface FileDropzoneProps {
	/** The file input's id. In a `Field`, pass `ids.control`. */
	id?: string;
	/** The file input's name; with `upload`, the name the results post under. */
	name?: string;
	/** The file types taken, as the input's `accept`: `"image/*,.pdf"`. */
	accept?: string;
	/** Takes several files. Default `false`: one file, replaced by the next. */
	multiple?: boolean;
	/** The largest file taken, in bytes. */
	maxSize?: number;
	/** How many files it holds at most, with `multiple`. */
	maxFiles?: number;
	/** Sends each file as it is taken. Without it, the files go with the form. */
	upload?: FileDropzoneUpload;
	disabled?: Reactive<boolean>;
	/** Sets the input's `required`. Put `required` on the `Field` too, for its mark. */
	required?: boolean;
	/** Renders `aria-invalid` and colours the zone. */
	invalid?: Reactive<boolean>;
	/** Names the elements describing the field: a `Field`'s `ids.describedBy`. */
	describedBy?: Reactive<string | undefined>;
	/** The input's accessible name, when no `FieldLabel` names it. */
	label?: Reactive<string | undefined>;
	/** A line under the prompt: the types and the size taken. */
	description?: Slot;
	/** The glyph in the zone. Default an upload arrow. */
	icon?: Slot;
	/** Told when files are left out, and with `undefined` once that is over. */
	onError?: (error: FileDropzoneError | undefined) => void;
	/** Told the files held, after every addition or removal. */
	onValueChange?: (files: readonly File[]) => void;
	/** Writes a size. Default `formatBytes`. */
	formatSize?: (bytes: number) => string;
	labels?: Partial<FileDropzoneLabels>;
	/** The root's classes. */
	class?: Reactive<string>;
	/** The zone's classes. */
	zoneClass?: Reactive<string>;
}

/** One file in the list. Its status and progress move; the rest is fixed. */
interface Entry {
	readonly id: string;
	readonly file: File;
	/** A `blob:` preview for an image, `""` otherwise. */
	readonly url: string;
	readonly status: Signal<FileDropzoneStatus>;
	/** `0`–`100`, or `null` before the upload reports any progress. */
	readonly progress: Signal<number | null>;
	readonly error: Signal<string>;
	readonly result: Signal<string | undefined>;
	controller: AbortController | undefined;
}

/** The zone around the input. */
export const fileDropzoneZoneClasses =
	"relative flex min-h-32 w-full min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-input bg-transparent px-6 py-8 text-center text-sm transition-colors has-[input:focus-visible]:border-ring has-[input:focus-visible]:ring-3 has-[input:focus-visible]:ring-ring/50 data-[enhanced=true]:hover:bg-muted/50 data-[dragging=true]:border-primary data-[dragging=true]:bg-primary/5 data-[invalid=true]:border-destructive data-[invalid=true]:has-[input:focus-visible]:ring-destructive/20 data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-50 dark:bg-input/30 dark:data-[invalid=true]:border-destructive/50";

/** The input before the script: in the zone, with its own button. */
const nativeInputClasses =
	"relative z-10 mt-2 max-w-full min-w-0 text-sm text-muted-foreground outline-none file:mr-3 file:inline-flex file:h-7 file:cursor-pointer file:rounded-md file:border file:border-input file:bg-background file:px-2.5 file:text-sm file:font-medium file:text-foreground disabled:cursor-not-allowed";

/** The input once hydrated: over the whole zone, transparent. */
const overlayInputClasses =
	"absolute inset-0 z-10 size-full cursor-pointer opacity-0 outline-none disabled:cursor-not-allowed";

/** Lucide's `upload`. */
const UploadGlyph = (): TemplateResult =>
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
	><path d="M12 3v12" /><path d="m17 8-5-5-5 5" /><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /></svg>`;

export const FileDropzone = component<FileDropzoneProps>((props) => {
	const inputId = props.id ?? uid("file-dropzone");
	const promptId = `${inputId}-prompt`;
	const descriptionId = `${inputId}-description`;
	const errorId = `${inputId}-error`;
	const multiple = props.multiple === true;
	const maxFiles = multiple ? props.maxFiles : 1;
	const upload = props.upload;
	const labels: FileDropzoneLabels = {
		...defaultLabels(multiple),
		...props.labels,
	};
	const formatSize =
		props.formatSize ?? ((bytes: number): string => formatBytes(bytes));
	// Without `onError`, nobody else shows a refusal: the dropzone does.
	const ownsError = props.onError === undefined;

	const entries = signal<readonly Entry[]>([]);
	const mounted = signal(false);
	const dragging = signal(false);
	const error = signal<string | undefined>(undefined);
	const announcement = signal("");

	const disabled = (): boolean => read(props.disabled) === true;
	const invalid = (): boolean =>
		read(props.invalid) === true || (ownsError && error() !== undefined);

	// Where there is no DOM there is no file input: a button over the zone asks
	// the place for files.
	const { layers } = platform();

	async function pick(): Promise<void> {
		try {
			const picked = await layers?.pickFiles?.({
				accept: props.accept,
				multiple,
			});
			if (picked !== undefined && picked.length > 0) add(picked);
		} catch (thrown) {
			const message = thrown instanceof Error ? thrown.message : String(thrown);
			report({ message, rejections: [] });
		}
	}

	function focusField(): void {
		if (layers !== null) platform().focus(inputId);
		else input()?.focus();
	}

	function input(): HTMLInputElement | null {
		if (layers !== null) return null;
		const element = byId(inputId);
		return element instanceof HTMLInputElement ? element : null;
	}

	function announce(text: string): void {
		// The same words twice in a row would not change the region, and would
		// not be read again: a no-break space tells them apart.
		announcement(announcement() === text ? `${text} ` : text);
	}

	function report(next: FileDropzoneError | undefined): void {
		if (next === undefined && error() === undefined) return;
		error(next?.message);
		props.onError?.(next);
	}

	/** Without `upload`, the input holds exactly the files shown. */
	function syncInput(): void {
		if (upload !== undefined || typeof DataTransfer !== "function") return;
		const element = input();
		if (element === null) return;
		try {
			const transfer = new DataTransfer();
			for (const entry of entries()) transfer.items.add(entry.file);
			element.files = transfer.files;
		} catch {
			// A browser that will not set `files` keeps the last pick.
		}
	}

	function changed(): void {
		syncInput();
		props.onValueChange?.(entries().map((entry) => entry.file));
	}

	function refusal(rejections: readonly FileDropzoneRejection[]): string {
		const names = (code: FileDropzoneRejectionCode): string[] =>
			rejections
				.filter((rejection) => rejection.code === code)
				.map((rejection) => rejection.file.name);
		const parts: string[] = [];
		const type = names("accept");
		if (type.length > 0) parts.push(labels.rejectedType(type));
		const size = names("max_size");
		if (size.length > 0 && props.maxSize !== undefined) {
			parts.push(labels.rejectedSize(size, formatSize(props.maxSize)));
		}
		if (names("max_files").length > 0 && maxFiles !== undefined) {
			parts.push(labels.rejectedCount(maxFiles));
		}
		return parts.join(" ");
	}

	function discard(entry: Entry): void {
		entry.controller?.abort();
		entry.controller = undefined;
		releasePreview(entry.url);
	}

	async function send(
		entry: Entry,
		controller: AbortController,
	): Promise<void> {
		if (upload === undefined) return;
		const current = (): boolean =>
			entry.controller === controller && !controller.signal.aborted;
		try {
			const result = await upload(entry.file, {
				signal: controller.signal,
				onProgress: (fraction) => {
					if (!current() || !Number.isFinite(fraction)) return;
					entry.progress(Math.round(Math.min(Math.max(fraction, 0), 1) * 100));
				},
			});
			if (!current()) return;
			entry.controller = undefined;
			entry.result(typeof result === "string" ? result : undefined);
			entry.progress(100);
			entry.status("done");
			announce(labels.uploaded(entry.file.name));
		} catch (thrown) {
			if (!current()) return;
			entry.controller = undefined;
			const message =
				thrown instanceof Error && thrown.message !== ""
					? thrown.message
					: labels.uploadFailed;
			entry.error(message);
			entry.status("error");
			announce(labels.failed(entry.file.name, message));
		}
	}

	function start(entry: Entry): void {
		if (upload === undefined) return;
		const controller = new AbortController();
		entry.controller = controller;
		entry.progress(null);
		entry.error("");
		entry.status("uploading");
		void send(entry, controller);
	}

	function add(incoming: readonly File[]): void {
		if (incoming.length === 0) {
			// A dialog closed without a pick may have emptied the input.
			syncInput();
			return;
		}
		const rejections: FileDropzoneRejection[] = [];
		const fitting: File[] = [];
		for (const file of incoming) {
			if (!matchesAccept(file, props.accept)) {
				rejections.push({ file, code: "accept" });
			} else if (props.maxSize !== undefined && file.size > props.maxSize) {
				rejections.push({ file, code: "max_size" });
			} else {
				fitting.push(file);
			}
		}
		let kept = entries();
		if (!multiple && fitting.length > 0) {
			// One file at a time: the new one replaces the old, as in the input.
			for (const entry of kept) discard(entry);
			kept = [];
		}
		const room =
			maxFiles === undefined
				? fitting.length
				: Math.max(0, maxFiles - kept.length);
		for (const file of fitting.slice(room)) {
			rejections.push({ file, code: "max_files" });
		}
		const created = fitting.slice(0, room).map(
			(file): Entry => ({
				id: uid("file-dropzone-file"),
				file,
				url: file.type.startsWith("image/") ? previewUrl(file) : "",
				status: signal<FileDropzoneStatus>("idle"),
				progress: signal<number | null>(null),
				error: signal(""),
				result: signal<string | undefined>(undefined),
				controller: undefined,
			}),
		);
		if (created.length > 0) entries([...kept, ...created]);
		report(
			rejections.length === 0
				? undefined
				: { message: refusal(rejections), rejections },
		);
		if (created.length === 0) {
			syncInput();
			return;
		}
		announce(labels.added(created.map((entry) => entry.file.name)));
		changed();
		for (const entry of created) start(entry);
	}

	function remove(entry: Entry): void {
		discard(entry);
		entries(entries().filter((other) => other !== entry));
		announce(labels.removed(entry.file.name));
		// Room was made, or the file at fault left: the refusal is over.
		report(undefined);
		changed();
		// The button pressed is gone; the field takes the focus back.
		focusField();
	}

	function retry(entry: Entry, event: MouseEvent): void {
		if (layers !== null) {
			start(entry);
			focusField();
			return;
		}
		const button = event.currentTarget;
		const row =
			button instanceof Element
				? button.closest("[data-slot=file-dropzone-item]")
				: null;
		start(entry);
		// The retry button is gone with the error: the cancel button, last of
		// the row's actions, takes the focus.
		const actions = row?.querySelectorAll("[data-slot=attachment-action]");
		const last = actions?.item(actions.length - 1);
		if (last instanceof HTMLElement) last.focus();
	}

	let depth = 0;
	function onDragEnter(event: DragEvent): void {
		if (!dragHasFiles(event)) return;
		event.preventDefault();
		depth += 1;
		if (!disabled()) dragging(true);
	}
	function onDragOver(event: DragEvent): void {
		if (!dragHasFiles(event)) return;
		event.preventDefault();
		if (event.dataTransfer !== null) {
			event.dataTransfer.dropEffect = disabled() ? "none" : "copy";
		}
	}
	function onDragLeave(event: DragEvent): void {
		if (!dragHasFiles(event)) return;
		depth = Math.max(0, depth - 1);
		if (depth === 0) dragging(false);
	}
	function onDrop(event: DragEvent): void {
		if (!dragHasFiles(event)) return;
		// Taken here, not by the input: the drop is checked, then merged.
		event.preventDefault();
		depth = 0;
		dragging(false);
		if (disabled()) return;
		const dropped = event.dataTransfer?.files;
		if (dropped !== undefined && dropped.length > 0) add([...dropped]);
	}

	function onChange(event: Event): void {
		const element = event.currentTarget;
		if (!(element instanceof HTMLInputElement)) return;
		const picked = element.files === null ? [] : [...element.files];
		// Uploaded files leave the input, so picking one again fires `change`.
		if (upload !== undefined) element.value = "";
		add(picked);
	}

	onMount(() => {
		mounted(true);
		// Files picked or dropped on the input before the script ran.
		const element = input();
		if (element?.files !== null && element?.files !== undefined) {
			const early = [...element.files];
			if (early.length > 0) {
				if (upload !== undefined) element.value = "";
				add(early);
			}
		}
	});
	onUnmount(() => {
		for (const entry of entries()) discard(entry);
	});

	const describedBy = (): string | undefined => {
		const ids = [
			read(props.describedBy),
			promptId,
			props.description === undefined ? undefined : descriptionId,
			ownsError ? errorId : undefined,
		].filter((id): id is string => id !== undefined && id !== "");
		return ids.join(" ");
	};

	function describe(entry: Entry): string {
		switch (entry.status()) {
			case "uploading":
				return labels.uploading(entry.progress());
			case "error":
				return entry.error();
			default:
				return formatSize(entry.file.size);
		}
	}

	function row(entry: Entry): Child {
		const name = entry.file.name;
		return html`<li data-slot="file-dropzone-item" data-status="${() => entry.status()}" class="min-w-0">${Attachment(
			{
				state: () => entry.status(),
				class: "w-full",
				children: html`${
					entry.url === ""
						? AttachmentMedia({ children: FileTextIcon() })
						: AttachmentMedia({
								variant: "image",
								children: html`<img src="${entry.url}" alt="" />`,
							})
				}${AttachmentContent({
					children: html`${AttachmentTitle({ children: name })}${AttachmentDescription(
						{ class: "tabular-nums", children: () => describe(entry) },
					)}${() =>
						entry.status() === "uploading"
							? Progress({
									value: () => entry.progress(),
									label: name,
									class: "mt-1.5",
								})
							: null}`,
				})}${AttachmentActions({
					children: html`${() =>
						entry.status() === "error"
							? AttachmentAction({
									label: labels.retry(name),
									disabled,
									onClick: (event) => retry(entry, event),
									children: RotateCwIcon(),
								})
							: null}${AttachmentAction({
						label: () =>
							entry.status() === "uploading"
								? labels.cancel(name)
								: labels.remove(name),
						disabled,
						onClick: () => remove(entry),
						children: XIcon(),
					})}`,
				})}`,
			},
		)}</li> `;
	}

	const pickButton = (): TemplateResult => html`<button
		type="button"
		data-slot="file-dropzone-input"
		id="${inputId}"
		?disabled="${disabled}"
		aria-label="${() => read(props.label)}"
		aria-labelledby="${() => (read(props.label) === undefined ? promptId : undefined)}"
		aria-describedby="${describedBy}"
		class="absolute inset-0 z-10 cursor-pointer rounded-xl outline-none disabled:cursor-not-allowed"
		@click="${() => void pick()}"
	></button>`;

	const list = each(
		entries,
		(entry) => entry.id,
		(entry) => row(entry()),
	);

	return html`<div
		data-slot="file-dropzone"
		class="${() => cn("flex w-full min-w-0 flex-col gap-3", read(props.class))}"
	>
		<div
			data-slot="file-dropzone-zone"
			data-enhanced="${() => (mounted() ? "true" : undefined)}"
			data-dragging="${() => (dragging() ? "true" : undefined)}"
			data-disabled="${() => (disabled() ? "true" : undefined)}"
			data-invalid="${() => (invalid() ? "true" : undefined)}"
			class="${() => cn(fileDropzoneZoneClasses, read(props.zoneClass))}"
			@dragenter="${onDragEnter}"
			@dragover="${onDragOver}"
			@dragleave="${onDragLeave}"
			@drop="${onDrop}"
		>
			<div
				data-slot="file-dropzone-icon"
				aria-hidden="true"
				class="mb-1 flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-5"
			>${props.icon === undefined ? UploadGlyph() : slot(props.icon)}</div>
			<p
				data-slot="file-dropzone-prompt"
				id="${promptId}"
				class="font-medium"
			>${() => (dragging() ? labels.dropping : labels.prompt)}</p>
			${
				props.description === undefined
					? null
					: html`<p
						data-slot="file-dropzone-description"
						id="${descriptionId}"
						class="text-xs text-muted-foreground"
					>${slot(props.description)}</p>`
			}
			${
				layers !== null
					? pickButton()
					: html`<input
				data-slot="file-dropzone-input"
				type="file"
				id="${inputId}"
				name="${() => (upload !== undefined && mounted() ? undefined : props.name)}"
				accept="${props.accept}"
				?multiple="${multiple}"
				?disabled="${disabled}"
				?required="${() => props.required === true && !(upload !== undefined && mounted())}"
				aria-required="${props.required === true ? "true" : undefined}"
				aria-invalid="${() => (invalid() ? "true" : undefined)}"
				aria-describedby="${describedBy}"
				aria-label="${() => read(props.label)}"
				class="${() => (mounted() ? overlayInputClasses : nativeInputClasses)}"
				@change="${onChange}"
			/>`
			}
		</div>
		<ul
			data-slot="file-dropzone-list"
			?hidden="${() => entries().length === 0}"
			class="flex min-w-0 flex-col gap-2"
		>${list}</ul>
		${
			upload === undefined || props.name === undefined
				? null
				: html`${() =>
						entries()
							.filter(
								(entry) =>
									entry.status() === "done" && entry.result() !== undefined,
							)
							.map(
								(entry) =>
									html`<input type="hidden" data-slot="file-dropzone-value" name="${props.name}" value="${entry.result()}" />`,
							)}`
		}
		${
			ownsError
				? html`<div
					data-slot="file-dropzone-error"
					id="${errorId}"
					role="alert"
					class="${() => cn("text-sm text-destructive empty:hidden", layers !== null && error() === undefined && "hidden")}"
				>${() => error() ?? ""}</div>`
				: null
		}
		<div
			data-slot="file-dropzone-status"
			role="status"
			aria-live="polite"
			aria-atomic="true"
			class="sr-only"
		>${announcement}</div>
	</div>`;
});

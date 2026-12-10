import {
	html,
	hydrate,
	renderToString,
	resetIds,
	signal,
	type TemplateResult,
} from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Field,
	FieldError,
	FieldLabel,
	fieldIds,
} from "../../src/molecules/Field.js";
import {
	FileDropzone,
	type FileDropzoneError,
	type FileDropzoneProps,
	type FileDropzoneUploadOptions,
} from "../../src/organisms/FileDropzone.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

function file(name: string, mime: string, size = 4): File {
	return new File(["x".repeat(size)], name, { type: mime });
}

function fileInput(host: ParentNode = document): HTMLInputElement {
	const element = host.querySelector("input[type=file]");
	if (!(element instanceof HTMLInputElement)) throw new Error("no input");
	return element;
}

function zone(): HTMLElement {
	const element = document.querySelector("[data-slot=file-dropzone-zone]");
	if (!(element instanceof HTMLElement)) throw new Error("no zone");
	return element;
}

function status(): string {
	return (
		document.querySelector("[data-slot=file-dropzone-status]")?.textContent ??
		""
	).trim();
}

function items(): HTMLElement[] {
	return [
		...document.querySelectorAll<HTMLElement>("[data-slot=file-dropzone-item]"),
	];
}

function button(label: string): HTMLButtonElement {
	const element = document.querySelector(`button[aria-label="${label}"]`);
	if (!(element instanceof HTMLButtonElement)) throw new Error(`no ${label}`);
	return element;
}

/** Picks files in the dialog: the input holds them, then `change` fires. */
function pick(files: File[]): void {
	const input = fileInput();
	Object.defineProperty(input, "files", { value: files, configurable: true });
	input.dispatchEvent(new Event("change", { bubbles: true }));
}

/** A drag event carrying files; jsdom has no DragEvent or DataTransfer. */
function drag(type: string, files: File[] = []): Event {
	const event = new Event(type, { bubbles: true, cancelable: true });
	Object.defineProperty(event, "dataTransfer", {
		value: { types: ["Files"], files, dropEffect: "none" },
	});
	return event;
}

function drop(files: File[]): Event {
	const event = drag("drop", files);
	fileInput().dispatchEvent(event);
	return event;
}

function mountDropzone(props: Partial<FileDropzoneProps> = {}) {
	return mount(FileDropzone({ name: "files", label: "Files", ...props }));
}

/** A hand-driven upload: each call is held until the test settles it. */
function controlledUpload() {
	const calls: {
		file: File;
		options: FileDropzoneUploadOptions;
		resolve: (value: unknown) => void;
		reject: (reason: unknown) => void;
	}[] = [];
	const upload = vi.fn(
		(file: File, options: FileDropzoneUploadOptions) =>
			new Promise<unknown>((resolve, reject) => {
				calls.push({ file, options, resolve, reject });
			}),
	);
	return { upload, calls };
}

describe("FileDropzone", () => {
	it("is a named, keyboard-reachable file input inside the zone", () => {
		const view = mountDropzone({ accept: "image/*", multiple: true });
		const input = fileInput();
		expect(input.name).toBe("files");
		expect(input.accept).toBe("image/*");
		expect(input.multiple).toBe(true);
		expect(input.tabIndex).toBe(0);
		expect(input.hidden).toBe(false);
		expect(input.getAttribute("aria-label")).toBe("Files");
		expect(zone().contains(input)).toBe(true);
		// Hydrated: laid over the zone, transparent.
		expect(zone().dataset.enhanced).toBe("true");
		expect(input.className).toContain("opacity-0");
		const prompt = document.querySelector("[data-slot=file-dropzone-prompt]");
		expect(prompt?.textContent).toBe("Drag files here, or click to browse");
		expect(input.getAttribute("aria-describedby")).toContain(prompt?.id);
		view.dispose();
	});

	it("lists picked files as Attachment chips with a size and a remove button", () => {
		const onValueChange = vi.fn();
		const view = mountDropzone({ multiple: true, onValueChange });
		pick([file("report.pdf", "application/pdf", 2048)]);
		pick([file("photo.png", "image/png")]);
		expect(items()).toHaveLength(2);
		const chip = items()[0]?.querySelector("[data-slot=attachment]");
		expect(chip?.getAttribute("data-state")).toBe("idle");
		expect(
			items()[0]?.querySelector("[data-slot=attachment-title]")?.textContent,
		).toBe("report.pdf");
		expect(
			items()[0]?.querySelector("[data-slot=attachment-description]")
				?.textContent,
		).toBe("2.0 KB");
		expect(button("Remove report.pdf")).toBeTruthy();
		expect(status()).toBe("Added photo.png");
		expect(onValueChange).toHaveBeenLastCalledWith([
			expect.objectContaining({ name: "report.pdf" }),
			expect.objectContaining({ name: "photo.png" }),
		]);
		view.dispose();
	});

	it("takes dropped files and marks the zone while they are dragged over", () => {
		const view = mountDropzone({ multiple: true });
		fileInput().dispatchEvent(drag("dragenter"));
		expect(zone().dataset.dragging).toBe("true");
		expect(
			document.querySelector("[data-slot=file-dropzone-prompt]")?.textContent,
		).toBe("Drop files here");
		const over = drag("dragover");
		fileInput().dispatchEvent(over);
		expect(over.defaultPrevented).toBe(true);
		const event = drop([
			file("a.txt", "text/plain"),
			file("b.txt", "text/plain"),
		]);
		expect(event.defaultPrevented).toBe(true);
		expect(zone().dataset.dragging).toBeUndefined();
		expect(items()).toHaveLength(2);
		expect(status()).toBe("Added 2 files");
		view.dispose();
	});

	it("clears the drag mark when the drag leaves", () => {
		const view = mountDropzone();
		fileInput().dispatchEvent(drag("dragenter"));
		fileInput().dispatchEvent(drag("dragleave"));
		expect(zone().dataset.dragging).toBeUndefined();
		view.dispose();
	});

	it("refuses a type, a size and a count, with a message in the Field", () => {
		const ids = fieldIds();
		const error = signal<string | undefined>(undefined);
		const onError = vi.fn((next: FileDropzoneError | undefined) =>
			error(next?.message),
		);
		const view = mount(
			Field({
				ids,
				invalid: () => error() !== undefined,
				children: () =>
					html`${FieldLabel({ children: "Files" })}${FileDropzone({
						id: ids.control,
						name: "files",
						describedBy: ids.describedBy,
						invalid: () => error() !== undefined,
						accept: "image/*,.pdf",
						multiple: true,
						maxSize: 1024,
						maxFiles: 2,
						onError,
					})}${FieldError({ children: error })}`,
			}),
		);
		const input = fileInput();
		expect(input.id).toBe(ids.control);
		expect(
			document.querySelector(`label[for="${ids.control}"]`)?.textContent,
		).toBe("Files");
		expect(input.getAttribute("aria-describedby")).toContain(ids.error);

		drop([file("virus.exe", "application/x-msdownload")]);
		expect(items()).toHaveLength(0);
		const fieldError = document.getElementById(ids.error);
		expect(fieldError?.getAttribute("role")).toBe("alert");
		expect(fieldError?.textContent).toBe(
			"virus.exe is not an accepted file type.",
		);
		expect(onError.mock.calls[0]?.[0]?.rejections[0]?.code).toBe("accept");
		expect(input.getAttribute("aria-invalid")).toBe("true");

		drop([file("huge.png", "image/png", 4096)]);
		expect(fieldError?.textContent).toBe("huge.png is larger than 1.0 KB.");

		drop([
			file("a.png", "image/png"),
			file("b.png", "image/png"),
			file("c.png", "image/png"),
		]);
		expect(items()).toHaveLength(2);
		expect(fieldError?.textContent).toBe("At most 2 files can be added.");
		// The dropzone shows no message of its own beside the Field's.
		expect(
			document.querySelector("[data-slot=file-dropzone-error]"),
		).toBeNull();

		button("Remove a.png").click();
		expect(onError).toHaveBeenLastCalledWith(undefined);
		expect(fieldError?.textContent).toBe("");
		expect(input.getAttribute("aria-invalid")).toBeNull();
		view.dispose();
	});

	it("shows a refusal itself when nobody takes onError", () => {
		const view = mountDropzone({ accept: ".pdf" });
		drop([file("a.png", "image/png"), file("b.png", "image/png")]);
		const alert = document.querySelector("[data-slot=file-dropzone-error]");
		expect(alert?.getAttribute("role")).toBe("alert");
		expect(alert?.textContent).toBe("2 files are not of an accepted type.");
		expect(fileInput().getAttribute("aria-describedby")).toContain(alert?.id);
		expect(zone().dataset.invalid).toBe("true");
		view.dispose();
	});

	it("holds one file without multiple: a new one replaces it", () => {
		const view = mountDropzone();
		pick([file("first.txt", "text/plain")]);
		pick([file("second.txt", "text/plain")]);
		expect(items()).toHaveLength(1);
		expect(items()[0]?.textContent).toContain("second.txt");
		drop([file("c.txt", "text/plain"), file("d.txt", "text/plain")]);
		expect(items()).toHaveLength(1);
		expect(items()[0]?.textContent).toContain("c.txt");
		expect(
			document.querySelector("[data-slot=file-dropzone-error]")?.textContent,
		).toBe("Only one file can be added.");
		view.dispose();
	});

	it("removes a file, says so and gives the focus back to the field", () => {
		const onValueChange = vi.fn();
		const view = mountDropzone({ multiple: true, onValueChange });
		pick([file("a.txt", "text/plain"), file("b.txt", "text/plain")]);
		button("Remove a.txt").click();
		expect(items()).toHaveLength(1);
		expect(status()).toBe("Removed a.txt");
		expect(onValueChange).toHaveBeenLastCalledWith([
			expect.objectContaining({ name: "b.txt" }),
		]);
		expect(document.activeElement).toBe(fileInput());
		view.dispose();
	});

	it("ignores a drop while disabled", () => {
		const view = mountDropzone({ disabled: true });
		expect(fileInput().disabled).toBe(true);
		expect(zone().dataset.disabled).toBe("true");
		drop([file("a.txt", "text/plain")]);
		expect(items()).toHaveLength(0);
		view.dispose();
	});

	it("uploads with a progress bar, then posts the result instead of the file", async () => {
		const { upload, calls } = controlledUpload();
		const view = mountDropzone({ upload, multiple: true });
		// Hydrated with `upload`: the files are not posted a second time.
		expect(fileInput().getAttribute("name")).toBeNull();
		pick([file("report.pdf", "application/pdf")]);
		expect(upload).toHaveBeenCalledTimes(1);
		expect(fileInput().value).toBe("");
		const item = items()[0];
		expect(item?.dataset.status).toBe("uploading");
		expect(
			item?.querySelector("[data-slot=attachment]")?.getAttribute("data-state"),
		).toBe("uploading");
		expect(item?.textContent).toContain("Uploading…");
		const bar = item?.querySelector("[role=progressbar]");
		expect(bar?.getAttribute("aria-label")).toBe("report.pdf");
		expect(button("Cancel upload of report.pdf")).toBeTruthy();

		calls[0]?.options.onProgress(0.42);
		expect(bar?.getAttribute("aria-valuenow")).toBe("42");
		expect(item?.textContent).toContain("Uploading… 42%");

		calls[0]?.resolve("file_123");
		await tick();
		expect(item?.dataset.status).toBe("done");
		expect(item?.querySelector("[role=progressbar]")).toBeNull();
		expect(status()).toBe("report.pdf uploaded");
		expect(button("Remove report.pdf")).toBeTruthy();
		const hidden = document.querySelector<HTMLInputElement>(
			"input[type=hidden][data-slot=file-dropzone-value]",
		);
		expect(hidden?.name).toBe("files");
		expect(hidden?.value).toBe("file_123");
		view.dispose();
	});

	it("marks a failed upload, announces it and retries it", async () => {
		const { upload, calls } = controlledUpload();
		const view = mountDropzone({ upload });
		pick([file("report.pdf", "application/pdf")]);
		calls[0]?.reject(new Error("Server unavailable"));
		await tick();
		const item = items()[0];
		expect(item?.dataset.status).toBe("error");
		expect(
			item?.querySelector("[data-slot=attachment-description]")?.textContent,
		).toBe("Server unavailable");
		expect(status()).toBe("Could not upload report.pdf: Server unavailable");

		const retry = button("Retry report.pdf");
		retry.focus();
		retry.click();
		expect(upload).toHaveBeenCalledTimes(2);
		expect(item?.dataset.status).toBe("uploading");
		expect(document.activeElement).toBe(button("Cancel upload of report.pdf"));
		calls[1]?.resolve(undefined);
		await tick();
		expect(item?.dataset.status).toBe("done");
		// Nothing to post: the upload gave no reference.
		expect(document.querySelector("input[type=hidden]")).toBeNull();
		view.dispose();
	});

	it("names a failure with no message, and one thrown before any promise", async () => {
		const upload = vi.fn(() => {
			throw "nope";
		});
		const view = mountDropzone({ upload });
		pick([file("a.txt", "text/plain")]);
		await tick();
		expect(items()[0]?.textContent).toContain("Upload failed");
		view.dispose();
	});

	it("cancels an upload: aborts its signal and drops the file", async () => {
		const { upload, calls } = controlledUpload();
		const view = mountDropzone({ upload });
		pick([file("a.txt", "text/plain")]);
		const signal = calls[0]?.options.signal;
		button("Cancel upload of a.txt").click();
		expect(signal?.aborted).toBe(true);
		expect(items()).toHaveLength(0);
		// A late settlement of the aborted upload changes nothing.
		calls[0]?.reject(new DOMException("Aborted", "AbortError"));
		await tick();
		expect(items()).toHaveLength(0);
		expect(status()).toBe("Removed a.txt");
		view.dispose();
	});

	it("aborts running uploads when it goes away", () => {
		const { upload, calls } = controlledUpload();
		const view = mountDropzone({ upload });
		pick([file("a.txt", "text/plain")]);
		view.dispose();
		expect(calls[0]?.options.signal.aborted).toBe(true);
	});

	it("speaks another language through labels and formatSize", () => {
		const view = mountDropzone({
			accept: ".pdf",
			labels: {
				prompt: "Déposez un fichier",
				remove: (name) => `Retirer ${name}`,
				rejectedType: (names) => `${names.join(", ")} : type refusé.`,
				added: (names) => `${names.join(", ")} ajouté`,
			},
			formatSize: () => "4 o",
		});
		expect(
			document.querySelector("[data-slot=file-dropzone-prompt]")?.textContent,
		).toBe("Déposez un fichier");
		pick([file("a.pdf", "application/pdf")]);
		expect(button("Retirer a.pdf")).toBeTruthy();
		expect(status()).toBe("a.pdf ajouté");
		expect(items()[0]?.textContent).toContain("4 o");
		drop([file("b.png", "image/png")]);
		expect(
			document.querySelector("[data-slot=file-dropzone-error]")?.textContent,
		).toBe("b.png : type refusé.");
		view.dispose();
	});
});

describe("FileDropzone before its script", () => {
	const page = (props: Partial<FileDropzoneProps> = {}): TemplateResult =>
		html`<form method="post" enctype="multipart/form-data">${FileDropzone({
			name: "files",
			label: "Files",
			multiple: true,
			...props,
		})}</form>`;

	it("renders a visible, named file input and no style attribute", () => {
		resetIds();
		const markup = renderToString(page({ upload: async () => "id" }));
		const host = document.createElement("div");
		host.innerHTML = markup;
		const input = fileInput(host);
		expect(input.name).toBe("files");
		expect(input.className).not.toContain("opacity-0");
		expect(input.hasAttribute("hidden")).toBe(false);
		expect(
			host
				.querySelector("[data-slot=file-dropzone-zone]")
				?.hasAttribute("data-enhanced"),
		).toBe(false);
		expect(markup).not.toMatch(/\sstyle="/);
	});

	it("takes the files picked before hydration into the list", () => {
		const host = document.createElement("div");
		document.body.appendChild(host);
		resetIds();
		host.innerHTML = renderToString(page());
		Object.defineProperty(fileInput(host), "files", {
			value: [file("early.txt", "text/plain")],
			configurable: true,
		});
		hydrate(host, () => page());
		expect(items()).toHaveLength(1);
		expect(items()[0]?.textContent).toContain("early.txt");
		expect(fileInput(host).name).toBe("files");
	});
});

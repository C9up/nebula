/**
 * FileDropzone sending through an aurora Service, and an Attachment following
 * one as its page documents it: progress and cancellation, with the transport
 * under aurora replaced and nothing else.
 */

import { component, html, onMount, signal } from "@c9up/aurora";
import { createApi, Service } from "@c9up/aurora/api";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Attachment,
	AttachmentAction,
	AttachmentActions,
	AttachmentContent,
	AttachmentDescription,
	type AttachmentState,
	AttachmentTitle,
} from "../../src/molecules/Attachment.js";
import {
	FileDropzone,
	type FileDropzoneUploadOptions,
} from "../../src/organisms/FileDropzone.js";
import { mount } from "./helpers.js";

class FakeXhr {
	static sent: FakeXhr[] = [];
	upload: { onprogress?: (event: object) => void } = {};
	onload?: () => void;
	onerror?: () => void;
	onabort?: () => void;
	onloadend?: () => void;
	responseType = "";
	withCredentials = false;
	status = 0;
	statusText = "";
	responseURL = "";
	response = new ArrayBuffer(0);
	url = "";
	aborted = false;
	open(_method: string, url: string): void {
		this.url = url;
	}
	setRequestHeader(): void {}
	getAllResponseHeaders(): string {
		return "content-type: application/json\r\n";
	}
	send(): void {
		FakeXhr.sent.push(this);
	}
	abort(): void {
		this.aborted = true;
		this.onabort?.();
		this.onloadend?.();
	}
	progress(loaded: number, total: number): void {
		this.upload.onprogress?.({ lengthComputable: true, loaded, total });
	}
	answer(body: object): void {
		this.status = 200;
		this.response = new TextEncoder().encode(JSON.stringify(body)).buffer;
		this.onload?.();
		this.onloadend?.();
	}
}

class DocumentService extends Service {
	override prefix = "document";
	send(file: File, { signal, onProgress }: FileDropzoneUploadOptions) {
		return this.api.upload<{ id: string }>(
			"/documents",
			{ file },
			{ signal, onUploadProgress: onProgress },
		);
	}
}

afterEach(() => {
	vi.unstubAllGlobals();
	FakeXhr.sent = [];
	document.body.innerHTML = "";
});

function pick(name: string): void {
	const input = document.querySelector("input[type=file]");
	if (input === null) throw new Error("no input");
	Object.defineProperty(input, "files", {
		configurable: true,
		value: [new File(["abcd"], name)],
	});
	input.dispatchEvent(new Event("change"));
}

const item = () =>
	document.querySelector<HTMLElement>("[data-slot=file-dropzone-item]");

describe("FileDropzone with an aurora Service", () => {
	function dropzone() {
		vi.stubGlobal("XMLHttpRequest", FakeXhr);
		const documents = new DocumentService(createApi());
		return mount(
			FileDropzone({
				multiple: true,
				upload: (file, options) => documents.send(file, options),
			}),
		);
	}

	it("shows the progress of the request, then that it is sent", async () => {
		const view = dropzone();
		pick("a.txt");
		await vi.waitFor(() => expect(FakeXhr.sent).toHaveLength(1));
		expect(FakeXhr.sent[0]?.url).toContain("/documents");
		FakeXhr.sent[0]?.progress(1, 4);
		expect(item()?.textContent).toContain("25%");
		FakeXhr.sent[0]?.answer({ id: "1" });
		await vi.waitFor(() => expect(item()?.dataset.status).toBe("done"));
		view.dispose();
	});

	it("aborts the request when the file is removed", async () => {
		const view = dropzone();
		pick("a.txt");
		await vi.waitFor(() => expect(FakeXhr.sent).toHaveLength(1));
		document
			.querySelector<HTMLButtonElement>("[data-slot=attachment-action]")
			?.click();
		expect(FakeXhr.sent[0]?.aborted).toBe(true);
		expect(item()).toBeNull();
		view.dispose();
	});
});

describe("Attachment following an aurora Service", () => {
	const SentFile = component<{ file: File }>(({ file }) => {
		const documents = new DocumentService(createApi());
		const state = signal<AttachmentState>("uploading");
		const progress = signal(0);
		const request = new AbortController();
		onMount(() => {
			documents
				.send(file, {
					signal: request.signal,
					onProgress: (fraction) => {
						progress(fraction);
						if (fraction === 1) state("processing");
					},
				})
				.then(
					() => state("done"),
					() => state("error"),
				);
			return () => request.abort();
		});
		return html`${Attachment({
			state,
			children: html`${AttachmentContent({
				children: html`${AttachmentTitle({ children: file.name })}${AttachmentDescription(
					{
						children: () =>
							state() === "uploading"
								? `Uploading · ${Math.round(progress() * 100)}%`
								: state(),
					},
				)}`,
			})}${AttachmentActions({
				children: () =>
					state() === "uploading"
						? AttachmentAction({
								label: `Cancel the upload of ${file.name}`,
								onClick: () => request.abort(),
								children: "x",
							})
						: null,
			})}`,
		})}`;
	});
	const chip = () =>
		document.querySelector<HTMLElement>("[data-slot=attachment]");

	async function sending() {
		vi.stubGlobal("XMLHttpRequest", FakeXhr);
		const view = mount(SentFile({ file: new File(["abcd"], "a.txt") }));
		await vi.waitFor(() => expect(FakeXhr.sent).toHaveLength(1));
		return view;
	}

	it("shows the request's percentage, then that it is processed and done", async () => {
		const view = await sending();
		expect(chip()?.dataset.state).toBe("uploading");
		FakeXhr.sent[0]?.progress(16, 25);
		expect(chip()?.textContent).toContain("Uploading · 64%");
		FakeXhr.sent[0]?.progress(25, 25);
		expect(chip()?.dataset.state).toBe("processing");
		FakeXhr.sent[0]?.answer({ id: "1" });
		await vi.waitFor(() => expect(chip()?.dataset.state).toBe("done"));
		view.dispose();
	});

	it("aborts the request from its button", async () => {
		const view = await sending();
		chip()?.querySelector("button")?.click();
		expect(FakeXhr.sent[0]?.aborted).toBe(true);
		await vi.waitFor(() => expect(chip()?.dataset.state).toBe("error"));
		expect(chip()?.querySelector("button")).toBeNull();
		view.dispose();
	});
});

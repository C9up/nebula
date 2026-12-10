/**
 * FileDropzone in Chromium: a drop built from a real DataTransfer, the file
 * input's own list rewritten so the form posts exactly the files shown, the
 * input laid over the whole zone once hydrated, and an upload's progress.
 */

import "../../nebula.css";
import { html, render, renderToString, resetIds } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	FileDropzone,
	type FileDropzoneProps,
} from "../../src/organisms/FileDropzone.js";

let host: HTMLElement;
const cleanups: (() => void)[] = [];

beforeEach(() => {
	host = document.createElement("div");
	host.style.width = "480px";
	document.body.appendChild(host);
});

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
});

const frame = () =>
	new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function mountForm(props: Partial<FileDropzoneProps> = {}): HTMLFormElement {
	cleanups.push(
		render(
			html`<form method="post" enctype="multipart/form-data">${FileDropzone({
				name: "files",
				label: "Files",
				multiple: true,
				...props,
			})}</form>`,
			host,
		),
	);
	const form = host.querySelector("form");
	if (form === null) throw new Error("no form");
	return form;
}

function input(): HTMLInputElement {
	const element = host.querySelector("input[type=file]");
	if (!(element instanceof HTMLInputElement)) throw new Error("no input");
	return element;
}

function zone(): HTMLElement {
	const element = host.querySelector("[data-slot=file-dropzone-zone]");
	if (!(element instanceof HTMLElement)) throw new Error("no zone");
	return element;
}

function transfer(files: File[]): DataTransfer {
	const data = new DataTransfer();
	for (const file of files) data.items.add(file);
	return data;
}

function dispatchDrag(type: string, data: DataTransfer): DragEvent {
	const event = new DragEvent(type, {
		bubbles: true,
		cancelable: true,
		dataTransfer: data,
	});
	input().dispatchEvent(event);
	return event;
}

const text = (name: string): File =>
	new File(["hello"], name, { type: "text/plain" });

function postedNames(form: HTMLFormElement): string[] {
	return new FormData(form)
		.getAll("files")
		.map((value) => (value instanceof File ? value.name : value));
}

describe("FileDropzone in Chromium", () => {
	it("lays the input over the whole zone once hydrated", async () => {
		mountForm();
		await frame();
		// The zone inside its dashed border: `inset-0` fills the padding box.
		const field = input().getBoundingClientRect();
		expect(field.width).toBeCloseTo(zone().clientWidth, 0);
		expect(field.height).toBeCloseTo(zone().clientHeight, 0);
		expect(getComputedStyle(input()).opacity).toBe("0");
		// Still the focus target: Tab reaches it, and the zone shows the ring.
		input().focus();
		expect(document.activeElement).toBe(input());
	});

	it("takes a simulated drop and posts exactly the files shown", async () => {
		const form = mountForm();
		const data = transfer([text("a.txt"), text("b.txt")]);
		dispatchDrag("dragenter", data);
		expect(zone().dataset.dragging).toBe("true");
		const over = dispatchDrag("dragover", data);
		expect(over.defaultPrevented).toBe(true);
		const dropped = dispatchDrag("drop", data);
		expect(dropped.defaultPrevented).toBe(true);
		expect(zone().dataset.dragging).toBeUndefined();
		expect(
			host.querySelectorAll("[data-slot=file-dropzone-item]"),
		).toHaveLength(2);
		expect(postedNames(form)).toEqual(["a.txt", "b.txt"]);

		// A second drop adds to the first, as a second pick would.
		dispatchDrag("drop", transfer([text("c.txt")]));
		expect(postedNames(form)).toEqual(["a.txt", "b.txt", "c.txt"]);

		const remove = host.querySelector<HTMLButtonElement>(
			'button[aria-label="Remove b.txt"]',
		);
		remove?.click();
		expect(postedNames(form)).toEqual(["a.txt", "c.txt"]);
		expect(document.activeElement).toBe(input());
	});

	it("leaves a refused file out of the post", () => {
		const form = mountForm({ accept: ".pdf" });
		dispatchDrag(
			"drop",
			transfer([
				text("notes.txt"),
				new File(["%PDF"], "report.pdf", { type: "application/pdf" }),
			]),
		);
		expect(postedNames(form)).toEqual(["report.pdf"]);
		expect(
			host.querySelector("[data-slot=file-dropzone-error]")?.textContent,
		).toBe("notes.txt is not an accepted file type.");
	});

	it("shows an image preview from the dropped file", async () => {
		mountForm();
		// A 1x1 PNG.
		const bytes = Uint8Array.from(
			atob(
				"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
			),
			(char) => char.charCodeAt(0),
		);
		dispatchDrag(
			"drop",
			transfer([new File([bytes], "pixel.png", { type: "image/png" })]),
		);
		const image = host.querySelector<HTMLImageElement>(
			"[data-slot=attachment-media] img",
		);
		expect(image?.src.startsWith("blob:")).toBe(true);
		await image?.decode();
		expect(image?.naturalWidth).toBe(1);
	});

	it("uploads a dropped file with a moving progress bar", async () => {
		const form = mountForm({
			upload: (_file, { onProgress }) =>
				new Promise((resolve) => {
					onProgress(0.5);
					setTimeout(() => resolve("upload-1"), 20);
				}),
		});
		expect(input().hasAttribute("name")).toBe(false);
		dispatchDrag("drop", transfer([text("a.txt")]));
		const bar = host.querySelector("[role=progressbar]");
		expect(bar?.getAttribute("aria-valuenow")).toBe("50");
		await new Promise((resolve) => setTimeout(resolve, 60));
		expect(host.querySelector("[role=progressbar]")).toBeNull();
		expect(postedNames(form)).toEqual(["upload-1"]);
		expect(
			host.querySelector("[data-slot=file-dropzone-status]")?.textContent,
		).toBe("a.txt uploaded");
	});

	it("shows a usable native input in the server's markup", () => {
		resetIds();
		host.innerHTML = renderToString(
			html`<form method="post" enctype="multipart/form-data">${FileDropzone({
				name: "files",
				label: "Files",
			})}</form>`,
		);
		const field = input();
		expect(field.name).toBe("files");
		expect(getComputedStyle(field).opacity).toBe("1");
		expect(field.getBoundingClientRect().width).toBeGreaterThan(0);
		// The browser's own drop on a file input fills it; the form posts it.
		field.files = transfer([text("early.txt")]).files;
		const form = host.querySelector("form");
		if (form === null) throw new Error("no form");
		expect(postedNames(form)).toEqual(["early.txt"]);
	});
});

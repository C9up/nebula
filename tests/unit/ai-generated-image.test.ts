import { renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	GeneratedImage,
	generatedImageSrc,
} from "../../src/organisms/GeneratedImage.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

/** A 1x1 transparent PNG. */
const PIXEL =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const one = (selector: string): HTMLElement | null =>
	document.querySelector<HTMLElement>(selector);

describe("generatedImageSrc", () => {
	it("builds a data URL from base64 and its media type", () => {
		expect(generatedImageSrc(PIXEL, "image/png")).toBe(
			`data:image/png;base64,${PIXEL}`,
		);
		expect(generatedImageSrc(PIXEL, undefined)).toBe(
			`data:image/png;base64,${PIXEL}`,
		);
	});

	it("refuses a type that is not an image, or bytes that are not base64", () => {
		expect(generatedImageSrc(PIXEL, "text/html")).toBeUndefined();
		expect(
			generatedImageSrc(PIXEL, "image/png;charset=x,<script>"),
		).toBeUndefined();
		expect(generatedImageSrc("abc<def", "image/png")).toBeUndefined();
		expect(generatedImageSrc(undefined, "image/png")).toBeUndefined();
	});
});

describe("GeneratedImage", () => {
	it("shows the bytes through nebula's Image, served as given", () => {
		const view = mount(
			GeneratedImage({
				base64: PIXEL,
				mediaType: "image/png",
				alt: "A lighthouse",
				width: 512,
				height: 256,
			}),
		);
		const image = one("[data-slot='image']");
		expect(image?.getAttribute("src")).toBe(`data:image/png;base64,${PIXEL}`);
		expect(image?.getAttribute("alt")).toBe("A lighthouse");
		expect(image?.getAttribute("width")).toBe("512");
		expect(image?.getAttribute("height")).toBe("256");
		expect(image?.hasAttribute("srcset")).toBe(false);
		expect(image?.hasAttribute("sizes")).toBe(false);
		view.dispose();
	});

	it("takes a web URL, and drops one of another scheme", () => {
		const view = mount(
			GeneratedImage({ src: "https://cdn.example/a.png", alt: "A" }),
		);
		expect(one("[data-slot='image']")?.getAttribute("src")).toBe(
			"https://cdn.example/a.png",
		);
		view.dispose();
		const unsafe = mount(
			GeneratedImage({ src: "javascript:alert(1)", alt: "A" }),
		);
		expect(one("[data-slot='image']")).toBeNull();
		unsafe.dispose();
	});

	it("holds the image's size and says it is generating, then shows it", async () => {
		const generating = signal(true);
		const base64 = signal<string | undefined>(undefined);
		const view = mount(
			GeneratedImage({
				base64,
				alt: "A lighthouse",
				width: 640,
				height: 480,
				isGenerating: generating,
			}),
		);
		const status = one("[data-slot='generated-image-status']");
		expect(status?.getAttribute("role")).toBe("status");
		expect(status?.textContent).toBe("Generating image");
		const box = one("[data-slot='generated-image-placeholder'] svg");
		expect(box?.getAttribute("width")).toBe("640");
		expect(box?.getAttribute("height")).toBe("480");
		expect(box?.getAttribute("viewBox")).toBe("0 0 640 480");
		expect(one("[data-slot='skeleton']")).not.toBeNull();
		expect(one("[data-slot='shimmer']")?.textContent).toBe("Generating image");
		// The status is in the markup before the wait starts and stays after.
		base64(PIXEL);
		generating(false);
		await tick();
		expect(one("[data-slot='generated-image-placeholder']")).toBeNull();
		expect(one("[data-slot='generated-image-status']")).toBe(status);
		expect(status?.textContent).toBe("");
		expect(one("[data-slot='image']")?.getAttribute("width")).toBe("640");
		view.dispose();
	});

	it("gives the placeholder and the image the same box", async () => {
		const generating = signal(true);
		const view = mount(
			GeneratedImage({
				base64: PIXEL,
				alt: "A",
				width: 100,
				isGenerating: generating,
			}),
		);
		const placeholder = one("[data-slot='generated-image-placeholder'] svg");
		expect(placeholder?.getAttribute("height")).toBe("100");
		const boxClasses = placeholder?.getAttribute("class")?.split(" ") ?? [];
		generating(false);
		await tick();
		const imageClasses =
			one("[data-slot='image']")?.getAttribute("class")?.split(" ") ?? [];
		for (const name of ["h-auto", "max-w-full", "rounded-md", "block"]) {
			expect(boxClasses).toContain(name);
			expect(imageClasses).toContain(name);
		}
		view.dispose();
	});

	it("shows and reads an error in place of the image", async () => {
		const error = signal<string | undefined>(undefined);
		const view = mount(
			GeneratedImage({ base64: PIXEL, alt: "A", isGenerating: true, error }),
		);
		error("The model refused the prompt.");
		await tick();
		const alert = one("[data-slot='generated-image-error']");
		expect(alert?.getAttribute("role")).toBe("alert");
		expect(alert?.textContent?.trim()).toBe("The model refused the prompt.");
		expect(one("[data-slot='generated-image-placeholder']")).toBeNull();
		expect(one("[data-slot='image']")).toBeNull();
		expect(one("[data-slot='generated-image-status']")?.textContent).toBe("");
		view.dispose();
	});

	it("saves base64 bytes under the given name from a button", async () => {
		const created: Blob[] = [];
		const names: string[] = [];
		const createObjectURL = vi
			.spyOn(URL, "createObjectURL")
			.mockImplementation((blob) => {
				if (blob instanceof Blob) created.push(blob);
				return "blob:image";
			});
		const revokeObjectURL = vi
			.spyOn(URL, "revokeObjectURL")
			.mockImplementation(() => {});
		const click = vi
			.spyOn(HTMLAnchorElement.prototype, "click")
			.mockImplementation(function (this: HTMLAnchorElement) {
				names.push(this.download);
			});
		const view = mount(
			GeneratedImage({
				base64: PIXEL,
				alt: "A",
				download: "lighthouse.png",
				downloadLabel: "Save",
			}),
		);
		await tick();
		const control = one("[data-slot='generated-image-download']");
		expect(control?.localName).toBe("button");
		expect(control?.textContent?.trim()).toBe("Save");
		control?.click();
		expect(created[0]?.type).toBe("image/png");
		expect(created[0]?.size).toBe(68);
		expect(names).toEqual(["lighthouse.png"]);
		expect(revokeObjectURL).toHaveBeenCalledWith("blob:image");
		view.dispose();
		createObjectURL.mockRestore();
		revokeObjectURL.mockRestore();
		click.mockRestore();
	});

	it("links to an image given by URL, and offers nothing unasked", () => {
		const view = mount(
			GeneratedImage({
				src: "/images/lighthouse.png",
				alt: "A",
				download: true,
			}),
		);
		const link = one("[data-slot='generated-image-download']");
		expect(link?.localName).toBe("a");
		expect(link?.getAttribute("href")).toBe("/images/lighthouse.png");
		expect(link?.getAttribute("download")).toBe("");
		expect(link?.textContent?.trim()).toBe("Download");
		view.dispose();
		const none = mount(GeneratedImage({ base64: PIXEL, alt: "A" }));
		expect(one("[data-slot='generated-image-download']")).toBeNull();
		none.dispose();
	});

	it("renders no save button for base64 on the server, where it could not work", () => {
		resetIds();
		const markup = renderToString(
			GeneratedImage({ base64: PIXEL, alt: "A", download: "a.png" }),
		);
		expect(markup).toContain(`src="data:image/png;base64,${PIXEL}"`);
		expect(markup).not.toContain("generated-image-download");
	});

	it("takes its texts from props", () => {
		const view = mount(
			GeneratedImage({
				alt: "A",
				isGenerating: true,
				generatingLabel: "Génération de l’image",
			}),
		);
		expect(one("[data-slot='generated-image-status']")?.textContent).toBe(
			"Génération de l’image",
		);
		view.dispose();
	});

	it("renders the placeholder on the server, sized, with no style attribute", () => {
		resetIds();
		const markup = renderToString(
			GeneratedImage({
				alt: "A",
				width: 300,
				height: 200,
				isGenerating: true,
			}),
		);
		expect(markup).toContain('width="300"');
		expect(markup).toContain('height="200"');
		expect(markup).toContain("Generating image");
		expect(markup).not.toMatch(/\sstyle=/);
	});
});

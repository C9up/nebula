import { renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import { Shimmer, shimmerStyle } from "../../src/atoms/Shimmer.js";
import { Spinner } from "../../src/atoms/Spinner.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const shimmer = (): HTMLElement | null =>
	document.querySelector<HTMLElement>("[data-slot='shimmer']");

describe("Shimmer", () => {
	it("renders the text once, in a paragraph by default", () => {
		const view = mount(Shimmer({ children: "Thinking" }));
		const element = shimmer();
		expect(element?.localName).toBe("p");
		expect(element?.textContent).toBe("Thinking");
		expect(element?.className).toContain("shimmer");
		view.dispose();
	});

	it("is no live region, so the text is not announced on each pass", () => {
		const view = mount(Shimmer({ children: "Thinking" }));
		const element = shimmer();
		expect(element?.hasAttribute("aria-live")).toBe(false);
		expect(element?.hasAttribute("role")).toBe(false);
		expect(element?.hasAttribute("aria-hidden")).toBe(false);
		view.dispose();
	});

	it("takes the tag from `as`", () => {
		const view = mount(Shimmer({ as: "span", children: "Searching" }));
		expect(shimmer()?.localName).toBe("span");
		view.dispose();
		const block = mount(Shimmer({ as: "div", children: "Searching" }));
		expect(shimmer()?.localName).toBe("div");
		block.dispose();
	});

	it("stands still under reduced motion", () => {
		const view = mount(Shimmer({ children: "Thinking" }));
		expect(shimmer()?.className).toContain("motion-reduce:shimmer-none");
		view.dispose();
	});

	it("sets the duration and the spread as custom properties on the client", async () => {
		const duration = signal(3);
		const view = mount(
			Shimmer({ children: "0123456789", duration, spread: 4 }),
		);
		const style = shimmer()?.style;
		expect(style?.getPropertyValue("--shimmer-duration")).toBe("3s");
		expect(style?.getPropertyValue("--shimmer-spread")).toBe("40px");
		duration(1.5);
		await tick();
		expect(shimmer()?.style.getPropertyValue("--shimmer-duration")).toBe(
			"1.5s",
		);
		view.dispose();
	});

	it("follows Vercel's defaults: 2 s, 2px per character", () => {
		expect(shimmerStyle("abcde", 2, 2)).toBe(
			"--shimmer-duration:2s;--shimmer-spread:10px",
		);
	});

	it("falls back on a duration or spread that is not a positive number", () => {
		expect(shimmerStyle("ab", Number.NaN, -1)).toBe(
			"--shimmer-duration:2s;--shimmer-spread:4px",
		);
	});

	it("follows a text that changes", async () => {
		const text = signal("Thinking");
		const view = mount(Shimmer({ children: text }));
		text("Writing");
		await tick();
		expect(shimmer()?.textContent).toBe("Writing");
		view.dispose();
	});

	it("writes no style attribute on the server", () => {
		resetIds();
		const markup = renderToString(
			Shimmer({ children: "Thinking", duration: 4, spread: 3 }),
		);
		expect(markup).toContain("Thinking");
		expect(markup).not.toMatch(/\sstyle=/);
	});
});

describe("Loader", () => {
	// Vercel removed its Loader; the Spinner atom is the indicator.
	it("is the Spinner: a status, named, that stops under reduced motion", () => {
		const view = mount(Spinner({ label: "The model is thinking" }));
		const spinner = document.querySelector("[data-slot='spinner']");
		expect(spinner?.getAttribute("role")).toBe("status");
		expect(spinner?.getAttribute("aria-label")).toBe("The model is thinking");
		expect(spinner?.getAttribute("class")).toContain(
			"motion-reduce:animate-none",
		);
		view.dispose();
	});
});

/**
 * PdfView without a layout: what the server renders, and what happens to the
 * requests. jsdom has no `IntersectionObserver`, so every page is near.
 */

import { hydrate, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import { PdfView } from "../../src/organisms/PdfView.js";
import { disposeAll, mount, tick } from "./helpers.js";

afterEach(() => {
	disposeAll();
	document.body.innerHTML = "";
});

const sizes = [
	{ width: 600, height: 800 },
	{ width: 800, height: 600 },
];

const pagesOf = (host: ParentNode) => [
	...host.querySelectorAll<HTMLElement>('[data-slot="pdf-view-page"]'),
];

describe("PdfView", () => {
	it("renders the places alone before the script, then asks", async () => {
		const asked: number[] = [];
		const view = () =>
			PdfView({
				label: "Lease",
				pages: sizes,
				loadPage: (index) => {
					asked.push(index);
					return `/page-${index}.png`;
				},
			});
		const host = document.createElement("div");
		document.body.append(host);
		resetIds();
		host.innerHTML = renderToString(view());
		expect(asked).toEqual([]);
		expect(pagesOf(host)).toHaveLength(2);
		expect(host.querySelector("img, button, [style]")).toBeNull();
		expect(
			[...host.querySelectorAll("svg")].map((svg) =>
				svg.getAttribute("viewBox"),
			),
		).toEqual(["0 0 600 800", "0 0 800 600"]);
		expect(pagesOf(host)[1]?.textContent).toContain("Page 2 of 2");

		const stop = hydrate(host, view);
		await tick();
		expect(asked).toEqual([0, 1]);
		expect(
			[...host.querySelectorAll("img")].map((img) => img.getAttribute("src")),
		).toEqual(["/page-0.png", "/page-1.png"]);
		stop();
	});

	it("takes its words from labels", async () => {
		const { host } = mount(
			PdfView({
				label: "Bail",
				pages: sizes,
				labels: { page: "{page}/{count}", failed: "Raté", retry: "Encore" },
				loadPage: () => Promise.reject(new Error("no")),
			}),
		);
		await tick();
		expect(host.querySelector("ol")?.getAttribute("aria-label")).toBe("Bail");
		expect(host.querySelector('[role="alert"]')?.textContent).toBe("1/2. Raté");
		expect(host.querySelector("button")?.textContent).toBe("Encore");
	});

	it("aborts what is pending on unmount and on a new list", () => {
		const signals: AbortSignal[] = [];
		const pages = signal(sizes);
		const view = mount(
			PdfView({
				label: "Lease",
				pages,
				loadPage: (_index, options) => {
					signals.push(options.signal);
					return new Promise<string>(() => {});
				},
			}),
		);
		expect(signals.map((s) => s.aborted)).toEqual([false, false]);
		pages([...sizes]);
		expect(signals.map((s) => s.aborted)).toEqual([true, true, false, false]);
		view.dispose();
		expect(signals.map((s) => s.aborted)).toEqual([true, true, true, true]);
	});
});

describe("PdfView mounted again", () => {
	it("starts from nothing, and the old view asks no more", async () => {
		const pages = signal(sizes);
		let asked = 0;
		const view = () =>
			PdfView({
				label: "Lease",
				pages,
				loadPage: () => {
					asked += 1;
					return "/page.png";
				},
			});
		mount(view()).dispose();
		const { host } = mount(view());
		await tick();
		expect(asked).toBe(4);
		expect(host.querySelectorAll("img")).toHaveLength(2);
		pages([...sizes]);
		expect(asked).toBe(6);
	});
});

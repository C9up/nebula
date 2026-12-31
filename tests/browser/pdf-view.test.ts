/**
 * PdfView in Chromium: which pages are near is decided by a layout and an
 * `IntersectionObserver`, in a scrolling page and in a scrolling panel.
 */

import "../../nebula.css";
import { render, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import {
	PdfView,
	type PdfViewPage,
	type PdfViewProps,
} from "../../src/organisms/PdfView.js";

const IMAGE = `data:image/svg+xml,${encodeURIComponent(
	'<svg xmlns="http://www.w3.org/2000/svg" width="30" height="90"/>',
)}`;

const sheets = (count: number): PdfViewPage[] =>
	Array.from({ length: count }, () => ({ width: 600, height: 800 }));

interface Request {
	index: number;
	signal: AbortSignal;
	answer: (src?: string) => void;
	fail: () => void;
}

let requests: Request[] = [];
let host: HTMLElement;
const cleanups: (() => void)[] = [];

const loadPage: PdfViewProps["loadPage"] = (index, options) =>
	new Promise<string>((resolve, reject) => {
		requests.push({
			index,
			signal: options.signal,
			answer: (src = IMAGE) => resolve(src),
			fail: () => reject(new Error("no")),
		});
	});

beforeEach(async () => {
	await page.viewport(800, 600);
	requests = [];
	host = document.createElement("div");
	host.style.width = "300px";
	document.body.append(host);
});
afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
	window.scrollTo(0, 0);
});

const wait = (ms = 80) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

async function show(
	props: Partial<PdfViewProps> = {},
	into: HTMLElement = host,
): Promise<void> {
	cleanups.push(
		render(
			PdfView({ label: "Lease", pages: sheets(200), loadPage, ...props }),
			into,
		),
	);
	await wait();
	// The observer answers later on a busy machine.
	if (items().length > 0)
		await expect.poll(() => requests.length).toBeGreaterThan(0);
}

const items = () => [
	...host.querySelectorAll<HTMLElement>('[data-slot="pdf-view-page"]'),
];
function item(index: number): HTMLElement {
	const found = items()[index];
	if (found === undefined) throw new Error(`no page ${index}`);
	return found;
}
const asked = () => requests.map((request) => request.index);
function request(index: number): Request {
	const found = requests.findLast((each) => each.index === index);
	if (found === undefined) throw new Error(`page ${index} was not asked`);
	return found;
}

/** A page 300 wide is 400 tall, with 12 between two. */
const STEP = 412;

/** Where the list is read: the page, a panel 500 tall, or a list that is one. */
const places = [
	{
		name: "in a page that scrolls",
		open: async (props: Partial<PdfViewProps> = {}) => {
			await show(props);
			return async (top: number) => {
				window.scrollTo(0, top);
				await wait();
			};
		},
	},
	{
		name: "in an ancestor that scrolls",
		open: async (props: Partial<PdfViewProps> = {}) => {
			const panel = document.createElement("div");
			panel.style.cssText = "height:500px;overflow-y:auto";
			// Between the list and what scrolls, a box that only says it could.
			const inner = document.createElement("div");
			inner.style.overflow = "auto";
			panel.append(inner);
			host.append(panel);
			await show(props, inner);
			return async (top: number) => {
				panel.scrollTop = top;
				await wait();
			};
		},
	},
	{
		name: "as a list that scrolls",
		open: async (props: Partial<PdfViewProps> = {}) => {
			await show({ class: "h-125 overflow-y-auto", ...props });
			return async (top: number) => {
				host.querySelector("ol")?.scrollTo(0, top);
				await wait();
			};
		},
	},
];

for (const place of places) {
	describe(`PdfView ${place.name}`, () => {
		it("asks only for the pages near the viewport", async () => {
			const scrollTo = await place.open();
			expect(items()).toHaveLength(200);
			// The visible height, and as much again under it.
			expect(asked()).toEqual([0, 1, 2]);
			await scrollTo(100 * STEP);
			const further = asked().slice(3);
			expect(further).toContain(100);
			expect(further).toContain(99);
			expect(further.length).toBeLessThanOrEqual(6);
			expect(further.every((index) => index >= 97 && index <= 103)).toBe(true);
		});

		it("holds each page's place before its image", async () => {
			await place.open();
			const list = host.querySelector("ol");
			const total = list?.scrollHeight;
			expect(total).toBeCloseTo(200 * STEP - 12, 0);
			for (const each of requests) each.answer();
			await wait();
			expect(host.querySelectorAll("img")).toHaveLength(3);
			// The image is not of the page's proportions, and moves nothing.
			expect(list?.scrollHeight).toBe(total);
			expect(item(0).getBoundingClientRect().height).toBeCloseTo(400, 0);
		});

		it("aborts a page scrolled past before its answer, and asks again", async () => {
			const scrollTo = await place.open();
			const first = request(0);
			request(1).answer();
			await wait(20);
			await scrollTo(100 * STEP);
			expect(first.signal.aborted).toBe(true);
			// The answer of an aborted request is ignored.
			first.answer();
			await wait(20);
			expect(item(0).querySelector("img")).toBeNull();
			expect(request(1).signal.aborted).toBe(false);
			await scrollTo(0);
			expect(asked().filter((index) => index === 0)).toHaveLength(2);
			// A page that has its image keeps it.
			expect(asked().filter((index) => index === 1)).toHaveLength(1);
			expect(item(1).querySelector("img")).not.toBeNull();
			request(0).answer();
			await wait(20);
			expect(item(0).querySelector("img")).not.toBeNull();
		});

		it("says that a page failed, and retries it with the focus inside", async () => {
			await place.open();
			const height = item(0).getBoundingClientRect().height;
			request(0).fail();
			// An address that is no image fails too.
			request(1).answer("data:image/png;base64,AAAA");
			await expect
				.poll(() => host.querySelectorAll('[role="alert"]').length)
				.toBe(2);
			expect(item(0).getBoundingClientRect().height).toBe(height);
			const retry = item(0).querySelector("button");
			retry?.focus();
			retry?.click();
			retry?.click();
			expect(document.activeElement).toBe(item(0));
			expect(asked().filter((index) => index === 0)).toHaveLength(2);
			request(0).answer();
			await wait(20);
			expect(item(0).querySelector("img")?.alt).toBe("Page 1 of 200");
			expect(document.activeElement).toBe(item(0));
		});

		it("ignores the answers of the document it left", async () => {
			const pages = signal<readonly PdfViewPage[]>(sheets(200));
			await place.open({ pages });
			const old = [...requests];
			pages(sheets(5));
			await wait();
			expect(items()).toHaveLength(5);
			expect(old.map((each) => each.signal.aborted)).toEqual([
				true,
				true,
				true,
			]);
			for (const each of old) each.answer();
			await wait();
			expect(host.querySelector("img")).toBeNull();
			expect(asked().slice(3)).toEqual([0, 1, 2]);
		});

		it("does not ask for everything when the pages come after mount", async () => {
			const pages = signal<readonly PdfViewPage[]>([]);
			await place.open({ pages });
			pages(sheets(200));
			await wait();
			// What an observer rebuilt for the new height aborted is asked once more.
			expect(Math.max(...asked())).toBeLessThanOrEqual(2);
			expect(requests.filter((each) => !each.signal.aborted)).toHaveLength(3);
		});

		it("aborts its requests when it goes away", async () => {
			await place.open();
			for (const cleanup of cleanups.splice(0)) cleanup();
			expect(requests.map((each) => each.signal.aborted)).toEqual([
				true,
				true,
				true,
			]);
		});
	});
}

describe("PdfView margin", () => {
	it("asks for the visible pages only with a margin of 0", async () => {
		await show({ margin: "0px" });
		expect(asked()).toEqual([0, 1]);
	});

	it("takes a percentage from the height, and follows it when it changes", async () => {
		// Wide and short: read against the width, 100% would reach page 2.
		await page.viewport(1200, 300);
		await show();
		expect(asked()).toEqual([0, 1]);
		await page.viewport(1200, 700);
		await wait();
		expect(requests.filter((each) => !each.signal.aborted).length).toBe(4);
	});
});

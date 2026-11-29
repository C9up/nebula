import { html, renderToString, resetIds } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type BentoColumns,
	BentoGrid,
	BentoItem,
	BentoItemDescription,
	BentoItemFooter,
	BentoItemHeader,
	BentoItemIcon,
	BentoItemMedia,
	BentoItemTitle,
	type BentoRowSpan,
} from "../../src/molecules/Bento.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const tile = (): HTMLElement => {
	const element = document.querySelector<HTMLElement>(
		"[data-slot='bento-item']",
	);
	if (element === null) throw new Error("no tile rendered");
	return element;
};

const parts = () => html`
	${BentoItemMedia({ children: html`<span class="bg-muted"></span>` })}
	${BentoItemHeader({
		children: html`
			${BentoItemIcon({ children: html`<svg></svg>` })}
			${BentoItemTitle({ children: "Save your files" })}
			${BentoItemDescription({ children: "Saved as you type." })}
		`,
	})}
	${BentoItemFooter({ children: "Learn more" })}
`;

describe("BentoGrid", () => {
	it("has one column until it is 36rem wide, then the chosen columns", () => {
		const view = mount(
			BentoGrid({ columns: 4, rowHeight: "sm", gap: 6, class: "max-w-4xl" }),
		);
		const container = document.querySelector("[data-slot='bento-grid']");
		// The outer element is the container its grid and tiles read.
		expect(container?.classList).toContain("@container/bento-grid");
		expect(container?.classList).toContain("max-w-4xl");
		const grid = container?.querySelector("[data-slot='bento-grid-layout']");
		expect(grid?.classList).toContain("grid-cols-1");
		expect(grid?.classList).toContain("@xl/bento-grid:grid-cols-4");
		expect(grid?.classList).toContain("auto-rows-[12rem]");
		expect(grid?.classList).toContain("gap-6");
		view.dispose();
	});

	it("defaults to three columns, Magic UI's 22rem rows and gap-4", () => {
		const view = mount(BentoGrid({}));
		const grid = document.querySelector("[data-slot='bento-grid-layout']");
		expect(grid?.classList).toContain("@xl/bento-grid:grid-cols-3");
		expect(grid?.classList).toContain("auto-rows-[22rem]");
		expect(grid?.classList).toContain("gap-4");
		view.dispose();
	});
});

describe("BentoItem spans", () => {
	it.each([1, 2, 3, 4, 5, 6] satisfies BentoColumns[])(
		"colSpan %i maps to its literal col-span class",
		(span) => {
			const view = mount(BentoItem({ colSpan: span }));
			expect(tile().classList).toContain(`@xl/bento-grid:col-span-${span}`);
			view.dispose();
		},
	);

	it.each([1, 2, 3, 4] satisfies BentoRowSpan[])(
		"rowSpan %i maps to its literal row-span class",
		(span) => {
			const view = mount(BentoItem({ rowSpan: span }));
			expect(tile().classList).toContain(`@xl/bento-grid:row-span-${span}`);
			view.dispose();
		},
	);

	it("spans nothing in the one-column grid", () => {
		const view = mount(BentoItem({ colSpan: 3, rowSpan: 2 }));
		const spans = [...tile().classList].filter(
			(name) => name.startsWith("col-span-") || name.startsWith("row-span-"),
		);
		expect(spans).toEqual([]);
		view.dispose();
	});
});

describe("BentoItem element", () => {
	it("is a plain div without href or onClick, and is not focusable", () => {
		const view = mount(BentoItem({ children: parts }));
		expect(tile().tagName).toBe("DIV");
		expect(tile().tabIndex).toBe(-1);
		expect(tile().hasAttribute("aria-labelledby")).toBe(false);
		view.dispose();
	});

	it("is a link with href, named by its title and described by its description", () => {
		const view = mount(BentoItem({ href: "/files", children: parts }));
		const link = tile();
		expect(link.tagName).toBe("A");
		expect(link.getAttribute("href")).toBe("/files");
		expect(link.classList).toContain("focus-visible:ring-3");
		const title = link.querySelector("[data-slot='bento-item-title']");
		const description = link.querySelector(
			"[data-slot='bento-item-description']",
		);
		expect(title?.id).not.toBe("");
		expect(link.getAttribute("aria-labelledby")).toBe(title?.id);
		expect(link.getAttribute("aria-describedby")).toBe(description?.id);
		view.dispose();
	});

	it("is a button with onClick, which calls it", () => {
		const onClick = vi.fn();
		const view = mount(BentoItem({ onClick, children: parts }));
		const button = tile();
		expect(button.tagName).toBe("BUTTON");
		expect(button.getAttribute("type")).toBe("button");
		button.click();
		expect(onClick).toHaveBeenCalledTimes(1);
		view.dispose();
	});

	it("renders only phrasing content inside a button tile", () => {
		const view = mount(BentoItem({ onClick: () => {}, children: parts }));
		const blocks = tile().querySelectorAll("div, p, h1, h2, h3, h4, h5, h6");
		expect(blocks.length).toBe(0);
		const title = tile().querySelector("[data-slot='bento-item-title']");
		expect(title?.tagName).toBe("SPAN");
		expect(tile().getAttribute("aria-labelledby")).toBe(title?.id);
		view.dispose();
	});

	it("prefers the link when both href and onClick are given", () => {
		const view = mount(
			BentoItem({ href: "#", onClick: () => {}, children: parts }),
		);
		expect(tile().tagName).toBe("A");
		view.dispose();
	});
});

describe("BentoItem parts", () => {
	it("renders the title as an h3 by default and at the chosen level", () => {
		const view = mount(html`
			${BentoItem({ children: () => BentoItemTitle({ children: "Three" }) })}
			${BentoItem({
				children: () => BentoItemTitle({ level: 2, children: "Two" }),
			})}
			${BentoItem({
				children: () => BentoItemTitle({ level: 5, children: "Five" }),
			})}
		`);
		const titles = [
			...document.querySelectorAll("[data-slot='bento-item-title']"),
		].map((title) => title.tagName);
		expect(titles).toEqual(["H3", "H2", "H5"]);
		view.dispose();
	});

	it("hides decorative media and names labelled media", () => {
		const view = mount(html`
			${BentoItemMedia({ children: "decor" })}
			${BentoItemMedia({ label: "A chart of sales", children: "chart" })}
		`);
		const [decorative, labelled] = document.querySelectorAll(
			"[data-slot='bento-item-media']",
		);
		expect(decorative?.getAttribute("aria-hidden")).toBe("true");
		expect(decorative?.hasAttribute("role")).toBe(false);
		expect(labelled?.getAttribute("role")).toBe("img");
		expect(labelled?.getAttribute("aria-label")).toBe("A chart of sales");
		expect(labelled?.hasAttribute("aria-hidden")).toBe(false);
		view.dispose();
	});

	it("hides the icon from assistive technology", () => {
		const view = mount(BentoItemIcon({ children: html`<svg></svg>` }));
		expect(
			document
				.querySelector("[data-slot='bento-item-icon']")
				?.getAttribute("aria-hidden"),
		).toBe("true");
		view.dispose();
	});

	it("keeps the footer's action in the tab order and reveals it on focus and touch", () => {
		const view = mount(
			BentoItem({
				children: () => html`
					${BentoItemHeader({ children: BentoItemTitle({ children: "Files" }) })}
					${BentoItemFooter({ children: html`<a href="/files">Learn more</a>` })}
				`,
			}),
		);
		const footer = document.querySelector<HTMLElement>(
			"[data-slot='bento-item-footer']",
		);
		const action = footer?.querySelector("a");
		// Shown by opacity only: never `hidden`, `display: none` or
		// `visibility: hidden`, which would take the action out of the tab order.
		expect(footer?.hidden).toBe(false);
		expect(footer?.classList).not.toContain("hidden");
		expect(footer?.classList).not.toContain("invisible");
		expect(footer?.classList).toContain(
			"group-focus-within/bento-item:opacity-100",
		);
		expect(footer?.classList).toContain("pointer-coarse:opacity-100");
		expect(footer?.classList).toContain("motion-reduce:transition-none");
		action?.focus();
		expect(document.activeElement).toBe(action);
		view.dispose();
	});

	it("places the parts in DOM order with no order utility", () => {
		const view = mount(BentoItem({ href: "#", children: parts }));
		const slots = [...tile().querySelectorAll("[data-slot]")].map((element) =>
			element.getAttribute("data-slot"),
		);
		expect(slots).toEqual([
			"bento-item-media",
			"bento-item-header",
			"bento-item-icon",
			"bento-item-title",
			"bento-item-description",
			"bento-item-footer",
			"bento-item-overlay",
		]);
		const ordered = [...document.querySelectorAll("[class]")].filter(
			(element) =>
				[...element.classList].some((name) => /(^|:)order-/.test(name)),
		);
		expect(ordered).toEqual([]);
		view.dispose();
	});
});

describe("Bento on the server", () => {
	it("renders a link tile with its name and parts", () => {
		resetIds();
		const markup = renderToString(
			BentoGrid({
				children: BentoItem({ href: "/files", colSpan: 2, children: parts }),
			}),
		);
		expect(markup).toContain('data-slot="bento-grid"');
		expect(markup).toMatch(/<a[^>]*data-slot="bento-item"/);
		expect(markup).toContain('href="/files"');
		expect(markup).toContain("@xl/bento-grid:col-span-2");
		expect(markup).toMatch(/aria-labelledby="bento-item-title-[^"]+"/);
		expect(markup).toMatch(/<h3[^>]*data-slot="bento-item-title"/);
		expect(markup).toContain('aria-hidden="true"');
		expect(markup).toContain("Save your files");
	});
});

describe("Bento wide step", () => {
	it("adds the grid's wide columns from 56rem, after the 36rem ones", () => {
		const view = mount(BentoGrid({ columns: 2, wide: { columns: 3 } }));
		const grid = document.querySelector("[data-slot='bento-grid-layout']");
		expect(grid?.classList).toContain("@xl/bento-grid:grid-cols-2");
		expect(grid?.classList).toContain("@4xl/bento-grid:grid-cols-3");
		view.dispose();
	});

	it("adds a tile's wide spans and keeps its 36rem spans", () => {
		const view = mount(
			BentoItem({ colSpan: 1, rowSpan: 2, wide: { colSpan: 2, rowSpan: 1 } }),
		);
		const classes = [...tile().classList];
		expect(classes).toContain("@xl/bento-grid:col-span-1");
		expect(classes).toContain("@xl/bento-grid:row-span-2");
		expect(classes).toContain("@4xl/bento-grid:col-span-2");
		expect(classes).toContain("@4xl/bento-grid:row-span-1");
		view.dispose();
	});

	it("adds no wide class when wide is left out", () => {
		const view = mount(BentoItem({ colSpan: 2 }));
		expect([...tile().classList].some((name) => name.startsWith("@4xl/"))).toBe(
			false,
		);
		view.dispose();
	});
});

describe("BentoItemMedia fade", () => {
	const FADE = "[mask-image:linear-gradient(to_top,transparent,#000_2rem)]";

	it("fades by default and not with fade: false", () => {
		const view = mount(html`
			${BentoItemMedia({ children: "a" })}
			${BentoItemMedia({ fade: false, children: "b" })}
		`);
		const [faded, plain] = document.querySelectorAll(
			"[data-slot='bento-item-media']",
		);
		expect(faded?.classList).toContain(FADE);
		expect(plain?.classList).not.toContain(FADE);
		view.dispose();
	});
});

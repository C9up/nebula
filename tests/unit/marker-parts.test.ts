/** shadcn's Marker examples, written with MarkerIcon and MarkerContent. */

import { html } from "@c9up/aurora";
import { describe, expect, it, vi } from "vitest";
import {
	Marker,
	MarkerContent,
	MarkerIcon,
	markerVariants,
} from "../../src/atoms/Marker.js";
import { mount } from "./helpers.js";

describe("nebula > Marker parts", () => {
	it("renders an icon and a content as shadcn's default marker", () => {
		const view = mount(
			Marker({
				children: html`${MarkerIcon({ children: html`<svg></svg>` })}${MarkerContent(
					{ children: "Branch created" },
				)}`,
			}),
		);
		const marker = view.host.querySelector("[data-slot='marker']");
		expect(marker?.getAttribute("data-variant")).toBe("default");
		expect(marker?.getAttribute("role")).toBe("status");
		const icon = marker?.querySelector("[data-slot='marker-icon']");
		expect(icon?.getAttribute("aria-hidden")).toBe("true");
		expect(icon?.querySelector("svg")).not.toBeNull();
		expect(
			marker?.querySelector("[data-slot='marker-content']")?.textContent,
		).toBe("Branch created");
		view.dispose();
	});

	it("keeps the separator and border variants with the parts", () => {
		for (const variant of ["separator", "border"] as const) {
			const view = mount(
				Marker({
					variant,
					children: MarkerContent({ children: "Today" }),
				}),
			);
			const marker = view.host.querySelector("[data-slot='marker']");
			expect(marker?.getAttribute("data-variant")).toBe(variant);
			// The layouts bring their own lines: no span rule next to the parts.
			expect(view.host.querySelectorAll("span.h-px")).toHaveLength(0);
			view.dispose();
		}
	});

	it("lets a link sit inside the content, as shadcn's link example", () => {
		const view = mount(
			Marker({
				children: MarkerContent({
					children: html`See <a href="/changes">the changes</a>`,
				}),
			}),
		);
		expect(
			view.host.querySelector("[data-slot='marker-content'] a"),
		).not.toBeNull();
		view.dispose();
	});

	it("still takes icon and label together with the parts form's markup", () => {
		const view = mount(Marker({ icon: html`<svg></svg>`, label: "Saved" }));
		expect(
			view.host.querySelector("[data-slot='marker-icon'] svg"),
		).not.toBeNull();
		expect(
			view.host.querySelector("[data-slot='marker-content']")?.textContent,
		).toBe("Saved");
		view.dispose();
	});
});

describe("nebula > Marker as a link or a button", () => {
	it("dresses the caller's own element with markerVariants, parts inside", () => {
		const press = vi.fn();
		const parts = () =>
			html`${MarkerIcon({ children: html`<svg></svg>` })}${MarkerContent({ children: "Revert" })}`;
		const view = mount(
			html`<a href="#pr" data-slot="marker" class="${markerVariants()}">${parts()}</a><button
					type="button"
					data-slot="marker"
					class="${markerVariants({ class: "transition-colors hover:text-foreground" })}"
					@click="${press}"
				>${parts()}</button>`,
		);
		view.host.querySelector("button")?.click();
		expect(press).toHaveBeenCalledTimes(1);
		for (const element of view.host.querySelectorAll("a, button")) {
			expect(element.classList.contains("group/marker")).toBe(true);
			expect(
				element.querySelector("[data-slot='marker-content']"),
			).not.toBeNull();
		}
		view.dispose();
	});
});

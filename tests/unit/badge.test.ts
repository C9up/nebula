import { html, hydrate, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import { Badge } from "../../src/atoms/Badge.js";
import { disposeAll, mount } from "./helpers.js";

afterEach(() => {
	disposeAll();
	document.body.innerHTML = "";
});

function only(host: HTMLElement, selector: string): HTMLElement {
	const found = host.querySelector<HTMLElement>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

describe("nebula > Badge tones and dot", () => {
	it.each(["success", "warning", "info", "neutral"] as const)(
		"draws the %s tone and names it",
		(variant) => {
			const { host } = mount(html`${Badge({ variant, children: "State" })}`);
			const badge = only(host, "[data-slot=badge]");
			expect(badge.dataset.variant).toBe(variant);
			expect(badge.textContent).toBe("State");
			expect(badge.querySelector("[data-slot=badge-dot]")).toBeNull();
		},
	);

	it("hides the dot from screen readers and puts it before the text", () => {
		const { host } = mount(html`${Badge({ dot: true, children: "Ready" })}`);
		const dot = only(host, "[data-slot=badge-dot]");
		expect(dot.getAttribute("aria-hidden")).toBe("true");
		expect(dot.textContent).toBe("");
		expect(only(host, "[data-slot=badge]").firstElementChild).toBe(dot);
	});

	it("follows a dot and a tone that change, and leaves nothing behind", () => {
		const dot = signal(false);
		const variant = signal<"success" | "warning">("success");
		const view = mount(
			html`${Badge({ dot: () => dot(), variant: () => variant(), children: "x" })}`,
		);
		const badge = only(view.host, "[data-slot=badge]");
		dot(true);
		variant("warning");
		expect(badge.querySelectorAll("[data-slot=badge-dot]")).toHaveLength(1);
		expect(badge.dataset.variant).toBe("warning");
		dot(false);
		expect(badge.querySelector("[data-slot=badge-dot]")).toBeNull();
		view.dispose();
		expect(document.body.childElementCount).toBe(0);
	});

	it("is complete on the server and hydrates without a second dot", () => {
		const page = () => html`${Badge({ dot: true, children: "Ready" })}`;
		const host = document.createElement("div");
		document.body.appendChild(host);
		resetIds();
		host.innerHTML = renderToString(page());
		expect(host.querySelectorAll("[data-slot=badge-dot]")).toHaveLength(1);
		const stop = hydrate(host, page);
		expect(host.querySelectorAll("[data-slot=badge-dot]")).toHaveLength(1);
		expect(host.textContent).toBe("Ready");
		stop();
	});
});

import { html, renderToString } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	Node,
	NodeAction,
	NodeContent,
	NodeDescription,
	NodeFooter,
	NodeHeader,
	NodeTitle,
} from "../../src/organisms/Node.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

function card() {
	return Node({
		class: "w-64",
		children: html`${NodeHeader({
			children: html`${NodeTitle({ children: "Search the web" })}${NodeDescription({ children: "Tool call" })}${NodeAction({ children: "3" })}`,
		})}${NodeContent({ children: "Three sources found." })}${NodeFooter({ children: "1.2 s" })}`,
	});
}

describe("Node", () => {
	it("renders every part with its slot, in Vercel's order", () => {
		const view = mount(card());
		const node = document.querySelector<HTMLElement>("[data-slot='node']");
		expect(node?.className).toContain("w-64");
		// The class given replaces the default width rather than fighting it.
		expect(node?.className).not.toContain("w-96");
		expect(
			[...(node?.querySelectorAll<HTMLElement>("[data-slot]") ?? [])].map(
				(part) => part.dataset.slot,
			),
		).toEqual([
			"node-header",
			"node-title",
			"node-description",
			"node-action",
			"node-content",
			"node-footer",
		]);
		expect(node?.textContent).toBe(
			"Search the webTool call3Three sources found.1.2 s",
		);
		view.dispose();
	});

	it("puts the action in the header's second column only when there is one", () => {
		const view = mount(card());
		const header = document.querySelector<HTMLElement>(
			"[data-slot='node-header']",
		);
		expect(header?.className).toContain(
			"has-data-[slot=node-action]:grid-cols-[1fr_auto]",
		);
		view.dispose();
	});

	it("renders on the server with no style attribute", () => {
		const page = renderToString(card());
		expect(page).not.toMatch(/\sstyle=/);
		expect(page).toContain('data-slot="node-footer"');
	});
});

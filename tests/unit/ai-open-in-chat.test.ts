import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	OpenIn,
	OpenInChatGPT,
	OpenInClaude,
	OpenInContent,
	OpenInCursor,
	OpenInItem,
	OpenInLabel,
	OpenInScira,
	OpenInSeparator,
	OpenInT3,
	OpenInTrigger,
	OpenInv0,
	openInProviders,
} from "../../src/organisms/OpenInChat.js";
import { mount, portalContent, portals, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const QUERY = "How do I center a div? & more";

const trigger = (): HTMLElement | null =>
	document.querySelector<HTMLElement>("[data-slot='dropdown-menu-trigger']");
const links = (): HTMLAnchorElement[] => [
	...document.querySelectorAll<HTMLAnchorElement>("[data-slot='open-in-item']"),
];

async function opened(): Promise<void> {
	trigger()?.click();
	await tick();
}

describe("openInProviders", () => {
	it("puts the query, encoded, in each service's URL", () => {
		const q = "a b&c=d?é";
		const read = (url: string, name: string): string | null =>
			new URL(url).searchParams.get(name);
		const { chatgpt, claude, t3, scira, v0, cursor } = openInProviders;
		expect(read(chatgpt.createUrl(q), "prompt")).toBe(q);
		expect(read(chatgpt.createUrl(q), "hints")).toBe("search");
		expect(chatgpt.createUrl(q)).toMatch(/^https:\/\/chatgpt\.com\/\?/);
		expect(read(claude.createUrl(q), "q")).toBe(q);
		expect(claude.createUrl(q)).toMatch(/^https:\/\/claude\.ai\/new\?/);
		expect(read(t3.createUrl(q), "q")).toBe(q);
		expect(read(scira.createUrl(q), "q")).toBe(q);
		expect(read(v0.createUrl(q), "q")).toBe(q);
		expect(read(cursor.createUrl(q), "text")).toBe(q);
		expect(cursor.createUrl(q)).toMatch(
			/^https:\/\/cursor\.com\/link\/prompt\?/,
		);
		// Nothing of the query is left raw to break the URL.
		expect(claude.createUrl(q)).not.toContain("&c=");
	});
});

describe("OpenIn", () => {
	it("is an outline trigger that opens a menu of links", async () => {
		const view = mount(
			OpenIn({
				query: QUERY,
				children: () =>
					html`${OpenInTrigger({})}${OpenInContent({
						children: () =>
							html`${OpenInLabel({ children: "Open in" })}${OpenInChatGPT({})}${OpenInClaude(
								{},
							)}${OpenInT3({})}${OpenInScira({})}${OpenInv0({})}${OpenInCursor(
								{},
							)}${OpenInSeparator({})}`,
					})}`,
			}),
		);
		const button = trigger();
		expect(button?.textContent).toContain("Open in chat");
		expect(button?.className).toContain("border");
		expect(button?.querySelector("svg")).not.toBeNull();
		await opened();
		const menu = portalContent();
		expect(menu?.getAttribute("role")).toBe("menu");
		expect(menu?.className).toContain("w-60");
		const rows = links();
		expect(rows.map((row) => row.textContent?.split(" (")[0])).toEqual([
			"Open in ChatGPT",
			"Open in Claude",
			"Open in T3 Chat",
			"Open in Scira",
			"Open in v0",
			"Open in Cursor",
		]);
		for (const row of rows) {
			expect(row.getAttribute("role")).toBe("menuitem");
			expect(row.target).toBe("_blank");
			expect(row.rel).toBe("noopener noreferrer");
			expect(row.querySelector(".sr-only")?.textContent).toBe(
				" (opens in a new tab)",
			);
		}
		expect(new URL(rows[1]?.href ?? "").searchParams.get("q")).toBe(QUERY);
		view.dispose();
	});

	it("follows the query", async () => {
		const query = signal("first");
		const view = mount(
			OpenIn({
				query,
				children: () =>
					html`${OpenInTrigger({})}${OpenInContent({
						children: () => OpenInClaude({}),
					})}`,
			}),
		);
		await opened();
		query("second");
		expect(new URL(links()[0]?.href ?? "").searchParams.get("q")).toBe(
			"second",
		);
		view.dispose();
	});

	it("closes the menu once a link is followed", async () => {
		const onOpenChange = vi.fn();
		const view = mount(
			OpenIn({
				query: QUERY,
				onOpenChange,
				children: () =>
					html`${OpenInTrigger({})}${OpenInContent({
						children: () => OpenInClaude({}),
					})}`,
			}),
		);
		await opened();
		expect(onOpenChange).toHaveBeenLastCalledWith(true);
		const link = links()[0];
		// jsdom would try to navigate; the menu's reaction is what is tested.
		link?.addEventListener("click", (event) => event.preventDefault());
		link?.click();
		await tick();
		expect(onOpenChange).toHaveBeenLastCalledWith(false);
		expect(trigger()?.getAttribute("aria-expanded")).toBe("false");
		view.dispose();
	});

	it("takes another URL, texts and a custom item", async () => {
		const view = mount(
			OpenIn({
				query: "q",
				newTabLabel: " (nouvel onglet)",
				children: () =>
					html`${OpenInTrigger({ children: "Ouvrir dans…", hideChevron: true })}${OpenInContent(
						{
							children: () =>
								html`${OpenInClaude({
									createUrl: (q) =>
										`https://claude.example/?ask=${encodeURIComponent(q)}`,
									children: "Claude",
								})}${OpenInItem({
									href: (q) =>
										`https://example.com/search?q=${encodeURIComponent(q)}`,
									children: "Example",
								})}${OpenInItem({ children: "Plain row" })}`,
						},
					)}`,
			}),
		);
		expect(trigger()?.textContent).toBe("Ouvrir dans…");
		expect(trigger()?.querySelector("svg")).toBeNull();
		await opened();
		const [claude, example] = links();
		expect(claude?.href).toBe("https://claude.example/?ask=q");
		expect(claude?.textContent?.trim()).toBe("Claude (nouvel onglet)");
		expect(example?.href).toBe("https://example.com/search?q=q");
		expect(
			portalContent()?.querySelector("[data-slot='dropdown-menu-item']")
				?.textContent,
		).toBe("Plain row");
		view.dispose();
	});

	it("never links to a URL that is not a web one", async () => {
		const view = mount(
			OpenIn({
				query: "q",
				children: () =>
					html`${OpenInTrigger({})}${OpenInContent({
						children: () =>
							OpenInItem({ href: "javascript:alert(1)", children: "Bad" }),
					})}`,
			}),
		);
		await opened();
		expect(links()[0]?.hasAttribute("href")).toBe(false);
		view.dispose();
	});

	it("portals nothing until opened", () => {
		const view = mount(
			OpenIn({
				query: "q",
				children: () =>
					html`${OpenInTrigger({})}${OpenInContent({
						children: () => OpenInClaude({}),
					})}`,
			}),
		);
		expect(portals()).toHaveLength(0);
		view.dispose();
	});
});

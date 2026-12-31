import { html, hydrate, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import { TabBar, TabBarItem } from "../../src/organisms/TabBar.js";
import { disposeAll, mount } from "./helpers.js";

afterEach(() => {
	disposeAll();
	document.body.innerHTML = "";
});

const icon = () => html`<svg viewBox="0 0 24 24"></svg>`;

function only(host: ParentNode, selector: string): HTMLElement {
	const found = host.querySelector<HTMLElement>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

/** What a screen reader hears of an element: its text outside `aria-hidden`. */
function spoken(element: Element): string {
	const copy = element.cloneNode(true);
	if (!(copy instanceof Element)) throw new Error("not an element");
	for (const hidden of copy.querySelectorAll("[aria-hidden=true]")) {
		hidden.remove();
	}
	return (copy.textContent ?? "").replace(/\s+/g, " ").trim();
}

function item(props: Partial<Parameters<typeof TabBarItem>[0]> = {}) {
	return TabBarItem({ href: "/inbox", icon, label: "Inbox", ...props });
}

describe("nebula > TabBar", () => {
	it("is a named navigation holding a list of links, with no tab role", () => {
		const { host } = mount(
			html`${TabBar({ children: html`${item()}${item({ href: "/all", label: "All" })}` })}`,
		);
		expect(only(host, "nav").getAttribute("aria-label")).toBe("Main");
		expect(host.querySelectorAll("nav > ul > li > a[href]")).toHaveLength(2);
		expect(host.querySelector("[role]")).toBeNull();
		expect(host.querySelector("[tabindex]")).toBeNull();
	});

	it("marks the active entry with aria-current, and follows it", () => {
		const here = signal("/inbox");
		const { host } = mount(
			html`${TabBar({
				label: "Raccourcis",
				children: html`${item({ active: () => here() === "/inbox" })}${item({
					href: "/all",
					active: () => here() === "/all",
				})}`,
			})}`,
		);
		const links = [...host.querySelectorAll("a")];
		const current = () => links.map((a) => a.getAttribute("aria-current"));
		expect(current()).toEqual(["page", null]);
		here("/all");
		here("/inbox");
		here("/all");
		expect(current()).toEqual([null, "page"]);
		expect(only(host, "nav").getAttribute("aria-label")).toBe("Raccourcis");
	});

	it("shows 99+ and says the real number with its unit", () => {
		const { host } = mount(
			html`${item({ count: 1234, countLabel: (n) => `${n} unread` })}`,
		);
		const badge = only(host, "[data-slot=tab-bar-count]");
		expect(only(badge, "[aria-hidden=true]").textContent).toBe("99+");
		expect(spoken(only(host, "a"))).toBe("Inbox 1234 unread");
	});

	it("draws nothing for 0 or no count, and follows the count", () => {
		const count = signal<number | undefined>(undefined);
		const { host } = mount(
			html`${item({ count: () => count(), maxCount: 9 })}`,
		);
		const badge = () => host.querySelector("[data-slot=tab-bar-count]");
		expect(badge()).toBeNull();
		count(0);
		expect(badge()).toBeNull();
		count(9);
		expect(badge()?.firstElementChild?.textContent).toBe("9");
		count(10);
		expect(badge()?.firstElementChild?.textContent).toBe("9+");
		expect(host.querySelectorAll("[data-slot=tab-bar-count]")).toHaveLength(1);
		count(0);
		expect(badge()).toBeNull();
	});

	it("sets data-photon only when asked, and calls onClick", () => {
		let clicks = 0;
		const { host } = mount(
			html`${item({
				photon: true,
				onClick: (event) => {
					event.preventDefault();
					clicks++;
				},
			})}${item()}`,
		);
		const [first, second] = [...host.querySelectorAll("a")];
		expect(first?.hasAttribute("data-photon")).toBe(true);
		expect(second?.hasAttribute("data-photon")).toBe(false);
		first?.click();
		first?.click();
		expect(clicks).toBe(2);
	});

	it("is complete on the server, hydrates, and leaves nothing behind", () => {
		const count = signal(3);
		const page = () =>
			html`${TabBar({
				position: "fixed",
				children: item({ active: true, count: () => count() }),
			})}`;
		const host = document.createElement("div");
		document.body.appendChild(host);
		resetIds();
		host.innerHTML = renderToString(page());
		const link = only(host, "a");
		expect(link.getAttribute("href")).toBe("/inbox");
		expect(link.getAttribute("aria-current")).toBe("page");
		expect(spoken(link)).toBe("Inbox 3");
		const stop = hydrate(host, page);
		expect(only(host, "a")).toBe(link);
		count(4);
		expect(spoken(link)).toBe("Inbox 4");
		expect(host.querySelectorAll("[data-slot=tab-bar-count]")).toHaveLength(1);
		stop();
		host.remove();
		expect(document.body.childElementCount).toBe(0);
	});
});

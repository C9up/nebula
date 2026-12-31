import {
	html,
	hydrate,
	renderToString,
	resetIds,
	signal,
	type TemplateResult,
} from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	Timeline,
	TimelineContent,
	TimelineGroup,
	TimelineHeader,
	TimelineIndicator,
	TimelineItem,
	TimelineSeparator,
	type TimelineState,
	TimelineTime,
	TimelineTitle,
} from "../../src/molecules/Timeline.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

function event(
	title: string,
	state?: TimelineState | (() => TimelineState),
): TemplateResult {
	return TimelineItem({
		state,
		children: html`${TimelineIndicator()}${TimelineSeparator()}${TimelineHeader(
			{
				children: html`${TimelineTitle({ children: title })}${TimelineTime({
					dateTime: "2026-12-20T14:05",
					children: "14:05",
				})}`,
			},
		)}${TimelineContent({ children: `About ${title}` })}`,
	});
}

function journal(): TemplateResult {
	return Timeline({
		label: "Journal",
		children: () =>
			html`${TimelineGroup({
				label: "Today",
				children: html`${event("Outage", "current")}${event("Check")}`,
			})}${TimelineGroup({
				label: "Yesterday",
				children: () => html`${event("Works", "upcoming")}`,
			})}`,
	});
}

function one(host: ParentNode, selector: string): HTMLElement {
	const found = host.querySelector<HTMLElement>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

function all(host: ParentNode, selector: string): HTMLElement[] {
	return [...host.querySelectorAll<HTMLElement>(selector)];
}

describe("Timeline", () => {
	it("is an ordered list of days, each a named list of events", () => {
		const { host } = mount(journal());
		const root = one(host, "[data-slot=timeline]");
		expect(root.tagName).toBe("OL");
		expect(root.getAttribute("aria-label")).toBe("Journal");
		for (const list of all(host, "ol")) {
			for (const child of list.children) expect(child.tagName).toBe("LI");
		}
		const names = all(host, "[data-slot=timeline-list]").map(
			(list) =>
				host.querySelector(`#${list.getAttribute("aria-labelledby")}`)
					?.textContent,
		);
		expect(names.map((name) => name?.trim())).toEqual(["Today", "Yesterday"]);
		const headings = all(host, "[role=heading]");
		expect(headings.map((h) => h.getAttribute("aria-level"))).toEqual([
			"2",
			"2",
		]);
		// Not a live region: it would announce every day.
		expect(
			headings[0]?.querySelector("[data-slot=marker]")?.getAttribute("role"),
		).toBe("none");
	});

	it("dates each event and separates side-by-side texts", () => {
		const { host } = mount(journal());
		const item = one(host, "[data-slot=timeline-item]");
		const time = item.querySelector("time");
		expect(time?.getAttribute("datetime")).toBe("2026-12-20T14:05");
		expect(item.textContent).toContain("Outage 14:05");
	});

	it("writes the state, and says it in more than colour", () => {
		const { host } = mount(journal());
		const items = all(host, "[data-slot=timeline-item]");
		expect(items.map((item) => item.dataset.state)).toEqual([
			"current",
			"completed",
			"upcoming",
		]);
		expect(items.map((item) => item.getAttribute("aria-current"))).toEqual([
			"true",
			null,
			null,
		]);
		expect(
			all(host, "[data-slot=timeline-state]").map((s) => s.textContent),
		).toEqual(["", "", "Upcoming"]);
		for (const hidden of all(
			host,
			"[data-slot=timeline-indicator], [data-slot=timeline-separator]",
		)) {
			expect(hidden.getAttribute("aria-hidden")).toBe("true");
		}
	});

	it("follows a state, an orientation and a time position that change", async () => {
		const state = signal<TimelineState>("upcoming");
		const orientation = signal<"vertical" | "horizontal">("vertical");
		const position = signal<"left" | "below">("left");
		const { host } = mount(
			Timeline({
				orientation,
				timePosition: position,
				children: event("Outage", state),
			}),
		);
		const root = one(host, "ol");
		const item = one(host, "li");
		expect(root.dataset.orientation).toBe("vertical");
		expect(root.dataset.timePosition).toBe("left");

		state("current");
		orientation("horizontal");
		position("below");
		await tick();
		expect(item.dataset.state).toBe("current");
		expect(item.getAttribute("aria-current")).toBe("true");
		expect(item.textContent).not.toContain("Upcoming");
		expect(root.dataset.orientation).toBe("horizontal");
		expect(root.dataset.timePosition).toBe("below");

		state("muted");
		await tick();
		expect(item.dataset.state).toBe("muted");
		expect(item.getAttribute("aria-current")).toBeNull();
	});

	it("takes an icon as the node, and a class on every part", () => {
		const { host } = mount(
			Timeline({
				class: "c-root",
				children: TimelineGroup({
					label: "Today",
					class: "c-group",
					children: TimelineItem({
						class: "c-item",
						stateLabel: "Done",
						children: html`${TimelineIndicator({ class: "c-node", children: html`<svg></svg>` })}${TimelineSeparator({ class: "c-line" })}${TimelineHeader({ class: "c-header", children: html`${TimelineTitle({ class: "c-title", level: 4, children: "A" })}${TimelineTime({ class: "c-time", dateTime: "2026-12-20", children: "Dec 20" })}` })}${TimelineContent({ class: "c-content", children: "B" })}`,
					}),
				}),
			}),
		);
		for (const name of [
			"root",
			"group",
			"item",
			"node",
			"line",
			"header",
			"title",
			"time",
			"content",
		]) {
			expect(host.querySelector(`.c-${name}`), name).not.toBeNull();
		}
		expect(host.querySelector(".c-node svg")).not.toBeNull();
		expect(host.querySelector("h3")?.getAttribute("aria-level")).toBe("4");
		expect(host.querySelector("[data-slot=timeline-state]")?.textContent).toBe(
			"Done",
		);
	});

	it("renders on the server without style, and hydrates to the same list", () => {
		resetIds();
		const server = renderToString(journal());
		expect(server).not.toContain("style=");
		const host = document.createElement("div");
		host.innerHTML = server;
		document.body.appendChild(host);
		const before = host.textContent;
		resetIds();
		const dispose = hydrate(host, journal);
		expect(host.textContent).toBe(before);
		expect(all(host, "[data-slot=timeline-item]")).toHaveLength(3);
		for (const list of all(host, "[data-slot=timeline-list]")) {
			expect(
				host.querySelector(`#${list.getAttribute("aria-labelledby")}`),
			).not.toBeNull();
		}
		dispose();
	});
});

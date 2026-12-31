/**
 * The timeline's geometry in Chromium, on the server's markup, before any
 * script: the ends of the line, the centres of the nodes, the columns of the
 * times.
 */

import "../../nebula.css";
import { html, renderToString, type TemplateResult } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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

let host: HTMLElement;

beforeEach(() => {
	host = document.createElement("div");
	host.setAttribute("style", "width: 640px");
	document.body.appendChild(host);
});

afterEach(() => {
	host.remove();
});

interface Event {
	time?: string;
	lines?: number;
	state?: TimelineState;
	icon?: boolean;
}

function event({ time = "09:00", lines = 1, state, icon }: Event = {}) {
	const body = Array.from({ length: lines }, () => html`<p>Line</p>`);
	return TimelineItem({
		state,
		children: html`${TimelineIndicator(icon ? { children: html`<svg viewBox="0 0 8 8"></svg>` } : {})}${TimelineSeparator()}${TimelineHeader(
			{
				children: html`${TimelineTitle({ children: "Title" })}${TimelineTime({ dateTime: "2026-12-20", children: time })}`,
			},
		)}${TimelineContent({ children: body })}`,
	});
}

/** Three days of unequal heights, the middle one with a single event. */
function days(): TemplateResult {
	return html`${TimelineGroup({
		label: "Today",
		children: html`${event({ lines: 6 })}${event({ time: "yesterday 23:59", state: "current" })}`,
	})}${TimelineGroup({
		label: "Yesterday",
		children: html`${event({ icon: true, state: "upcoming" })}`,
	})}${TimelineGroup({
		label: "Before",
		children: html`${event({ lines: 3, state: "muted" })}${event({ lines: 4 })}`,
	})}`;
}

function show(
	props: Parameters<typeof Timeline>[0],
	dir: "ltr" | "rtl" = "ltr",
): void {
	host.dir = dir;
	host.innerHTML = renderToString(Timeline(props));
}

function at<T>(list: readonly T[], index: number): T {
	const found = list.at(index);
	if (found === undefined) throw new Error(`nothing at ${index}`);
	return found;
}

function rects(selector: string): DOMRect[] {
	return [...host.querySelectorAll<HTMLElement>(selector)]
		.filter((element) => getComputedStyle(element).display !== "none")
		.map((element) => element.getBoundingClientRect());
}

const centreX = (r: DOMRect): number => r.left + r.width / 2;
const centreY = (r: DOMRect): number => r.top + r.height / 2;

/** The stretches the drawn line covers along one axis, merged. */
function covered(axis: "x" | "y"): [number, number][] {
	const spans = rects(
		"[data-slot=timeline-separator], [data-slot=timeline-group-line]",
	)
		.map((r): [number, number] =>
			axis === "y" ? [r.top, r.bottom] : [r.left, r.right],
		)
		.sort((a, b) => a[0] - b[0]);
	const merged: [number, number][] = [];
	for (const [from, to] of spans) {
		const last = merged.at(-1);
		if (last !== undefined && from <= last[1] + 0.5) {
			last[1] = Math.max(last[1], to);
		} else merged.push([from, to]);
	}
	return merged;
}

/** One unbroken line, from the first node's centre to the last's. */
function expectLineJoinsNodes(axis: "x" | "y"): void {
	const centre = axis === "y" ? centreY : centreX;
	const nodes = rects("[data-slot=timeline-mark]")
		.map(centre)
		.sort((a, b) => a - b);
	const line = covered(axis);
	expect(line).toHaveLength(1);
	expect(line[0]?.[0]).toBeCloseTo(at(nodes, 0), 0);
	expect(line[0]?.[1]).toBeCloseTo(at(nodes, -1), 0);
	const across = axis === "y" ? centreX : centreY;
	const rail = across(at(rects("[data-slot=timeline-mark]"), 0));
	for (const r of rects(
		"[data-slot=timeline-mark], [data-slot=timeline-separator], [data-slot=timeline-group-line]",
	)) {
		expect(Math.abs(across(r) - rail)).toBeLessThanOrEqual(1);
	}
}

describe.each(["ltr", "rtl"] as const)("vertical timeline, %s", (dir) => {
	it.each(["left", "below"] as const)(
		"joins the nodes across days, time %s",
		(timePosition) => {
			show({ timePosition, children: days() }, dir);
			expectLineJoinsNodes("y");
		},
	);

	it("joins the nodes without day groups", () => {
		show({ children: html`${event()}${event({ lines: 5 })}${event()}` }, dir);
		expectLineJoinsNodes("y");
	});

	it("aligns every time on one edge, beside its title and before the line", () => {
		show({ children: days() }, dir);
		const times = rects("[data-slot=timeline-time]");
		const titles = rects("[data-slot=timeline-title]");
		const nodes = rects("[data-slot=timeline-mark]");
		const end = (r: DOMRect) => (dir === "ltr" ? r.right : r.left);
		for (const [index, time] of times.entries()) {
			expect(end(time)).toBeCloseTo(end(at(times, 0)), 0);
			const node = at(nodes, index);
			const title = at(titles, index);
			if (dir === "ltr") {
				expect(time.right).toBeLessThan(node.left);
				expect(title.left).toBeGreaterThan(node.right);
			} else {
				expect(time.left).toBeGreaterThan(node.right);
				expect(title.right).toBeLessThan(node.left);
			}
			expect(Math.abs(centreY(node) - (time.bottom - 10))).toBeLessThan(2);
			expect(Math.abs(centreY(node) - (title.bottom - 10))).toBeLessThan(2);
		}
	});

	it("puts the time under the title", () => {
		show({ timePosition: "below", children: days() }, dir);
		const times = rects("[data-slot=timeline-time]");
		for (const [index, title] of rects(
			"[data-slot=timeline-title]",
		).entries()) {
			const time = at(times, index);
			expect(time.top).toBeGreaterThanOrEqual(title.bottom - 0.5);
			if (dir === "ltr") expect(time.left).toBeCloseTo(title.left, 0);
			else expect(time.right).toBeCloseTo(title.right, 0);
		}
	});
});

describe.each(["ltr", "rtl"] as const)("horizontal timeline, %s", (dir) => {
	it.each(["left", "below"] as const)(
		"joins the nodes across days, time %s",
		(timePosition) => {
			show({ orientation: "horizontal", timePosition, children: days() }, dir);
			expectLineJoinsNodes("x");
			const nodes = rects("[data-slot=timeline-mark]");
			const times = rects("[data-slot=timeline-time]");
			const titles = rects("[data-slot=timeline-title]");
			for (const [index, node] of nodes.entries()) {
				const time = at(times, index);
				const title = at(titles, index);
				expect(title.top).toBeGreaterThan(centreY(node));
				if (timePosition === "left") {
					expect(time.bottom).toBeLessThanOrEqual(node.top + 0.5);
				} else expect(time.top).toBeGreaterThanOrEqual(title.bottom - 0.5);
			}
		},
	);
});

describe("states", () => {
	it("shapes each node differently", () => {
		show({
			children: html`${event()}${event({ state: "current" })}${event({ state: "upcoming" })}${event({ state: "muted" })}`,
		});
		const shapes = [
			...host.querySelectorAll<HTMLElement>("[data-slot=timeline-mark]"),
		].map((mark) => {
			const style = getComputedStyle(mark);
			return `${mark.offsetWidth} ${style.borderTopStyle} ${style.boxShadow === "none"}`;
		});
		expect(new Set(shapes).size).toBe(4);
	});
});

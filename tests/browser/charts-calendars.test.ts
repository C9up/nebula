/**
 * Charts, Agenda and Calendar on a server-rendered page whose ids differ from
 * the browser's, in Chromium: their elements are reached through refs, so the
 * first measurement, the keyboard and the pointer work all the same, and an
 * unmount leaves nothing running.
 */

import "../../nebula.css";
import { component, html, hydrate, renderToString } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Agenda, type AgendaChange } from "../../src/organisms/Agenda.js";
import { Calendar } from "../../src/organisms/Calendar.js";
import { Chart } from "../../src/organisms/Chart.js";
import { ChartContainer } from "../../src/organisms/ChartParts.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
	host = document.createElement("div");
	host.style.width = "500px";
	document.body.appendChild(host);
});

afterEach(() => {
	dispose?.();
	dispose = undefined;
	host.remove();
	vi.restoreAllMocks();
});

function find(selector: string): HTMLElement {
	const found = host.querySelector<HTMLElement>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

/** Render as a server would, give every id another value, then hydrate. */
function hydrated(view: () => ReturnType<typeof html>): void {
	const Page = component(view);
	host.innerHTML = renderToString(Page());
	for (const element of host.querySelectorAll("[id]")) {
		element.id = `server-${element.id}`;
	}
	dispose = hydrate(host, Page);
	// The page keeps the server's ids, which the browser's render did not make.
	for (const element of host.querySelectorAll("[id]")) {
		expect(element.id).toMatch(/^server-/);
	}
}

const unmount = (): void => {
	dispose?.();
	dispose = undefined;
};

const MONTHS = Array.from({ length: 12 }, (_unused, index) => ({
	month: `Month ${index + 1}`,
	visitors: 10 + index,
}));

const labels = (): number =>
	[...host.querySelectorAll("[data-slot='chart-plot'] text")].length;

describe("a hydrated chart", () => {
	it("measures its plot, and stops watching it once unmounted", async () => {
		host.style.width = "240px";
		const watched = vi.spyOn(ResizeObserver.prototype, "observe");
		const dropped = vi.spyOn(ResizeObserver.prototype, "disconnect");
		hydrated(
			() =>
				html`${Chart({
					label: "Visitors",
					categoryKey: "month",
					data: MONTHS,
					series: [{ key: "visitors", label: "Visitors" }],
					type: "bar",
					valueAxis: false,
				})}`,
		);
		expect(watched).toHaveBeenCalledWith(find("[data-slot=chart-plot]"));
		// The server thinned the labels for 600 px: this plot is narrower.
		await vi.waitFor(() => expect(labels()).toBeLessThan(MONTHS.length));
		expect(labels()).toBeGreaterThan(0);

		find("[data-slot=chart-plot]").focus();
		await userEvent.keyboard("{ArrowRight}");
		expect(find("[role=status]").textContent).toContain("Month 1");

		expect(dropped).not.toHaveBeenCalled();
		unmount();
		expect(dropped).toHaveBeenCalledTimes(1);
	});

	it("paints the colours on its own container", () => {
		const config = { visitors: { label: "Visitors", color: "rgb(1, 2, 3)" } };
		hydrated(() => html`${ChartContainer({ id: "t", config })}`);
		expect(
			find("[data-slot=chart-container]").style.getPropertyValue(
				"--color-visitors",
			),
		).toBe("rgb(1, 2, 3)");
	});
});

describe("a hydrated Agenda", () => {
	const moves: AgendaChange[] = [];
	const view = () =>
		html`${Agenda({
			label: "Week",
			columns: [
				{ key: "mon", label: "Monday" },
				{ key: "tue", label: "Tuesday" },
			],
			events: [
				{
					key: "a",
					column: "mon",
					start: "12:00",
					end: "13:00",
					title: "A",
					movable: true,
				},
				{ key: "b", column: "mon", start: "14:00", end: "15:00", title: "B" },
			],
			hours: [7, 20],
			bodyClass: "max-h-60",
			onMove: (change) => moves.push(change),
		})}`;
	const event = (key: string) =>
		find(`[data-slot=agenda-event][data-key=${key}]`);

	beforeEach(() => {
		moves.length = 0;
	});

	it("scrolls to the first event as it mounts", () => {
		hydrated(view);
		const body = find("[data-slot=agenda-body]");
		const top =
			event("a").getBoundingClientRect().top - body.getBoundingClientRect().top;
		expect(body.scrollTop).toBeGreaterThan(0);
		expect(top).toBeGreaterThan(0);
		expect(top).toBeLessThan(40);
	});

	it("moves the focus with the arrows and an event with the pointer", async () => {
		hydrated(view);
		event("a").focus();
		await userEvent.keyboard("{ArrowDown}");
		expect(document.activeElement).toBe(event("b"));

		await userEvent.dragAndDrop(event("a"), event("a"), {
			sourcePosition: { x: 10, y: 10 },
			targetPosition: { x: 10, y: 40 },
		});
		expect(moves).toHaveLength(1);
		expect(moves[0]?.start).not.toBe("12:00");
	});

	it("leaves no interval behind", () => {
		const started = vi.spyOn(window, "setInterval");
		const stopped = vi.spyOn(window, "clearInterval");
		hydrated(view);
		expect(started).toHaveBeenCalledTimes(1);
		unmount();
		expect(stopped).toHaveBeenCalledWith(started.mock.results[0]?.value);
	});
});

describe("a hydrated Calendar", () => {
	it("moves the focus to the day the arrows reach", async () => {
		hydrated(
			() =>
				html`${Calendar({ defaultValue: new Date(2026, 2, 10), locale: "en-US" })}`,
		);
		find("[data-slot=calendar-day][data-cursor]").focus();
		await userEvent.keyboard("{ArrowRight}");
		expect(document.activeElement?.getAttribute("aria-label")).toContain("11");
		await userEvent.keyboard("{PageDown}");
		expect(document.activeElement?.getAttribute("aria-label")).toContain(
			"April",
		);
	});
});

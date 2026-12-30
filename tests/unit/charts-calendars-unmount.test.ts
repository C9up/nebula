// @vitest-environment jsdom
/**
 * What the charts, Agenda and Calendar start is stopped when they unmount: no
 * timer, and no listener on the window or the document.
 */

import { render } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Agenda } from "../../src/organisms/Agenda.js";
import { Calendar } from "../../src/organisms/Calendar.js";
import { Chart } from "../../src/organisms/Chart.js";

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe("unmounting", () => {
	it.each([
		[
			"Agenda",
			() =>
				Agenda({
					label: "Day",
					columns: [{ key: "a", label: "A" }],
					events: [],
				}),
		],
		["Calendar", () => Calendar({})],
		[
			"Chart",
			() =>
				Chart({
					label: "Visitors",
					categoryKey: "month",
					data: [{ month: "Jan", visitors: 1 }],
					series: [{ key: "visitors", label: "Visitors" }],
				}),
		],
	])("%s leaves no timer and no global listener", (_name, view) => {
		vi.useFakeTimers();
		const listened = [window, document].map((target) =>
			vi.spyOn(target, "addEventListener"),
		);
		const host = document.createElement("div");
		document.body.appendChild(host);
		render(view(), host)();
		host.remove();
		expect(vi.getTimerCount()).toBe(0);
		for (const spy of listened) expect(spy).not.toHaveBeenCalled();
	});
});

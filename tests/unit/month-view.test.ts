import { render, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	dayInMonth,
	isDay,
	MonthView,
	type MonthViewChange,
	type MonthViewEntry,
	type MonthViewProps,
	shiftDay,
	shiftMonth,
	weeksOfMonth,
} from "../../src/organisms/MonthView.js";

describe("days as text", () => {
	it("knows the days there are", () => {
		expect(["2026-02-28", "2028-02-29"].every(isDay)).toBe(true);
		for (const text of ["2026-02-29", "2026-13-01", "2026-3-1", "", "today"])
			expect(isDay(text)).toBe(false);
	});

	it("crosses months, years and clock changes", () => {
		expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
		expect(shiftDay("2026-03-29", 1)).toBe("2026-03-30");
		expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
		expect(shiftMonth("2026-12", 1)).toBe("2027-01");
		expect(shiftMonth("2026-01", -1)).toBe("2025-12");
	});

	it("keeps the day of the month, or the last there is", () => {
		expect(dayInMonth("2026-01-31", "2026-02")).toBe("2026-02-28");
		expect(dayInMonth("2026-01-15", "2026-02")).toBe("2026-02-15");
	});

	it("covers a month with whole weeks", () => {
		// February 2027 starts on a Monday and has 28 days.
		expect(weeksOfMonth("2027-02", 1)).toHaveLength(4);
		expect(weeksOfMonth("2027-02", 1, true)).toHaveLength(6);
		const march = weeksOfMonth("2026-03", 1);
		expect(march).toHaveLength(6);
		expect(march[0]?.[0]).toBe("2026-02-23");
		expect(march[5]?.[6]).toBe("2026-04-05");
		expect(weeksOfMonth("2026-03", 0)[0]?.[0]).toBe("2026-03-01");
	});
});

const start: MonthViewEntry[] = [
	{ key: "a", date: "2026-03-14", title: "Write", time: "09:00" },
	{ key: "b", date: "2026-03-14", title: "Read", detail: "Chapter two" },
	{ key: "c", date: "2026-03-20", title: "Send", tone: "success" },
	{ key: "d", date: "2026-04-02", title: "Pay" },
	{ key: "e", date: "2026-02-31", title: "Never" },
];

let host: HTMLElement;
let stop: (() => void) | undefined;
let changes: MonthViewChange[] = [];
let months: unknown[] = [];
let days: string[] = [];
const entries = signal<readonly MonthViewEntry[]>(start);

beforeEach(() => {
	entries(start);
	changes = [];
	months = [];
	days = [];
	host = document.createElement("div");
	document.body.append(host);
});
afterEach(() => {
	stop?.();
	stop = undefined;
	host.remove();
	vi.useRealTimers();
});

function show(props: Partial<MonthViewProps> = {}): void {
	stop = render(
		MonthView({
			label: "Tasks",
			entries,
			today: "2026-03-14",
			locale: "en-GB",
			onMonthChange: (month, range) => {
				months.push([month, range.from, range.to]);
			},
			onDayChange: (day) => {
				days.push(day);
			},
			onMove: (change) => {
				changes.push(change);
			},
			...props,
		}),
		host,
	);
}

const all = (slot: string): HTMLElement[] => [
	...host.querySelectorAll<HTMLElement>(`[data-slot="${slot}"]`),
];
const one = (slot: string, key: string): HTMLElement => {
	const found = all(slot).find((element) => element.dataset.key === key);
	if (found === undefined) throw new Error(`no ${slot} ${key}`);
	return found;
};
const cell = (day: string): HTMLElement => one("month-view-cell", day);
const listed = (): (string | undefined)[] =>
	all("month-view-entry").map((element) => element.dataset.key);
const picked = (): (string | undefined)[] =>
	all("month-view-cell")
		.filter((element) => element.dataset.picked !== undefined)
		.map((element) => element.dataset.key);
const button = (name: string): HTMLButtonElement => {
	const found = [...host.querySelectorAll("button")].find(
		(b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name,
	);
	if (found === undefined) throw new Error(`no button ${name}`);
	return found;
};
const said = (): string | null | undefined =>
	host.querySelector('[role="status"]')?.textContent;
/** A date in full, as the locale writes it: its commas vary with the engine. */
const full = (day: string, locale = "en-GB"): string =>
	new Intl.DateTimeFormat(locale, {
		dateStyle: "full",
		timeZone: "UTC",
	}).format(new Date(day));
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
/** Press keys where the focus is, as a reader does. */
async function type(...keys: string[]): Promise<void> {
	for (const key of keys) {
		document.activeElement?.dispatchEvent(
			new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
		);
		await settle();
	}
}
const focused = (): string | undefined =>
	document.activeElement instanceof HTMLElement
		? document.activeElement.dataset.key
		: undefined;

describe("MonthView", () => {
	it("opens on today and lists what it holds", () => {
		show();
		expect(picked()).toEqual(["2026-03-14"]);
		expect(listed()).toEqual(["a", "b"]);
		expect(cell("2026-03-14").getAttribute("aria-current")).toBe("date");
		expect(cell("2026-03-14").getAttribute("aria-label")).toBe(
			`${full("2026-03-14")}, 2 entries`,
		);
		expect(cell("2026-03-20").getAttribute("aria-label")).toMatch(/1 entry$/);
		expect(cell("2026-03-15").getAttribute("aria-label")).toBe(
			full("2026-03-15"),
		);
		expect(host.textContent).not.toContain("Never");
	});

	it("opens on the first of a month without today, or on the day asked for", () => {
		show({ defaultMonth: "2026-05" });
		expect(picked()).toEqual(["2026-05-01"]);
		expect(host.textContent).toContain("Nothing on this day");
		stop?.();
		show({ defaultDay: "2026-04-02" });
		expect(picked()).toEqual(["2026-04-02"]);
		expect(listed()).toEqual(["d"]);
	});

	it("ignores a month or a day that is not one", () => {
		show({ defaultMonth: "2026-13", defaultDay: "2026-02-30" });
		expect(picked()).toEqual(["2026-03-14"]);
	});

	it("starts the week where the locale does, or where it is told", () => {
		const first = (): string | null | undefined =>
			host.querySelector('[role="columnheader"]')?.getAttribute("aria-label");
		show();
		expect(first()).toBe("Monday");
		expect(all("month-view-cell")[0]?.dataset.key).toBe("2026-02-23");
		stop?.();
		show({ weekStartsOn: 0 });
		expect(first()).toBe("Sunday");
		expect(all("month-view-cell")[0]?.dataset.key).toBe("2026-03-01");
	});

	it("says what a full day has no room for", () => {
		entries(
			["1", "2", "3", "4"].map((key) => ({
				key,
				date: key === "4" ? "2026-03-15" : "2026-03-14",
				title: key,
			})),
		);
		show();
		expect(all("month-view-more")).toHaveLength(0);
		entries(
			["1", "2", "3", "4"].map((key) => ({
				key,
				date: "2026-03-14",
				title: key,
			})),
		);
		expect(
			[
				...cell("2026-03-14").querySelectorAll<HTMLElement>(
					'[data-slot="month-view-pill"]',
				),
			].map((pill) => pill.dataset.key),
		).toEqual(["1", "2"]);
		expect(all("month-view-more")[0]?.textContent).toBe("2 more");
		expect(listed()).toEqual(["1", "2", "3", "4"]);
	});

	it("turns the month, and tells which days it has in view", () => {
		show();
		button("Next month").click();
		expect(months).toEqual([["2026-04", "2026-03-30", "2026-05-03"]]);
		expect(picked()).toEqual(["2026-04-01"]);
		// A day nobody chose is not announced as chosen.
		expect(days).toEqual([]);
		button("Today").click();
		expect(picked()).toEqual(["2026-03-14"]);
		expect(months).toHaveLength(2);
		button("Previous month").click();
		expect(months[2]).toEqual(["2026-02", "2026-01-26", "2026-03-01"]);
	});

	it("goes to the month of a day chosen at its edge", async () => {
		show();
		cell("2026-04-02").click();
		await settle();
		expect(days).toEqual(["2026-04-02"]);
		expect(months).toHaveLength(1);
		expect(picked()).toEqual(["2026-04-02"]);
		expect(listed()).toEqual(["d"]);
		expect(focused()).toBe("2026-04-02");
	});

	it("waits for the month its caller decides", async () => {
		const month = signal("2026-03");
		show({ month });
		cell("2026-03-31").focus();
		await type("ArrowDown");
		expect(months).toEqual([["2026-04", "2026-03-30", "2026-05-03"]]);
		expect(picked()).toEqual(["2026-03-14"]);
		month("2026-04");
		await settle();
		expect(picked()).toEqual(["2026-04-07"]);
		expect(focused()).toBe("2026-04-07");
	});

	it("goes on from a day at the edge while its month is awaited", async () => {
		const month = signal("2026-03");
		show({ month });
		cell("2026-03-31").focus();
		await type("ArrowRight");
		expect(focused()).toBe("2026-04-01");
		await type("ArrowRight");
		expect(focused()).toBe("2026-04-02");
		month("2026-04");
		await settle();
		expect(focused()).toBe("2026-04-02");
		expect(picked()).toEqual(["2026-04-02"]);
	});

	it("leaves the focus alone when the month comes much later", async () => {
		const month = signal("2026-03");
		show({ month });
		cell("2026-03-31").focus();
		await type("PageDown");
		vi.useFakeTimers();
		vi.setSystemTime(Date.now() + 60_000);
		month("2026-04");
		await Promise.resolve();
		await Promise.resolve();
		expect(focused()).not.toBe("2026-04-30");
	});

	it("does not take the focus back from someone who left", async () => {
		const month = signal("2026-03");
		const elsewhere = document.createElement("input");
		host.before(elsewhere);
		show({ month });
		cell("2026-03-31").focus();
		await type("ArrowDown");
		elsewhere.focus();
		month("2026-04");
		await settle();
		expect(document.activeElement).toBe(elsewhere);
		elsewhere.remove();
	});

	it("walks the days with the keyboard, from one tab stop", async () => {
		show();
		expect(all("month-view-cell").filter((c) => c.tabIndex === 0)).toHaveLength(
			1,
		);
		cell("2026-03-14").focus();
		const walk: [string, string][] = [
			["ArrowRight", "2026-03-15"],
			["ArrowUp", "2026-03-08"],
			["ArrowLeft", "2026-03-07"],
			["ArrowDown", "2026-03-14"],
			["Home", "2026-03-09"],
			["End", "2026-03-15"],
			["PageDown", "2026-04-15"],
			["PageUp", "2026-03-15"],
		];
		for (const [key, day] of walk) {
			await type(key);
			expect([key, focused()]).toEqual([key, day]);
		}
	});

	it("leaves the shortcuts of the browser alone", () => {
		show();
		const press = new KeyboardEvent("keydown", {
			key: "ArrowLeft",
			altKey: true,
			bubbles: true,
			cancelable: true,
		});
		cell("2026-03-14").dispatchEvent(press);
		expect(press.defaultPrevented).toBe(false);
		expect(picked()).toEqual(["2026-03-14"]);
	});

	it("mirrors the arrows in a right-to-left page", async () => {
		host.dir = "rtl";
		host.style.direction = "rtl";
		show();
		cell("2026-03-14").focus();
		await type("ArrowLeft");
		expect(focused()).toBe("2026-03-15");
	});

	it("goes from a day to its entries with Enter", async () => {
		const opened: string[] = [];
		show({ onActivate: (entry) => opened.push(entry.key) });
		cell("2026-03-14").focus();
		await type("Enter");
		expect(document.activeElement?.closest("li")?.dataset.key).toBe("a");
		if (document.activeElement instanceof HTMLElement)
			document.activeElement.click();
		expect(opened).toEqual(["a"]);
		cell("2026-03-15").click();
		await settle();
		await type(" ");
		expect(document.activeElement?.getAttribute("aria-label")).toBe(
			full("2026-03-15"),
		);
	});

	it("moves an entry to the next day chosen", async () => {
		show();
		button("Move Write").click();
		await settle();
		expect(said()).toBe("Choose a day for Write.");
		expect(focused()).toBe("2026-03-14");
		await type("ArrowDown");
		expect(cell("2026-03-21").dataset.over).toBe("");
		expect(changes).toEqual([]);
		await type("Enter");
		expect(changes).toEqual([{ entry: start[0], date: "2026-03-21" }]);
		expect(said()).toBe(`Write moved to ${full("2026-03-21")}.`);
		expect(all("month-view-moving")).toHaveLength(0);
		// The caller has the last word.
		expect(entries()).toEqual(start);
		// The next day chosen is only looked at.
		cell("2026-03-10").click();
		expect(changes).toHaveLength(1);
	});

	it("moves an entry to another month", async () => {
		show();
		button("Move Read").click();
		button("Next month").click();
		cell("2026-04-22").click();
		await settle();
		expect(changes).toEqual([{ entry: start[1], date: "2026-04-22" }]);
	});

	it("gives an entry back on Escape, on Cancel and on its own day", async () => {
		show();
		const outer = vi.fn();
		host.addEventListener("keydown", outer);
		button("Move Read").click();
		await settle();
		await type("PageDown");
		expect(picked()).toEqual(["2026-04-14"]);
		outer.mockClear();
		await type("Escape");
		expect(outer).not.toHaveBeenCalled();
		expect(said()).toBe("Read put back.");
		expect(picked()).toEqual(["2026-03-14"]);
		expect(document.activeElement).toBe(button("Move Read"));
		await type("Escape");
		expect(outer).toHaveBeenCalledOnce();

		button("Move Read").click();
		button("Cancel").click();
		expect(all("month-view-moving")).toHaveLength(0);
		button("Move Read").click();
		cell("2026-03-14").click();
		expect(all("month-view-moving")).toHaveLength(0);
		expect(changes).toEqual([]);
	});

	it("keeps an entry from the days that refuse it", async () => {
		show({ canMove: (_entry, date) => date >= "2026-03-14" });
		expect(cell("2026-03-10").getAttribute("aria-disabled")).toBeNull();
		button("Move Write").click();
		expect(cell("2026-03-10").getAttribute("aria-disabled")).toBe("true");
		expect(cell("2026-03-16").getAttribute("aria-disabled")).toBeNull();
		cell("2026-03-10").click();
		expect(changes).toEqual([]);
		// It still waits for a day.
		expect(all("month-view-moving")).toHaveLength(1);
		cell("2026-03-16").click();
		expect(changes).toHaveLength(1);
	});

	it("gives an entry back on its own day, even one that would refuse it", () => {
		show({ canMove: (_entry, date) => date > "2026-03-14" });
		button("Move Write").click();
		expect(cell("2026-03-14").getAttribute("aria-disabled")).toBeNull();
		cell("2026-03-14").click();
		expect(all("month-view-moving")).toHaveLength(0);
	});

	it("chooses a day, not the entry on it, for one that waits", () => {
		const opened: string[] = [];
		show({ onActivate: (entry) => opened.push(entry.key) });
		button("Move Write").click();
		one("month-view-pill", "c").click();
		expect(opened).toEqual([]);
		expect(changes).toEqual([{ entry: start[0], date: "2026-03-20" }]);
	});

	it("offers to move only what can move", () => {
		entries([
			{ key: "a", date: "2026-03-14", title: "Write", movable: false },
			{ key: "b", date: "2026-03-14", title: "Read" },
		]);
		show();
		expect(all("month-view-move").map((b) => b.dataset.key)).toEqual(["b"]);
		stop?.();
		show({ onMove: undefined });
		expect(all("month-view-move")).toHaveLength(0);
	});

	it("lets go of an entry that someone else removed", () => {
		show();
		button("Move Write").click();
		entries(start.slice(1));
		expect(all("month-view-moving")).toHaveLength(0);
		cell("2026-03-16").click();
		expect(changes).toEqual([]);
	});

	it("leaves a finger that slides over an entry to the page", () => {
		show();
		const slide = (pointerType: string): number => {
			const send = (target: EventTarget, name: string, clientX: number) =>
				target.dispatchEvent(
					new PointerEvent(name, {
						bubbles: true,
						button: 0,
						clientX,
						isPrimary: true,
						pointerId: 3,
						pointerType,
					}),
				);
			send(one("month-view-pill", "a"), "pointerdown", 0);
			send(window, "pointermove", 50);
			const copies = document.querySelectorAll(
				'[data-slot="month-view-copy"]',
			).length;
			send(window, "pointercancel", 50);
			return copies;
		};
		expect([slide("mouse"), slide("touch")]).toEqual([1, 0]);
	});

	it("follows its entries without drawing them again", () => {
		show();
		const before = one("month-view-entry", "b");
		entries([
			{ key: "b", date: "2026-03-14", title: "Read twice" },
			{ key: "a", date: "2026-03-16", title: "Write" },
		]);
		expect(listed()).toEqual(["b"]);
		expect(one("month-view-entry", "b")).toBe(before);
		expect(before.textContent).toContain("Read twice");
		expect(cell("2026-03-16").textContent).toContain("Write");
	});

	it("follows the day past midnight, unless another was chosen", () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 2, 14, 23, 59, 30));
		show({ today: undefined });
		expect(picked()).toEqual(["2026-03-14"]);
		vi.advanceTimersByTime(60_000);
		expect(picked()).toEqual(["2026-03-15"]);
		cell("2026-03-15").click();
		vi.setSystemTime(new Date(2026, 2, 16, 0, 1));
		vi.advanceTimersByTime(60_000);
		expect(cell("2026-03-16").dataset.today).toBe("");
		expect(picked()).toEqual(["2026-03-15"]);
	});

	it("draws what its caller puts in it, in its caller's words", () => {
		show({
			locale: "fr-CH",
			labels: { move: "Déplacer {title}", count: (n) => `${n} tâches` },
			renderEntry: (entry) => `« ${entry().title} »`,
			renderDayActions: (day) => `add on ${day()}`,
			renderHeaderActions: () => "more",
		});
		expect(button("Déplacer Write")).toBeDefined();
		expect(one("month-view-entry", "a").textContent).toContain("« Write »");
		expect(all("month-view-day")[0]?.textContent).toContain(
			"add on 2026-03-14",
		);
		expect(cell("2026-03-14").getAttribute("aria-label")).toBe(
			`${full("2026-03-14", "fr-CH")}, 2 tâches`,
		);
		expect(all("month-view-header")[0]?.textContent).toContain("mars 2026");
	});
});

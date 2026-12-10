/**
 * LogView, in jsdom and on the server: lines and their ANSI classes, the
 * filter and the level toggles, line links, the polite announcements, and
 * what the server sends. 500,000 lines and following the end are in
 * `tests/browser/log-view.test.ts`.
 */

import { html, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	guessLogLevel,
	type LogLine,
	LogView,
	type LogViewProps,
} from "../../src/organisms/LogView.js";
import { mount, tick } from "./helpers.js";

const ESC = "\u001b";

const disposers: (() => void)[] = [];
afterEach(() => {
	for (const dispose of disposers.splice(0)) dispose();
	vi.useRealTimers();
	location.hash = "";
});

/** Microtasks only: `tick` waits on a timer, faked in one test. */
const flush = (): Promise<void> => Promise.resolve().then(() => undefined);

function view(props: LogViewProps): HTMLElement {
	const mounted = mount(html`${LogView({ follow: false, ...props })}`);
	disposers.push(() => mounted.dispose());
	return mounted.host;
}

const lineTexts = (host: HTMLElement): string[] =>
	[...host.querySelectorAll("[data-slot=log-line-text]")].map(
		(cell) => cell.textContent ?? "",
	);

const input = (host: HTMLElement): HTMLInputElement => {
	const element = host.querySelector<HTMLInputElement>("input");
	if (element === null) throw new Error("no filter");
	return element;
};

function type(host: HTMLElement, value: string): void {
	const field = input(host);
	field.value = value;
	field.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("LogView", () => {
	it("shows the lines with their ANSI colours as classes, and no code in the text", async () => {
		const host = view({
			lines: [`${ESC}[1;31merror${ESC}[0m: not found`, "plain", "10%\r100%"],
		});
		await tick();
		expect(lineTexts(host)).toEqual(["error: not found", "plain", "100%"]);
		const red = host.querySelector("[data-slot=log-line-text] span");
		expect(red?.className).toBe("text-red-700 dark:text-red-400 font-bold");
		expect(red?.getAttribute("style")).toBeNull();
		expect(host.textContent).not.toContain(ESC);
	});

	it("numbers the lines with links to their address", async () => {
		const host = view({ lines: ["a", "b", "c"] });
		await tick();
		const links = [...host.querySelectorAll("[data-slot=log-line-number] a")];
		expect(links.map((link) => link.getAttribute("href"))).toEqual([
			"#L1",
			"#L2",
			"#L3",
		]);
		expect(links[1]?.getAttribute("aria-label")).toBe("Line 2");
		expect(
			host.querySelector("[data-slot=log-line-number]")?.className,
		).toContain("select-none");

		const plain = view({ lines: ["a"], anchor: false });
		await tick();
		expect(plain.querySelector("[data-slot=log-line-number] a")).toBeNull();
		expect(
			plain.querySelector("[data-slot=log-line-number]")?.textContent,
		).toBe("1");
	});

	it("shows the level as a tag, in words, and the time of an entry", async () => {
		const lines: LogLine[] = [
			{
				text: "listening",
				level: "info",
				time: new Date("2026-12-05T08:30:01.250Z"),
			},
			{ text: "disk almost full", level: "warn", time: "08:30:02" },
			"no level",
		];
		const host = view({ lines });
		await tick();
		const tags = [...host.querySelectorAll("[data-slot=log-line-level]")].map(
			(tag) => tag.textContent,
		);
		expect(tags).toEqual(["INF", "WRN", ""]);
		const times = [...host.querySelectorAll("[data-slot=log-line-time]")].map(
			(time) => time.textContent,
		);
		expect(times).toEqual(["08:30:01.250", "08:30:02", ""]);
		expect(host.querySelector("[data-level=warn]")?.className).toContain(
			"bg-amber-500/10",
		);
	});

	it("guesses a level from common words", () => {
		expect(guessLogLevel("ERROR: boom")).toBe("error");
		expect(guessLogLevel(`${ESC}[33mwarning${ESC}[0m slow`)).toBe("warn");
		expect(guessLogLevel("[debug] cache hit")).toBe("debug");
		expect(guessLogLevel("info  ready")).toBe("info");
		expect(guessLogLevel("errors are fine here")).toBeUndefined();
	});

	it("filters by text, case ignored, and counts what is left", async () => {
		const onFilterChange = vi.fn();
		const host = view({
			lines: ["GET /api 200", "POST /login 401", "get /health 200"],
			onFilterChange,
		});
		await tick();
		expect(host.textContent).toContain("3 lines");
		type(host, "get");
		await tick();
		expect(lineTexts(host)).toEqual(["GET /api 200", "get /health 200"]);
		expect(onFilterChange).toHaveBeenLastCalledWith("get");
		expect(host.textContent).toContain("2 of 3 lines");
		// The numbers stay the lines' own.
		expect(
			[...host.querySelectorAll("[data-slot=log-line]")].map((line) =>
				line.getAttribute("data-line"),
			),
		).toEqual(["1", "3"]);

		type(host, "nothing");
		await tick();
		expect(host.querySelector("[data-slot=log-empty]")?.textContent).toBe(
			"No line matches the filter.",
		);
	});

	it("hides a level with its toggle, and keeps lines without a level", async () => {
		const onLevelsChange = vi.fn();
		const host = view({
			lines: ["error: a", "info: b", "debug: c", "plain"],
			levelOf: guessLogLevel,
			onLevelsChange,
		});
		await tick();
		const toggles = [...host.querySelectorAll<HTMLElement>("[aria-pressed]")];
		expect(toggles.map((toggle) => toggle.textContent?.trim())).toEqual([
			"Errors",
			"Warnings",
			"Info",
			"Debug",
		]);
		toggles[3]?.click();
		await tick();
		expect(lineTexts(host)).toEqual(["error: a", "info: b", "plain"]);
		expect(onLevelsChange.mock.calls.at(-1)?.[0]).toEqual(
			new Set(["error", "warn", "info"]),
		);
	});

	it("reads only the new lines of a log that grows", async () => {
		const levelOf = vi.fn(guessLogLevel);
		const lines = signal<readonly string[]>(["a", "b"]);
		const host = view({ lines, levelOf });
		await tick();
		expect(levelOf).toHaveBeenCalledTimes(2);
		lines([...lines(), "c", "error: d"]);
		await tick();
		expect(levelOf).toHaveBeenCalledTimes(4);
		expect(lineTexts(host)).toEqual(["a", "b", "c", "error: d"]);
		// A new log is read again.
		lines(["x"]);
		await tick();
		expect(levelOf).toHaveBeenCalledTimes(5);
		expect(lineTexts(host)).toEqual(["x"]);
	});

	it("tells a screen reader of new lines, politely and at most once a second", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		const lines = signal<readonly string[]>(["start"]);
		const host = view({
			lines,
			labels: { newLines: (count) => `${count} nouvelles lignes` },
		});
		await flush();
		const log = host.querySelector("[role=log]");
		expect(log?.textContent).toBe("");
		lines([...lines(), "one"]);
		await flush();
		vi.advanceTimersByTime(1000);
		await flush();
		expect(log?.textContent).toBe("one");
		lines([...lines(), "two", "three"]);
		await flush();
		lines([...lines(), "four"]);
		await flush();
		expect(log?.textContent).toBe("one");
		vi.advanceTimersByTime(1000);
		await flush();
		expect(log?.textContent).toBe("3 nouvelles lignes");
	});

	it("marks the line of the address, and clears a filter that hides it", async () => {
		location.hash = "#L2";
		const host = view({
			lines: ["a", "b", "c"],
			defaultFilter: "c",
		});
		await tick();
		await new Promise((resolve) => requestAnimationFrame(resolve));
		expect(input(host).value).toBe("");
		expect(lineTexts(host)).toEqual(["a", "b", "c"]);
		expect(host.querySelector("[data-target]")?.getAttribute("data-line")).toBe(
			"2",
		);
	});

	it("says when there is nothing logged", async () => {
		const host = view({ lines: [], emptyMessage: "Rien pour l'instant." });
		await tick();
		expect(host.querySelector("[data-slot=log-empty]")?.textContent).toBe(
			"Rien pour l'instant.",
		);
	});
});

describe("LogView on the server", () => {
	it("renders the last lines when following, without a style attribute", () => {
		resetIds();
		const lines = Array.from(
			{ length: 1000 },
			(_, index) => `${ESC}[32mline ${index + 1}${ESC}[0m`,
		);
		const out = renderToString(LogView({ lines }));
		expect(out).not.toContain("style=");
		expect(out).not.toContain(ESC);
		expect(out).toContain("line 1000");
		expect(out).not.toContain(">line 1<");
		expect(out).toContain('role="log"');
		expect((out.match(/data-slot="log-line"/g) ?? []).length).toBeLessThan(60);
	});

	it("renders the first lines when not following", () => {
		resetIds();
		const lines = Array.from(
			{ length: 1000 },
			(_, index) => `line ${index + 1}`,
		);
		const out = renderToString(LogView({ lines, follow: false }));
		expect(out).toContain(">line 1<");
		expect(out).not.toContain("line 1000");
	});
});

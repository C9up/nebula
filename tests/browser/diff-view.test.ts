/**
 * DiffView in Chromium: a diff of 50,000 lines builds only the rows in view
 * and scrolls to its end; side by side, the two halves of every row line up,
 * and a long line widens the rows together instead of wrapping.
 */

import "../../nebula.css";
import { render } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DiffView } from "../../src/organisms/DiffView.js";

let host: HTMLElement;
const cleanups: (() => void)[] = [];
const errors: string[] = [];
const onError = (event: ErrorEvent): void => {
	errors.push(event.message);
};

beforeEach(() => {
	host = document.createElement("div");
	host.style.width = "800px";
	document.body.appendChild(host);
	errors.length = 0;
	window.addEventListener("error", onError);
});

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
	window.removeEventListener("error", onError);
});

const frame = () =>
	new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function settle(frames = 4): Promise<void> {
	for (let i = 0; i < frames; i++) await frame();
}

/** 50,000 lines, one in ten changed, as `git diff` prints it. */
function bigDiff(): string {
	const lines: string[] = [];
	let removed = 0;
	let added = 0;
	for (let i = 0; i < 50_000; i++) {
		if (i % 10 === 5) {
			lines.push(`-const value${i} = compute(${i});`);
			lines.push(`+const value${i} = compute(${i}, options);`);
			removed++;
			added++;
		} else {
			lines.push(` const value${i} = ${i};`);
			removed++;
			added++;
		}
	}
	return `diff --git a/big.ts b/big.ts\n--- a/big.ts\n+++ b/big.ts\n@@ -1,${removed} +1,${added} @@\n${lines.join("\n")}\n`;
}

const rowsIn = (root: HTMLElement): HTMLElement[] => [
	...root.querySelectorAll<HTMLElement>("[data-slot=diff-row]"),
];

describe("DiffView in Chromium", () => {
	it("builds only the rows in view of a diff of 55,000 rows, and reaches its end", async () => {
		cleanups.push(render(DiffView({ diff: bigDiff() }), host));
		await settle();
		const table = host.querySelector<HTMLElement>("[role=table]");
		if (table === null) throw new Error("no table");
		// 1 file + 1 hunk + 55,000 lines.
		expect(table.getAttribute("aria-rowcount")).toBe("55003");
		expect(table.scrollHeight).toBeGreaterThan(55_000 * 20);
		expect(rowsIn(host).length).toBeLessThan(60);

		table.scrollTop = table.scrollHeight;
		await settle();
		const last = rowsIn(host).at(-1);
		expect(last?.getAttribute("aria-rowindex")).toBe("55003");
		expect(last?.textContent).toContain("const value49999 = 49999;");
		expect(rowsIn(host).length).toBeLessThan(60);
		expect(errors).toEqual([]);
	});

	it("keeps both halves of a row side by side at one height", async () => {
		const before = Array.from({ length: 200 }, (_, i) => `line ${i}`).join(
			"\n",
		);
		const after = before
			.replace("line 40", `line forty ${"wide ".repeat(60)}`)
			.replace("line 41\n", "")
			.replace("line 120", "line 120\nline 120 bis\nline 120 ter");
		cleanups.push(render(DiffView({ before, after, layout: "split" }), host));
		await settle();
		const rows = rowsIn(host).filter((row) => row.dataset.kind === "split");
		expect(rows.length).toBeGreaterThan(5);
		for (const row of rows) {
			const halves = [...row.children];
			expect(halves).toHaveLength(2);
			const [left, right] = halves.map((half) => half.getBoundingClientRect());
			expect(left?.top).toBe(right?.top);
			expect(left?.height).toBe(20);
			expect(right?.height).toBe(20);
			expect(left?.width).toBe(right?.width);
		}
		// A long line widens every row instead of wrapping: one scroll for all.
		const table = host.querySelector<HTMLElement>("[role=table]");
		expect(table?.scrollWidth).toBeGreaterThan(800);
		const widths = new Set(
			rows.map((row) => row.getBoundingClientRect().width),
		);
		expect(widths.size).toBe(1);
		expect(errors).toEqual([]);
	});
});

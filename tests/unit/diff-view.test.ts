/**
 * DiffView in jsdom and on the server: the rows of a unified and a split
 * diff, what a screen reader hears, folding, and what the server sends.
 * Scrolling 50,000 lines is in `tests/browser/diff-view.test.ts`.
 */

import { html, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import type { DiffLayout } from "../../src/lib/diff.js";
import { DiffView } from "../../src/organisms/DiffView.js";
import { mount, tick } from "./helpers.js";

const before = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n");
const after = before
	.replace("line 15", "line fifteen")
	.replace("line 16\n", "");

const GIT = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,3 +1,3 @@ export function a() {
 one
-const total = price * 2;
+const total = price * quantity;
 three
diff --git a/new.md b/new.md
new file mode 100644
--- /dev/null
+++ b/new.md
@@ -0,0 +1 @@
+# New
`;

const rows = (host: HTMLElement, kind?: string): HTMLElement[] => [
	...host.querySelectorAll<HTMLElement>(
		kind === undefined
			? "[data-slot=diff-row]"
			: `[data-slot=diff-row][data-kind=${kind}]`,
	),
];

const text = (element: Element | undefined): string =>
	element?.textContent?.replace(/\s+/g, " ").trim() ?? "";

afterEach(() => {
	document.body.innerHTML = "";
});

describe("DiffView", () => {
	it("is a table of four columns whose rows know their place", () => {
		const view = mount(
			DiffView({ before, after, path: "notes.txt", label: "Diff" }),
		);
		const table = view.host.querySelector("[role=table]");
		expect(table?.getAttribute("aria-label")).toBe("Diff");
		expect(table?.getAttribute("aria-colcount")).toBe("4");
		const all = rows(view.host);
		expect(table?.getAttribute("aria-rowcount")).toBe(String(all.length + 1));
		expect(all[0]?.getAttribute("aria-rowindex")).toBe("2");
		expect(view.host.querySelectorAll("[role=columnheader]")).toHaveLength(4);
		// The file's header: its path and its changes in words.
		expect(text(all[0])).toContain("notes.txt");
		expect(text(all[0])).toContain("1 addition, 2 deletions");
		view.dispose();
	});

	it("tells a change by its sign and in words, and marks the words changed", () => {
		const view = mount(DiffView({ diff: GIT }));
		const removed = rows(view.host, "line").find((row) =>
			text(row).includes("price * 2"),
		);
		const added = rows(view.host, "line").find((row) =>
			text(row).includes("quantity"),
		);
		expect(text(removed)).toContain("removed");
		expect(removed?.querySelector("[aria-hidden=true]")?.textContent).toBe("-");
		expect(text(added)).toContain("added");
		expect(added?.querySelector("mark")?.textContent).toBe("quantity");
		expect(removed?.querySelector("mark")?.textContent).toBe("2");
		// Line numbers: the removed line has only an old one.
		const numbers = [
			...(removed?.querySelectorAll("[data-slot=diff-line-number]") ?? []),
		].map((cell) => cell.textContent);
		expect(numbers).toEqual(["2", ""]);
		// Each hunk starts with its header; a new file says so.
		expect(text(rows(view.host, "hunk")[0])).toBe(
			"@@ -1,3 +1,3 @@ export function a() {",
		);
		expect(text(rows(view.host, "file")[1])).toContain("new file");
		view.dispose();
	});

	it("folds the unchanged runs, and unfolds one on demand", async () => {
		const view = mount(DiffView({ before, after }));
		const gaps = rows(view.host, "gap");
		expect(gaps.map(text)).toEqual([
			"11 unchanged lines",
			"11 unchanged lines",
		]);
		const count = rows(view.host).length;
		gaps[0]?.querySelector("button")?.click();
		await tick();
		expect(rows(view.host, "gap")).toHaveLength(1);
		expect(rows(view.host).length).toBe(count + 10);
		view.dispose();
	});

	it("folds a file to its header", async () => {
		const view = mount(DiffView({ diff: GIT }));
		const toggle = rows(view.host, "file")[0]?.querySelector("button");
		expect(toggle?.getAttribute("aria-expanded")).toBe("true");
		toggle?.click();
		await tick();
		const next = rows(view.host, "file")[0]?.querySelector("button");
		expect(next?.getAttribute("aria-expanded")).toBe("false");
		expect(rows(view.host, "hunk")).toHaveLength(1);
		view.dispose();
	});

	it("sets the two versions side by side, a changed pair on one row", async () => {
		const layout = signal<DiffLayout>("unified");
		const view = mount(DiffView({ diff: GIT, layout }));
		expect(
			view.host
				.querySelector("[data-slot=diff-view]")
				?.getAttribute("data-layout"),
		).toBe("unified");
		const unified = rows(view.host).length;
		layout("split");
		await tick();
		const pair = rows(view.host, "split").find((row) =>
			text(row).includes("quantity"),
		);
		expect(text(pair)).toContain("price * 2");
		expect(pair?.querySelectorAll("[data-slot=diff-line-code]")).toHaveLength(
			2,
		);
		expect(rows(view.host).length).toBe(unified - 1);
		view.dispose();
	});

	it("hands the line to a highlighter, which then owns it", () => {
		const view = mount(
			DiffView({
				diff: GIT,
				highlight: (code) => html`<span class="hl">${code}</span>`,
			}),
		);
		expect(view.host.querySelectorAll(".hl").length).toBeGreaterThan(2);
		expect(view.host.querySelector("mark")).toBeNull();
		view.dispose();
	});

	it("translates what a reader hears", () => {
		const view = mount(
			DiffView({
				before,
				after,
				labels: {
					added: "ajouté",
					removed: "supprimé",
					unchanged: (count) => `${count} lignes inchangées`,
					summary: (plus, minus) => `${plus} ajout, ${minus} suppressions`,
				},
			}),
		);
		expect(text(view.host)).toContain("ajouté");
		expect(text(view.host)).toContain("supprimé");
		expect(text(view.host)).toContain("11 lignes inchangées");
		expect(text(view.host)).toContain("1 ajout, 2 suppressions");
		view.dispose();
	});

	it("says when there is nothing to show", () => {
		const view = mount(DiffView({ diff: "", emptyMessage: "Rien." }));
		expect(view.host.querySelector<HTMLElement>("[role=table]")?.hidden).toBe(
			true,
		);
		expect(text(view.host)).toContain("Rien.");
		view.dispose();
	});
});

describe("DiffView on the server", () => {
	it("sends the first window of 50,000 lines, with no style", () => {
		const big = Array.from(
			{ length: 50_000 },
			(_, i) => `+added line ${i}`,
		).join("\n");
		resetIds();
		const out = renderToString(
			DiffView({
				diff: `--- /dev/null\n+++ b/big.txt\n@@ -0,0 +1,50000 @@\n${big}\n`,
			}),
		);
		const built = out.match(/data-slot="diff-row"/g) ?? [];
		expect(built.length).toBeGreaterThan(5);
		expect(built.length).toBeLessThan(50);
		expect(out).toContain('aria-rowcount="50003"');
		expect(out).not.toContain("style=");
	});
});

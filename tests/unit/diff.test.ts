/**
 * `lib/diff.ts`: Myers on known cases, the word marks, the reader of the
 * unified format, and the rows a diff view shows.
 */

import { describe, expect, it } from "vitest";
import {
	type DiffOp,
	diffRows,
	diffSequences,
	diffTexts,
	diffWords,
	parseUnifiedDiff,
	splitLines,
} from "../../src/lib/diff.js";

/** The script as a string: `=a -b +c` per item. */
function script(a: string, b: string): string {
	const ops = diffSequences([...a], [...b]);
	return ops
		.map((op: DiffOp) => {
			if (op.kind === "equal") return `=${a.slice(op.aStart, op.aEnd)}`;
			if (op.kind === "delete") return `-${a.slice(op.aStart, op.aEnd)}`;
			return `+${b.slice(op.bStart, op.bEnd)}`;
		})
		.join(" ");
}

/** Apply a script to `a`: it must give `b`. */
function apply<T>(a: readonly T[], b: readonly T[], ops: DiffOp[]): T[] {
	const out: T[] = [];
	for (const op of ops) {
		if (op.kind === "equal") out.push(...a.slice(op.aStart, op.aEnd));
		if (op.kind === "insert") out.push(...b.slice(op.bStart, op.bEnd));
	}
	return out;
}

const edits = (ops: DiffOp[]): number =>
	ops.reduce(
		(sum, op) =>
			sum +
			(op.kind === "equal" ? 0 : op.aEnd - op.aStart + op.bEnd - op.bStart),
		0,
	);

describe("diffSequences", () => {
	it("finds Myers' shortest script on the paper's example", () => {
		// ABCABBA -> CBABAC: D = 5.
		const ops = diffSequences([..."ABCABBA"], [..."CBABAC"]);
		expect(edits(ops)).toBe(5);
		expect(apply([..."ABCABBA"], [..."CBABAC"], ops).join("")).toBe("CBABAC");
	});

	it("handles empty sides, equal sides, and a change in the middle", () => {
		expect(script("", "")).toBe("");
		expect(script("", "ab")).toBe("+ab");
		expect(script("ab", "")).toBe("-ab");
		expect(script("abc", "abc")).toBe("=abc");
		expect(script("abXcd", "abYcd")).toBe("=ab -X +Y =cd");
		expect(script("abcd", "abd")).toBe("=ab -c =d");
	});

	it("is shortest on random sequences", () => {
		let seed = 7;
		const random = (): number => {
			seed = (seed * 1103515245 + 12345) % 2 ** 31;
			return seed / 2 ** 31;
		};
		for (let round = 0; round < 200; round++) {
			const a = Array.from(
				{ length: Math.floor(random() * 12) },
				() => "abc"[Math.floor(random() * 3)] ?? "a",
			);
			const b = Array.from(
				{ length: Math.floor(random() * 12) },
				() => "abc"[Math.floor(random() * 3)] ?? "a",
			);
			const ops = diffSequences(a, b);
			expect(apply(a, b, ops)).toEqual(b);
			// The shortest script is n + m - 2 * LCS.
			const width = b.length + 1;
			const lcs = new Array<number>((a.length + 1) * width).fill(0);
			const at = (i: number, j: number): number => lcs[i * width + j] ?? 0;
			for (let i = 1; i <= a.length; i++) {
				for (let j = 1; j <= b.length; j++) {
					lcs[i * width + j] =
						a[i - 1] === b[j - 1]
							? at(i - 1, j - 1) + 1
							: Math.max(at(i - 1, j), at(i, j - 1));
				}
			}
			expect(edits(ops)).toBe(a.length + b.length - 2 * at(a.length, b.length));
		}
	});

	it("gives up past maxEdits with a correct, longer script", () => {
		const a = [..."abcdefgh"];
		const b = [..."hgfedcba"];
		const ops = diffSequences(a, b, { maxEdits: 2 });
		expect(apply(a, b, ops)).toEqual(b);
		expect(ops.map((op) => op.kind)).toEqual(["delete", "insert"]);
	});

	it("diffs 50,000 lines with a few changes quickly", () => {
		const a = Array.from({ length: 50_000 }, (_, i) => `line ${i}`);
		const b = [...a];
		for (const at of [10, 20_000, 49_000]) b[at] = `changed ${at}`;
		b.splice(30_000, 0, "inserted");
		const started = performance.now();
		const ops = diffSequences(a, b);
		expect(performance.now() - started).toBeLessThan(500);
		expect(edits(ops)).toBe(7);
		expect(apply(a, b, ops)).toEqual(b);
	});
});

describe("diffTexts", () => {
	it("numbers both sides and counts the changes", () => {
		const file = diffTexts("a\nb\nc\n", "a\nB\nc\nd\n", { oldPath: "x.ts" });
		expect(file.complete).toBe(true);
		expect(file.additions).toBe(2);
		expect(file.deletions).toBe(1);
		expect(file.hunks[0]?.lines).toEqual([
			{ kind: "context", text: "a", oldNumber: 1, newNumber: 1 },
			{ kind: "del", text: "b", oldNumber: 2 },
			{ kind: "add", text: "B", newNumber: 2 },
			{ kind: "context", text: "c", oldNumber: 3, newNumber: 3 },
			{ kind: "add", text: "d", newNumber: 4 },
		]);
		expect(file.newPath).toBe("x.ts");
		expect(diffTexts("", "a").status).toBe("added");
		expect(splitLines("a\r\nb")).toEqual(["a", "b"]);
	});
});

describe("diffWords", () => {
	it("marks the words that changed on both sides", () => {
		const { before, after } = diffWords(
			"const total = price * 2;",
			"const total = price * quantity;",
		);
		expect(
			before.filter((part) => part.changed).map((part) => part.text),
		).toEqual(["2"]);
		expect(
			after.filter((part) => part.changed).map((part) => part.text),
		).toEqual(["quantity"]);
		expect(after.map((part) => part.text).join("")).toBe(
			"const total = price * quantity;",
		);
	});

	it("marks nothing when the lines share almost nothing", () => {
		const { before, after } = diffWords(
			"return a;",
			"throw new Error('nope');",
		);
		expect(before.some((part) => part.changed)).toBe(false);
		expect(after.some((part) => part.changed)).toBe(false);
	});
});

const GIT = `commit 1234
Author: Ada

diff --git a/src/a.ts b/src/a.ts
index 111..222 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,4 +1,4 @@ export function a() {
 one
-two
+deux
 three
 four
@@ -20,2 +20,3 @@
 twenty
+-- not a header
 twenty-one
\\ No newline at end of file
diff --git a/new.md b/new.md
new file mode 100644
index 0000000..333
--- /dev/null
+++ b/new.md
@@ -0,0 +1,2 @@
+# New
+text
diff --git a/old.txt b/renamed.txt
similarity index 90%
rename from old.txt
rename to renamed.txt
diff --git a/logo.png b/logo.png
Binary files a/logo.png and b/logo.png differ
`;

describe("parseUnifiedDiff", () => {
	it("reads files, hunks, renames, new and binary files", () => {
		const files = parseUnifiedDiff(GIT);
		expect(
			files.map((file) => [
				file.oldPath,
				file.newPath,
				file.status,
				file.binary,
			]),
		).toEqual([
			["src/a.ts", "src/a.ts", "modified", false],
			[undefined, "new.md", "added", false],
			["old.txt", "renamed.txt", "renamed", false],
			["logo.png", "logo.png", "modified", true],
		]);
		const [first, added] = files;
		expect(first?.complete).toBe(false);
		expect(first?.hunks).toHaveLength(2);
		expect(first?.hunks[0]?.heading).toBe("export function a() {");
		expect(first?.hunks[0]?.lines[2]).toEqual({
			kind: "add",
			text: "deux",
			newNumber: 2,
		});
		// A line added that reads like a header stays a line.
		expect(first?.hunks[1]?.lines[1]).toEqual({
			kind: "add",
			text: "-- not a header",
			newNumber: 21,
		});
		expect(first?.hunks[1]?.lines[2]).toEqual({
			kind: "context",
			text: "twenty-one",
			oldNumber: 21,
			newNumber: 22,
		});
		expect(first?.additions).toBe(2);
		expect(first?.deletions).toBe(1);
		expect(added?.hunks[0]?.lines.map((line) => line.newNumber)).toEqual([
			1, 2,
		]);
	});

	it("reads a plain diff -u", () => {
		const files = parseUnifiedDiff(
			"--- a.txt\t2024\n+++ b.txt\t2024\n@@ -1 +1 @@\n-x\n+y\n",
		);
		expect(files).toHaveLength(1);
		expect(files[0]?.oldPath).toBe("a.txt");
		expect(files[0]?.newPath).toBe("b.txt");
		expect(files[0]?.hunks[0]?.lines).toHaveLength(2);
	});
});

describe("diffRows", () => {
	const before = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join(
		"\n",
	);
	const after = before.replace("line 15", "line fifteen");
	const file = diffTexts(before, after, { oldPath: "a.txt" });

	it("folds the unchanged runs around a change, keeping the context", () => {
		const rows = diffRows([file], { layout: "unified", context: 3 });
		expect(rows.map((row) => row.kind)).toEqual([
			"file",
			"gap",
			"line",
			"line",
			"line",
			"line",
			"line",
			"line",
			"line",
			"line",
			"gap",
		]);
		const gaps = rows.filter((row) => row.kind === "gap");
		expect(gaps.map((row) => (row.kind === "gap" ? row.count : 0))).toEqual([
			11, 12,
		]);
		const removed = rows.find(
			(row) => row.kind === "line" && row.line.kind === "del",
		);
		expect(removed?.kind === "line" && removed.pair?.text).toBe("line fifteen");
	});

	it("unfolds a gap, folds a file, and pairs both sides in split", () => {
		const first = diffRows([file], { layout: "unified" }).find(
			(row) => row.kind === "gap",
		);
		const open = diffRows([file], {
			layout: "unified",
			expandedGaps: new Set([first?.key ?? ""]),
		});
		expect(open.filter((row) => row.kind === "gap")).toHaveLength(1);
		expect(
			diffRows([file], { layout: "unified", collapsedFiles: new Set([0]) }),
		).toHaveLength(1);
		const split = diffRows([file], { layout: "split" });
		const changed = split.find(
			(row) => row.kind === "split" && row.left !== row.right,
		);
		expect(
			changed?.kind === "split" && [changed.left?.text, changed.right?.text],
		).toEqual(["line 15", "line fifteen"]);
		// One row per side-by-side pair: split has one row less than unified.
		expect(split.length).toBe(
			diffRows([file], { layout: "unified" }).length - 1,
		);
	});

	it("starts each hunk of a parsed diff with its header, and keeps every line", () => {
		const rows = diffRows(parseUnifiedDiff(GIT), { layout: "unified" });
		expect(rows.filter((row) => row.kind === "hunk")).toHaveLength(3);
		expect(rows.filter((row) => row.kind === "gap")).toHaveLength(0);
		expect(rows.filter((row) => row.kind === "file")).toHaveLength(4);
	});
});

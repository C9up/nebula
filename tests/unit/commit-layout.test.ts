/**
 * The lanes of a commit graph, computed without a DOM.
 *
 * Ported from Workstream's `git-graph.ts`: these cases pin the behaviour it
 * had, lanes that never compact and a parent already awaited that is joined
 * rather than given a second lane.
 */

import { describe, expect, it } from "vitest";
import {
	type CommitNode,
	commitEdges,
	laneCount,
	layoutCommits,
} from "../../src/lib/commitLayout.js";

const c = (id: string, ...parents: string[]): CommitNode => ({ id, parents });

describe("layoutCommits", () => {
	it("returns no row for no commit", () => {
		expect(layoutCommits([])).toEqual([]);
	});

	it("keeps a linear history in one lane", () => {
		const rows = layoutCommits([c("c", "b"), c("b", "a"), c("a")]);
		expect(rows).toEqual([
			{ lane: 0, before: [null], after: ["b"] },
			{ lane: 0, before: ["b"], after: ["a"] },
			{ lane: 0, before: ["a"], after: [] },
		]);
	});

	it("opens a lane for a merged branch and closes it where the branch started", () => {
		// m merges f into a; f branched off a.
		const rows = layoutCommits([c("m", "a", "f"), c("f", "a"), c("a")]);
		expect(rows[0]).toEqual({ lane: 0, before: [null], after: ["a", "f"] });
		// f sits in the lane that waited for it; its parent is already awaited
		// by lane 0, so lane 1 closes instead of waiting for `a` a second time.
		expect(rows[1]).toEqual({ lane: 1, before: ["a", "f"], after: ["a"] });
		expect(rows[2]).toEqual({ lane: 0, before: ["a"], after: [] });
	});

	it("gives each parent of an octopus merge its lane", () => {
		const rows = layoutCommits([
			c("o", "a", "b", "d"),
			c("d", "r"),
			c("b", "r"),
			c("a", "r"),
			c("r"),
		]);
		expect(rows[0]).toEqual({
			lane: 0,
			before: [null],
			after: ["a", "b", "d"],
		});
		expect(rows[1]).toEqual({
			lane: 2,
			before: ["a", "b", "d"],
			after: ["a", "b", "r"],
		});
		// `r` is awaited by lane 2 already: b's lane closes into it.
		expect(rows[2]).toEqual({
			lane: 1,
			before: ["a", "b", "r"],
			after: ["a", null, "r"],
		});
		expect(rows[3]).toEqual({
			lane: 0,
			before: ["a", null, "r"],
			after: [null, null, "r"],
		});
		expect(rows[4]).toEqual({ lane: 2, before: [null, null, "r"], after: [] });
	});

	it("puts a second head in a lane of its own", () => {
		const rows = layoutCommits([c("x", "r"), c("y", "r"), c("r")]);
		expect(rows[0]).toEqual({ lane: 0, before: [null], after: ["r"] });
		// y was awaited by no lane: it opens one, empty above, which closes into
		// the lane already waiting for r.
		expect(rows[1]).toEqual({ lane: 1, before: ["r", null], after: ["r"] });
		expect(rows[2]).toEqual({ lane: 0, before: ["r"], after: [] });
	});

	it("never compacts: a commit keeps its lane when a lane on its left frees", () => {
		const rows = layoutCommits([c("A", "C"), c("B", "D"), c("C"), c("D")]);
		expect(rows.map((row) => row.lane)).toEqual([0, 1, 0, 1]);
		expect(rows[2]?.after).toEqual([null, "D"]);
		expect(rows[3]?.before).toEqual([null, "D"]);
	});

	it("keeps the lane of a parent outside the page open to the last row", () => {
		const rows = layoutCommits([c("c", "b"), c("x", "outside")]);
		expect(rows[1]).toEqual({
			lane: 1,
			before: ["b", null],
			after: ["b", "outside"],
		});
	});

	it("starts each orphan commit in the first free lane", () => {
		const rows = layoutCommits([c("a"), c("b")]);
		expect(rows).toEqual([
			{ lane: 0, before: [null], after: [] },
			{ lane: 0, before: [null], after: [] },
		]);
	});

	it("handles 50,000 commits in one pass", () => {
		const commits = Array.from({ length: 50_000 }, (_, index) =>
			c(`c${index}`, ...(index < 49_999 ? [`c${index + 1}`] : [])),
		);
		const rows = layoutCommits(commits);
		expect(rows).toHaveLength(50_000);
		expect(rows.every((row) => row.lane === 0)).toBe(true);
	});
});

describe("laneCount", () => {
	it("spans the widest of the lanes above, below and of the commit", () => {
		expect(laneCount({ lane: 0, before: [null], after: [] })).toBe(1);
		expect(laneCount({ lane: 1, before: ["r", null], after: ["r"] })).toBe(2);
		expect(laneCount({ lane: 0, before: [null], after: ["a", "b", "d"] })).toBe(
			3,
		);
	});
});

describe("commitEdges", () => {
	it("passes the lanes waiting for other commits and joins the one waiting for this one", () => {
		const [, f] = layoutCommits([c("m", "a", "f"), c("f", "a"), c("a")]);
		if (f === undefined) throw new Error("no row");
		expect(commitEdges(f, ["a"])).toEqual([
			{ kind: "pass", lane: 0 },
			{ kind: "join", from: 1 },
			// a is awaited by lane 0: f's line bends into it.
			{ kind: "leave", to: 0 },
		]);
	});

	it("leaves for every parent of a merge", () => {
		const [o] = layoutCommits([c("o", "a", "b", "d")]);
		if (o === undefined) throw new Error("no row");
		expect(commitEdges(o, ["a", "b", "d"])).toEqual([
			{ kind: "leave", to: 0 },
			{ kind: "leave", to: 1 },
			{ kind: "leave", to: 2 },
		]);
	});

	it("draws nothing below a root commit", () => {
		const [, , a] = layoutCommits([c("c", "b"), c("b", "a"), c("a")]);
		if (a === undefined) throw new Error("no row");
		expect(commitEdges(a, [])).toEqual([{ kind: "join", from: 0 }]);
	});
});

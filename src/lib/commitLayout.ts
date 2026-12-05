/**
 * The lanes of a commit graph, computed from ids and parents alone.
 *
 * Every commit sits in a lane, a column of the graph. A lane *waits* for a
 * commit: the parent of the commit above it. Walking the history newest first,
 * a commit takes the lane that was waiting for it (or the first free one when
 * none was, as for a branch head), hands that lane to its first parent, and
 * opens a lane for each further parent of a merge.
 *
 * Two rules give the graph its shape:
 *
 * - **Lanes never compact.** A lane freed by a commit stays empty until a new
 *   head takes it, so a line passing through a row stays straight. Compacting
 *   would make every line to the right of a closed branch bend at that row.
 * - **One lane per awaited commit.** A parent another lane already waits for
 *   is not given a second lane: the line joins the one that waits. Otherwise
 *   two lanes would wait for the same commit and a doubled line would run down
 *   to it.
 *
 * A parent missing from the commits given (the next page of a paged history)
 * keeps its lane open to the last row, so the line runs off the bottom of the
 * list, where it would continue.
 *
 * Ported from Workstream's `git-graph.ts` without changing its behaviour. It
 * reads nothing but `{ id, parents }`: no git, no dates, no refs.
 */

/** What the layout reads of a commit. */
export interface CommitNode {
	readonly id: string;
	/** First parent first, as git lists them. */
	readonly parents: readonly string[];
}

/** One row of the graph: the commit's lane, and the lanes around it. */
export interface CommitRow {
	/** The lane of the commit. */
	readonly lane: number;
	/** What each lane waits for at the top of the row; `null` for a free lane. */
	readonly before: readonly (string | null)[];
	/** What each lane waits for at the bottom of the row. */
	readonly after: readonly (string | null)[];
}

/** The first free lane, or a new one past the last. */
function freeLane(lanes: readonly (string | null)[]): number {
	const index = lanes.indexOf(null);
	return index < 0 ? lanes.length : index;
}

/**
 * The lanes of every commit, in the order given: newest first, each commit
 * before its parents, as `git log` lists them.
 */
export function layoutCommits(commits: readonly CommitNode[]): CommitRow[] {
	let lanes: (string | null)[] = [];
	const rows: CommitRow[] = [];
	for (const commit of commits) {
		const before = [...lanes];
		let lane = lanes.indexOf(commit.id);
		if (lane < 0) {
			// Nothing waited for it: a head. It opens a lane, empty above.
			lane = freeLane(lanes);
			before[lane] = null;
		}
		// Every lane that waited for this commit ends here.
		const after = lanes.map((id) => (id === commit.id ? null : id));
		const [first, ...others] = commit.parents;
		after[lane] = first !== undefined && !after.includes(first) ? first : null;
		for (const parent of others) {
			if (!after.includes(parent)) after[freeLane(after)] = parent;
		}
		while (after.length > 0 && after[after.length - 1] === null) after.pop();
		lanes = after;
		rows.push({ lane, before, after });
	}
	return rows;
}

/** How many lanes a row spans: what it needs to be drawn whole. */
export function laneCount(row: CommitRow): number {
	return Math.max(row.before.length, row.after.length, row.lane + 1);
}

/**
 * A line of a row, by what it does:
 *
 * - `pass`: a lane waiting for another commit runs straight through the row;
 * - `join`: a lane that waited for this commit comes down into it (from its
 *   own lane, or bending in from another one);
 * - `leave`: a line goes from the commit down to the lane of one of its
 *   parents.
 */
export type CommitEdge =
	| { readonly kind: "pass"; readonly lane: number }
	| { readonly kind: "join"; readonly from: number }
	| { readonly kind: "leave"; readonly to: number };

/**
 * The lines of a row. `parents` are the commit's own: a parent the layout
 * gave to a lane that already waited for it still gets its line, bending into
 * that lane.
 */
export function commitEdges(
	row: CommitRow,
	parents: readonly string[],
): CommitEdge[] {
	const edges: CommitEdge[] = [];
	row.before.forEach((id, lane) => {
		if (id === null) return;
		// A lane whose bottom no longer waits for the same commit waited for
		// this one: it joins. Any other lane passes.
		edges.push(
			row.after[lane] === id
				? { kind: "pass", lane }
				: { kind: "join", from: lane },
		);
	});
	for (const parent of parents) {
		const to = row.after.indexOf(parent);
		if (to >= 0) edges.push({ kind: "leave", to });
	}
	return edges;
}

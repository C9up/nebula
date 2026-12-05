/**
 * CommitGraphCell — the graph of one row of a commit history: the lanes that
 * pass through it, the ones that come down into the commit, the ones that
 * leave it for its parents, and the commit's dot.
 *
 * No shadcn equivalent; it comes with `CommitGraph`, and stands on its own so
 * a `DataTable` column can draw the graph too: lay the history out once with
 * `layoutCommits`, then give each row its `CommitRow` and its parents.
 *
 * A merge (two parents or more) is drawn as a hollow dot. The svg is
 * `aria-hidden`: a picture of lanes says nothing a reader can use, and the
 * row around it is what names the commit (`CommitGraph` adds "merge" there).
 *
 * The lanes take their colours from `--commit-lane-0` … `--commit-lane-6`
 * (`theme.css`), by lane, wrapping after the seventh. They are SVG `stroke`
 * and `fill` attributes, not inline styles, so a Content-Security-Policy
 * without `'unsafe-inline'` leaves them alone.
 */

import { component, html } from "@c9up/aurora";
import { cn } from "../lib/cn.js";
import {
	type CommitEdge,
	type CommitRow,
	commitEdges,
	laneCount,
} from "../lib/commitLayout.js";
import { type Reactive, read } from "../lib/props.js";

/** How many `--commit-lane-*` colours `theme.css` defines. */
export const COMMIT_LANE_COLORS = 7;

/** The colour of a lane: one of the `--commit-lane-*` variables. */
export function commitLaneColor(lane: number): string {
	return `var(--commit-lane-${lane % COMMIT_LANE_COLORS})`;
}

export interface CommitGraphCellProps {
	/** The row's lanes, from `layoutCommits`. */
	row: Reactive<CommitRow>;
	/** The commit's parents, first parent first. */
	parents: Reactive<readonly string[]>;
	/**
	 * How many lanes wide to draw. Defaults to what the row needs; give the
	 * widest of the rows shown so every row of a list has the same width.
	 */
	lanes?: Reactive<number>;
	/** Height of the row, in pixels. Default `28`. */
	rowHeight?: number;
	/** Width of a lane, in pixels. Default `12`. */
	laneWidth?: number;
	class?: Reactive<string>;
}

interface Stroke {
	readonly d: string;
	readonly lane: number;
}

export const CommitGraphCell = component<CommitGraphCellProps>((props) => {
	const height = props.rowHeight ?? 28;
	const lane = props.laneWidth ?? 12;
	const mid = height / 2;
	const x = (index: number): number => lane / 2 + index * lane;

	function stroke(edge: CommitEdge, at: number): Stroke {
		switch (edge.kind) {
			case "pass":
				return {
					d: `M${x(edge.lane)} 0 L${x(edge.lane)} ${height}`,
					lane: edge.lane,
				};
			case "join":
				return {
					d: `M${x(edge.from)} 0 C${x(edge.from)} ${mid} ${x(at)} ${mid / 2} ${x(at)} ${mid}`,
					lane: edge.from,
				};
			case "leave":
				return {
					d: `M${x(at)} ${mid} C${x(at)} ${mid + mid / 2} ${x(edge.to)} ${mid} ${x(edge.to)} ${height}`,
					lane: edge.to,
				};
		}
	}

	const lanes = (): number => read(props.lanes) ?? laneCount(read(props.row));
	const width = (): number => Math.max(1, lanes()) * lane + 4;
	const merge = (): boolean => read(props.parents).length > 1;

	return html`<svg
		data-slot="commit-graph-cell"
		data-merge="${() => (merge() ? "true" : undefined)}"
		aria-hidden="true"
		focusable="false"
		width="${width}"
		height="${height}"
		viewBox="${() => `0 0 ${width()} ${height}`}"
		class="${() => cn("shrink-0", read(props.class))}"
	>${() => {
		const row = read(props.row);
		return commitEdges(row, read(props.parents)).map((edge) => {
			const { d, lane: at } = stroke(edge, row.lane);
			return html`<path d="${d}" fill="none" stroke="${commitLaneColor(at)}" stroke-width="1.5" />`;
		});
	}}${() => {
		const row = read(props.row);
		const color = commitLaneColor(row.lane);
		return html`<circle
			cx="${x(row.lane)}"
			cy="${mid}"
			r="${merge() ? 3.5 : 4}"
			fill="${merge() ? "var(--background)" : color}"
			stroke="${color}"
			stroke-width="1.5"
		/>`;
	}}</svg>`;
});

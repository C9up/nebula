/**
 * A column of a row-based component: `DataTable`, and `CommitGraph`, which
 * takes the same columns so one definition serves both.
 *
 * Its own file rather than an export of `DataTable`: the registry follows
 * imports, and a type taken from `organisms/DataTable.ts` would make every
 * component that shares it install the whole table.
 */

import type { Child } from "./children.js";

export interface Column<Row> {
	key: string;
	header: Child;
	/** Renders the cell. Defaults to the row's property of the same key. */
	cell?: (row: Row) => Child;
	sortable?: boolean;
	/** What to compare when sorting. Defaults to the rendered property. */
	sortValue?: (row: Row) => string | number;
	/**
	 * Listed in the columns menu, where it can be hidden. Default `false`.
	 * The menu shows once a column is hideable.
	 */
	hideable?: boolean;
	/** Its name in the columns menu. Defaults to `key`. */
	menuLabel?: string;
	class?: string;
}

/**
 * Read a property by name from a row of unknown shape.
 *
 * `Row` is the caller's own type and may be an interface, which cannot be
 * indexed by an arbitrary string. The guard turns the lookup into a checked
 * read that yields `undefined` for a missing key — a blank cell — instead of
 * an assertion that it exists.
 */
export function propertyOf(row: unknown, key: string): Child {
	if (typeof row !== "object" || row === null) return null;
	if (!(key in row)) return null;
	const value = Reflect.get(row, key);
	if (value === null || value === undefined) return null;
	if (
		typeof value === "string" ||
		typeof value === "number" ||
		typeof value === "boolean"
	) {
		return value;
	}
	return String(value);
}

/** A column's cell for a row: its `cell`, or the row's property of its key. */
export function cellOf<Row>(row: Row, column: Column<Row>): Child {
	if (column.cell !== undefined) return column.cell(row);
	return propertyOf(row, column.key);
}

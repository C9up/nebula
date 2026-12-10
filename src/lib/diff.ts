/**
 * Diffs without a dependency: Myers' algorithm over lines and over words, a
 * reader for the unified format `git diff` prints, and the rows a diff view
 * shows — unified or side by side, unchanged runs folded.
 *
 * Myers finds the shortest edit script in O((N + M) * D), where D is the
 * number of lines that differ. The common head and tail are trimmed first, so
 * a large file with a few changes costs little. Past `maxEdits` differences
 * the search stops, and the part still unmatched is given as removed then
 * added: a correct diff, if not the shortest.
 */

/** One line of a diff. */
export interface DiffLine {
	readonly kind: "context" | "add" | "del";
	readonly text: string;
	/** In the old file, from 1; absent on an added line. */
	readonly oldNumber?: number;
	/** In the new file, from 1; absent on a removed line. */
	readonly newNumber?: number;
}

export interface DiffHunk {
	readonly oldStart: number;
	readonly oldLines: number;
	readonly newStart: number;
	readonly newLines: number;
	/** What follows the second `@@`: often the enclosing function. */
	readonly heading: string;
	readonly lines: readonly DiffLine[];
}

export type DiffFileStatus = "added" | "deleted" | "modified" | "renamed";

export interface DiffFile {
	readonly oldPath?: string;
	readonly newPath?: string;
	readonly status: DiffFileStatus;
	readonly binary: boolean;
	readonly hunks: readonly DiffHunk[];
	/**
	 * True when the hunks hold the whole file, unchanged lines included (a
	 * diff of two texts): its unchanged runs can be folded and unfolded.
	 */
	readonly complete: boolean;
	readonly additions: number;
	readonly deletions: number;
}

/** One step of an edit script: `a[from, to)` against `b[from, to)`. */
export interface DiffOp {
	readonly kind: "equal" | "delete" | "insert";
	readonly aStart: number;
	readonly aEnd: number;
	readonly bStart: number;
	readonly bEnd: number;
}

export interface DiffOptions {
	/** Past this many differences, the rest is removed then added. Default 2000. */
	maxEdits?: number;
}

/**
 * The shortest edit script from `a` to `b`, as runs of equal, deleted and
 * inserted items, in order.
 */
export function diffSequences<T>(
	a: readonly T[],
	b: readonly T[],
	options: DiffOptions = {},
): DiffOp[] {
	const maxEdits = options.maxEdits ?? 2000;
	let head = 0;
	while (head < a.length && head < b.length && a[head] === b[head]) head++;
	let tail = 0;
	while (
		tail < a.length - head &&
		tail < b.length - head &&
		a[a.length - 1 - tail] === b[b.length - 1 - tail]
	)
		tail++;
	const ops: DiffOp[] = [];
	const push = (
		kind: DiffOp["kind"],
		aStart: number,
		aEnd: number,
		bStart: number,
		bEnd: number,
	): void => {
		if (aStart === aEnd && bStart === bEnd) return;
		const last = ops[ops.length - 1];
		if (last !== undefined && last.kind === kind) {
			ops[ops.length - 1] = {
				kind,
				aStart: last.aStart,
				aEnd,
				bStart: last.bStart,
				bEnd,
			};
			return;
		}
		ops.push({ kind, aStart, aEnd, bStart, bEnd });
	};
	push("equal", 0, head, 0, head);
	const aEnd = a.length - tail;
	const bEnd = b.length - tail;
	const middle = myers(a, head, aEnd, b, head, bEnd, maxEdits);
	if (middle === null) {
		push("delete", head, aEnd, head, head);
		push("insert", aEnd, aEnd, head, bEnd);
	} else {
		for (const op of middle)
			push(op.kind, op.aStart, op.aEnd, op.bStart, op.bEnd);
	}
	push("equal", aEnd, a.length, bEnd, b.length);
	return ops;
}

/** Myers over `a[a0, a1)` and `b[b0, b1)`; `null` past `maxEdits`. */
function myers<T>(
	a: readonly T[],
	a0: number,
	a1: number,
	b: readonly T[],
	b0: number,
	b1: number,
	maxEdits: number,
): DiffOp[] | null {
	const n = a1 - a0;
	const m = b1 - b0;
	if (n === 0 && m === 0) return [];
	if (n === 0)
		return [{ kind: "insert", aStart: a0, aEnd: a0, bStart: b0, bEnd: b1 }];
	if (m === 0)
		return [{ kind: "delete", aStart: a0, aEnd: a1, bStart: b0, bEnd: b0 }];
	const max = Math.min(n + m, maxEdits);
	// v[k] for diagonals -d..d, kept for each d to walk the path back: d² in
	// all, which `maxEdits` bounds.
	const trace: Int32Array[] = [];
	let v = new Int32Array(3);
	v[1] = 0;
	let found = -1;
	for (let d = 0; d <= max; d++) {
		const next = new Int32Array(2 * d + 3);
		// next[k + d + 1] holds the furthest x on diagonal k.
		for (let k = -d; k <= d; k += 2) {
			const down =
				k === -d || (k !== d && (v[k - 1 + d] ?? -1) < (v[k + 1 + d] ?? -1));
			let x = down ? (v[k + 1 + d] ?? 0) : (v[k - 1 + d] ?? 0) + 1;
			let y = x - k;
			while (x < n && y < m && a[a0 + x] === b[b0 + y]) {
				x++;
				y++;
			}
			next[k + d + 1] = x;
			if (x >= n && y >= m) {
				found = d;
				break;
			}
		}
		trace.push(next);
		v = next;
		if (found !== -1) break;
	}
	if (found === -1) return null;
	// Walk back from (n, m), collecting the steps in reverse.
	const steps: DiffOp[] = [];
	let x = n;
	let y = m;
	for (let d = found; d > 0; d--) {
		const prev = trace[d - 1];
		if (prev === undefined) break;
		const k = x - y;
		// `prev` covers diagonals -(d-1)..(d-1), at index k + d.
		const down =
			k === -d ||
			(k !== d && (prev[k - 1 + d] ?? -1) < (prev[k + 1 + d] ?? -1));
		const prevK = down ? k + 1 : k - 1;
		const prevX = prev[prevK + d] ?? 0;
		const prevY = prevX - prevK;
		const startX = down ? prevX : prevX + 1;
		const startY = down ? prevY + 1 : prevY;
		if (x > startX)
			steps.push({
				kind: "equal",
				aStart: a0 + startX,
				aEnd: a0 + x,
				bStart: b0 + startY,
				bEnd: b0 + y,
			});
		if (down)
			steps.push({
				kind: "insert",
				aStart: a0 + prevX,
				aEnd: a0 + prevX,
				bStart: b0 + prevY,
				bEnd: b0 + prevY + 1,
			});
		else
			steps.push({
				kind: "delete",
				aStart: a0 + prevX,
				aEnd: a0 + prevX + 1,
				bStart: b0 + prevY,
				bEnd: b0 + prevY,
			});
		x = prevX;
		y = prevY;
	}
	if (x > 0)
		steps.push({
			kind: "equal",
			aStart: a0,
			aEnd: a0 + x,
			bStart: b0,
			bEnd: b0 + y,
		});
	return steps.reverse();
}

/** Split a text into lines, without the line breaks; `""` has none. */
export function splitLines(text: string): string[] {
	if (text === "") return [];
	const lines = text.split(/\r\n|\n|\r/);
	if (lines[lines.length - 1] === "") lines.pop();
	return lines;
}

/**
 * The diff of two texts, as one file whose single hunk holds every line,
 * unchanged ones included.
 */
export function diffTexts(
	before: string,
	after: string,
	options: DiffOptions & { oldPath?: string; newPath?: string } = {},
): DiffFile {
	const a = splitLines(before);
	const b = splitLines(after);
	const ops = diffSequences(a, b, options);
	const lines: DiffLine[] = [];
	let additions = 0;
	let deletions = 0;
	for (const op of ops) {
		if (op.kind === "equal") {
			for (let i = 0; i < op.aEnd - op.aStart; i++) {
				lines.push({
					kind: "context",
					text: a[op.aStart + i] ?? "",
					oldNumber: op.aStart + i + 1,
					newNumber: op.bStart + i + 1,
				});
			}
		} else if (op.kind === "delete") {
			for (let i = op.aStart; i < op.aEnd; i++) {
				lines.push({ kind: "del", text: a[i] ?? "", oldNumber: i + 1 });
				deletions++;
			}
		} else {
			for (let i = op.bStart; i < op.bEnd; i++) {
				lines.push({ kind: "add", text: b[i] ?? "", newNumber: i + 1 });
				additions++;
			}
		}
	}
	const oldPath = options.oldPath;
	const newPath = options.newPath ?? oldPath;
	return {
		oldPath,
		newPath,
		status:
			before === "" && after !== ""
				? "added"
				: after === "" && before !== ""
					? "deleted"
					: oldPath !== newPath
						? "renamed"
						: "modified",
		binary: false,
		hunks: [
			{
				oldStart: a.length === 0 ? 0 : 1,
				oldLines: a.length,
				newStart: b.length === 0 ? 0 : 1,
				newLines: b.length,
				heading: "",
				lines,
			},
		],
		complete: true,
		additions,
		deletions,
	};
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;

function stripPrefix(path: string): string | undefined {
	if (path === "/dev/null") return undefined;
	const clean = path.replace(/\t.*$/, "").replace(/^"(.*)"$/, "$1");
	return clean.startsWith("a/") || clean.startsWith("b/")
		? clean.slice(2)
		: clean;
}

interface FileDraft {
	oldPath?: string;
	newPath?: string;
	status: DiffFileStatus;
	binary: boolean;
	hunks: DiffHunk[];
	additions: number;
	deletions: number;
}

// Kept in constants: the registry reads imports with a pattern a quoted
// "rename from" followed by `.length` would match.
const RENAME_FROM = "rename from ";
const RENAME_TO = "rename to ";

/**
 * Read a diff in the unified format: what `git diff`, `git show` or
 * `diff -u` print. One file per `diff --git` (or `---`/`+++` pair); renames,
 * new and deleted files, and binary files are recognised. Lines it does not
 * know, such as `index` or a commit's header, are skipped.
 */
export function parseUnifiedDiff(text: string): DiffFile[] {
	const files: DiffFile[] = [];
	let file: FileDraft | undefined;
	let hunk: { head: Omit<DiffHunk, "lines">; lines: DiffLine[] } | undefined;
	let oldAt = 0;
	let newAt = 0;

	const closeHunk = (): void => {
		if (file === undefined || hunk === undefined) return;
		file.hunks.push({ ...hunk.head, lines: hunk.lines });
		hunk = undefined;
	};
	const closeFile = (): void => {
		closeHunk();
		if (file === undefined) return;
		files.push({ ...file, complete: false });
		file = undefined;
	};
	const open = (): FileDraft => {
		const draft: FileDraft = {
			status: "modified",
			binary: false,
			hunks: [],
			additions: 0,
			deletions: 0,
		};
		file = draft;
		return draft;
	};

	for (const line of splitLines(text)) {
		if (line.startsWith("diff --git ")) {
			closeFile();
			const draft = open();
			const paths = /^diff --git "?a\/(.+?)"? "?b\/(.+?)"?$/.exec(line);
			if (paths !== null) {
				draft.oldPath = paths[1];
				draft.newPath = paths[2];
			}
			continue;
		}
		// Inside a hunk, its counts say where it ends: a removed line that
		// reads "--- x" is still a removed line.
		if (hunk !== undefined && file !== undefined) {
			const remaining =
				oldAt < hunk.head.oldStart + hunk.head.oldLines ||
				newAt < hunk.head.newStart + hunk.head.newLines;
			const mark = line[0];
			if (
				remaining &&
				(mark === " " || mark === "+" || mark === "-" || line === "")
			) {
				const body = line.slice(1);
				if (mark === "+") {
					hunk.lines.push({ kind: "add", text: body, newNumber: newAt });
					newAt++;
					file.additions++;
				} else if (mark === "-") {
					hunk.lines.push({ kind: "del", text: body, oldNumber: oldAt });
					oldAt++;
					file.deletions++;
				} else {
					hunk.lines.push({
						kind: "context",
						text: body,
						oldNumber: oldAt,
						newNumber: newAt,
					});
					oldAt++;
					newAt++;
				}
				continue;
			}
			if (line.startsWith("\\")) continue;
			closeHunk();
		}
		const header = HUNK.exec(line);
		if (header !== null) {
			if (file === undefined) open();
			closeHunk();
			const oldStart = Number(header[1]);
			const newStart = Number(header[3]);
			const oldLines = header[2] === undefined ? 1 : Number(header[2]);
			const newLines = header[4] === undefined ? 1 : Number(header[4]);
			hunk = {
				head: {
					oldStart,
					oldLines,
					newStart,
					newLines,
					heading: header[5] ?? "",
				},
				lines: [],
			};
			// An empty side starts at 0 and has no line.
			oldAt = oldLines === 0 ? oldStart + 1 : oldStart;
			newAt = newLines === 0 ? newStart + 1 : newStart;
			if (oldLines === 0) hunk.head = { ...hunk.head, oldStart: oldAt };
			if (newLines === 0) hunk.head = { ...hunk.head, newStart: newAt };
			continue;
		}
		if (line.startsWith("--- ")) {
			// A `---` with no `diff --git` before it starts a plain `diff -u` file.
			let draft = file;
			if (draft === undefined || draft.hunks.length > 0) {
				closeFile();
				draft = open();
			}
			draft.oldPath = stripPrefix(line.slice(4));
			if (draft.oldPath === undefined) draft.status = "added";
			continue;
		}
		if (line.startsWith("+++ ")) {
			const draft = file ?? open();
			draft.newPath = stripPrefix(line.slice(4));
			if (draft.newPath === undefined) draft.status = "deleted";
			continue;
		}
		if (file === undefined) continue;
		if (line.startsWith("new file mode")) file.status = "added";
		else if (line.startsWith("deleted file mode")) file.status = "deleted";
		else if (line.startsWith(RENAME_FROM)) {
			file.status = "renamed";
			file.oldPath = line.slice(RENAME_FROM.length);
		} else if (line.startsWith(RENAME_TO)) {
			file.status = "renamed";
			file.newPath = line.slice(RENAME_TO.length);
		} else if (line.startsWith("Binary files ") || line === "GIT binary patch")
			file.binary = true;
	}
	closeFile();
	return files;
}

/** A piece of a changed line: `changed` when it differs from the other side. */
export interface DiffSegment {
	readonly text: string;
	readonly changed: boolean;
}

const WORD = /\w+|\s+|[^\w\s]/gu;

/**
 * The words that differ between a removed line and the line added in its
 * place, for both sides. When the lines share almost nothing, nothing is
 * marked: the whole line changed, and marks would only be noise.
 */
export function diffWords(
	before: string,
	after: string,
): { before: DiffSegment[]; after: DiffSegment[] } {
	const a = before.match(WORD) ?? [];
	const b = after.match(WORD) ?? [];
	const ops = diffSequences(a, b, { maxEdits: 200 });
	let shared = 0;
	for (const op of ops) {
		if (op.kind === "equal") {
			for (let i = op.aStart; i < op.aEnd; i++)
				shared += a[i]?.trim().length ?? 0;
		}
	}
	const whole = (text: string): DiffSegment[] =>
		text === "" ? [] : [{ text, changed: false }];
	const size = Math.max(before.trim().length, after.trim().length);
	if (size === 0 || shared / size < 0.4)
		return { before: whole(before), after: whole(after) };
	const left: DiffSegment[] = [];
	const right: DiffSegment[] = [];
	const add = (into: DiffSegment[], text: string, changed: boolean): void => {
		if (text === "") return;
		const last = into[into.length - 1];
		if (last !== undefined && last.changed === changed) {
			into[into.length - 1] = { text: last.text + text, changed };
		} else into.push({ text, changed });
	};
	for (const op of ops) {
		const aText = a.slice(op.aStart, op.aEnd).join("");
		const bText = b.slice(op.bStart, op.bEnd).join("");
		if (op.kind === "equal") {
			add(left, aText, false);
			add(right, bText, false);
		} else if (op.kind === "delete") add(left, aText, true);
		else add(right, bText, true);
	}
	return { before: left, after: right };
}

// ── Rows ────────────────────────────────────────────────────────────────────

export type DiffLayout = "unified" | "split";

/** One row a diff view shows. */
export type DiffRow =
	| { readonly kind: "file"; readonly key: string; readonly file: number }
	| {
			readonly kind: "hunk";
			readonly key: string;
			readonly file: number;
			readonly hunk: DiffHunk;
	  }
	| {
			readonly kind: "gap";
			readonly key: string;
			readonly file: number;
			/** The unchanged lines folded away. */
			readonly count: number;
	  }
	| {
			readonly kind: "line";
			readonly key: string;
			readonly file: number;
			readonly line: DiffLine;
			/** The line on the other side of the change: for the word marks. */
			readonly pair?: DiffLine;
	  }
	| {
			readonly kind: "split";
			readonly key: string;
			readonly file: number;
			readonly left?: DiffLine;
			readonly right?: DiffLine;
	  };

export interface DiffRowsOptions {
	layout: DiffLayout;
	/** Unchanged lines kept around a change. Default 3. */
	context?: number;
	/** Indexes of the files folded to their header. */
	collapsedFiles?: ReadonlySet<number>;
	/** Keys of the gaps unfolded. */
	expandedGaps?: ReadonlySet<string>;
}

/**
 * The rows of a diff, in order: a header per file, then its lines. In a
 * complete file, a run of unchanged lines longer than twice `context` is
 * folded into one gap row, unless its key is in `expandedGaps`; in a parsed
 * diff, each hunk starts with its `@@` header.
 */
export function diffRows(
	files: readonly DiffFile[],
	options: DiffRowsOptions,
): DiffRow[] {
	const context = Math.max(0, options.context ?? 3);
	const rows: DiffRow[] = [];
	files.forEach((file, fileIndex) => {
		rows.push({ kind: "file", key: `f${fileIndex}`, file: fileIndex });
		if (options.collapsedFiles?.has(fileIndex) || file.binary) return;
		file.hunks.forEach((hunk, hunkIndex) => {
			const base = `f${fileIndex}h${hunkIndex}`;
			if (!file.complete)
				rows.push({ kind: "hunk", key: base, file: fileIndex, hunk });
			const lines = hunk.lines;
			let at = 0;
			while (at < lines.length) {
				const line = lines[at];
				if (line === undefined) break;
				if (line.kind === "context") {
					let end = at;
					while (lines[end]?.kind === "context") end++;
					pushContext(rows, lines, at, end, {
						fold: file.complete,
						context,
						key: base,
						file: fileIndex,
						expanded: options.expandedGaps,
						layout: options.layout,
					});
					at = end;
					continue;
				}
				let end = at;
				while (end < lines.length && lines[end]?.kind !== "context") end++;
				const block = lines.slice(at, end);
				pushChange(rows, block, `${base}l${at}`, fileIndex, options.layout);
				at = end;
			}
		});
	});
	return rows;
}

function contextRow(
	line: DiffLine,
	key: string,
	file: number,
	layout: DiffLayout,
): DiffRow {
	return layout === "split"
		? { kind: "split", key, file, left: line, right: line }
		: { kind: "line", key, file, line };
}

function pushContext(
	rows: DiffRow[],
	lines: readonly DiffLine[],
	start: number,
	end: number,
	at: {
		fold: boolean;
		context: number;
		key: string;
		file: number;
		expanded: ReadonlySet<string> | undefined;
		layout: DiffLayout;
	},
): void {
	const first = start === 0;
	const last = end === lines.length;
	// Kept above the gap (after a change) and below it (before one).
	const keepHead = first ? 0 : at.context;
	const keepTail = last ? 0 : at.context;
	const hidden = end - start - keepHead - keepTail;
	const gapKey = `${at.key}g${start}`;
	const fold = at.fold && hidden > 1 && !(at.expanded?.has(gapKey) ?? false);
	for (let index = start; index < end; index++) {
		if (fold && index === start + keepHead) {
			rows.push({ kind: "gap", key: gapKey, file: at.file, count: hidden });
			index += hidden - 1;
			continue;
		}
		const line = lines[index];
		if (line !== undefined)
			rows.push(contextRow(line, `${at.key}l${index}`, at.file, at.layout));
	}
}

function pushChange(
	rows: DiffRow[],
	block: readonly DiffLine[],
	key: string,
	file: number,
	layout: DiffLayout,
): void {
	const removed = block.filter((line) => line.kind === "del");
	const added = block.filter((line) => line.kind === "add");
	if (layout === "split") {
		const length = Math.max(removed.length, added.length);
		for (let i = 0; i < length; i++)
			rows.push({
				kind: "split",
				key: `${key}s${i}`,
				file,
				left: removed[i],
				right: added[i],
			});
		return;
	}
	removed.forEach((line, i) => {
		rows.push({ kind: "line", key: `${key}d${i}`, file, line, pair: added[i] });
	});
	added.forEach((line, i) => {
		rows.push({
			kind: "line",
			key: `${key}a${i}`,
			file,
			line,
			pair: removed[i],
		});
	});
}

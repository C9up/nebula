/**
 * DiffView — the changes of a file or a commit, unified or side by side.
 *
 *   DiffView({ diff: gitDiffOutput })
 *   DiffView({ before: oldText, after: newText, path: "src/app.ts", layout: "split" })
 *
 * No shadcn equivalent; it is nebula's own. It takes what `git diff` prints,
 * one file or many, or two texts, which `lib/diff.ts` compares line by line
 * (Myers, no dependency). Each file has a header that folds it; in a diff of
 * two texts, a run of unchanged lines is folded into a row that unfolds it.
 * Words changed inside a line are marked.
 *
 * It is a virtual list (`primitives/virtualList.ts`): a diff of 50,000 lines
 * builds the forty in view. Side by side, a removed line and the line added in
 * its place share one row, so the two columns cannot drift apart.
 *
 * A change is never told by colour alone: each line carries its `+` or `-`,
 * and a screen reader hears "added" or "removed". The rows form an ARIA
 * table of four columns, with `aria-rowcount` and `aria-rowindex`, so a
 * reader knows where it is in a diff of which only a window exists.
 *
 * Until its script runs, the server's rows sit in the flow: the page shows
 * the first window as plain lines.
 */

import {
	component,
	each,
	effect,
	html,
	memo,
	onMount,
	onUnmount,
	type ReadSignal,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import type { Child } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import {
	type DiffFile,
	type DiffLayout,
	type DiffLine,
	type DiffRow,
	type DiffSegment,
	diffRows,
	diffTexts,
	diffWords,
	parseUnifiedDiff,
} from "../lib/diff.js";
import { ChevronRightIcon, ChevronsUpDownIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { platform } from "../primitives/platform.js";
import { type VirtualItem, virtualList } from "../primitives/virtualList.js";

/** The words a screen reader hears, to translate. */
export interface DiffViewLabels {
	/** Before an added line. Default `"added"`. */
	added?: string;
	/** Before a removed line. Default `"removed"`. */
	removed?: string;
	/** A folded run of unchanged lines. */
	unchanged?: (count: number) => string;
	/** After a file's name: its changes. */
	summary?: (additions: number, deletions: number) => string;
	/** A file's status, after its name. */
	status?: Partial<Record<"added" | "deleted" | "renamed" | "binary", string>>;
	/** The four column headers, read before a cell. */
	columns?: {
		oldLine?: string;
		newLine?: string;
		change?: string;
		code?: string;
		before?: string;
		after?: string;
	};
}

export interface DiffViewProps {
	/** A diff in the unified format: what `git diff` or `git show` prints. */
	diff?: Reactive<string>;
	/** The old text, compared with `after` when there is no `diff`. */
	before?: Reactive<string>;
	/** The new text. */
	after?: Reactive<string>;
	/** The file's path, for the header of a diff of two texts. */
	path?: string;
	/** Its old path, when it was renamed. */
	oldPath?: string;
	/** Files already read: by `parseUnifiedDiff`, `diffTexts`, or your own code. */
	files?: Reactive<readonly DiffFile[]>;
	/** `"unified"` by default; `"split"` sets the two versions side by side. */
	layout?: Reactive<DiffLayout>;
	/** Unchanged lines kept around a change in a diff of two texts. Default 3. */
	context?: number;
	/**
	 * A line's code, highlighted by your highlighter. When given, the words
	 * changed inside a line are not marked: the highlighter owns the line.
	 */
	highlight?: (text: string, line: DiffLine, file: DiffFile) => Child;
	/** Height of a line, in pixels. Default `20`. */
	rowHeight?: number;
	/**
	 * The height assumed before it is measured, in pixels: it sets the rows
	 * the server renders. Default `360`.
	 */
	initialViewport?: number;
	/** The table's accessible name. Default `"Changes"`. */
	label?: string;
	labels?: DiffViewLabels;
	/** Shown when there is no file. Default `"No changes."`. */
	emptyMessage?: Child;
	/** On the root. Its height is the view's: `h-96` by default. */
	class?: string;
}

/**
 * Number columns sized to the longest number plus their padding (`px-2`),
 * as literal classes: from 2 digits to 8.
 */
const NUMBER_WIDTH = [
	"w-[calc(2ch+1rem)]",
	"w-[calc(3ch+1rem)]",
	"w-[calc(4ch+1rem)]",
	"w-[calc(5ch+1rem)]",
	"w-[calc(6ch+1rem)]",
	"w-[calc(7ch+1rem)]",
	"w-[calc(8ch+1rem)]",
] as const;

const SIGN: Record<DiffLine["kind"], string> = {
	add: "+",
	del: "-",
	context: " ",
};

const LINE_TONE: Record<DiffLine["kind"], string> = {
	add: "bg-emerald-500/10",
	del: "bg-red-500/10",
	context: "",
};

const GUTTER_TONE: Record<DiffLine["kind"], string> = {
	add: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
	del: "bg-red-500/15 text-red-700 dark:text-red-400",
	context: "text-muted-foreground",
};

const MARK_TONE: Record<"add" | "del", string> = {
	add: "rounded-sm bg-emerald-500/30 text-inherit",
	del: "rounded-sm bg-red-500/30 text-inherit",
};

/** The advance of a monospace character at `text-xs`, in px. */
const CHARACTER_WIDTH = 7.2;

export function DiffView(props: DiffViewProps): TemplateResult {
	return component(() => body(props))();
}

function body(props: DiffViewProps): TemplateResult {
	const rowHeight = props.rowHeight ?? 20;
	const fileHeight = rowHeight * 2;
	const labels = props.labels ?? {};
	const columns = labels.columns ?? {};
	const id = uid("diff");
	let scroller: HTMLElement | null = null;
	const mounted = signal(false);

	const files = memo((): readonly DiffFile[] => {
		if (props.files !== undefined) return read(props.files);
		if (props.diff !== undefined) return parseUnifiedDiff(read(props.diff));
		if (props.before !== undefined || props.after !== undefined) {
			const before = props.before === undefined ? "" : read(props.before);
			const after = props.after === undefined ? "" : read(props.after);
			return [
				diffTexts(before, after, {
					oldPath: props.oldPath ?? props.path,
					newPath: props.path,
				}),
			];
		}
		return [];
	});
	const layout = memo(
		(): DiffLayout =>
			props.layout === undefined ? "unified" : read(props.layout),
	);
	const collapsed = signal<ReadonlySet<number>>(new Set());
	const expanded = signal<ReadonlySet<string>>(new Set());
	// A new diff starts folded the way it was given.
	let seen: readonly DiffFile[] | undefined;
	effect(() => {
		const current = files();
		if (seen !== undefined && seen !== current) {
			untrack(() => {
				if (collapsed().size > 0) collapsed(new Set());
				if (expanded().size > 0) expanded(new Set());
			});
		}
		seen = current;
	});
	const rows = memo((): readonly DiffRow[] => {
		const current = files();
		return diffRows(current, {
			layout: layout(),
			context: props.context,
			collapsedFiles: collapsed(),
			expandedGaps: expanded(),
		});
	});

	/** The widest line and the widest number, for the columns. */
	const widths = memo(() => {
		let chars = 0;
		let number = 0;
		for (const file of files()) {
			for (const hunk of file.hunks) {
				number = Math.max(
					number,
					hunk.oldStart + hunk.oldLines,
					hunk.newStart + hunk.newLines,
				);
				for (const line of hunk.lines) {
					// A tab is drawn four wide (`tab-size: 4`).
					let width = line.text.length;
					for (const character of line.text) if (character === "\t") width += 3;
					if (width > chars) chars = width;
				}
			}
		}
		const digits = Math.min(Math.max(String(number).length, 2), 8);
		return { chars, digits };
	});
	const numberClass = (): string =>
		NUMBER_WIDTH[widths().digits - 2] ?? "w-[calc(4ch+1rem)]";

	const list = virtualList({
		container: () => scroller,
		count: () => rows().length,
		size: (index) =>
			untrack(rows)[index]?.kind === "file" ? fileHeight : rowHeight,
		overscan: 10,
		initialViewport: props.initialViewport ?? 360,
		getKey: (index) =>
			`${untrack(layout)}:${untrack(rows)[index]?.key ?? index}`,
	});

	// Without a DOM the rows are built as they show by orbit's lazy `each`, and
	// nothing scrolls sideways: long lines are moved, by the arrows or a drag.
	const { layers } = platform();
	const shift = signal(0);
	const seenWidth = signal(0);
	let from = 0;

	/** How far the longest line sticks out, in px. */
	function hidden(): number {
		const { chars, digits } = widths();
		const wide =
			layout() === "split"
				? 2 * (chars + digits + 2) * CHARACTER_WIDTH + 73
				: (chars + 2 * digits + 2) * CHARACTER_WIDTH + 52;
		return Math.max(0, wide - seenWidth());
	}
	const shiftTo = (to: number): void => {
		shift(Math.round(Math.min(Math.max(to, 0), hidden())));
	};
	function onShiftKey(event: KeyboardEvent): void {
		const way =
			event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
		if (way === 0 || hidden() === 0) return;
		event.preventDefault();
		shiftTo(shift() + way * 5 * CHARACTER_WIDTH);
	}
	function onShiftDrag(event: Event): void {
		const dx = Number(Reflect.get(event, "dx"));
		if (Reflect.get(event, "phase") === "start") from = shift();
		if (Number.isFinite(dx)) shiftTo(from - dx);
	}

	let unwatch: (() => void) | undefined;
	onMount(() => {
		if (layers !== null) {
			unwatch = layers.watchBox(id, (box) => {
				if (box === null) return;
				seenWidth(box.width);
				shiftTo(shift());
			});
			return;
		}
		scroller = document.getElementById(id);
		mounted(true);
		list.attach();
	});
	onUnmount(() => {
		unwatch?.();
		list.destroy();
	});

	/** Word marks, once per pair of lines. */
	const words = new WeakMap<DiffLine, readonly DiffSegment[]>();
	function segments(
		line: DiffLine,
		pair: DiffLine | undefined,
	): readonly DiffSegment[] | undefined {
		if (pair === undefined || line.kind === "context") return undefined;
		const known = words.get(line);
		if (known !== undefined) return known;
		const removed = line.kind === "del" ? line : pair;
		const added = line.kind === "del" ? pair : line;
		const result = diffWords(removed.text, added.text);
		words.set(removed, result.before);
		words.set(added, result.after);
		return line.kind === "del" ? result.before : result.after;
	}

	function code(
		line: DiffLine,
		pair: DiffLine | undefined,
		file: DiffFile | undefined,
	): Child {
		if (props.highlight !== undefined && file !== undefined)
			return props.highlight(line.text, line, file);
		const parts = segments(line, pair);
		if (parts === undefined || line.kind === "context") return line.text;
		const tone = MARK_TONE[line.kind];
		return parts.map((part) =>
			part.changed
				? html`<mark class="${tone}">${part.text}</mark>`
				: part.text,
		);
	}

	const said = (line: DiffLine): string =>
		line.kind === "add"
			? (labels.added ?? "added")
			: line.kind === "del"
				? (labels.removed ?? "removed")
				: "";

	function numberCell(
		value: number | undefined,
		line: DiffLine | undefined,
	): TemplateResult {
		return html`<div
			role="cell"
			data-slot="diff-line-number"
			class="${cn(
				"shrink-0 px-2 text-right tabular-nums select-none",
				numberClass(),
				GUTTER_TONE[line?.kind ?? "context"],
			)}"
		>${value === undefined ? "" : String(value)}</div>`;
	}

	function signCell(line: DiffLine): TemplateResult {
		return html`<div
			role="cell"
			class="${cn("w-[2ch] shrink-0 text-center select-none", GUTTER_TONE[line.kind])}"
		><span aria-hidden="true">${SIGN[line.kind]}</span><span class="sr-only">${said(line)}</span></div>`;
	}

	function codeCell(
		line: DiffLine,
		pair: DiffLine | undefined,
		file: DiffFile | undefined,
		withSign: boolean,
	): TemplateResult {
		return html`<div
			role="cell"
			data-slot="diff-line-code"
			class="min-w-0 flex-1 overflow-hidden pr-4 pl-1 whitespace-pre [tab-size:4]"
		>${
			withSign
				? html`<span aria-hidden="true" class="${cn("inline-block w-[2ch] select-none", GUTTER_TONE[line.kind], "bg-transparent")}">${SIGN[line.kind]}</span><span class="sr-only">${said(line)} </span>`
				: null
		}${code(line, pair, file)}</div>`;
	}

	function emptyHalf(): TemplateResult {
		return html`<div role="cell" class="${cn("shrink-0", numberClass())}"></div><div
			role="cell"
			class="min-w-0 flex-1 bg-muted/40"
		></div>`;
	}

	function fileTitle(file: DiffFile): string {
		if (file.status === "renamed" && file.oldPath !== file.newPath)
			return `${file.oldPath ?? ""} → ${file.newPath ?? ""}`;
		return file.newPath ?? file.oldPath ?? "";
	}

	function fileStatus(file: DiffFile): string | undefined {
		const status = labels.status ?? {};
		if (file.binary) return status.binary ?? "binary file";
		if (file.status === "added") return status.added ?? "new file";
		if (file.status === "deleted") return status.deleted ?? "deleted";
		if (file.status === "renamed") return status.renamed ?? "renamed";
		return undefined;
	}

	function toggleFile(index: number): void {
		const next = new Set(untrack(() => collapsed()));
		if (next.has(index)) next.delete(index);
		else next.add(index);
		collapsed(next);
	}

	function unfold(key: string): void {
		expanded(new Set([...untrack(() => expanded()), key]));
	}

	function content(row: DiffRow): TemplateResult {
		const file = files()[row.file];
		switch (row.kind) {
			case "file": {
				const open = !collapsed().has(row.file);
				const status = file === undefined ? undefined : fileStatus(file);
				const additions = file?.additions ?? 0;
				const deletions = file?.deletions ?? 0;
				return html`<div role="cell" aria-colspan="4" class="flex min-w-0 flex-1 items-center gap-2 px-2 font-sans">
					<button
						type="button"
						data-slot="diff-file-toggle"
						aria-expanded="${open ? "true" : "false"}"
						class="flex min-w-0 items-center gap-1.5 rounded-md px-1 py-0.5 text-left text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
						@click="${() => toggleFile(row.file)}"
					>${ChevronRightIcon({
						class: cn(
							"size-4 shrink-0 text-muted-foreground transition-transform rtl:rotate-180",
							open && "rotate-90 rtl:rotate-90",
						),
					})}<span class="truncate font-mono text-xs">${file === undefined ? "" : fileTitle(file)}</span></button>
					${status === undefined ? null : html`<span class="rounded-sm border px-1.5 text-xs text-muted-foreground">${status}</span>`}
					<span class="flex shrink-0 gap-2 font-mono text-xs tabular-nums">
						<span aria-hidden="true" class="text-emerald-700 dark:text-emerald-400">+${String(additions)}</span>
						<span aria-hidden="true" class="text-red-700 dark:text-red-400">-${String(deletions)}</span>
						<span class="sr-only">${
							labels.summary?.(additions, deletions) ??
							`${additions} ${additions === 1 ? "addition" : "additions"}, ${deletions} ${deletions === 1 ? "deletion" : "deletions"}`
						}</span>
					</span>
				</div>`;
			}
			case "hunk": {
				const hunk = row.hunk;
				return html`<div
					role="cell"
					aria-colspan="4"
					class="flex-1 truncate bg-sky-500/10 px-2 whitespace-pre text-muted-foreground"
				>@@ -${String(hunk.oldStart)},${String(hunk.oldLines)} +${String(hunk.newStart)},${String(hunk.newLines)} @@${hunk.heading === "" ? "" : ` ${hunk.heading}`}</div>`;
			}
			case "gap":
				return html`<div role="cell" aria-colspan="4" class="flex flex-1 bg-muted/50">
					<button
						type="button"
						data-slot="diff-unfold"
						class="flex flex-1 items-center gap-2 px-2 text-left font-sans text-xs text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
						@click="${() => unfold(row.key)}"
					>${ChevronsUpDownIcon({ class: "size-3.5" })}${
						labels.unchanged?.(row.count) ??
						`${row.count} unchanged ${row.count === 1 ? "line" : "lines"}`
					}</button>
				</div>`;
			case "line": {
				const line = row.line;
				return html`${numberCell(line.oldNumber, line)}${numberCell(line.newNumber, line)}${signCell(line)}${codeCell(line, row.pair, file, false)}`;
			}
			case "split": {
				const left = row.left;
				const right = row.right;
				const half = (
					line: DiffLine | undefined,
					pair: DiffLine | undefined,
					side: "old" | "new",
				): TemplateResult =>
					line === undefined
						? emptyHalf()
						: html`${numberCell(side === "old" ? line.oldNumber : line.newNumber, line)}${codeCell(line, line.kind === "context" ? undefined : pair, file, true)}`;
				return html`<div class="${cn("flex w-1/2 min-w-0 border-e", left === undefined ? "" : LINE_TONE[left.kind])}">${half(left, right, "old")}</div><div
					class="${cn("flex w-1/2 min-w-0", right === undefined ? "" : LINE_TONE[right.kind])}"
				>${half(right, left, "new")}</div>`;
			}
		}
	}

	function rowClass(row: DiffRow): string {
		if (row.kind === "file") return "border-y bg-muted/60 first:border-t-0";
		if (row.kind === "line") return LINE_TONE[row.line.kind];
		return "";
	}

	function renderRow(item: ReadSignal<VirtualItem>): TemplateResult {
		const row = (): DiffRow | undefined => rows()[item().index];
		const height = (): number =>
			row()?.kind === "file" ? fileHeight : rowHeight;
		return html`<div
			role="row"
			data-slot="diff-row"
			data-index="${() => item().index}"
			data-kind="${() => row()?.kind}"
			aria-rowindex="${() => item().index + 2}"
			class="${() => {
				const current = row();
				return cn(
					"flex items-stretch",
					current?.kind === "file" ? "h-10" : "h-5 leading-5",
					current === undefined ? "" : rowClass(current),
					mounted() && "absolute inset-x-0 top-0",
				);
			}}"
			.style="${() =>
				mounted()
					? `height:${height()}px;line-height:${rowHeight}px;transform:translateY(${item().start}px)`
					: ""}"
		>${() => {
			const current = row();
			return current === undefined ? null : content(current);
		}}</div>`;
	}

	function renderDrawnRow(row: ReadSignal<DiffRow>): TemplateResult {
		return html`<div
			role="row"
			data-slot="diff-row"
			data-kind="${() => row().kind}"
			class="${() => cn("flex w-full items-stretch", rowClass(row()))}"
			.style="${() => `height:${row().kind === "file" ? fileHeight : rowHeight}px;line-height:${rowHeight}px`}"
		>${() => content(row())}</div>`;
	}

	const empty = memo(() => files().length === 0);
	const drawnRows = () =>
		each(rows, (row) => `${untrack(layout)}:${row.key}`, renderDrawnRow, {
			lazy: { estimate: rowHeight },
		});
	const split = (): boolean => layout() === "split";

	return html`<div
		data-slot="diff-view"
		data-layout="${layout}"
		class="${cn("relative flex h-96 min-h-0 flex-col overflow-hidden rounded-lg border bg-background font-mono text-xs", props.class)}"
	>
		<div
			id="${id}"
			role="table"
			tabindex="0"
			aria-label="${props.label ?? "Changes"}"
			aria-rowcount="${() => rows().length + 1}"
			aria-colcount="4"
			?hidden="${empty}"
			@keydown="${layers === null ? undefined : onShiftKey}"
			@pan="${layers === null ? undefined : onShiftDrag}"
			@wheel="${layers === null ? undefined : (event: WheelEvent) => shiftTo(shift() + event.deltaX)}"
			class="relative min-h-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
		>
			<div role="row" aria-rowindex="1" class="sr-only">${() =>
				split()
					? html`<span role="columnheader">${columns.oldLine ?? "Old line"}</span><span role="columnheader">${columns.before ?? "Before"}</span><span role="columnheader">${columns.newLine ?? "New line"}</span><span role="columnheader">${columns.after ?? "After"}</span>`
					: html`<span role="columnheader">${columns.oldLine ?? "Old line"}</span><span role="columnheader">${columns.newLine ?? "New line"}</span><span role="columnheader">${columns.change ?? "Change"}</span><span role="columnheader">${columns.code ?? "Code"}</span>`}</div>
			<div
				data-slot="diff-rows"
				class="relative"
				.style="${() => {
					if (layers !== null)
						return `width:${seenWidth() + hidden()}px;translate:${-shift()}px 0px`;
					const { chars, digits } = widths();
					// Wide enough for the longest line: rows scroll together.
					// A number cell is `digits` + 1rem, a sign 2ch, a code
					// cell's padding 1.25rem; side by side, twice, plus a border.
					const min = split()
						? `calc(${2 * (chars + digits + 2)}ch + 4.5rem + 1px)`
						: `calc(${chars + 2 * digits + 2}ch + 3.25rem)`;
					return `height:${list.totalSize()}px;min-width:${min}`;
				}}"
			>${
				layers === null
					? each(list.items, (item) => item.key, renderRow)
					: drawnRows()
			}</div>
		</div>
		${() =>
			empty()
				? html`<div
						data-slot="diff-empty"
						class="flex flex-1 items-center justify-center p-6 text-center font-sans text-sm text-muted-foreground"
					>${props.emptyMessage ?? "No changes."}</div>`
				: null}
	</div>`;
}

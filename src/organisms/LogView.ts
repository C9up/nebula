/**
 * LogView — a build or server log of any length, with its ANSI colours, a
 * filter, and the end followed as lines arrive.
 *
 *   LogView({ lines })                         // strings, codes and all
 *   LogView({ lines: entries, levelOf })       // { text, level, time }
 *
 * No shadcn equivalent; it is nebula's own. It is a virtual list
 * (`primitives/virtualList.ts`): a log of 500,000 lines builds the forty in
 * view. A line's ANSI codes become classes (`lib/ansi.ts`), never a `style`
 * attribute, and its text keeps only what a terminal shows, so a copy holds
 * no escape code.
 *
 * It follows the end while the reader is there, as `MessageScroller` does:
 * new lines scroll into view. Once the reader scrolls up, the view holds its
 * place, and a button brings it back to the end.
 *
 * Each line number is a link, `#L120`: opening the page at that address, or
 * following the link, scrolls the line into view and marks it.
 *
 * New lines are told to a screen reader in a polite log region, at most once
 * a second: one line is read, a burst is counted. The view itself is not
 * live, or scrolling it would be read out row by row.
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
import { Button } from "../atoms/Button.js";
import { Input } from "../atoms/Input.js";
import { Toggle } from "../atoms/Toggle.js";
import { ansiClass, parseAnsi, stripAnsi } from "../lib/ansi.js";
import type { Child } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { ArrowDownIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import { platform } from "../primitives/platform.js";
import { CHARACTER_WIDTH, sideways } from "../primitives/sideways.js";
import { type VirtualItem, virtualList } from "../primitives/virtualList.js";

export type LogLevel = "debug" | "info" | "warn" | "error";

/** A line with what is known about it. */
export interface LogEntry {
	text: string;
	level?: LogLevel;
	/** Shown before the text: a date, formatted by `formatTime`, or text. */
	time?: Date | string;
}

/** A line: its text, ANSI codes and all, or an entry. */
export type LogLine = string | LogEntry;

export const LOG_LEVELS: readonly LogLevel[] = [
	"error",
	"warn",
	"info",
	"debug",
];

/** The words of the view, to translate. */
export interface LogViewLabels {
	/** The filter field's name and placeholder. Default `"Filter"`. */
	filter?: string;
	/** A level's name, on its toggle. */
	levels?: Partial<Record<LogLevel, string>>;
	/** A level's short tag, before a line. Default `ERR`, `WRN`, `INF`, `DBG`. */
	tags?: Partial<Record<LogLevel, string>>;
	/** The button back to the end. Default `"Jump to the end"`. */
	jumpToEnd?: string;
	/** Told to a screen reader when several lines arrive at once. */
	newLines?: (count: number) => string;
	/** The count after the filter. */
	lineCount?: (shown: number, total: number) => string;
	/** A line number's link. Default `"Line 120"`. */
	line?: (number: number) => string;
	/** Shown when no line passes the filter. */
	noMatch?: string;
}

export interface LogViewProps {
	/**
	 * The lines. Give a new array when it changes: lines added at the end are
	 * read alone, so a log that grows stays cheap.
	 */
	lines: Reactive<readonly LogLine[]>;
	/** The level of a line given as text, or of an entry without one. */
	levelOf?: (text: string) => LogLevel | undefined;
	/** The filter's text: lines that contain it, case ignored. Controlled. */
	filter?: Reactive<string | undefined>;
	defaultFilter?: string;
	onFilterChange?: (filter: string) => void;
	/** The levels shown. A line without a level is always shown. Controlled. */
	levels?: Reactive<ReadonlySet<LogLevel> | undefined>;
	defaultLevels?: ReadonlySet<LogLevel>;
	onLevelsChange?: (levels: ReadonlySet<LogLevel>) => void;
	/** The filter field and level toggles above the log. Default `true`. */
	toolbar?: boolean;
	/** Start at the end and follow it. Default `true`. */
	follow?: boolean;
	/** Number the lines. Default `true`. */
	lineNumbers?: boolean;
	/**
	 * The prefix of a line's address, `#L120`; `false` for numbers that are
	 * not links. Default `"L"`. Two views on one page need two prefixes.
	 */
	anchor?: string | false;
	/** A time, as shown. Default: `HH:MM:SS.mmm` in UTC for a date. */
	formatTime?: (time: Date | string) => string;
	/** Tell a screen reader of new lines. Default `true`. */
	announce?: boolean;
	/** Height of a line, in pixels. Default `20`. */
	rowHeight?: number;
	/**
	 * The height assumed before it is measured, in pixels: it sets the rows
	 * the server renders. Default `360`.
	 */
	initialViewport?: number;
	/** The log's accessible name. Default `"Log"`. */
	label?: string;
	labels?: LogViewLabels;
	/** Shown when there is no line. Default `"Nothing logged yet."`. */
	emptyMessage?: Child;
	/** On the root. Its height is the view's: `h-96` by default. */
	class?: string;
}

const NUMBER_WIDTH = [
	"w-[calc(2ch+1rem)]",
	"w-[calc(3ch+1rem)]",
	"w-[calc(4ch+1rem)]",
	"w-[calc(5ch+1rem)]",
	"w-[calc(6ch+1rem)]",
	"w-[calc(7ch+1rem)]",
	"w-[calc(8ch+1rem)]",
] as const;

const TAG: Record<LogLevel, string> = {
	error: "ERR",
	warn: "WRN",
	info: "INF",
	debug: "DBG",
};
const LEVEL_NAME: Record<LogLevel, string> = {
	error: "Errors",
	warn: "Warnings",
	info: "Info",
	debug: "Debug",
};
const TAG_TONE: Record<LogLevel, string> = {
	error: "text-red-700 dark:text-red-400",
	warn: "text-amber-700 dark:text-amber-400",
	info: "text-sky-700 dark:text-sky-400",
	debug: "text-muted-foreground",
};
const LINE_TONE: Record<LogLevel, string> = {
	error: "bg-red-500/10",
	warn: "bg-amber-500/10",
	info: "",
	debug: "text-muted-foreground",
};

/** `HH:MM:SS.mmm`, in UTC: the same on the server and in every browser. */
export function formatLogTime(time: Date | string): string {
	return typeof time === "string" ? time : time.toISOString().slice(11, 23);
}

/** A level read from common words: `error`, `warn`, `info`, `debug`. */
export function guessLogLevel(text: string): LogLevel | undefined {
	const head = stripAnsi(text).slice(0, 120);
	if (/\b(error|err|fatal|panic|failed)\b/i.test(head)) return "error";
	if (/\b(warn|warning)\b/i.test(head)) return "warn";
	if (/\b(debug|trace|verbose)\b/i.test(head)) return "debug";
	if (/\b(info|notice)\b/i.test(head)) return "info";
	return undefined;
}

/** What is read once per line, and grown when lines are added at the end. */
interface Catalog {
	source: readonly LogLine[];
	plain: string[];
	levels: (LogLevel | undefined)[];
	widest: number;
	anyLevel: boolean;
	anyTime: boolean;
}

/** The lines that pass the filter, grown with the catalog. */
interface Shown {
	indexes: number[];
	query: string;
	levels: ReadonlySet<LogLevel>;
	read: number;
}

const textOf = (line: LogLine | undefined): string =>
	line === undefined ? "" : typeof line === "string" ? line : line.text;

export function LogView(props: LogViewProps): TemplateResult {
	return component(() => body(props))();
}

function body(props: LogViewProps): TemplateResult {
	const rowHeight = props.rowHeight ?? 20;
	const labels = props.labels ?? {};
	const prefix = props.anchor === false ? undefined : (props.anchor ?? "L");
	const id = uid("log");
	const mounted = signal(false);
	let scroller: HTMLElement | null = null;

	const filter = controllable<string>({
		value: props.filter,
		initial: props.defaultFilter ?? "",
		onChange: props.onFilterChange,
	});
	const levels = controllable<ReadonlySet<LogLevel>>({
		value: props.levels,
		initial: props.defaultLevels ?? new Set(LOG_LEVELS),
		onChange: props.onLevelsChange,
	});

	// Read each line once: a log that grows at its end only reads what is new.
	let catalog: Catalog = {
		source: [],
		plain: [],
		levels: [],
		widest: 0,
		anyLevel: false,
		anyTime: false,
	};
	let added = 0;
	let first = true;
	const lines = memo(() => read(props.lines));
	const version = memo(() => {
		const source = lines();
		const old = catalog.source;
		// Lines added at the end: the old ones are still there, first and last.
		const grows =
			!first &&
			source.length >= old.length &&
			(old.length === 0 ||
				(source[0] === old[0] &&
					source[old.length - 1] === old[old.length - 1]));
		first = false;
		const from = grows ? old.length : 0;
		if (!grows) {
			catalog = {
				source,
				plain: [],
				levels: [],
				widest: 0,
				anyLevel: false,
				anyTime: false,
			};
		}
		catalog.source = source;
		for (let index = from; index < source.length; index++) {
			const line = source[index];
			const text = textOf(line);
			const plain = stripAnsi(text);
			catalog.plain.push(plain);
			let width = plain.length;
			for (const character of plain) if (character === "\t") width += 3;
			if (width > catalog.widest) catalog.widest = width;
			const level =
				(typeof line === "object" ? line.level : undefined) ??
				props.levelOf?.(text);
			catalog.levels.push(level);
			if (level !== undefined) catalog.anyLevel = true;
			if (typeof line === "object" && line.time !== undefined)
				catalog.anyTime = true;
		}
		added = grows ? source.length - old.length : -1;
		return { length: source.length, grows, from };
	});

	// The filter, grown the same way: only new lines are tested.
	let shown: Shown | undefined;
	const passing = memo((): Shown | undefined => {
		const { length, grows } = version();
		const query = filter.current().trim().toLowerCase();
		const allowed = levels.current();
		const everything = LOG_LEVELS.every((level) => allowed.has(level));
		if (query === "" && everything) {
			shown = undefined;
			return undefined;
		}
		const reuse =
			shown !== undefined &&
			shown.query === query &&
			shown.levels === allowed &&
			shown.read <= length &&
			grows;
		const next: Shown =
			reuse && shown !== undefined
				? { ...shown }
				: { indexes: [], query, levels: allowed, read: 0 };
		for (let index = next.read; index < length; index++) {
			const level = catalog.levels[index];
			if (level !== undefined && !allowed.has(level)) continue;
			if (
				query !== "" &&
				!(catalog.plain[index] ?? "").toLowerCase().includes(query)
			)
				continue;
			next.indexes.push(index);
		}
		next.read = length;
		shown = next;
		return next;
	});

	const rowCount = (): number => {
		const filtered = passing();
		return filtered === undefined ? version().length : filtered.indexes.length;
	};
	const lineAt = (row: number): number => {
		const filtered = untrack(passing);
		return filtered === undefined ? row : (filtered.indexes[row] ?? -1);
	};
	/** The row of a line, or -1 when the filter hides it. */
	const rowOf = (line: number): number => {
		const filtered = untrack(passing);
		if (filtered === undefined)
			return line < untrack(version).length ? line : -1;
		let low = 0;
		let high = filtered.indexes.length - 1;
		while (low <= high) {
			const middle = (low + high) >> 1;
			const value = filtered.indexes[middle] ?? 0;
			if (value === line) return middle;
			if (value < line) low = middle + 1;
			else high = middle - 1;
		}
		return -1;
	};

	const viewport = props.initialViewport ?? 360;
	const following = signal(props.follow ?? true);
	const initialCount = untrack(rowCount);
	const list = virtualList({
		container: () => scroller,
		count: rowCount,
		size: rowHeight,
		overscan: 10,
		initialViewport: viewport,
		// Following, the server renders the end: the latest lines.
		initialOffset: untrack(() => following())
			? Math.max(0, initialCount * rowHeight - viewport)
			: 0,
		getKey: (row) => lineAt(row),
	});

	const digits = memo(() =>
		Math.min(Math.max(String(version().length).length, 2), 8),
	);
	const showLevels = memo(() => {
		version();
		return catalog.anyLevel;
	});
	const showTimes = memo(() => {
		version();
		return catalog.anyTime;
	});
	const widest = memo(() => {
		version();
		return catalog.widest;
	});
	const formatTime = props.formatTime ?? formatLogTime;
	const timeWidth = memo(() => {
		if (!showTimes()) return 0;
		const first = catalog.source.find(
			(line) => typeof line === "object" && line.time !== undefined,
		);
		const time = typeof first === "object" ? first.time : undefined;
		return time === undefined ? 0 : formatTime(time).length;
	});

	const target = signal(-1);

	// Without a DOM, orbit's lazy `each` builds the lines as they show.
	const { layers } = platform();
	const columns = sideways(
		id,
		() => (widest() + digits() + timeWidth() + 4) * CHARACTER_WIDTH + 64,
	);
	/** The lines shown, by index: a line's row is named after it. */
	let everyLine: readonly number[] = [];
	const drawnRows = memo((): readonly number[] => {
		const filtered = passing();
		if (layers === null) return [];
		if (filtered !== undefined) return filtered.indexes.slice();
		const { length } = version();
		const from = Math.min(everyLine.length, length);
		// One more line costs a copy, not a count from zero.
		everyLine = everyLine
			.slice(0, from)
			.concat(Array.from({ length: length - from }, (_, at) => from + at));
		return everyLine;
	});
	const rowsId = `${id}-lines`;
	let scrolled = 0;
	let unwatch: (() => void) | undefined;

	/** The reader leaves the end by scrolling up, and is back once there. */
	function follow(): void {
		unwatch = layers?.watchScroll?.(id, (now, byUser) => {
			const up = now.top < scrolled - 0.5;
			scrolled = now.top;
			if (now.content - now.top - now.height <= rowHeight / 2) following(true);
			else if (up && byUser) following(false);
		});
	}

	function toEnd(): void {
		if (layers !== null) {
			layers.revealEnd?.(id);
			return;
		}
		if (scroller === null) return;
		scroller.scrollTop = scroller.scrollHeight;
		list.refresh();
	}

	function jumpToEnd(): void {
		following(true);
		toEnd();
	}

	/** Scroll to a line, by its index, showing it if the filter hides it. */
	function goTo(line: number): void {
		if (line < 0 || line >= untrack(version).length) return;
		if (rowOf(line) === -1) {
			filter.set("");
			levels.set(new Set(LOG_LEVELS));
		}
		target(line);
		following(false);
		if (layers !== null) {
			layers.reveal(rowsId, line);
			return;
		}
		// After the list has taken the filter's new count.
		requestAnimationFrame(() => {
			const row = rowOf(line);
			if (row !== -1) list.scrollToIndex(row, { align: "center" });
		});
	}

	function fromHash(): void {
		if (prefix === undefined) return;
		const match = new RegExp(`^#${prefix}(\\d+)$`).exec(location.hash);
		if (match?.[1] !== undefined) goTo(Number(match[1]) - 1);
	}

	// Follow the end as lines arrive; tell a reader about them, once a second.
	const announcement = signal("");
	let pending = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let last = "";
	effect(() => {
		const count = rowCount();
		version();
		if (!mounted()) return;
		untrack(() => {
			if (!following() || count === 0) return;
			if (layers !== null) toEnd();
			else requestAnimationFrame(toEnd);
		});
		if (props.announce === false || added <= 0) return;
		pending += added;
		last = catalog.plain.at(-1) ?? "";
		added = 0;
		if (timer !== undefined) return;
		timer = setTimeout(() => {
			timer = undefined;
			announcement(
				pending === 1
					? last.slice(0, 200)
					: (labels.newLines?.(pending) ??
							`${pending.toLocaleString("en-US")} new lines`),
			);
			pending = 0;
		}, 1000);
	});

	function onScroll(): void {
		if (scroller === null) return;
		const atEnd =
			scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <=
			rowHeight / 2;
		if (atEnd !== untrack(() => following())) following(atEnd);
	}

	onMount(() => {
		if (layers !== null) {
			mounted(true);
			follow();
			return;
		}
		scroller = document.getElementById(id);
		scroller?.addEventListener("scroll", onScroll, { passive: true });
		window.addEventListener("hashchange", fromHash);
		mounted(true);
		list.attach();
		if (untrack(() => following())) toEnd();
		fromHash();
	});
	onUnmount(() => {
		if (timer !== undefined) clearTimeout(timer);
		unwatch?.();
		if (layers === null) {
			scroller?.removeEventListener("scroll", onScroll);
			window.removeEventListener("hashchange", fromHash);
		}
		list.destroy();
	});

	function text(raw: string): Child {
		const spans = parseAnsi(raw);
		return spans.map((span) => {
			const classes = ansiClass(span);
			return classes === ""
				? span.text
				: html`<span class="${classes}">${span.text}</span>`;
		});
	}

	function renderRow(item: ReadSignal<VirtualItem>): TemplateResult {
		return renderLine(
			() => {
				const row = item().index;
				const filtered = passing();
				return filtered === undefined ? row : (filtered.indexes[row] ?? -1);
			},
			() => item().start,
		);
	}

	/** A line, `start` px down the list when it is placed there. */
	function renderLine(
		line: () => number,
		start: (() => number) | null,
	): TemplateResult {
		const entry = (): LogLine | undefined => lines()[line()];
		const level = (): LogLevel | undefined => {
			version();
			return catalog.levels[line()];
		};
		const number = (): number => line() + 1;
		return html`<div
			data-slot="log-line"
			data-line="${number}"
			data-level="${level}"
			data-target="${() => (target() === line() ? "" : undefined)}"
			class="${() => {
				const current = level();
				return cn(
					"flex items-stretch",
					current === undefined ? "" : LINE_TONE[current],
					target() === line() && "bg-yellow-500/20",
					mounted() && start !== null
						? "absolute inset-x-0 top-0"
						: "h-5 leading-5",
				);
			}}"
			.style="${() =>
				start === null
					? `height:${rowHeight}px;line-height:${rowHeight}px`
					: mounted()
						? `height:${rowHeight}px;line-height:${rowHeight}px;transform:translateY(${start()}px)`
						: ""}"
		>${
			props.lineNumbers === false
				? null
				: html`<span
						data-slot="log-line-number"
						class="${() =>
							cn(
								"shrink-0 px-2 text-right text-muted-foreground tabular-nums select-none",
								NUMBER_WIDTH[digits() - 2],
							)}"
					>${
						prefix === undefined
							? () => String(number())
							: html`<a
									href="${() => `#${prefix}${number()}`}"
									aria-label="${() => labels.line?.(number()) ?? `Line ${number()}`}"
									class="rounded-sm outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
									@click="${() => goTo(line())}"
								>${() => String(number())}</a>`
					}</span>`
		}${
			// A real space between the cells: a flex row does not separate
			// words for a copy or a screen reader.
			" "
		}${() =>
			showTimes()
				? html`<span
						data-slot="log-line-time"
						class="w-[calc(12ch+1rem)] shrink-0 px-2 text-muted-foreground tabular-nums"
						.style="${() =>
							layers !== null
								? `width:${timeWidth() * CHARACTER_WIDTH + 16}px`
								: mounted()
									? `width:calc(${timeWidth()}ch + 1rem)`
									: ""}"
					>${() => {
						const current = entry();
						return typeof current === "object" && current.time !== undefined
							? formatTime(current.time)
							: "";
					}}</span> `
				: null}${() =>
			showLevels()
				? html`<span
						data-slot="log-line-level"
						class="${() => {
							const current = level();
							return cn(
								"w-[calc(3ch+1rem)] shrink-0 px-2 font-semibold",
								current === undefined ? "" : TAG_TONE[current],
							);
						}}"
					>${() => {
						const current = level();
						return current === undefined
							? ""
							: (labels.tags?.[current] ?? TAG[current]);
					}}</span> `
				: null}<span
			data-slot="log-line-text"
			class="min-w-0 flex-1 pe-4 ps-2 whitespace-pre [tab-size:4]"
		>${() => text(textOf(entry()))}</span></div>`;
	}

	const count = (): string => {
		const total = version().length;
		const visible = rowCount();
		return (
			labels.lineCount?.(visible, total) ??
			(visible === total
				? `${total.toLocaleString("en-US")} ${total === 1 ? "line" : "lines"}`
				: `${visible.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} lines`)
		);
	};

	function toggleLevel(level: LogLevel, on: boolean): void {
		const next = new Set(untrack(levels.current));
		if (on) next.add(level);
		else next.delete(level);
		levels.set(next);
	}

	const toolbar =
		props.toolbar === false
			? null
			: html`<div
					data-slot="log-toolbar"
					class="flex flex-wrap items-center gap-2 border-b p-2 font-sans"
				>
					${Input({
						type: "search",
						value: () => filter.current(),
						placeholder: labels.filter ?? "Filter",
						label: labels.filter ?? "Filter",
						class: "h-8 w-48 text-sm",
						onInput: (value) => filter.set(value),
					})}
					${() =>
						showLevels()
							? html`<div class="flex gap-1">${LOG_LEVELS.map((level) =>
									Toggle({
										size: "sm",
										variant: "outline",
										value: level,
										pressed: () => levels.current().has(level),
										onPressedChange: (on) => toggleLevel(level, on),
										class: "h-8 text-xs",
										children: labels.levels?.[level] ?? LEVEL_NAME[level],
									}),
								)}</div>`
							: null}
					<span class="ms-auto text-xs text-muted-foreground tabular-nums">${count}</span>
				</div>`;

	const empty = (): boolean => version().length === 0;

	return html`<div
		data-slot="log-view"
		class="${cn("relative flex h-96 min-h-0 flex-col overflow-hidden rounded-lg border bg-background", props.class)}"
	>
		${toolbar}
		<div class="relative flex min-h-0 flex-1 flex-col">
			<div
				id="${id}"
				role="region"
				tabindex="0"
				aria-label="${props.label ?? "Log"}"
				@keydown="${columns?.onKey}"
				@pan="${columns?.onDrag}"
				@wheel="${columns?.onWheel}"
				class="relative min-h-0 flex-1 overflow-auto select-text font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
			>
				<div
					data-slot="log-lines"
					id="${rowsId}"
					class="relative"
					.style="${() =>
						columns?.style() ??
						`height:${list.totalSize()}px;min-width:calc(${widest() + digits() + timeWidth() + 4}ch + 4rem)`}"
				>${
					layers === null
						? each(list.items, (item) => item.key, renderRow)
						: each(
								drawnRows,
								(line) => line,
								(line) => renderLine(line, null),
								{
									lazy: {
										estimate: rowHeight,
										from: untrack(() => following()) ? "end" : "start",
									},
								},
							)
				}</div>
				${() =>
					empty()
						? html`<p data-slot="log-empty" class="p-6 text-center font-sans text-sm text-muted-foreground">${props.emptyMessage ?? "Nothing logged yet."}</p>`
						: rowCount() === 0
							? html`<p data-slot="log-empty" class="p-6 text-center font-sans text-sm text-muted-foreground">${labels.noMatch ?? "No line matches the filter."}</p>`
							: null}
			</div>
			${() =>
				!following() && !empty()
					? html`<div class="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
							${Button({
								size: "sm",
								variant: "secondary",
								dataSlot: "log-jump",
								class: "pointer-events-auto shadow-md",
								onClick: jumpToEnd,
								children: html`${ArrowDownIcon({ class: "size-4" })}${labels.jumpToEnd ?? "Jump to the end"}`,
							})}
						</div>`
					: null}
		</div>
		<div role="log" class="sr-only">${announcement}</div>
	</div>`;
}

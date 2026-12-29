/**
 * A fuzzy score, the algorithm of cmdk's `command-score`: how well an
 * abbreviation matches a string, from 0 (no match) to 1 (the same string).
 *
 *   commandScore("New file", "nf")   // a word start per letter: high
 *   commandScore("New file", "xyz")  // 0
 *
 * - the letters must come in order (two adjacent letters may be swapped);
 * - a letter right after the last one, or at the start of a word, costs
 *   little; a jump inside a word costs more, and each letter skipped costs a
 *   little again;
 * - a different case costs a hair, a string not matched to its end costs one
 *   percent;
 * - the `aliases` (keywords) are matched as if appended to the string.
 */

const CONTINUE = 1;
const SPACE_WORD_JUMP = 0.9;
const NON_SPACE_WORD_JUMP = 0.8;
const CHARACTER_JUMP = 0.17;
const TRANSPOSITION = 0.1;
const PENALTY_SKIPPED = 0.999;
const PENALTY_CASE_MISMATCH = 0.9999;
const PENALTY_NOT_COMPLETE = 0.99;

const GAPS = '\\/_+.#"@[({&';
const COUNT_SPACE = /[\s-]/g;

function isGap(char: string): boolean {
	return char !== "" && GAPS.includes(char);
}

function isSpace(char: string): boolean {
	return char === " " || char === "-" || (char !== "" && /\s/.test(char));
}

function countIn(text: string, test: (char: string) => boolean): number {
	let count = 0;
	for (let i = 0; i < text.length; i++) if (test(text.charAt(i))) count++;
	return count;
}

/** One table of memoised results, reused: a score allocates nothing. */
let table = new Float64Array(256);

function inner(
	string: string,
	abbreviation: string,
	lowerString: string,
	lowerAbbreviation: string,
	stringIndex: number,
	abbreviationIndex: number,
	width: number,
): number {
	if (abbreviationIndex === abbreviation.length) {
		return stringIndex === string.length ? CONTINUE : PENALTY_NOT_COMPLETE;
	}
	const key = stringIndex * width + abbreviationIndex;
	const known = table[key] ?? -1;
	if (known >= 0) return known;

	const char = lowerAbbreviation.charAt(abbreviationIndex);
	const next = lowerAbbreviation.charAt(abbreviationIndex + 1);
	let index = lowerString.indexOf(char, stringIndex);
	let high = 0;

	while (index >= 0) {
		let score = inner(
			string,
			abbreviation,
			lowerString,
			lowerAbbreviation,
			index + 1,
			abbreviationIndex + 1,
			width,
		);
		if (score > high) {
			if (index === stringIndex) {
				score *= CONTINUE;
			} else if (isGap(string.charAt(index - 1))) {
				score *= NON_SPACE_WORD_JUMP;
				if (stringIndex > 0) {
					const breaks = countIn(string.slice(stringIndex, index - 1), isGap);
					score *= PENALTY_SKIPPED ** breaks;
				}
			} else if (isSpace(string.charAt(index - 1))) {
				score *= SPACE_WORD_JUMP;
				if (stringIndex > 0) {
					const breaks = countIn(string.slice(stringIndex, index - 1), isSpace);
					score *= PENALTY_SKIPPED ** breaks;
				}
			} else {
				score *= CHARACTER_JUMP;
				if (stringIndex > 0) score *= PENALTY_SKIPPED ** (index - stringIndex);
			}
			if (string.charAt(index) !== abbreviation.charAt(abbreviationIndex)) {
				score *= PENALTY_CASE_MISMATCH;
			}
		}
		if (
			(score < TRANSPOSITION && lowerString.charAt(index - 1) === next) ||
			(next === char && lowerString.charAt(index - 1) !== char)
		) {
			const transposed = inner(
				string,
				abbreviation,
				lowerString,
				lowerAbbreviation,
				index + 1,
				abbreviationIndex + 2,
				width,
			);
			if (transposed * TRANSPOSITION > score)
				score = transposed * TRANSPOSITION;
		}
		if (score > high) high = score;
		index = lowerString.indexOf(char, index + 1);
	}
	table[key] = high;
	return high;
}

/** Lower case, and every space or dash a plain space. */
function format(string: string): string {
	return string.toLowerCase().replace(COUNT_SPACE, " ");
}

/** A string readied for scoring many times: the text and its lower case. */
export interface ScoreText {
	readonly text: string;
	readonly lower: string;
}

/** Ready a string (and its keywords) once, to score it against many queries. */
export function prepareScoreText(
	string: string,
	aliases?: readonly string[],
): ScoreText {
	const text =
		aliases !== undefined && aliases.length > 0
			? `${string} ${aliases.join(" ")}`
			: string;
	return { text, lower: format(text) };
}

/** The score of an abbreviation against a text readied by `prepareScoreText`. */
export function scorePrepared(
	prepared: ScoreText,
	abbreviation: string,
): number {
	const lowerAbbreviation = format(abbreviation);
	// A letter the string does not hold at all: no match, without the walk.
	for (const char of lowerAbbreviation) {
		if (!prepared.lower.includes(char)) return 0;
	}
	const width = abbreviation.length + 1;
	const size = (prepared.text.length + 1) * width;
	if (table.length < size) table = new Float64Array(size * 2);
	table.fill(-1, 0, size);
	return inner(
		prepared.text,
		abbreviation,
		prepared.lower,
		lowerAbbreviation,
		0,
		0,
		width,
	);
}

/**
 * The score of `abbreviation` against `string` (and `aliases`): 0 for no
 * match, up to 1 for the same string.
 */
export function commandScore(
	string: string,
	abbreviation: string,
	aliases?: readonly string[],
): number {
	return scorePrepared(prepareScoreText(string, aliases), abbreviation);
}

/**
 * The positions of the letters of `text` that `search` matches, for a
 * highlight: the search as one run when the text holds it, else its letters
 * in order, each taken at a word start when it can. Empty when it does not
 * match.
 */
export function matchedIndices(text: string, search: string): number[] {
	const needle = format(search).trim();
	if (needle === "") return [];
	const lower = format(text);
	const whole = lower.indexOf(needle);
	if (whole !== -1) {
		return Array.from({ length: needle.length }, (_, i) => whole + i);
	}
	const found: number[] = [];
	let at = 0;
	for (const char of needle) {
		if (char === " ") continue;
		let index = lower.indexOf(char, at);
		// Prefer a word start close by to the first occurrence.
		for (
			let probe = index;
			probe !== -1 && probe < index + 8;
			probe = lower.indexOf(char, probe + 1)
		) {
			if (probe === 0 || /[\s\-_/.]/.test(lower.charAt(probe - 1))) {
				index = probe;
				break;
			}
		}
		if (index === -1) return [];
		found.push(index);
		at = index + 1;
	}
	return found;
}

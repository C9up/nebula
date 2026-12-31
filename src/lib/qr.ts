/**
 * A QR Code encoder (ISO/IEC 18004): byte mode, versions 1 to 40, the four
 * error correction levels.
 *
 * Written here because nebula has no dependency, and pure — no DOM, no
 * network — so the server draws the same code as the browser. The text goes in
 * as UTF-8 with no ECI header, which is what phone scanners expect.
 *
 * Coordinates are modules: `x` is the column, `y` the row, from the top left.
 * The quiet zone around the symbol is the drawer's to add.
 */

/** How much of the symbol may be lost and still read: about 7, 15, 25 and 30 %. */
export type QrLevel = "L" | "M" | "Q" | "H";

export interface QrMatrix {
	/** Modules per side, 21 to 177. */
	size: number;
	isDark(x: number, y: number): boolean;
}

/**
 * The text does not fit in the largest symbol. Its own class rather than one of
 * the package's coded errors: a copied component must not need their dependency.
 */
export class QrTextTooLongError extends Error {
	readonly code = "E_NEBULA_QR_TEXT_TOO_LONG";
	/** The text's size in UTF-8 bytes. */
	readonly length: number;
	/** The most bytes the level holds. */
	readonly limit: number;
	readonly level: QrLevel;

	constructor(length: number, limit: number, level: QrLevel) {
		super(
			`[nebula] text of ${length} bytes is too long for a QR code: level ${level} holds ${limit}`,
		);
		this.name = "QrTextTooLongError";
		this.length = length;
		this.limit = limit;
		this.level = level;
	}
}

/** The level's two bits in the format information, and its row in the tables. */
const LEVELS: Record<QrLevel, { bits: number; row: number }> = {
	L: { bits: 1, row: 0 },
	M: { bits: 0, row: 1 },
	Q: { bits: 3, row: 2 },
	H: { bits: 2, row: 3 },
};

/** Error correction codewords in each block, by level then version 1 to 40. */
const EC_PER_BLOCK = [
	[
		7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28,
		28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
		30, 30,
	],
	[
		10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26,
		26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
		28, 28,
	],
	[
		13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26,
		30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
		30, 30,
	],
	[
		17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26,
		28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
		30, 30,
	],
];

/** Blocks the codewords are split into, by level then version 1 to 40. */
const BLOCKS = [
	[
		1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12,
		12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25,
	],
	[
		1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17,
		18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49,
	],
	[
		1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23,
		25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68,
	],
	[
		1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25,
		34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81,
	],
];

/** The eight data masks: whether the module at (x, y) is inverted. */
const MASKS: readonly ((x: number, y: number) => boolean)[] = [
	(x, y) => (x + y) % 2 === 0,
	(_x, y) => y % 2 === 0,
	(x) => x % 3 === 0,
	(x, y) => (x + y) % 3 === 0,
	(x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
	(x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
	(x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
	(x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Read a table entry the indices are known to reach. */
function at(list: ArrayLike<number>, index: number): number {
	return list[index] ?? 0;
}

/** Codewords of a version, data and error correction together. */
function totalCodewords(version: number): number {
	let modules = (16 * version + 128) * version + 64;
	if (version >= 2) {
		const alignments = Math.floor(version / 7) + 2;
		modules -= (25 * alignments - 10) * alignments - 55;
		if (version >= 7) modules -= 36;
	}
	return Math.floor(modules / 8);
}

function dataCodewords(version: number, row: number): number {
	return (
		totalCodewords(version) -
		at(EC_PER_BLOCK[row] ?? [], version - 1) *
			at(BLOCKS[row] ?? [], version - 1)
	);
}

/** Multiplication in GF(256) modulo x^8 + x^4 + x^3 + x^2 + 1. */
function multiply(a: number, b: number): number {
	let product = 0;
	for (let bit = 7; bit >= 0; bit--) {
		product = (product << 1) ^ ((product >>> 7) * 0x11d);
		product ^= ((b >>> bit) & 1) * a;
	}
	return product;
}

/** The Reed-Solomon generator polynomial, leading coefficient left out. */
function generator(degree: number): Uint8Array {
	const poly = new Uint8Array(degree);
	poly[degree - 1] = 1;
	let root = 1;
	for (let i = 0; i < degree; i++) {
		for (let j = 0; j < degree; j++) {
			poly[j] = multiply(at(poly, j), root) ^ at(poly, j + 1);
		}
		root = multiply(root, 2);
	}
	return poly;
}

/** The error correction codewords of one block. */
function remainder(data: Uint8Array, poly: Uint8Array): Uint8Array {
	const rest = new Uint8Array(poly.length);
	for (const byte of data) {
		const factor = byte ^ at(rest, 0);
		rest.copyWithin(0, 1);
		rest[rest.length - 1] = 0;
		for (let i = 0; i < rest.length; i++) {
			rest[i] = at(rest, i) ^ multiply(at(poly, i), factor);
		}
	}
	return rest;
}

/** Mode, length, bytes, terminator and padding. */
function dataBits(
	bytes: Uint8Array,
	version: number,
	capacity: number,
): Uint8Array {
	const out = new Uint8Array(capacity);
	let length = 0;
	const push = (value: number, bits: number): void => {
		for (let bit = bits - 1; bit >= 0; bit--, length++) {
			const index = length >>> 3;
			out[index] =
				at(out, index) | (((value >>> bit) & 1) << (7 - (length & 7)));
		}
	};
	push(0b0100, 4);
	push(bytes.length, version < 10 ? 8 : 16);
	for (const byte of bytes) push(byte, 8);
	// The terminator and the bits up to the next byte are zeros, already there.
	const used = Math.ceil(Math.min(length + 4, capacity * 8) / 8);
	for (let i = used; i < capacity; i++) out[i] = (i - used) % 2 ? 0x11 : 0xec;
	return out;
}

/** Split into blocks, correct each, and interleave them. */
function codewords(data: Uint8Array, version: number, row: number): Uint8Array {
	const count = at(BLOCKS[row] ?? [], version - 1);
	const corrections = at(EC_PER_BLOCK[row] ?? [], version - 1);
	const total = totalCodewords(version);
	// The last `total % count` blocks hold one data codeword more.
	const short = count - (total % count);
	const shortData = Math.floor(total / count) - corrections;
	const poly = generator(corrections);
	const blocks: Uint8Array[] = [];
	let offset = 0;
	for (let i = 0; i < count; i++) {
		const end = offset + shortData + (i < short ? 0 : 1);
		blocks.push(data.subarray(offset, end));
		offset = end;
	}
	const checks = blocks.map((block) => remainder(block, poly));

	const out = new Uint8Array(total);
	let next = 0;
	for (let i = 0; i <= shortData; i++) {
		for (const block of blocks) {
			if (i < block.length) out[next++] = at(block, i);
		}
	}
	for (let i = 0; i < corrections; i++) {
		for (const check of checks) out[next++] = at(check, i);
	}
	return out;
}

/** Row and column of the alignment pattern centres. */
function alignmentPositions(version: number): number[] {
	if (version === 1) return [];
	const count = Math.floor(version / 7) + 2;
	const step =
		version === 32 ? 26 : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
	const positions = [6];
	for (let p = version * 4 + 10; positions.length < count; p -= step) {
		positions.splice(1, 0, p);
	}
	return positions;
}

/** `value` followed by its BCH check bits. */
function bch(value: number, checks: number, polynomial: number): number {
	let rest = value;
	for (let i = 0; i < checks; i++) {
		rest = (rest << 1) ^ ((rest >>> (checks - 1)) * polynomial);
	}
	return (value << checks) | rest;
}

/** The modules of one symbol being built. */
class Symbol18004 {
	readonly version: number;
	readonly size: number;
	readonly dark: Uint8Array;
	/** Modules the data and the mask leave alone. */
	readonly reserved: Uint8Array;

	constructor(version: number) {
		this.version = version;
		this.size = version * 4 + 17;
		this.dark = new Uint8Array(this.size * this.size);
		this.reserved = new Uint8Array(this.size * this.size);
		this.patterns();
	}

	set(x: number, y: number, dark: boolean): void {
		this.dark[y * this.size + x] = dark ? 1 : 0;
		this.reserved[y * this.size + x] = 1;
	}

	get(x: number, y: number): number {
		return at(this.dark, y * this.size + x);
	}

	private patterns(): void {
		const { size } = this;
		for (let i = 0; i < size; i++) {
			this.set(6, i, i % 2 === 0);
			this.set(i, 6, i % 2 === 0);
		}
		// Finder patterns with their light separator.
		for (const [cx, cy] of [
			[3, 3],
			[size - 4, 3],
			[3, size - 4],
		] as const) {
			for (let dy = -4; dy <= 4; dy++) {
				for (let dx = -4; dx <= 4; dx++) {
					const x = cx + dx;
					const y = cy + dy;
					const ring = Math.max(Math.abs(dx), Math.abs(dy));
					if (x < 0 || y < 0 || x >= size || y >= size) continue;
					this.set(x, y, ring !== 2 && ring !== 4);
				}
			}
		}
		const positions = alignmentPositions(this.version);
		const last = positions.length - 1;
		for (const [i, cx] of positions.entries()) {
			for (const [j, cy] of positions.entries()) {
				// The three corners a finder already holds.
				if ((i === 0 && j === 0) || (i === 0 && j === last)) continue;
				if (i === last && j === 0) continue;
				for (let dy = -2; dy <= 2; dy++) {
					for (let dx = -2; dx <= 2; dx++) {
						const ring = Math.max(Math.abs(dx), Math.abs(dy));
						this.set(cx + dx, cy + dy, ring !== 1);
					}
				}
			}
		}
		if (this.version >= 7) {
			const bits = bch(this.version, 12, 0x1f25);
			for (let i = 0; i < 18; i++) {
				const dark = ((bits >>> i) & 1) === 1;
				const along = size - 11 + (i % 3);
				const across = Math.floor(i / 3);
				this.set(along, across, dark);
				this.set(across, along, dark);
			}
		}
		// Reserved now, written again once the mask is chosen.
		this.format(0, 0);
	}

	/** Level and mask, twice, beside the finder patterns. */
	format(levelBits: number, mask: number): void {
		const bits = bch((levelBits << 3) | mask, 10, 0x537) ^ 0x5412;
		const bit = (i: number): boolean => ((bits >>> i) & 1) === 1;
		const { size } = this;
		for (let i = 0; i < 6; i++) this.set(8, i, bit(i));
		this.set(8, 7, bit(6));
		this.set(8, 8, bit(7));
		this.set(7, 8, bit(8));
		for (let i = 9; i < 15; i++) this.set(14 - i, 8, bit(i));
		for (let i = 0; i < 8; i++) this.set(size - 1 - i, 8, bit(i));
		for (let i = 8; i < 15; i++) this.set(8, size - 15 + i, bit(i));
		this.set(8, size - 8, true);
	}

	/** Fill the free modules in two-column zigzags, from the bottom right. */
	place(words: Uint8Array): void {
		let next = 0;
		for (let right = this.size - 1; right >= 1; right -= 2) {
			// The vertical timing pattern is not part of a column pair.
			if (right === 6) right = 5;
			const upward = ((right + 1) & 2) === 0;
			for (let step = 0; step < this.size; step++) {
				const y = upward ? this.size - 1 - step : step;
				for (const x of [right, right - 1]) {
					const index = y * this.size + x;
					if (this.reserved[index] || next >= words.length * 8) continue;
					this.dark[index] = (at(words, next >>> 3) >>> (7 - (next & 7))) & 1;
					next++;
				}
			}
		}
	}

	/** Invert the data modules the mask names; applying it twice undoes it. */
	mask(mask: number): void {
		const inverts = MASKS[mask];
		for (let y = 0; y < this.size; y++) {
			for (let x = 0; x < this.size; x++) {
				const index = y * this.size + x;
				if (!this.reserved[index] && inverts?.(x, y)) {
					this.dark[index] = at(this.dark, index) ^ 1;
				}
			}
		}
	}

	/** How hard the symbol would be to scan: the lower, the better. */
	penalty(): number {
		const { size } = this;
		let score = 0;
		let darkModules = 0;
		for (const vertical of [false, true]) {
			for (let a = 0; a < size; a++) {
				let line = "";
				let run = 0;
				let previous = -1;
				for (let b = 0; b < size; b++) {
					const value = vertical ? this.get(a, b) : this.get(b, a);
					line += value;
					run = value === previous ? run + 1 : 1;
					previous = value;
					// Five alike in a row, then each one more.
					if (run === 5) score += 3;
					else if (run > 5) score += 1;
				}
				// Shapes a scanner could take for a finder pattern.
				const padded = `0000${line}0000`;
				for (
					let i = padded.indexOf("1011101");
					i !== -1;
					i = padded.indexOf("1011101", i + 1)
				) {
					if (
						padded.slice(i - 4, i) === "0000" ||
						padded.slice(i + 7, i + 11) === "0000"
					) {
						score += 40;
					}
				}
			}
		}
		for (let y = 0; y < size; y++) {
			for (let x = 0; x < size; x++) {
				const value = this.get(x, y);
				darkModules += value;
				if (
					x + 1 < size &&
					y + 1 < size &&
					this.get(x + 1, y) === value &&
					this.get(x, y + 1) === value &&
					this.get(x + 1, y + 1) === value
				) {
					score += 3;
				}
			}
		}
		// Ten points for each 5 % away from as many dark as light.
		const percent = (darkModules * 100) / (size * size);
		return score + Math.floor(Math.abs(percent - 50) / 5) * 10;
	}
}

/** Encode `text` into the smallest symbol that holds it at `level`. */
export function encodeQr(
	text: string,
	{ level = "M" }: { level?: QrLevel } = {},
): QrMatrix {
	const { bits, row } = LEVELS[level];
	const bytes = new TextEncoder().encode(text);
	let version = 1;
	// Mode (4 bits) and length (8 bits below version 10, 16 from there).
	const needed = (): number => bytes.length + (version < 10 ? 2 : 3);
	while (version <= 40 && needed() > dataCodewords(version, row)) version++;
	if (version > 40) {
		throw new QrTextTooLongError(
			bytes.length,
			dataCodewords(40, row) - 3,
			level,
		);
	}

	const symbol = new Symbol18004(version);
	const data = dataBits(bytes, version, dataCodewords(version, row));
	symbol.place(codewords(data, version, row));

	let best = 0;
	let lowest = Number.POSITIVE_INFINITY;
	for (let mask = 0; mask < MASKS.length; mask++) {
		symbol.mask(mask);
		symbol.format(bits, mask);
		const score = symbol.penalty();
		if (score < lowest) {
			best = mask;
			lowest = score;
		}
		symbol.mask(mask);
	}
	symbol.mask(best);
	symbol.format(bits, best);

	const { size, dark } = symbol;
	return {
		size,
		isDark: (x, y) =>
			x >= 0 && y >= 0 && x < size && y < size && dark[y * size + x] === 1,
	};
}

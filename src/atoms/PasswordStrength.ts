/**
 * PasswordStrength — five bars that fill and change colour as a password
 * gets harder to guess, with the level in words.
 *
 * shadcn has no such component. It is a `meter` for a screen reader (a value
 * in a known range, not a task's progress), and the level's name is announced
 * politely as it changes, without stealing the reader from the field.
 *
 *   const password = signal('')
 *   PasswordInput({ value: password, onInput: (v) => password(v), autocomplete: 'new-password' })
 *   PasswordStrength({ password })
 *
 * The built-in estimate is deliberately short of zxcvbn: it rewards length and
 * variety, and recognises repeats, sequences, keyboard runs, the most common
 * passwords (also written with `@` for `a`, `0` for `o`…) and the words the
 * app passes in `avoid` (the user's name, their email). It knows no dictionary
 * beyond that, so `MaisonBleue` scores as eleven mixed letters. An app that
 * needs better passes `estimate`, zxcvbn or a call to its server.
 *
 * The meter informs; it never decides. Whether a password is accepted is the
 * server's rule, checked on the server.
 */

import { component, html } from "@c9up/aurora";
import { cn } from "../lib/cn.js";
import { type Reactive, read, readOr } from "../lib/props.js";

/** 0 for an empty password, then 1 (very weak) to 5 (very strong). */
export type PasswordScore = 0 | 1 | 2 | 3 | 4 | 5;

/**
 * Lowercase, with the usual substitutions undone. Short on purpose: a list
 * that ships in every page that renders the meter.
 */
const COMMON = new Set([
	"123456",
	"1234567",
	"12345678",
	"123456789",
	"1234567890",
	"111111",
	"000000",
	"password",
	"passwort",
	"motdepasse",
	"qwerty",
	"azerty",
	"qwertz",
	"abc",
	"abcdef",
	"letmein",
	"welcome",
	"bienvenue",
	"willkommen",
	"admin",
	"administrator",
	"iloveyou",
	"jetaime",
	"ichliebedich",
	"monkey",
	"dragon",
	"football",
	"fussball",
	"baseball",
	"sunshine",
	"soleil",
	"princess",
	"princesse",
	"master",
	"shadow",
	"superman",
	"batman",
	"trustnoi",
	"starwars",
	"hello",
	"bonjour",
	"hallo",
	"salut",
	"coucou",
	"freedom",
	"whatever",
	"login",
	"secret",
	"geheim",
	"changeme",
	"test",
	"guest",
	"doudou",
	"chouchou",
	"loulou",
	"marseille",
	"schatz",
	"summer",
	"sommer",
	"winter",
	"hiver",
	"pokemon",
	"liverpool",
	"chelsea",
	"arsenal",
	"barcelona",
	"suisse",
	"schweiz",
	"switzerland",
]);

/** Keys next to each other, row by row, on QWERTY, AZERTY and QWERTZ. */
const ROWS = [
	"1234567890",
	"qwertyuiop",
	"asdfghjkl",
	"zxcvbnm",
	"azertyuiop",
	"qsdfghjklm",
	"wxcvbn",
	"qwertzuiop",
	"yxcvbnm",
];

const SUBSTITUTIONS: Record<string, string> = {
	"0": "o",
	"1": "i",
	"3": "e",
	"4": "a",
	"5": "s",
	"7": "t",
	"@": "a",
	$: "s",
	"!": "i",
};

function undoSubstitutions(text: string): string {
	return [...text].map((char) => SUBSTITUTIONS[char] ?? char).join("");
}

/** Whether `b` follows `a` on one keyboard row, either way. */
function adjacentKeys(a: string, b: string): boolean {
	return ROWS.some((row) => {
		const at = row.indexOf(a);
		return at !== -1 && (row[at + 1] === b || row[at - 1] === b);
	});
}

/** A common password, maybe with digits and symbols on either end. */
function isCommon(lower: string): boolean {
	const core = lower.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
	return (
		COMMON.has(lower) ||
		COMMON.has(undoSubstitutions(lower)) ||
		(core.length >= 3 &&
			(COMMON.has(core) || COMMON.has(undoSubstitutions(core))))
	);
}

/**
 * How many characters count. A character that repeats the previous one,
 * continues a sequence (`abc`, `321`) or the next key on a row (`qwe`) is a
 * quarter of one: an attacker tries those patterns first.
 */
function effectiveLength(chars: readonly string[]): number {
	// A password that is one chunk repeated (`abcabc`) counts its chunk once.
	for (let size = 1; size <= chars.length / 2; size++) {
		if (chars.length % size !== 0) continue;
		const unit = chars.slice(0, size).join("");
		if (unit.repeat(chars.length / size) === chars.join("")) {
			return effectiveLength(chars.slice(0, size)) + 1;
		}
	}
	let length = 0;
	chars.forEach((char, index) => {
		const previous = chars[index - 1];
		if (previous === undefined) {
			length += 1;
			return;
		}
		const step = (char.codePointAt(0) ?? 0) - (previous.codePointAt(0) ?? 0);
		const patterned =
			step === 0 || Math.abs(step) === 1 || adjacentKeys(previous, char);
		length += patterned ? 0.25 : 1;
	});
	return length;
}

/** The size of the alphabet the password draws on. */
function alphabet(password: string): number {
	let size = 0;
	if (/[a-z]/.test(password)) size += 26;
	if (/[A-Z]/.test(password)) size += 26;
	if (/\d/.test(password)) size += 10;
	if (/[ -/:-@[-`{-~]/.test(password)) size += 33;
	if (/[^\p{ASCII}]/u.test(password)) size += 100;
	return Math.max(size, 1);
}

/**
 * The built-in estimate: bits of a brute force over the password's alphabet,
 * counting only the characters that are not a pattern, then capped by length
 * (under 8 characters is weak whatever it holds, under 12 never very strong).
 */
export function estimatePasswordStrength(
	password: string,
	avoid: readonly string[] = [],
): PasswordScore {
	if (password === "") return 0;
	let lower = password.toLowerCase();
	if (isCommon(lower)) return 1;
	for (const word of avoid) {
		for (const part of word.toLowerCase().split(/[@\s._-]+/u)) {
			// A part of the user's name or email counts as one character.
			if (part.length >= 3 && lower.includes(part)) {
				lower = lower.replaceAll(part, "\u0000");
			}
		}
	}
	const chars = [...lower];
	const bits = effectiveLength(chars) * Math.log2(alphabet(password));
	const score: PasswordScore =
		bits < 28 ? 1 : bits < 45 ? 2 : bits < 65 ? 3 : bits < 85 ? 4 : 5;
	const length = [...password].length;
	if (length < 8) return score < 2 ? score : 2;
	if (length < 12) return score < 4 ? score : 4;
	return score;
}

/** An estimate's answer as a score: a whole number from 0 to 5. */
function toScore(value: number): PasswordScore {
	if (!Number.isFinite(value) || value <= 0) return 0;
	const rounded = Math.round(value);
	if (rounded >= 5) return 5;
	// A password was typed: above 0 is at least very weak, never empty.
	return rounded === 2 || rounded === 3 || rounded === 4 ? rounded : 1;
}

/** One colour per level, written out: Tailwind reads the source as text. */
const LEVEL_CLASSES: Record<Exclude<PasswordScore, 0>, string> = {
	1: "bg-red-500",
	2: "bg-orange-500",
	3: "bg-yellow-500",
	4: "bg-lime-500",
	5: "bg-green-600",
};

const DEFAULT_LABELS = [
	"Very weak",
	"Weak",
	"Fair",
	"Strong",
	"Very strong",
] as const;

export interface PasswordStrengthProps {
	/** The password to rate: the signal the field writes into. */
	password: Reactive<string>;
	/**
	 * Another estimate: a score from 0 to 5, rounded and clamped. An empty
	 * password is 0 whatever it answers.
	 */
	estimate?: (password: string) => number;
	/** Words that make a password easy to guess here: the user's name, email. */
	avoid?: Reactive<readonly string[]>;
	/** The levels' names, very weak to very strong. */
	labels?: Reactive<readonly [string, string, string, string, string]>;
	/** The meter's accessible name. */
	label?: Reactive<string>;
	/** The id of the level's text, for the field's `describedBy`. */
	id?: string;
	class?: Reactive<string>;
}

export const PasswordStrength = component<PasswordStrengthProps>((props) => {
	const score = (): PasswordScore => {
		const password = read(props.password);
		if (password === "") return 0;
		return props.estimate === undefined
			? estimatePasswordStrength(password, readOr(props.avoid, []))
			: toScore(props.estimate(password));
	};
	const levelName = (): string => {
		const current = score();
		return current === 0
			? ""
			: (readOr(props.labels, DEFAULT_LABELS)[current - 1] ?? "");
	};
	const bar = (position: number) => () => {
		const current = score();
		return cn(
			"h-1.5 flex-1 rounded-full transition-colors",
			current >= position && current !== 0
				? LEVEL_CLASSES[current]
				: "bg-muted",
		);
	};

	return html`<div
		data-slot="password-strength"
		data-strength="${score}"
		class="${() => cn("flex flex-col gap-1.5", read(props.class))}"
	>
		<div
			role="meter"
			aria-label="${() => readOr(props.label, "Password strength")}"
			aria-valuemin="0"
			aria-valuemax="5"
			aria-valuenow="${score}"
			aria-valuetext="${levelName}"
			class="flex gap-1"
		>${[1, 2, 3, 4, 5].map(
			(position) =>
				html`<span data-slot="password-strength-bar" class="${bar(position)}"></span>`,
		)}</div>
		<p
			data-slot="password-strength-label"
			id="${props.id}"
			aria-live="polite"
			class="text-muted-foreground min-h-4 text-xs"
		>${levelName}</p>
	</div>`;
});

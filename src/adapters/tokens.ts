/**
 * The design token overrides: `tokens` and `darkTokens` in `config/nebula.ts`.
 *
 * They cannot go into the app's stylesheet. That file is written once and is
 * the app's from then on, so nebula could never update it when the config
 * changes. They go into a file of their own instead, `nebula.tokens.css`
 * beside the stylesheet. nebula owns that file and rewrites it whole. Every
 * adapter loads it after nebula's theme: the same selector, declared later,
 * wins, and a token left out keeps nebula's value.
 *
 * Each entry becomes one declaration. A config is code the app owns, but the
 * generated file must hold declarations and nothing else, so a name has to be
 * a custom property and a value must not be able to end the declaration or
 * the rule it sits in.
 */

import type {
	AdapterName,
	NebulaConfig,
	ResolvedNebulaConfig,
} from "../config.js";
import { E_NEBULA_INVALID_TOKEN } from "../errors.js";
import type { GeneratedFile } from "./types.js";

/** The file's name. It sits in the same directory as `paths.css`. */
export const TOKENS_FILE = "nebula.tokens.css";

/** One validated declaration: the full custom property name and its value. */
export type TokenDeclaration = readonly [name: string, value: string];

export interface TokenOverrides {
	/** For `:root`. */
	light: readonly TokenDeclaration[];
	/** For `.dark`. */
	dark: readonly TokenDeclaration[];
}

/** Lowercase, as nebula's own tokens are. A custom property is case-sensitive. */
const CUSTOM_PROPERTY = /^--[a-z0-9][a-z0-9-]*$/;

/**
 * Characters a value may not hold. `;` ends the declaration and `{` `}` open
 * or close a rule. `<` lets the file close a `<style>` element when it is
 * inlined in a page, and `>` goes with it. A backslash starts an escape, and
 * no colour or length needs one.
 */
const FORBIDDEN = new Set([";", "{", "}", "<", ">", "\\"]);

/** The file's path from the project root, e.g. `resources/css/nebula.tokens.css`. */
export function tokensPath(config: ResolvedNebulaConfig): string {
	const directory = config.paths.css.split("/").slice(0, -1);
	return [...directory, TOKENS_FILE].join("/");
}

/** Read and check both maps. Throws `E_NEBULA_INVALID_TOKEN` on the first bad entry. */
export function tokenOverrides(config: NebulaConfig): TokenOverrides {
	return {
		light: declarations("tokens", config.tokens),
		dark: declarations("darkTokens", config.darkTokens),
	};
}

function declarations(
	option: "tokens" | "darkTokens",
	map: Readonly<Record<string, string>> | undefined,
): TokenDeclaration[] {
	if (map === undefined) return [];
	const out: TokenDeclaration[] = [];
	const seen = new Set<string>();
	for (const [key, value] of Object.entries(map)) {
		const where = `${option}[${JSON.stringify(key)}]`;
		const name = key.startsWith("--") ? key : `--${key}`;
		if (!CUSTOM_PROPERTY.test(name)) {
			throw new E_NEBULA_INVALID_TOKEN([
				where,
				"a token name is a CSS custom property: lowercase letters, digits and dashes, with or without the leading `--`",
			]);
		}
		if (seen.has(name)) {
			// `primary` and `--primary` both set `--primary`. Only one can win,
			// and which one is not something to leave to key order.
			throw new E_NEBULA_INVALID_TOKEN([
				where,
				`${name} is already set by another key`,
			]);
		}
		seen.add(name);
		const problem = valueProblem(value);
		if (problem !== undefined) {
			throw new E_NEBULA_INVALID_TOKEN([where, problem]);
		}
		out.push([name, value.trim()]);
	}
	return out;
}

/** Why a value cannot be written as is, or `undefined` when it can. */
function valueProblem(value: string): string | undefined {
	if (typeof value !== "string") return "the value must be a string";
	if (value.trim() === "") return "the value is empty";
	if (value.includes("/*") || value.includes("*/")) {
		return "the value may not hold a comment";
	}
	let quote: string | undefined;
	for (const char of value) {
		const code = char.charCodeAt(0);
		// Newlines and the other control characters: a newline ends an open
		// string, so the value would spill onto the next line.
		if (code < 0x20 || code === 0x7f) {
			return "the value may not hold a newline or a control character";
		}
		if (FORBIDDEN.has(char)) {
			return `the value may not hold ${JSON.stringify(char)}`;
		}
		if (quote === undefined) {
			if (char === '"' || char === "'") quote = char;
		} else if (char === quote) {
			quote = undefined;
		}
	}
	// An open string runs to the end of the line, taking the `;` with it.
	if (quote !== undefined) return "the value has an unclosed quote";
	return undefined;
}

/** The file's contents, from validated overrides. */
export function tokensCss(overrides: TokenOverrides): string {
	const header = `/*
 * Design token overrides, written by nebula from \`tokens\` and \`darkTokens\`
 * in config/nebula.ts. nebula rewrites this file: change the config, then run
 * \`ream nebula:tokens\`.
 *
 * Loaded after nebula's theme, so a value here wins over its default.
 */
`;
	const blocks: string[] = [];
	if (overrides.light.length > 0) blocks.push(block(":root", overrides.light));
	if (overrides.dark.length > 0) blocks.push(block(".dark", overrides.dark));
	if (blocks.length === 0) {
		return `${header}
/* No overrides: the config sets no \`tokens\` or \`darkTokens\`. */
`;
	}
	return `${header}\n${blocks.join("\n\n")}\n`;
}

function block(selector: string, entries: readonly TokenDeclaration[]): string {
	const lines = entries.map(([name, value]) => `  ${name}: ${value};`);
	return `${selector} {\n${lines.join("\n")}\n}`;
}

/**
 * The file every adapter generates beside its own.
 *
 * `skipIfExists: false`: unlike the stylesheet, this file is nebula's, and a
 * stale copy would keep values the config no longer sets.
 */
export function tokensFile(config: ResolvedNebulaConfig): GeneratedFile {
	return {
		path: tokensPath(config),
		contents: tokensCss(tokenOverrides(config)),
		skipIfExists: false,
	};
}

/**
 * What to add to an app-owned file that predates the tokens file, so it
 * loads it. Printed when that file was left alone and does not.
 */
export function tokensHint(
	adapter: AdapterName,
	config: ResolvedNebulaConfig,
): string[] {
	if (adapter === "unocss") {
		return [
			"Add a preflight after the one that reads nebula's theme.css:",
			`    { getCSS: () => readFileSync(new URL(${JSON.stringify(`./${tokensPath(config)}`)}, import.meta.url), 'utf8') },`,
		];
	}
	return [
		"Add this line after the nebula import:",
		`    @import "./${TOKENS_FILE}";`,
	];
}

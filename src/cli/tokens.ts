/**
 * `ream nebula:tokens` — write `nebula.tokens.css` from `config/nebula.ts`.
 *
 * The overrides live in a file nebula owns (see `adapters/tokens.ts`), so a
 * change to `tokens` or `darkTokens` needs that file rewritten.
 * `ream configure @c9up/nebula` does it too, but it also re-runs the whole
 * setup; this does the one thing.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { adapterFor } from "../adapters/index.js";
import {
	TOKENS_FILE,
	tokenOverrides,
	tokensCss,
	tokensPath,
} from "../adapters/tokens.js";
import type { ResolvedNebulaConfig } from "../config.js";

export interface TokensOptions {
	cwd: string;
	config: ResolvedNebulaConfig;
}

export interface TokensResult {
	/** The file written, from the project root. */
	path: string;
	/** How many overrides went to `:root`, and how many to `.dark`. */
	light: number;
	dark: number;
	/** App-owned files that should load the tokens file and do not. */
	unreferenced: string[];
}

/** Validate the overrides and write the file. Writes nothing when one is invalid. */
export function writeTokens(options: TokensOptions): TokensResult {
	const overrides = tokenOverrides(options.config);
	const path = tokensPath(options.config);
	const target = join(options.cwd, path);
	mkdirSync(dirname(target), { recursive: true });
	writeFileSync(target, tokensCss(overrides));
	const light = overrides.light.length;
	const dark = overrides.dark.length;
	return {
		path,
		light,
		dark,
		unreferenced:
			light + dark > 0 ? unreferencedBy(options.cwd, options.config) : [],
	};
}

/**
 * The app-owned files that nebula would generate loading the tokens file, but
 * whose copy on disk does not.
 *
 * The stylesheet (or `uno.config.ts`) is written once and never again, so an
 * app set up before the tokens file existed keeps one that ignores it. The
 * overrides are then written and change nothing, with no error anywhere: this
 * is what says so.
 */
export function unreferencedBy(
	cwd: string,
	config: ResolvedNebulaConfig,
): string[] {
	const unreferenced: string[] = [];
	for (const file of adapterFor(config.adapter).files(config)) {
		if (!file.skipIfExists || !file.contents.includes(TOKENS_FILE)) continue;
		const onDisk = join(cwd, file.path);
		if (!existsSync(onDisk)) continue;
		if (!readFileSync(onDisk, "utf8").includes(TOKENS_FILE)) {
			unreferenced.push(file.path);
		}
	}
	return unreferenced;
}

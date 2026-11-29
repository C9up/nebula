/**
 * The app's `config/nebula.ts`, as the copying commands read it.
 *
 * shadcn's CLI reads `components.json` on every `add` and `diff`; these read
 * the config file the same way. Imported directly rather than taken from the
 * booted application: the console kernel hands the app — and its config —
 * only to a command that starts it, and starting it opens the connections a
 * file copy has no use for, and fails where they are not running.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isAdapterName } from "../adapters/index.js";
import {
	type AdapterName,
	type Language,
	type NebulaPaths,
	type ResolvedNebulaConfig,
	resolveConfig,
} from "../config.js";
import { E_NEBULA_INVALID_CONFIG } from "../errors.js";

export interface ProjectConfig {
	adapter?: AdapterName;
	paths?: Partial<NebulaPaths>;
	language?: Language;
	tokens?: Readonly<Record<string, string>>;
	darkTokens?: Readonly<Record<string, string>>;
}

/** Tried in order; the first that exists is the config. */
const CANDIDATES = ["nebula.ts", "nebula.js", "nebula.mjs"];

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pathsOf(
	value: unknown,
	file: string,
): Partial<NebulaPaths> | undefined {
	if (value === undefined) return undefined;
	if (!isRecord(value)) {
		throw new E_NEBULA_INVALID_CONFIG([
			`${file}: \`paths\` must be an object.`,
		]);
	}
	const paths: Partial<NebulaPaths> = {};
	for (const key of ["components", "css", "output"] as const) {
		const entry = value[key];
		if (entry === undefined) continue;
		if (typeof entry !== "string" || entry === "") {
			throw new E_NEBULA_INVALID_CONFIG([
				`${file}: \`paths.${key}\` must be a non-empty string.`,
			]);
		}
		paths[key] = entry;
	}
	return paths;
}

function languageOf(value: unknown, file: string): Language | undefined {
	if (value === undefined) return undefined;
	if (value === "ts" || value === "js") return value;
	throw new E_NEBULA_INVALID_CONFIG([
		`${file}: \`language\` must be "ts" or "js".`,
	]);
}

function adapterOf(value: unknown, file: string): AdapterName | undefined {
	if (value === undefined) return undefined;
	if (typeof value === "string" && isAdapterName(value)) return value;
	throw new E_NEBULA_INVALID_CONFIG([
		`${file}: \`adapter\` must be "tailwind", "unocss" or "css".`,
	]);
}

/**
 * The shape of `tokens` / `darkTokens`: an object of strings. What the names
 * and values may hold is checked where the file is written (`tokens.ts`).
 */
function tokensOf(
	value: unknown,
	option: "tokens" | "darkTokens",
	file: string,
): Record<string, string> | undefined {
	if (value === undefined) return undefined;
	if (!isRecord(value)) {
		throw new E_NEBULA_INVALID_CONFIG([
			`${file}: \`${option}\` must be an object of strings.`,
		]);
	}
	const tokens: Record<string, string> = {};
	for (const [key, entry] of Object.entries(value)) {
		if (typeof entry !== "string") {
			throw new E_NEBULA_INVALID_CONFIG([
				`${file}: \`${option}[${JSON.stringify(key)}]\` must be a string.`,
			]);
		}
		tokens[key] = entry;
	}
	return tokens;
}

/** The project's config with nebula's defaults filled in, for `adapter`. */
export function resolveProjectConfig(
	project: ProjectConfig,
	adapter: AdapterName,
): ResolvedNebulaConfig {
	return resolveConfig({
		adapter,
		language: project.language,
		paths: project.paths,
		tokens: project.tokens,
		darkTokens: project.darkTokens,
	});
}

/** The config under `<cwd>/config`, or nothing when the app has none. */
export async function loadProjectConfig(cwd: string): Promise<ProjectConfig> {
	for (const name of CANDIDATES) {
		const file = join(cwd, "config", name);
		if (!existsSync(file)) continue;
		const label = `config/${name}`;
		const loaded: unknown = await import(pathToFileURL(file).href);
		const config = isRecord(loaded) ? loaded.default : undefined;
		if (!isRecord(config)) {
			throw new E_NEBULA_INVALID_CONFIG([
				`${label} must export its config as the default export.`,
			]);
		}
		return {
			adapter: adapterOf(config.adapter, label),
			paths: pathsOf(config.paths, label),
			language: languageOf(config.language, label),
			tokens: tokensOf(config.tokens, "tokens", label),
			darkTokens: tokensOf(config.darkTokens, "darkTokens", label),
		};
	}
	return {};
}

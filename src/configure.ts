/**
 * `ream configure @c9up/nebula` — the house setup hook.
 *
 * Every package in this workspace is installed the same way: `ream add <pkg>`
 * installs it and dispatches to this hook, which writes the files the package
 * needs through the codemods the CLI hands in. nebula follows that rather than
 * shipping a setup command of its own — one way to install a ream package, not
 * one per package.
 *
 * Pass the adapter through the installer:
 *
 *     ream add @c9up/nebula --adapter unocss
 *
 * Run again, it reads the existing `config/nebula.ts`: its adapter (unless
 * `--adapter` says otherwise), its paths, and its token overrides, which it
 * writes to `nebula.tokens.css`.
 *
 * There is no provider to register. A provider binds runtime services into the
 * container, and nebula has none: its components are client-side templates and
 * its adapters run at build time. An empty provider would be ceremony.
 */

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { adapterFor, isAdapterName } from "./adapters/index.js";
import { tokenOverrides, tokensHint, tokensPath } from "./adapters/tokens.js";
import type { AdapterCommand, GeneratedFile } from "./adapters/types.js";
import {
	loadProjectConfig,
	resolveProjectConfig,
} from "./cli/projectConfig.js";
import { unreferencedBy } from "./cli/tokens.js";
import type { AdapterName } from "./config.js";
import { E_NEBULA_UNKNOWN_ADAPTER } from "./errors.js";
import { stubsRoot } from "./stubs.js";

/**
 * The subset of the CLI's codemods this hook uses.
 *
 * Declared structurally rather than imported: `@c9up/ream-cli` is a Rust
 * binary that injects this object at runtime, so there is no type to import
 * and a dependency on the CLI would be a lie. Same shape the other packages'
 * hooks declare.
 */
interface Codemods {
	writeFile(
		filePath: string,
		content: string,
		options?: { force?: boolean },
	): Promise<void>;
	/** Appends to `reamrc.commands` — the channel for package-shipped commands. */
	registerCommand(importPath: string): Promise<void>;
	makeUsingStub(
		stubsRoot: string,
		stubPath: string,
		state?: Record<string, string | number | boolean>,
		options?: { force?: boolean },
	): Promise<{ path: string; contents: string }>;
}

/** A process as `reamrc.ts` declares it, ready to paste. */
function assetCommand(command: AdapterCommand): string {
	const args = command.args.map((arg) => JSON.stringify(arg)).join(", ");
	return `{ command: ${JSON.stringify(command.command)}, args: [${args}] }`;
}

/** Flags forwarded from `ream add` / `ream configure`, as the CLI encodes them. */
type Flags = Record<string, string[] | undefined>;

/**
 * Read the adapter from the forwarded flags.
 *
 * An unrecognised name is refused rather than silently defaulted: a typo in
 * `--adapter tailwnid` would otherwise write a Tailwind setup and leave the
 * user hunting for why their UnoCSS config never appeared.
 */
function adapterFrom(flags: Flags): AdapterName | undefined {
	const requested = flags.adapter?.[0];
	if (requested === undefined) return undefined;
	if (!isAdapterName(requested)) {
		throw new E_NEBULA_UNKNOWN_ADAPTER([requested]);
	}
	return requested;
}

export async function configure(
	codemods: Codemods,
	flags: Flags = {},
): Promise<void> {
	const requested = adapterFrom(flags);
	// The app's config when it has one: `ream configure` after editing
	// `config/nebula.ts` follows it. The flag still wins for the adapter.
	const project = await loadProjectConfig(process.cwd());
	const name = requested ?? project.adapter ?? "tailwind";
	const adapter = adapterFor(name);
	const config = resolveProjectConfig(project, name);

	// Before anything is written: an invalid token throws here, and a half
	// configured project is worse than an error.
	const generated = adapter.files(config);
	const overrides = tokenOverrides(config);

	await codemods.makeUsingStub(stubsRoot, "config/nebula.stub", {
		adapter: name,
	});

	// `reamrc.commands` is the channel Ream provides for commands a package
	// ships, which directory discovery cannot see. `ream` forwards any
	// unrecognised name to the app's console kernel, so these exist without a
	// line of Rust and without waiting on a release of the binary.
	await codemods.registerCommand("@c9up/nebula/commands/add");
	await codemods.registerCommand("@c9up/nebula/commands/list");
	await codemods.registerCommand("@c9up/nebula/commands/diff");
	await codemods.registerCommand("@c9up/nebula/commands/tokens");

	for (const file of generated) {
		// `skipIfExists` is the adapter saying the app owns this file. Pass it
		// through rather than relying on the codemod's default, so the contract
		// is the thing that decides.
		await codemods.writeFile(file.path, file.contents, {
			force: !file.skipIfExists,
		});
	}

	const gaps: Array<{ path: string; missing: string[] }> = [];
	for (const file of generated) {
		if (!file.skipIfExists) continue;
		const missing = await missingFrom(file);
		if (missing.length > 0) gaps.push({ path: file.path, missing });
	}

	// On stderr, and never installed on the user's behalf. nebula declares no
	// CSS dependency at all — the app owns its build tooling, and a UI library
	// quietly adding one to someone's dependency tree is how a tree gets away
	// from them.
	const lines = ["", `[@c9up/nebula] configured with the ${name} adapter.`];

	if (adapter.packages.length > 0) {
		lines.push(
			"  Install the engine yourself:",
			`    pnpm add -D ${adapter.packages.join(" ")}`,
		);
	}

	const commands = adapter.commands(config);
	if (commands === null) {
		lines.push("  No build step — the stylesheet ships prebuilt.");
	} else {
		lines.push(
			"  Register the build in reamrc.ts:",
			"    assets: {",
			`      devServer: ${assetCommand(commands.dev)},`,
			`      build: ${assetCommand(commands.build)},`,
			"    },",
		);
	}

	lines.push(
		"  Then add components with `ream nebula:add button card` — they are copied",
		"  into your project and are yours to edit.",
		`  Token overrides (\`tokens\`, \`darkTokens\` in config/nebula.ts) are written`,
		`  to ${tokensPath(config)}; after changing them, run \`ream nebula:tokens\`.`,
	);

	if (
		requested !== undefined &&
		project.adapter !== undefined &&
		project.adapter !== requested
	) {
		lines.push(
			"",
			`  config/nebula.ts still names the ${project.adapter} adapter. Change it to`,
			`  '${requested}', or the next \`ream configure\` goes back to ${project.adapter}.`,
		);
	}

	if (overrides.light.length + overrides.dark.length > 0) {
		for (const path of unreferencedBy(process.cwd(), config)) {
			lines.push(
				"",
				`  ${path} does not load ${tokensPath(config)}, so the token overrides`,
				"  in config/nebula.ts do not reach the page.",
				...tokensHint(name, config).map((line) => `  ${line}`),
			);
		}
	}

	for (const gap of gaps) {
		lines.push(
			"",
			`  ${gap.path} already existed, so it was left alone — it is yours.`,
			"  The components resolve against tokens it does not define:",
			...gap.missing.map((token) => `      ${token}`),
			"",
			'  Import nebula\'s theme (`@import "@c9up/nebula/theme.css"` plus the',
			"  `@theme inline` block), or declare them yourself. Without them the",
			"  utilities still compile and every colour resolves to nothing.",
		);
	}

	lines.push("");
	process.stderr.write(lines.join("\n"));
}

/**
 * Which of the tokens the components resolve against are absent from the
 * stylesheet that was left in place.
 *
 * `skipIfExists` means an app's own stylesheet is never overwritten, which is
 * right — it is theirs once it exists. The cost is that a project that already
 * had one gets the components copied in and nothing for them to resolve
 * against. Nothing throws, every class name is present in the markup, and the
 * page comes out grey.
 *
 * Tokens rather than directives, because there is more than one correct way to
 * supply them: importing nebula's theme, or declaring `--color-*` directly in
 * an `@theme` block. Only the second half of that is checkable by reading, so
 * the import short-circuits the question.
 */
async function missingFrom(file: GeneratedFile): Promise<string[]> {
	let existing: string;
	try {
		existing = await readFile(resolve(process.cwd(), file.path), "utf8");
	} catch {
		// No file to read means nothing was skipped: it was written as generated.
		return [];
	}
	if (existing.includes("@c9up/nebula/theme.css")) return [];
	return colorTokensOf(file.contents).filter(
		(token) => !new RegExp(`${token}\\s*:`).test(existing),
	);
}

/** The `--color-*` names a generated stylesheet makes available. */
function colorTokensOf(css: string): string[] {
	const found = new Set<string>();
	for (const match of css.matchAll(/(--color-[a-z-]+)\s*:/g)) {
		const name = match[1];
		if (name !== undefined) found.add(name);
	}
	return [...found];
}

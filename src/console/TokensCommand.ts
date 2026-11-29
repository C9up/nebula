/**
 * `ream nebula:tokens` — write the design token overrides.
 *
 * `tokens` and `darkTokens` in `config/nebula.ts` reach the page through
 * `nebula.tokens.css`, a file nebula owns and rewrites. Run this after
 * changing them.
 */

import { tokensHint } from "../adapters/tokens.js";
import {
	loadProjectConfig,
	resolveProjectConfig,
} from "../cli/projectConfig.js";
import { writeTokens } from "../cli/tokens.js";
import type { NebulaCommandClass } from "./contract.js";

export default class NebulaTokensCommand {
	static commandName = "nebula:tokens";
	static description =
		"Write the design token overrides from config/nebula.ts to nebula.tokens.css";

	// Files only; nothing here needs the container or a booted app.
	static options = { startApp: false };

	static args = [];

	static flags = [];

	static help = [
		"  ream nebula:tokens",
		"",
		"Writes `tokens` and `darkTokens` from config/nebula.ts to nebula.tokens.css,",
		"beside your stylesheet. nebula owns that file and rewrites it whole: change",
		"the config, not the file.",
	];

	async run(): Promise<void> {
		const cwd = process.cwd();
		const project = await loadProjectConfig(cwd);
		const adapter = project.adapter ?? "tailwind";
		const config = resolveProjectConfig(project, adapter);
		const result = writeTokens({ cwd, config });

		const out = [
			"",
			`  write  ${result.path}  (${result.light} in :root, ${result.dark} in .dark)`,
		];
		for (const path of result.unreferenced) {
			out.push(
				"",
				`  ${path} does not load ${result.path}, so these overrides do not`,
				"  reach the page. It is yours, so nebula leaves it alone.",
				...tokensHint(adapter, config).map((line) => `  ${line}`),
			);
		}
		out.push("");
		process.stdout.write(out.join("\n"));
	}
}

// Fails the build if the class drifts from what the kernel dispatches against.
const _contract: NebulaCommandClass = NebulaTokensCommand;
void _contract;

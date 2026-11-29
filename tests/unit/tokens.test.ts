/**
 * `tokens` and `darkTokens` in `config/nebula.ts`.
 *
 * They reach the page through `nebula.tokens.css`, a file nebula owns beside
 * the app's stylesheet, which each adapter loads after nebula's theme. The
 * stylesheet itself is the app's and is never rewritten, so this file is the
 * only way a changed config can reach it.
 */

import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adapterFor, adapterNames } from "../../src/adapters/index.js";
import {
	TOKENS_FILE,
	tokenOverrides,
	tokensFile,
	tokensPath,
} from "../../src/adapters/tokens.js";
import { type NebulaConfig, resolveConfig } from "../../src/config.js";
import { configure } from "../../src/configure.js";
import TokensCommand from "../../src/console/TokensCommand.js";

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function fileFor(config: NebulaConfig): string {
	return tokensFile(resolveConfig(config)).contents;
}

describe("tokens > the generated file", () => {
	it("writes nothing but a comment when the config sets no override", () => {
		const css = fileFor({ adapter: "tailwind" });
		expect(css).toContain("No overrides");
		expect(css).not.toContain("{");
	});

	it("writes the light tokens under :root and the dark ones under .dark", () => {
		const css = fileFor({
			adapter: "tailwind",
			tokens: { primary: "oklch(0.6 0.2 250)", radius: "0.5rem" },
			darkTokens: { "--primary": "oklch(0.8 0.1 250)" },
		});
		expect(css).toContain(
			":root {\n  --primary: oklch(0.6 0.2 250);\n  --radius: 0.5rem;\n}",
		);
		expect(css).toContain(".dark {\n  --primary: oklch(0.8 0.1 250);\n}");
	});

	it("leaves out the .dark block when only light tokens are set", () => {
		const css = fileFor({ adapter: "tailwind", tokens: { primary: "red" } });
		expect(css).toContain(":root {");
		expect(css).not.toContain(".dark");
	});

	it("takes a quoted font family, which --heading-font needs", () => {
		const css = fileFor({
			adapter: "tailwind",
			tokens: { "heading-font": '"Inter Display", sans-serif' },
		});
		expect(css).toContain('--heading-font: "Inter Display", sans-serif;');
	});

	it("sits beside the configured stylesheet", () => {
		expect(tokensPath(resolveConfig({ adapter: "tailwind" }))).toBe(
			"resources/css/nebula.tokens.css",
		);
		expect(
			tokensPath(
				resolveConfig({ adapter: "css", paths: { css: "assets/main.css" } }),
			),
		).toBe("assets/nebula.tokens.css");
		expect(
			tokensPath(resolveConfig({ adapter: "css", paths: { css: "app.css" } })),
		).toBe("nebula.tokens.css");
	});

	it("is nebula's file, rewritten on every run", () => {
		expect(
			tokensFile(resolveConfig({ adapter: "tailwind" })).skipIfExists,
		).toBe(false);
	});
});

describe("tokens > validation", () => {
	function rejects(config: Partial<NebulaConfig>, key: RegExp): void {
		const run = () => tokenOverrides({ adapter: "tailwind", ...config });
		expect(run).toThrow(key);
		try {
			run();
		} catch (error) {
			expect(error).toMatchObject({ code: "E_NEBULA_INVALID_TOKEN" });
		}
	}

	it.each([
		"Primary",
		"--",
		"-primary",
		"pri mary",
		"primary;",
		"a{b",
		"x}",
		"--primary:red",
		"pri_mary",
	])("refuses the name %j", (name) => {
		rejects({ tokens: { [name]: "red" } }, /tokens\[/);
	});

	it("refuses two keys that set the same property", () => {
		rejects(
			{ tokens: { primary: "red", "--primary": "blue" } },
			/already set by another key/,
		);
	});

	it.each([
		["red; } body { display: none", '";"'],
		["red }", '"}"'],
		["red {", '"{"'],
		["</style><script>alert(1)</script>", '"<"'],
		["red >", '">"'],
		["red\n}", "newline"],
		["red\r", "newline"],
		["red\u0000", "control character"],
		["red\u000c", "control character"],
		["\\7d", '"\\\\\\\\"'],
		["red /* x", "comment"],
		["red */", "comment"],
		['"unclosed', "unclosed quote"],
		["'mixed\"", "unclosed quote"],
		["   ", "empty"],
	])("refuses the value %j", (value, reason) => {
		rejects({ darkTokens: { primary: value } }, new RegExp(reason));
	});

	it("names the option and the key in the message", () => {
		expect(() =>
			tokenOverrides({ adapter: "tailwind", darkTokens: { ring: "x;" } }),
		).toThrow(
			'[nebula] darkTokens["ring"] in config/nebula.ts: the value may not hold ";"',
		);
	});

	it("never lets an accepted value open or close a rule", () => {
		// Whatever passes, the file holds exactly the two blocks it writes.
		const accepted = [
			"oklch(0.6 0.2 250)",
			"calc(var(--radius) * 1.4)",
			"'a b'",
			"url(data:image/png,abc)",
			"red !important",
			"color-mix(in oklab, var(--ring) 50%, transparent)",
		];
		const css = fileFor({
			adapter: "tailwind",
			tokens: Object.fromEntries(accepted.map((value, i) => [`t${i}`, value])),
			darkTokens: { primary: accepted[0] ?? "" },
		});
		expect(css.match(/\{/g)).toHaveLength(2);
		expect(css.match(/\}/g)).toHaveLength(2);
	});
});

describe("tokens > every adapter loads the file after nebula's theme", () => {
	const config = resolveConfig({
		adapter: "tailwind",
		paths: { css: "assets/styles/main.css" },
	});

	it("generates the tokens file beside each adapter's own", () => {
		for (const name of adapterNames()) {
			const files = adapterFor(name).files({ ...config, adapter: name });
			expect(files.map((file) => file.path)).toContain(
				"assets/styles/nebula.tokens.css",
			);
		}
	});

	it("tailwind: imports it after theme.css", () => {
		const [stylesheet] = adapterFor("tailwind").files(config);
		const css = stylesheet?.contents ?? "";
		const theme = css.indexOf('@import "@c9up/nebula/theme.css";');
		const tokens = css.indexOf(`@import "./${TOKENS_FILE}";`);
		expect(theme).toBeGreaterThan(-1);
		expect(tokens).toBeGreaterThan(theme);
	});

	it("css: imports it after the prebuilt stylesheet", () => {
		const [stylesheet] = adapterFor("css").files(config);
		const css = stylesheet?.contents ?? "";
		const prebuilt = css.indexOf('@import "@c9up/nebula/nebula.css";');
		expect(prebuilt).toBeGreaterThan(-1);
		expect(css.indexOf(`@import "./${TOKENS_FILE}";`)).toBeGreaterThan(
			prebuilt,
		);
	});

	it("unocss: reads it into a preflight after nebula's tokens", () => {
		const [uno] = adapterFor("unocss").files(config);
		const source = uno?.contents ?? "";
		expect(source).toContain(
			'readFileSync(new URL("./assets/styles/nebula.tokens.css", import.meta.url)',
		);
		const theme = source.indexOf("{ getCSS: () => tokens }");
		expect(theme).toBeGreaterThan(-1);
		expect(source.indexOf("{ getCSS: () => overrides }")).toBeGreaterThan(
			theme,
		);
	});

	it("refuses to generate anything from an invalid token", () => {
		expect(() =>
			adapterFor("tailwind").files({ ...config, tokens: { primary: "}" } }),
		).toThrow(/E_NEBULA_INVALID_TOKEN|may not hold/);
	});
});

/**
 * In a project on disk: `config/nebula.ts` read by `ream configure` and by
 * `ream nebula:tokens`.
 *
 * Under the package's ignored `coverage/` rather than the system temp
 * directory: the test runner will not import a module from a path with a
 * hidden directory in it, which a `~/.tmp` temp directory has.
 */
const scratch = join(packageRoot, "coverage", "tokens");
let project: string;
let previousCwd: string;

beforeEach(() => {
	mkdirSync(scratch, { recursive: true });
	project = mkdtempSync(join(scratch, "app-"));
	mkdirSync(join(project, "config"));
	mkdirSync(join(project, "node_modules", "@c9up"), { recursive: true });
	symlinkSync(
		packageRoot,
		join(project, "node_modules", "@c9up", "nebula"),
		"dir",
	);
	writeFileSync(
		join(project, "package.json"),
		'{"name":"probe","type":"module"}',
	);
	previousCwd = process.cwd();
	process.chdir(project);
});

afterEach(() => {
	process.chdir(previousCwd);
	rmSync(project, { recursive: true, force: true });
	vi.restoreAllMocks();
});

function writeConfig(source: string): void {
	writeFileSync(join(project, "config", "nebula.ts"), source);
}

function capture(): () => string {
	let out = "";
	for (const stream of [process.stdout, process.stderr]) {
		vi.spyOn(stream, "write").mockImplementation((chunk) => {
			out += String(chunk);
			return true;
		});
	}
	return () => out;
}

/** Codemods that write to the project, honouring `force` as the real ones do. */
function diskCodemods() {
	const forced: Record<string, boolean> = {};
	return {
		forced,
		codemods: {
			writeFile: async (
				path: string,
				content: string,
				options?: { force?: boolean },
			): Promise<void> => {
				forced[path] = options?.force === true;
				const target = join(project, path);
				if (existsSync(target) && options?.force !== true) return;
				mkdirSync(dirname(target), { recursive: true });
				writeFileSync(target, content);
			},
			makeUsingStub: async (): Promise<{ path: string; contents: string }> => ({
				path: "config/nebula.ts",
				contents: "",
			}),
			registerCommand: async (): Promise<void> => {},
		},
	};
}

const read = (path: string): string =>
	readFileSync(join(project, path), "utf8");

describe("ream configure > config/nebula.ts", () => {
	it("writes the config's overrides, forcing the file it owns", async () => {
		writeConfig(
			"export default { adapter: 'tailwind', tokens: { primary: 'oklch(0.5 0.2 30)' } }\n",
		);
		capture();
		const { codemods, forced } = diskCodemods();
		await configure(codemods);

		expect(read("resources/css/nebula.tokens.css")).toContain(
			"--primary: oklch(0.5 0.2 30);",
		);
		expect(forced["resources/css/nebula.tokens.css"]).toBe(true);
		expect(forced["resources/css/app.css"]).toBe(false);
	});

	it("follows the config's adapter and paths when no flag is given", async () => {
		writeConfig(
			"export default { adapter: 'unocss', paths: { css: 'assets/app.css' } }\n",
		);
		capture();
		const { codemods } = diskCodemods();
		await configure(codemods);

		expect(read("uno.config.ts")).toContain("./assets/nebula.tokens.css");
		expect(existsSync(join(project, "assets/nebula.tokens.css"))).toBe(true);
		expect(existsSync(join(project, "resources"))).toBe(false);
	});

	it("says when the flag and the config name different adapters", async () => {
		writeConfig("export default { adapter: 'tailwind' }\n");
		const out = capture();
		await configure(diskCodemods().codemods, { adapter: ["css"] });
		expect(out()).toContain(
			"config/nebula.ts still names the tailwind adapter",
		);
	});

	it("writes nothing when a token is invalid", async () => {
		writeConfig(
			"export default { adapter: 'tailwind', tokens: { primary: 'red; } * { display: none' } }\n",
		);
		capture();
		await expect(configure(diskCodemods().codemods)).rejects.toMatchObject({
			code: "E_NEBULA_INVALID_TOKEN",
		});
		expect(existsSync(join(project, "resources"))).toBe(false);
	});

	it("says so when the app's own stylesheet does not load the tokens", async () => {
		mkdirSync(join(project, "resources/css"), { recursive: true });
		writeFileSync(
			join(project, "resources/css/app.css"),
			'@import "tailwindcss";\n@import "@c9up/nebula/theme.css";\n',
		);
		writeConfig(
			"export default { adapter: 'tailwind', tokens: { primary: 'red' } }\n",
		);
		const out = capture();
		await configure(diskCodemods().codemods);

		expect(out()).toContain(
			"resources/css/app.css does not load resources/css/nebula.tokens.css",
		);
		expect(out()).toContain(`@import "./${TOKENS_FILE}";`);
	});
});

describe("ream nebula:tokens", () => {
	it("rewrites the file from the config, dropping values it no longer sets", async () => {
		capture();
		writeConfig(
			"export default { adapter: 'tailwind', tokens: { primary: 'red' }, darkTokens: { primary: 'blue' } }\n",
		);
		await new TokensCommand().run();
		expect(read("resources/css/nebula.tokens.css")).toContain(
			"--primary: blue;",
		);

		// A fresh module URL: the first import is cached for the process.
		rmSync(join(project, "config", "nebula.ts"));
		writeFileSync(
			join(project, "config", "nebula.js"),
			"export default { adapter: 'tailwind', tokens: { primary: 'green' } }\n",
		);
		await new TokensCommand().run();
		const css = read("resources/css/nebula.tokens.css");
		expect(css).toContain("--primary: green;");
		expect(css).not.toContain("blue");
	});

	it("reports what it wrote", async () => {
		writeConfig(
			"export default { adapter: 'css', tokens: { primary: 'red', ring: 'red' }, darkTokens: { primary: 'blue' } }\n",
		);
		const out = capture();
		await new TokensCommand().run();
		expect(out()).toContain(
			"write  resources/css/nebula.tokens.css  (2 in :root, 1 in .dark)",
		);
	});

	it("points an older uno.config.ts at the file", async () => {
		writeFileSync(
			join(project, "uno.config.ts"),
			"export default { preflights: [] }\n",
		);
		writeConfig(
			"export default { adapter: 'unocss', tokens: { primary: 'red' } }\n",
		);
		const out = capture();
		await new TokensCommand().run();
		expect(out()).toContain("uno.config.ts does not load");
		expect(out()).toContain("getCSS: () => readFileSync(new URL(");
	});

	it("refuses an invalid token and leaves the file as it was", async () => {
		mkdirSync(join(project, "resources/css"), { recursive: true });
		writeFileSync(join(project, "resources/css/nebula.tokens.css"), "kept");
		writeConfig(
			"export default { adapter: 'tailwind', tokens: { 'Primary': 'red' } }\n",
		);
		capture();
		await expect(new TokensCommand().run()).rejects.toMatchObject({
			code: "E_NEBULA_INVALID_TOKEN",
		});
		expect(read("resources/css/nebula.tokens.css")).toBe("kept");
	});

	it.each([
		["tokens: 'red'", /`tokens` must be an object of strings/],
		[
			"darkTokens: { primary: 3 }",
			/`darkTokens\["primary"\]` must be a string/,
		],
		["adapter: 'panda'", /`adapter` must be/],
	])("refuses a config with %s", async (entry, message) => {
		writeConfig(`export default { ${entry} }\n`);
		capture();
		const run = new TokensCommand().run();
		await expect(run).rejects.toThrow(message);
		await expect(run).rejects.toMatchObject({
			code: "E_NEBULA_INVALID_CONFIG",
		});
	});
});

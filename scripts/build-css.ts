/**
 * Freeze nebula's own stylesheet for the engine-free adapter.
 *
 * Runs Tailwind over nebula's sources and writes `nebula.css`, which the `css`
 * adapter ships and apps import directly. Tailwind is a devDependency **of
 * nebula** — it runs here, at release time, and never reaches an app's
 * dependency tree. That is what lets the `css` adapter promise no engine and
 * no build step without anybody hand-writing a stylesheet.
 *
 * The temporary entry is generated rather than kept in the repo: it exists
 * only to give Tailwind an `@source` pointing at `src/`, and a checked-in copy
 * would be one more thing to keep in step with `theme.css`.
 *
 * Run with `pnpm css`.
 *
 * The docs build their demo stylesheet with the same entry: `--source <dir>`
 * (repeatable) scans more files, such as the demos, whose own layout classes
 * nebula's sources never use; `--out <file>` writes elsewhere; `--watch`
 * keeps Tailwind running and rewrites the file on every change.
 *
 *   node --experimental-strip-types scripts/build-css.ts \
 *     --source ../../docs/.vitepress/demos --out ../../docs/.vitepress/theme/nebula-demo.css
 */

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	tailwindStateVariants,
	tailwindThemeLines,
} from "../src/adapters/shadcnTheme.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** `--source a --source b --out c --watch`, paths taken from the caller's cwd. */
function parseArgs(argv: readonly string[]): {
	sources: string[];
	output: string;
	watch: boolean;
} {
	const sources: string[] = [];
	let output = join(root, "nebula.css");
	let watch = false;
	for (let index = 0; index < argv.length; index++) {
		const arg = argv[index];
		const value = argv[index + 1];
		if (arg === "--watch") watch = true;
		else if (arg === "--source" && value !== undefined) {
			sources.push(resolve(value));
			index++;
		} else if (arg === "--out" && value !== undefined) {
			output = resolve(value);
			index++;
		} else throw new Error(`build-css: unknown argument ${arg}`);
	}
	return { sources, output, watch };
}

const { sources, output, watch } = parseArgs(process.argv.slice(2));

/** nebula's own Tailwind, so the script runs from any directory. */
const localTailwind = join(root, "node_modules", ".bin", "tailwindcss");
const tailwind =
	process.env.NEBULA_TAILWIND ??
	(existsSync(localTailwind) ? localTailwind : "tailwindcss");

// Inside the package, not the system temp directory. The entry below imports
// `tailwindcss` and `tw-animate-css` by BARE SPECIFIER, and Tailwind resolves
// those relative to the file that imports them — under the system temp dir
// there is no `node_modules` to walk up to, and CI failed with "Can't resolve
// 'tw-animate-css'". Everything else in the entry is an absolute path, which
// is why those two alone broke.
//
// Resolving the stylesheet to an absolute path instead was tried and rejected:
// it builds, but the output loses a theme token, so the bare specifier is not
// merely a convenience — Tailwind treats the two differently.
const scratch = join(root, "node_modules", ".cache");
mkdirSync(scratch, { recursive: true });
const workspace = mkdtempSync(join(scratch, "nebula-css-"));
const entry = join(workspace, "entry.css");

writeFileSync(
	entry,
	`@import "tailwindcss";
@import "tw-animate-css";
@import "${join(root, "shadcn.css")}";
@import "${join(root, "theme.css")}";
@source "${join(root, "src")}";
${sources.map((source) => `@source "${source}";`).join("\n")}
@custom-variant dark (&:is(.dark *));
${tailwindStateVariants()}
@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-destructive-foreground: var(--destructive-foreground);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-chart-1: var(--chart-1);
  --color-chart-2: var(--chart-2);
  --color-chart-3: var(--chart-3);
  --color-chart-4: var(--chart-4);
  --color-chart-5: var(--chart-5);
  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-ring: var(--sidebar-ring);
${tailwindThemeLines()}
}

/*
 * Same base layer the tailwind adapter emits, for the same reason: v4 leaves
 * a bare \`border\` at \`currentColor\`, so without this every component that
 * lets the base layer colour its border takes the colour of its own text.
 * The css adapter ships this file as-is and runs no scanner, so anything
 * missing here is missing for good.
 */
@layer base {
  * {
    @apply border-border outline-ring/50;
  }
  body {
    @apply bg-background text-foreground;
  }
}
`,
);

if (watch) {
	// Tailwind keeps the entry open, so the scratch directory goes when it does.
	// `always`: a plain `--watch` stops when stdin closes, which it is for a
	// background process.
	const child = spawn(tailwind, ["-i", entry, "-o", output, "--watch=always"], {
		stdio: "inherit",
	});
	const stop = (): void => {
		child.kill();
	};
	process.on("SIGINT", stop);
	process.on("SIGTERM", stop);
	child.on("exit", (code) => {
		rmSync(workspace, { recursive: true, force: true });
		process.exit(code ?? 0);
	});
} else {
	try {
		execFileSync(tailwind, ["-i", entry, "-o", output, "--minify"], {
			stdio: "inherit",
		});
		console.log(`${output} written`);
	} finally {
		rmSync(workspace, { recursive: true, force: true });
	}
}

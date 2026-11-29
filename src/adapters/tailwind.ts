/**
 * Tailwind CSS v4 adapter.
 *
 * The default, and the one shadcn itself targets — so the class strings in
 * nebula's components are exactly the ones upstream uses, and a shadcn example
 * pasted into a nebula project renders the same.
 *
 * v4 is configured in CSS rather than a JS config file, which is why this
 * emits a stylesheet and no `tailwind.config.js`. Three directives do the
 * work:
 *
 * - `@source` points the scanner at the copied components. Without it Tailwind
 *   never sees `bg-primary` and emits none of it — the single most common way
 *   a v4 setup produces an unstyled page.
 * - `@custom-variant dark` makes `dark:` respond to a `.dark` class rather
 *   than the system preference, so a theme toggle can override the OS.
 * - `tw-animate-css` supplies `animate-in` / `animate-out` and the `fade-*`,
 *   `zoom-*` and `slide-*` modifiers — where shadcn gets them too. Imported
 *   rather than reimplemented, so the components use its class strings
 *   verbatim. nebula previously declared four keyframes of its own and reached
 *   them through arbitrary animation values, which Tailwind compiles whether or
 *   not the keyframes exist: an app that skipped the stylesheet got overlays
 *   that never finished CLOSING rather than overlays that never animated.
 * - `@theme inline` maps nebula's plain custom properties onto Tailwind's
 *   colour namespace, which is what turns `--primary` into a `bg-primary`
 *   utility.
 *
 * The build runs through `@tailwindcss/cli`, matching the aurora apps already
 * in this workspace.
 */

import type { ResolvedNebulaConfig } from "../config.js";
import { tailwindStateVariants, tailwindThemeLines } from "./shadcnTheme.js";
import { TOKENS_FILE, tokensFile } from "./tokens.js";
import type { GeneratedFile, StyleAdapter } from "./types.js";

function stylesheet(config: ResolvedNebulaConfig): string {
	return `@import "tailwindcss";
@import "tw-animate-css";
@import "@c9up/nebula/shadcn.css";
@import "@c9up/nebula/theme.css";
/*
 * Your token overrides, \`tokens\` and \`darkTokens\` in config/nebula.ts.
 * After the theme, so they win. nebula rewrites that file; this one is yours.
 */
@import "./${TOKENS_FILE}";

/* Scan the component tree so the utilities they use are emitted. */
@source "${relativeFromCss(config)}";

/* Class-based dark mode: \`dark:\` applies under any \`.dark\` ancestor. */
@custom-variant dark (&:is(.dark *));

/*
 * shadcn's state variants: \`data-open:\` and the rest match \`data-state\`,
 * which every nebula part carries.
 */
${tailwindStateVariants()}

/*
 * Map nebula's tokens onto Tailwind's namespaces.
 *
 * \`inline\` matters: without it Tailwind copies the *values* at build time and
 * the \`.dark\` overrides never reach the utilities, so dark mode changes the
 * custom properties and nothing else.
 */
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
 * Give \`border\` a colour.
 *
 * Tailwind v4 dropped v3's default border colour: a bare \`border\` sets a width
 * and leaves \`border-color\` at \`currentColor\`. Components written the way
 * shadcn writes them — \`border\` with the colour left to the base layer — then
 * take the colour of their own TEXT, which in a dark app is white. The tokens
 * are all defined and none of them is applied.
 *
 * \`body\` is here for the same reason: the page's own background is a token
 * too, and nothing else claims it.
 */
@layer base {
  * {
    @apply border-border outline-ring/50;
  }
  body {
    @apply bg-background text-foreground;
  }
}
`;
}

/**
 * `@source` is resolved relative to the stylesheet, not the project root.
 *
 * The two are rarely the same — `resources/css/app.css` scanning
 * `resources/pages` needs `../pages` — and getting it wrong fails silently:
 * Tailwind finds no files, emits no utilities, and the page renders unstyled
 * with no error anywhere.
 */
function relativeFromCss(config: ResolvedNebulaConfig): string {
	const cssDirectory = config.paths.css.split("/").slice(0, -1);
	const target = config.paths.components.split("/");

	let shared = 0;
	while (
		shared < cssDirectory.length &&
		shared < target.length &&
		cssDirectory[shared] === target[shared]
	) {
		shared += 1;
	}

	const up = new Array(cssDirectory.length - shared).fill("..");
	return [...up, ...target.slice(shared)].join("/");
}

export const tailwindAdapter: StyleAdapter = {
	name: "tailwind",
	summary: "Tailwind CSS v4, configured in CSS. What shadcn/ui itself targets.",
	// `tw-animate-css` is where the overlay animations come from — the same
	// package shadcn tells you to install, and the reason the components can use
	// its class strings verbatim.
	packages: ["tailwindcss", "@tailwindcss/cli", "tw-animate-css"],

	files(config: ResolvedNebulaConfig): readonly GeneratedFile[] {
		return [
			{
				path: config.paths.css,
				contents: stylesheet(config),
				skipIfExists: true,
			},
			tokensFile(config),
		];
	},

	commands(config) {
		const base = ["-i", config.paths.css, "-o", config.paths.output];
		return {
			build: { command: "tailwindcss", args: base },
			dev: { command: "tailwindcss", args: [...base, "--watch"] },
		};
	},
};

/**
 * UnoCSS adapter.
 *
 * `presetWind4` implements Tailwind v4's utility syntax, so nebula's component
 * sources are unchanged between this adapter and the Tailwind one — the whole
 * reason both can be offered without a second set of components.
 *
 * What differs is the config format. UnoCSS is configured in JavaScript rather
 * than CSS, so the theme mapping that `@theme inline` expresses for Tailwind
 * is a `theme` object here, and the token definitions come in through
 * `preflights` since UnoCSS has no `@import` of its own.
 *
 * The tokens still come from `theme.css`. One file remains the source of truth
 * for the palette; only the plumbing around it changes. The app's overrides
 * come from `nebula.tokens.css` (see `tokens.ts`), in a second preflight.
 *
 * One gap, named: shadcn's own utilities (`shadcn.css`: `no-scrollbar`,
 * `scroll-fade-*`, `shimmer`, the accordion keyframes) are Tailwind `@utility`
 * and `@property` rules, which UnoCSS cannot load. Under UnoCSS those classes
 * do nothing: a scrollbar shows, an edge does not fade, a placeholder does not
 * shimmer. Layout and colour are unaffected.
 */

import type { ResolvedNebulaConfig } from "../config.js";
import { HEADING_FONT, RADIUS_SCALE, STATE_VARIANTS } from "./shadcnTheme.js";
import { tokensFile, tokensPath } from "./tokens.js";
import type { GeneratedFile, StyleAdapter } from "./types.js";

/** `{ open: '[data-state="open"], …' }`, for the generated config. */
function stateSelectors(): string {
	return JSON.stringify(
		Object.fromEntries(
			STATE_VARIANTS.map(([name, selectors]) => [name, selectors.join(", ")]),
		),
		null,
		2,
	);
}

function radii(): string {
	return RADIUS_SCALE.map(
		([name, value]) => `      '${name}': '${value}',`,
	).join("\n");
}

const CONFIG_PATH = "uno.config.ts";

function unoConfig(config: ResolvedNebulaConfig): string {
	return `import { defineConfig, presetWind4 } from 'unocss'
import presetAnimations from 'unocss-preset-animations'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

/*
 * nebula's tokens, read from the package rather than copied.
 *
 * UnoCSS has no \`@import\`, so the custom properties are injected as a
 * preflight. Reading the file keeps one source of truth for the palette —
 * copying it here would drift the moment nebula retunes a colour.
 */
const tokens = readFileSync(require.resolve('@c9up/nebula/theme.css'), 'utf8')

/*
 * Your token overrides, \`tokens\` and \`darkTokens\` in config/nebula.ts,
 * which \`ream nebula:tokens\` writes to this file. Injected after nebula's
 * tokens, so they win.
 */
const overrides = readFileSync(new URL(${JSON.stringify(`./${tokensPath(config)}`)}, import.meta.url), 'utf8')

/**
 * Map a token to a colour the utilities can reach.
 *
 * The indirection through \`var()\` is what makes dark mode work: the utility
 * resolves the variable at paint time, so a \`.dark\` ancestor redefining it
 * changes the rendered colour without a second stylesheet.
 */
const color = (name: string) => \`var(--\${name})\`

/*
 * shadcn's state variants. \`data-open:\` and the rest match \`data-state\`,
 * which every nebula part carries, alone or behind \`group-\`, \`peer-\`
 * (each with an optional \`/name\`), \`has-\` and \`not-\`, as Tailwind
 * composes them.
 */
const STATES: Record<string, string> = ${stateSelectors()}

const STATE_VARIANT = /^(group-|peer-|has-|not-)?data-([a-z]+)(\\/[\\w-]+)?[:-]/

export default defineConfig({
  /*
   * \`presetAnimations\` is the UnoCSS port of the same utilities shadcn uses
   * through \`tw-animate-css\`: \`animate-in\` / \`animate-out\` and the
   * \`fade-*\` / \`zoom-*\` / \`slide-*\` modifiers. nebula's components emit
   * shadcn's class strings verbatim, so the utilities have to exist under every
   * engine — and registering them is what makes a missing setup produce no
   * animation rather than an overlay that never finishes closing.
   */
  presets: [presetWind4(), presetAnimations()],
  content: {
    filesystem: ['${config.paths.components}/**/*.{ts,js}'],
  },
  preflights: [
    { getCSS: () => tokens },
    { getCSS: () => overrides },
    /*
     * Give \`border\` a colour.
     *
     * presetWind4 follows Tailwind v4 and leaves a bare \`border\` at
     * \`currentColor\`, so a component that lets the base layer colour its
     * border takes the colour of its own TEXT — white, in a dark app. Written
     * out rather than \`@apply\`d because a preflight is plain CSS.
     */
    {
      getCSS: () => \`* {
  border-color: var(--border);
  outline-color: color-mix(in oklab, var(--ring) 50%, transparent);
}
body {
  background-color: var(--background);
  color: var(--foreground);
}\`,
    },
  ],
  // \`dark:\` follows a \`.dark\` class, so a theme toggle can override the OS.
  darkMode: 'class',
  variants: [
    (matcher) => {
      const match = STATE_VARIANT.exec(matcher)
      const state = match === null ? undefined : STATES[match[2]]
      if (match === null || state === undefined) return undefined
      const name = match[3] === undefined ? '' : '\\\\' + match[3]
      const rest = matcher.slice(match[0].length)
      switch (match[1]) {
        case 'group-':
          return { matcher: rest, selector: (s) => \`:where(.group\${name}):where(\${state}) \${s}\` }
        case 'peer-':
          return { matcher: rest, selector: (s) => \`:where(.peer\${name}):where(\${state}) ~ \${s}\` }
        case 'has-':
          return { matcher: rest, selector: (s) => \`\${s}:has(:where(\${state}))\` }
        case 'not-':
          return { matcher: rest, selector: (s) => \`\${s}:not(:where(\${state}))\` }
        default:
          return { matcher: rest, selector: (s) => \`\${s}:where(\${state})\` }
      }
    },
  ],
  theme: {
    colors: {
      background: color('background'),
      foreground: color('foreground'),
      card: { DEFAULT: color('card'), foreground: color('card-foreground') },
      popover: { DEFAULT: color('popover'), foreground: color('popover-foreground') },
      primary: { DEFAULT: color('primary'), foreground: color('primary-foreground') },
      secondary: { DEFAULT: color('secondary'), foreground: color('secondary-foreground') },
      muted: { DEFAULT: color('muted'), foreground: color('muted-foreground') },
      accent: { DEFAULT: color('accent'), foreground: color('accent-foreground') },
      destructive: { DEFAULT: color('destructive'), foreground: color('destructive-foreground') },
      border: color('border'),
      input: color('input'),
      ring: color('ring'),
      chart: {
        1: color('chart-1'),
        2: color('chart-2'),
        3: color('chart-3'),
        4: color('chart-4'),
        5: color('chart-5'),
      },
      sidebar: {
        DEFAULT: color('sidebar'),
        foreground: color('sidebar-foreground'),
        primary: color('sidebar-primary'),
        accent: color('sidebar-accent'),
        border: color('sidebar-border'),
        ring: color('sidebar-ring'),
      },
    },
    radius: {
${radii()}
    },
    font: {
      heading: '${HEADING_FONT}',
    },
  },
})
`;
}

export const unocssAdapter: StyleAdapter = {
	name: "unocss",
	summary:
		"UnoCSS with presetWind4 — same class syntax, no PostCSS, faster builds.",
	packages: ["unocss", "@unocss/cli", "unocss-preset-animations"],

	files(config: ResolvedNebulaConfig): readonly GeneratedFile[] {
		return [
			{ path: CONFIG_PATH, contents: unoConfig(config), skipIfExists: true },
			tokensFile(config),
		];
	},

	commands(config) {
		const patterns = `${config.paths.components}/**/*.{ts,js}`;
		const base = [patterns, "-o", config.paths.output];
		return {
			build: { command: "unocss", args: base },
			dev: { command: "unocss", args: [...base, "--watch"] },
		};
	},
};

/**
 * nebula's configuration — `config/nebula.ts` in a ream app.
 *
 * nebula declares **no CSS engine as a dependency**. The app installs whichever
 * engine it wants and names it here; nebula generates the stubs and the build
 * command that match. That mirrors how AdonisJS treats its asset bundler, and
 * it is the reason `tailwindcss` does not appear in this package's
 * `package.json`. The one CSS package it names is `tw-animate-css`, an
 * OPTIONAL peer: the `tailwind` adapter's stylesheet imports it for the
 * overlay animations, and the other two adapters do not need it.
 *
 *   // config/nebula.ts
 *   import { defineConfig } from '@c9up/nebula'
 *
 *   export default defineConfig({
 *     adapter: 'tailwind',
 *     paths: {
 *       components: 'resources/pages',
 *       css: 'resources/css/app.css',
 *       output: 'public/app.css',
 *     },
 *   })
 *
 * The paths are also what the registry copies into: `ream nebula:add button`
 * writes to `<components>/atoms/Button.ts`, because the atomic layer is a
 * property of the component, not a choice made at install time.
 */

export type AdapterName = "tailwind" | "unocss" | "css";

/**
 * What `ream nebula:add` writes into the project.
 *
 * `"js"` copies the compiled output — valid ESM with `.js` specifiers and every
 * doc comment intact, which a browser loads directly. That is the default,
 * because an Aurora app serves `resources/pages` to the browser unbuilt; that
 * zero-build-step promise is the framework's premise, and TypeScript sources
 * dropped into that tree simply do not run.
 *
 * `"ts"` copies the TypeScript sources, for a project that compiles its front
 * end. `ream nebula:add` infers it from what the components directory already holds
 * and only falls back to this setting when the directory is empty.
 */
export type Language = "ts" | "js";

export interface NebulaPaths {
	/** Root of the atomic component tree. Layer directories live under it. */
	components: string;
	/** The stylesheet the adapter writes and the build compiles. */
	css: string;
	/** Where the compiled stylesheet lands. */
	output: string;
}

export interface NebulaConfig {
	/**
	 * Which CSS engine the app uses.
	 *
	 * `tailwind` and `unocss` consume the same class names, so switching
	 * between them changes the config and nothing else. `css` uses no engine:
	 * the build emits a stylesheet holding exactly the utilities nebula's
	 * components reference, and nothing has to be installed.
	 */
	adapter: AdapterName;
	/** Overridden per-run by `--ts` / `--js`, and by what the tree already holds. */
	language?: Language;
	paths?: Partial<NebulaPaths>;
	/**
	 * Override design tokens. Anything omitted keeps nebula's default, so a
	 * project can retune `--primary` without restating the palette.
	 *
	 * Keys are custom property names, with or without the leading `--`
	 * (`primary` and `--primary` are the same token). nebula writes them to
	 * `nebula.tokens.css`, beside `paths.css`, which the generated stylesheet
	 * (or `uno.config.ts`) loads after nebula's theme so they win. That file is
	 * nebula's: `ream nebula:tokens` and `ream configure @c9up/nebula` rewrite
	 * it, so change the values here.
	 */
	tokens?: Readonly<Record<string, string>>;
	/** Same, for `.dark`. */
	darkTokens?: Readonly<Record<string, string>>;
}

export interface ResolvedNebulaConfig extends NebulaConfig {
	paths: NebulaPaths;
}

export const defaultPaths: NebulaPaths = {
	components: "resources/pages",
	css: "resources/css/app.css",
	output: "public/app.css",
};

/** Type-checked config helper. Import it in `config/nebula.ts`. */
export function defineConfig(config: NebulaConfig): NebulaConfig {
	return config;
}

/** Fill in the defaults. Used by the CLI and by the adapters. */
export function resolveConfig(config: NebulaConfig): ResolvedNebulaConfig {
	return { ...config, paths: { ...defaultPaths, ...config.paths } };
}

/** The atomic layers, in dependency order. Also the registry's layer names. */
export const layers = ["atoms", "molecules", "organisms", "templates"] as const;

export type Layer = (typeof layers)[number];

export function isLayer(value: string): value is Layer {
	return layers.some((layer) => layer === value);
}

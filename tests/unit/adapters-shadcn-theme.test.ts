/**
 * What shadcn's current styles need from the stylesheet, under every engine:
 * the `data-open:` family of variants, the multiplied radius scale up to
 * `rounded-4xl`, the heading font, and `tw-animate-css` for the motion.
 */

import ts from "typescript";
import { describe, expect, it } from "vitest";
import { adapterFor } from "../../src/adapters/index.js";
import { resolveConfig } from "../../src/config.js";

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

type Variant = (matcher: string) => unknown;

function isVariant(value: unknown): value is Variant {
	return typeof value === "function";
}

/** The generated `uno.config.ts`, compiled and run against stand-ins. */
function unoConfig(): Record<string, unknown> {
	const config = resolveConfig({ adapter: "unocss" });
	const [file] = adapterFor("unocss").files(config);
	const source = file?.contents ?? "";
	const { outputText } = ts.transpileModule(source, {
		compilerOptions: {
			module: ts.ModuleKind.CommonJS,
			target: ts.ScriptTarget.ES2022,
		},
	});
	const modules: Record<string, unknown> = {
		unocss: {
			defineConfig: (value: unknown) => value,
			presetWind4: () => ({}),
		},
		"unocss-preset-animations": { __esModule: true, default: () => ({}) },
		"node:fs": { readFileSync: () => "" },
		"node:module": { createRequire: () => ({ resolve: () => "" }) },
	};
	const exports: Record<string, unknown> = {};
	// The config declares its own `require` (from `createRequire`), so the
	// imports reach the stand-ins under another name; and a function body is
	// no module, so `import.meta` is given a value.
	const run = new Function(
		"load",
		"exports",
		outputText
			.replaceAll('require("', 'load("')
			.replaceAll("import.meta.url", '"file:///"'),
	);
	run((name: string) => modules[name], exports);
	const result = exports.default;
	if (!isRecord(result)) throw new Error("uno.config.ts exported no config");
	return result;
}

/** The selector the state variant builds for `utility` on `.target`. */
function selectorFor(utility: string): string | undefined {
	const variants = unoConfig().variants;
	if (!Array.isArray(variants)) return undefined;
	const variant: unknown = variants[0];
	if (!isVariant(variant)) return undefined;
	const result = variant(utility);
	if (!isRecord(result) || typeof result.selector !== "function") {
		return undefined;
	}
	const selector: unknown = result.selector(".target");
	return typeof selector === "string" ? selector : undefined;
}

describe("nebula > shadcn's theme under every engine", () => {
	it("gives the Tailwind stylesheet the variants, the radii and the motion", () => {
		const [stylesheet] = adapterFor("tailwind").files(
			resolveConfig({ adapter: "tailwind" }),
		);
		const css = stylesheet?.contents ?? "";
		expect(css).toContain('@import "tw-animate-css"');
		expect(css).toContain('@import "@c9up/nebula/shadcn.css"');
		expect(css).toContain("@custom-variant data-open {");
		expect(css).toContain('&:where([data-state="open"])');
		expect(css).toContain("--radius-4xl: calc(var(--radius) * 2.6);");
		expect(css).toContain("--font-heading: var(--heading-font, inherit);");
	});

	it("matches `data-state` with UnoCSS's `data-open:`", () => {
		expect(selectorFor("data-open:opacity-0")).toBe(
			'.target:where([data-state="open"], [data-open]:not([data-open="false"]))',
		);
	});

	it("composes the state behind a named group, a peer and `not-`", () => {
		expect(selectorFor("group-data-checked/questionnaire-choice:block")).toBe(
			':where(.group\\/questionnaire-choice):where([data-state="checked"], [data-checked]:not([data-checked="false"])) .target',
		);
		expect(
			selectorFor(
				"peer-data-active/menu-button:text-sidebar-accent-foreground",
			),
		).toBe(
			':where(.peer\\/menu-button):where([data-state="active"], [data-active]:not([data-active="false"])) ~ .target',
		);
		expect(selectorFor("not-data-checked:border-input")).toBe(
			'.target:not(:where([data-state="checked"], [data-checked]:not([data-checked="false"])))',
		);
	});

	it("leaves the other variants to the preset", () => {
		expect(selectorFor("data-[state=open]:opacity-0")).toBeUndefined();
		expect(selectorFor("hover:opacity-0")).toBeUndefined();
	});

	it("carries the radius scale and the heading font into the UnoCSS theme", () => {
		const theme = unoConfig().theme;
		expect(isRecord(theme) && theme.radius).toMatchObject({
			"4xl": "calc(var(--radius) * 2.6)",
		});
		expect(isRecord(theme) && theme.font).toEqual({
			heading: "var(--heading-font, inherit)",
		});
	});
});

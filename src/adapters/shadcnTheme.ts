/**
 * What shadcn's current styles expect from the stylesheet, beyond colours.
 *
 * One list, read by the Tailwind adapter, the UnoCSS adapter and the build of
 * the prebuilt `nebula.css`, so the three cannot drift. Plain data and string
 * builders only: the build script imports this file directly under Node's
 * type stripping, without compiling it.
 */

/**
 * The radius scale, as multiples of `--radius`, as shadcn's templates write
 * it. The nova style rounds surfaces with `rounded-xl` and some badges with
 * `rounded-4xl`, which the old additive scale (`+ 4px`) did not reach.
 */
export const RADIUS_SCALE: ReadonlyArray<readonly [string, string]> = [
	["sm", "calc(var(--radius) * 0.6)"],
	["md", "calc(var(--radius) * 0.8)"],
	["lg", "var(--radius)"],
	["xl", "calc(var(--radius) * 1.4)"],
	["2xl", "calc(var(--radius) * 1.8)"],
	["3xl", "calc(var(--radius) * 2.2)"],
	["4xl", "calc(var(--radius) * 2.6)"],
];

/**
 * The titles' font family: `--heading-font` when the app sets it, the body's
 * otherwise. shadcn's styles mark titles `cn-font-heading`; nebula writes
 * `font-heading`.
 */
export const HEADING_FONT = "var(--heading-font, inherit)";

/**
 * shadcn's state variants (`shadcn/tailwind.css`): `data-open:` and the rest
 * match Radix's `data-state` as well as Base UI's bare attributes, so the
 * nova class strings work on nebula's `data-state` unchanged.
 */
export const STATE_VARIANTS: ReadonlyArray<
	readonly [string, readonly string[]]
> = [
	["open", ['[data-state="open"]', '[data-open]:not([data-open="false"])']],
	[
		"closed",
		['[data-state="closed"]', '[data-closed]:not([data-closed="false"])'],
	],
	[
		"checked",
		['[data-state="checked"]', '[data-checked]:not([data-checked="false"])'],
	],
	[
		"unchecked",
		[
			'[data-state="unchecked"]',
			'[data-unchecked]:not([data-unchecked="false"])',
		],
	],
	["selected", ['[data-selected="true"]']],
	[
		"disabled",
		['[data-disabled="true"]', '[data-disabled]:not([data-disabled="false"])'],
	],
	[
		"active",
		['[data-state="active"]', '[data-active]:not([data-active="false"])'],
	],
	["horizontal", ['[data-orientation="horizontal"]']],
	["vertical", ['[data-orientation="vertical"]']],
];

/** The radius and heading lines of a Tailwind `@theme inline` block. */
export function tailwindThemeLines(): string {
	return [
		...RADIUS_SCALE.map(([name, value]) => `  --radius-${name}: ${value};`),
		`  --font-heading: ${HEADING_FONT};`,
	].join("\n");
}

/** The `@custom-variant` blocks, as `shadcn/tailwind.css` declares them. */
export function tailwindStateVariants(): string {
	return STATE_VARIANTS.map(
		([name, selectors]) =>
			`@custom-variant data-${name} {\n${selectors
				.map((selector) => `  &:where(${selector}) {\n    @slot;\n  }`)
				.join("\n")}\n}`,
	).join("\n\n");
}

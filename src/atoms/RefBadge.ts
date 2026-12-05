/**
 * RefBadge — the name of a git ref beside a commit: a branch, a remote
 * branch or a tag.
 *
 * No shadcn equivalent; it comes with `CommitGraph`. The kind is said twice,
 * by the colour and by the icon (a tag, or a branch), so it does not rest on
 * colour alone. The branch checked out (`head`) is set in bold on a tinted
 * background, and named to a screen reader by `headLabel`.
 *
 * Exported variants as well as the component, as `Badge` does: a ref is often
 * a link to its own history, and an anchor needs the classes without the
 * element.
 */

import { component, html } from "@c9up/aurora";
import { cva, type VariantProps } from "../lib/cva.js";
import { GitBranchIcon, TagIcon } from "../lib/icons.js";
import { type Reactive, read } from "../lib/props.js";

export const refBadgeVariants = cva(
	"inline-flex max-w-48 shrink-0 items-center gap-1 rounded border px-1.5 py-px text-[11px] leading-4 whitespace-nowrap [&>svg]:size-3 [&>svg]:shrink-0",
	{
		variants: {
			kind: {
				branch: "border-emerald-500/40 text-emerald-600 dark:text-emerald-400",
				remote: "border-sky-500/30 text-sky-600 dark:text-sky-400",
				tag: "border-amber-500/40 text-amber-600 dark:text-amber-400",
			},
			head: {
				true: "bg-emerald-500/15 font-semibold",
				false: "",
			},
		},
		defaultVariants: { kind: "branch", head: false },
	},
);

export type RefBadgeVariants = VariantProps<typeof refBadgeVariants>;

/** The kind of a ref. */
export type RefKind = "branch" | "remote" | "tag";

/** A ref as `CommitGraph` reads it. */
export interface CommitRef {
	kind: RefKind;
	name: string;
	/** The branch checked out. */
	head?: boolean;
}

export interface RefBadgeProps {
	name: Reactive<string>;
	/** Default `"branch"`. */
	kind?: Reactive<RefKind>;
	/** The branch checked out. */
	head?: Reactive<boolean>;
	/** What a screen reader hears after the name of the head. Default `"current"`. */
	headLabel?: string;
	class?: Reactive<string>;
}

export const RefBadge = component<RefBadgeProps>((props) => {
	const kind = (): RefKind => read(props.kind) ?? "branch";
	const head = (): boolean => read(props.head) === true;
	return html`<span
		data-slot="ref-badge"
		data-kind="${kind}"
		data-head="${() => (head() ? "true" : undefined)}"
		title="${() => read(props.name)}"
		class="${() =>
			refBadgeVariants({
				kind: kind(),
				head: head(),
				class: read(props.class),
			})}"
	>${() => (kind() === "tag" ? TagIcon() : GitBranchIcon())}<span class="truncate">${() =>
		read(props.name)}</span>${() =>
		head()
			? html`<span class="sr-only"> (${props.headLabel ?? "current"})</span>`
			: null}</span>`;
});

/**
 * Skeleton — a placeholder block while content loads.
 *
 * NAMED DEVIATION (accessibility): `aria-hidden`, which shadcn's does not
 * set, and no live region. A pulsing grey box carries no
 * information, and announcing one per row of a loading table is worse than
 * silence. The surrounding region should carry `aria-busy` instead, which says
 * the same thing once.
 */

import { component, html } from "@c9up/aurora";
import { cn } from "../lib/cn.js";
import { type Reactive, read } from "../lib/props.js";

export interface SkeletonProps {
	class?: Reactive<string>;
}

export const Skeleton = component<SkeletonProps>((props) => {
	return html`<div
		data-slot="skeleton"
		aria-hidden="true"
		class="${() => cn("animate-pulse rounded-md bg-muted", read(props.class))}"
	></div>`;
});

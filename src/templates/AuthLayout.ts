/**
 * AuthLayout — a centred card for sign-in, sign-up and password reset.
 *
 * `min-h-svh` with the card centred by flex, rather than absolute positioning
 * and a translate. Centring by transform breaks as soon as the card grows
 * taller than the viewport — a sign-up form with four fields and a validation
 * error on each — because the top half goes above the fold with nothing to
 * scroll to.
 */

import { component, html } from "@c9up/aurora";
import type { Child } from "../lib/children.js";
import { type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { type Reactive, read } from "../lib/props.js";

export interface AuthLayoutProps {
	/** Product name or logo, above the card. */
	brand?: Slot;
	title: Child;
	description?: Child;
	children?: Slot;
	/** Under the card — "Already have an account?" and the like. */
	footer?: Slot;
	class?: Reactive<string>;
}

export const AuthLayout = component<AuthLayoutProps>((props) => {
	// The surface, header and type are Card's, written out so the card keeps
	// its own `data-slot` and the title stays the page's `h1`.
	return html`<div
		data-slot="auth-layout"
		class="${() =>
			cn(
				"flex min-h-svh flex-col items-center justify-center gap-6 bg-muted p-6 md:p-10",
				read(props.class),
			)}"
	>
		<div class="flex w-full max-w-sm flex-col gap-6">
			${
				props.brand === undefined
					? null
					: html`<div class="flex items-center gap-2 self-center font-medium">${slot(props.brand)}</div>`
			}
			<div
				data-slot="auth-card"
				class="group/card flex flex-col gap-(--card-spacing) overflow-hidden rounded-xl bg-card py-(--card-spacing) text-sm text-card-foreground ring-1 ring-foreground/10 [--card-spacing:--spacing(4)]"
			>
				<div class="${cn(
					"group/card-header @container/card-header grid auto-rows-min items-start gap-1 rounded-t-xl px-(--card-spacing) has-data-[slot=card-description]:grid-rows-[auto_auto]",
					"text-center",
				)}">
					<h1 class="${cn("font-heading text-base leading-snug font-medium", "text-xl")}">${props.title}</h1>
					${
						props.description === undefined
							? null
							: html`<p data-slot="card-description" class="text-sm text-muted-foreground">${props.description}</p>`
					}
				</div>
				<div class="px-(--card-spacing)">${slot(props.children)}</div>
			</div>
			${
				props.footer === undefined
					? null
					: html`<div class="${cn(
							"text-left text-sm leading-normal font-normal text-muted-foreground [&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary",
							"px-6 text-center",
						)}">
						${slot(props.footer)}
					</div>`
			}
		</div>
	</div>`;
});

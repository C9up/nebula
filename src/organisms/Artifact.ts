/**
 * Artifact — a panel beside the conversation holding what the model made: a
 * document, a piece of code, a page.
 *
 *   Artifact({ children: () => html`
 *     ${ArtifactHeader({ children: html`
 *       <div>
 *         ${ArtifactTitle({ children: "Dijkstra's algorithm" })}
 *         ${ArtifactDescription({ children: "Updated 1 minute ago" })}
 *       </div>
 *       ${ArtifactActions({ children: html`
 *         ${ArtifactAction({ tooltip: "Copy", icon: CopyIcon(), onClick: copy })}
 *         ${ArtifactClose({ onClick: close })}
 *       ` })}
 *     ` })}
 *     ${ArtifactContent({ children: CodeBlock({ … }) })}
 *   ` })
 *
 * The panel is a region named by its `ArtifactTitle` and described by its
 * `ArtifactDescription`, so a screen reader lists it among the landmarks.
 * The parts go in `() =>`: they tell the panel there is a title to name it.
 *
 * Showing and hiding the panel is yours, by rendering it or not. When it
 * appears it notes what had the focus, usually the button that opened it;
 * `ArtifactClose` calls its `onClick`, then gives the focus back there, or to
 * `returnFocus`. Without that the focus would fall to the page's start with
 * the panel gone.
 *
 * The content scrolls on its own, and takes a CodeBlock, a Markdown or a
 * WebPreview as they are: it shrinks with the panel (`min-h-0`) and adds
 * only its padding.
 *
 * The parts and their props follow Vercel's AI Elements `artifact.tsx`
 * (https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc.,
 * Apache License 2.0). Changed: the region, its name and the focus given
 * back; an action needs a `label` or a `tooltip`, its name, where Vercel's
 * allows neither; `icon` is the glyph itself rather than a component.
 */

import {
	component,
	createContext,
	html,
	inject,
	onMount,
	provide,
	signal,
} from "@c9up/aurora";
import { Button, type ButtonVariants } from "../atoms/Button.js";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { XIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { Tooltip, TooltipContent, TooltipTrigger } from "./Tooltip.js";

interface ArtifactApi {
	readonly titleId: string;
	readonly descriptionId: string;
	hasTitle(): void;
	hasDescription(): void;
	/** Gives the focus back to what had it when the panel appeared. */
	restoreFocus(): void;
}

const ArtifactContext = createContext<ArtifactApi>("Artifact");

export interface ArtifactProps {
	/**
	 * Where `ArtifactClose` sends the focus. Default: what had the focus when
	 * the panel appeared.
	 */
	returnFocus?: () => HTMLElement | null | undefined;
	class?: Reactive<string>;
	/** The header and the content, built in `() =>`. */
	children?: Parts;
}

export const Artifact = component<ArtifactProps>((props) => {
	const titleId = uid("artifact-title");
	const descriptionId = uid("artifact-description");
	const titled = signal(false);
	const described = signal(false);
	let opener: HTMLElement | null = null;

	onMount(() => {
		const active = document.activeElement;
		if (active instanceof HTMLElement && active !== document.body) {
			opener = active;
		}
	});

	provide<ArtifactApi>(ArtifactContext, {
		titleId,
		descriptionId,
		hasTitle: () => titled(true),
		hasDescription: () => described(true),
		restoreFocus() {
			const target = props.returnFocus?.() ?? opener;
			if (target?.isConnected) target.focus();
		},
	});

	const children = props.children?.();
	return html`<section
		data-slot="artifact"
		aria-labelledby="${() => (titled() ? titleId : undefined)}"
		aria-describedby="${() => (described() ? descriptionId : undefined)}"
		class="${() =>
			cn(
				"flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border bg-background shadow-sm",
				read(props.class),
			)}"
	>${children}</section>`;
});

export interface ArtifactHeaderProps {
	/** The title and description, then the actions. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The bar at the top: the title on one side, the actions on the other. */
export const ArtifactHeader = component<ArtifactHeaderProps>(
	(props) => html`<div
		data-slot="artifact-header"
		class="${() =>
			cn(
				"flex items-center justify-between gap-2 border-b bg-muted/50 px-4 py-3",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`,
);

export interface ArtifactTextProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** The panel's name. */
export const ArtifactTitle = component<ArtifactTextProps>((props) => {
	const artifact = inject(ArtifactContext);
	artifact.hasTitle();
	return html`<p
		data-slot="artifact-title"
		id="${artifact.titleId}"
		class="${() => cn("text-sm font-medium text-foreground", read(props.class))}"
	>${slot(props.children)}</p>`;
});

/** A line under the title, such as when it changed. */
export const ArtifactDescription = component<ArtifactTextProps>((props) => {
	const artifact = inject(ArtifactContext);
	artifact.hasDescription();
	return html`<p
		data-slot="artifact-description"
		id="${artifact.descriptionId}"
		class="${() => cn("text-sm text-muted-foreground", read(props.class))}"
	>${slot(props.children)}</p>`;
});

export interface ArtifactActionsProps {
	/** `ArtifactAction`s and an `ArtifactClose`. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The buttons of the header. */
export const ArtifactActions = component<ArtifactActionsProps>(
	(props) => html`<div
		data-slot="artifact-actions"
		class="${() => cn("flex shrink-0 items-center gap-1", read(props.class))}"
	>${slot(props.children)}</div>`,
);

interface ArtifactActionBase {
	/** The glyph. Wins over `children`, as Vercel's. */
	icon?: Slot;
	/** The glyph, when there is no `icon`. */
	children?: Slot;
	onClick?: (event: MouseEvent) => void;
	disabled?: Reactive<boolean>;
	/** Default `"ghost"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"icon-sm"`. */
	size?: ButtonVariants["size"];
	class?: Reactive<string>;
}

/**
 * One button of the header. Its name is `label`, or the tooltip's text: one
 * of the two is required.
 */
export type ArtifactActionProps = ArtifactActionBase &
	(
		| { tooltip: string; label?: Reactive<string> }
		| { tooltip?: string; label: Reactive<string> }
	);

/** A button with a glyph, named, and a tooltip when one is given. */
export const ArtifactAction = component<ArtifactActionProps>((props) => {
	const button = () =>
		Button({
			dataSlot: "artifact-action",
			variant: props.variant ?? "ghost",
			size: props.size ?? "icon-sm",
			label: () => read(props.label) ?? props.tooltip,
			disabled: props.disabled,
			onClick: props.onClick,
			class: () =>
				cn("text-muted-foreground hover:text-foreground", read(props.class)),
			children: props.icon ?? props.children,
		});
	const tooltip = props.tooltip;
	if (tooltip === undefined) return button();
	return Tooltip({
		children: () =>
			html`${TooltipTrigger({ children: button() })}${TooltipContent({
				children: tooltip,
			})}`,
	});
});

export interface ArtifactCloseProps {
	/** Hide the panel here. The focus goes back once it returns. */
	onClick?: (event: MouseEvent) => void;
	/** The button's name. Default `"Close"`. */
	label?: Reactive<string>;
	/** In place of the cross. */
	children?: Slot;
	/** Default `"ghost"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"icon-sm"`. */
	size?: ButtonVariants["size"];
	class?: Reactive<string>;
}

/** The cross that closes the panel and gives the focus back. */
export const ArtifactClose = component<ArtifactCloseProps>((props) => {
	const artifact = inject(ArtifactContext);
	return Button({
		dataSlot: "artifact-close",
		variant: props.variant ?? "ghost",
		size: props.size ?? "icon-sm",
		label: () => read(props.label) ?? "Close",
		class: () =>
			cn("text-muted-foreground hover:text-foreground", read(props.class)),
		onClick: (event) => {
			props.onClick?.(event);
			artifact.restoreFocus();
		},
		children: props.children ?? (() => XIcon()),
	});
});

export interface ArtifactContentProps {
	/** What the model made: a CodeBlock, a Markdown, a WebPreview. */
	children?: Slot;
	class?: Reactive<string>;
}

/** The body, which scrolls on its own. */
export const ArtifactContent = component<ArtifactContentProps>(
	(props) => html`<div
		data-slot="artifact-content"
		class="${() =>
			cn("min-h-0 min-w-0 flex-1 overflow-auto p-4", read(props.class))}"
	>${slot(props.children)}</div>`,
);

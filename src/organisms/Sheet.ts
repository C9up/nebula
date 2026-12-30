/**
 * Sheet — a panel that slides in from an edge.
 *
 * Structurally a Dialog whose panel is pinned to a side rather than centred,
 * so it shares `modalSurface` and everything that comes with it. What differs
 * is the motion: it fades in while sliding 2.5rem from its edge, in 200ms,
 * while the backdrop fades on its own clock.
 *
 *   Sheet({ children: () => html`
 *     ${SheetTrigger({ children: "Filters" })}
 *     ${SheetContent({ side: "left", children: () => html`
 *       ${SheetHeader({ children: SheetTitle({ children: "Filters" }) })}
 *       ${SheetFooter({ children: SheetClose({ children: "Done" }) })}
 *     ` })}
 *   ` })
 *
 * `inset-y-0` for the side panels and `inset-x-0` for the top and bottom ones
 * is what makes the sheet span its edge; the opposite axis takes the width or
 * height. Getting that pair the wrong way round produces a panel floating in a
 * corner, which is the usual first attempt.
 */

import {
	component,
	createContext,
	html,
	inject,
	provide,
	type Ref,
	ref,
	type TemplateResult,
} from "@c9up/aurora";
import { buttonVariants } from "../atoms/Button.js";
import type { Child, Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { XIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import type { Side } from "../primitives/floating.js";
import { modalSurface } from "../primitives/modalSurface.js";
import { dialogBackdropClasses } from "./Dialog.js";

/**
 * Placement, size and motion of every edge, keyed on the panel's `data-side`.
 * Written out per side because Tailwind reads the source as text.
 * `outline-none` and `motion-reduce:animate-none` are ours.
 */
const panelClasses =
	"fixed z-50 flex flex-col gap-4 bg-popover bg-clip-padding text-sm text-popover-foreground shadow-lg transition duration-200 ease-in-out data-[side=bottom]:inset-x-0 data-[side=bottom]:bottom-0 data-[side=bottom]:h-auto data-[side=bottom]:border-t data-[side=left]:inset-y-0 data-[side=left]:left-0 data-[side=left]:h-full data-[side=left]:w-3/4 data-[side=left]:border-r data-[side=right]:inset-y-0 data-[side=right]:right-0 data-[side=right]:h-full data-[side=right]:w-3/4 data-[side=right]:border-l data-[side=top]:inset-x-0 data-[side=top]:top-0 data-[side=top]:h-auto data-[side=top]:border-b data-[side=left]:sm:max-w-sm data-[side=right]:sm:max-w-sm data-open:animate-in data-open:fade-in-0 data-[side=bottom]:data-open:slide-in-from-bottom-10 data-[side=left]:data-open:slide-in-from-left-10 data-[side=right]:data-open:slide-in-from-right-10 data-[side=top]:data-open:slide-in-from-top-10 data-closed:animate-out data-closed:fade-out-0 data-[side=bottom]:data-closed:slide-out-to-bottom-10 data-[side=left]:data-closed:slide-out-to-left-10 data-[side=right]:data-closed:slide-out-to-right-10 data-[side=top]:data-closed:slide-out-to-top-10 outline-none motion-reduce:animate-none";

interface RegisteredContent {
	readonly body: Child;
	readonly side: Side;
	readonly showCloseButton: boolean;
	readonly closeLabel: string;
	readonly class?: Reactive<string>;
}

interface SheetApi {
	readonly titleId: string;
	readonly descriptionId: string;
	readonly open: () => boolean;
	setOpen(next: boolean): void;
	/** A trigger announcing its button: where the focus returns. */
	declareTrigger(button: Ref<HTMLElement>): void;
	/** Open from one of the triggers, which then gets the focus back. */
	openFrom(button: Ref<HTMLElement>): void;
	declareTitle(): void;
	declareDescription(): void;
	register(content: RegisteredContent): void;
}

const SheetContext = createContext<SheetApi>("Sheet");

export interface SheetProps {
	open?: Reactive<boolean>;
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	children?: Parts;
}

export const Sheet = component<SheetProps>((props) => {
	const panel = ref<HTMLElement>();
	let trigger: Ref<HTMLElement> | undefined;
	const titleId = uid("sheet-title");
	const descriptionId = uid("sheet-description");
	let hasTitle = false;
	let hasDescription = false;
	let content: RegisteredContent | undefined;

	const state = controllable<boolean>({
		value: props.open,
		initial: props.defaultOpen ?? false,
		onChange: props.onOpenChange,
	});

	provide<SheetApi>(SheetContext, {
		titleId,
		descriptionId,
		open: () => state.current(),
		setOpen: (next) => state.set(next),
		declareTrigger(button) {
			trigger ??= button;
		},
		openFrom(button) {
			trigger = button;
			state.set(true);
		},
		declareTitle() {
			hasTitle = true;
		},
		declareDescription() {
			hasDescription = true;
		},
		register(registered) {
			content = registered;
		},
	});

	const parts = props.children?.();

	if (content !== undefined) {
		const registered = content;
		if (!hasTitle) {
			console.warn(
				"nebula: a Sheet has no SheetTitle. It will be announced only as “dialog”.",
			);
		}
		modalSurface({
			open: () => state.current(),
			onClose: () => state.set(false),
			panel: () => panel(),
			returnFocus: () => trigger?.() ?? null,
			content: () =>
				renderSurface(registered, {
					panel,
					titleId: hasTitle ? titleId : undefined,
					descriptionId: hasDescription ? descriptionId : undefined,
					close: () => state.set(false),
				}),
		});
	}

	return html`${parts}`;
});

export interface SheetTriggerProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const SheetTrigger = component<SheetTriggerProps>((props) => {
	const sheet = inject(SheetContext);
	const button = ref<HTMLElement>();
	sheet.declareTrigger(button);
	return html`<button
		type="button"
		data-slot="sheet-trigger"
		ref=${button}
		aria-haspopup="dialog"
		aria-expanded="${() => (sheet.open() ? "true" : "false")}"
		data-state="${() => (sheet.open() ? "open" : "closed")}"
		class="${() => cn(read(props.class))}"
		@click="${() => sheet.openFrom(button)}"
	>${slot(props.children)}</button>`;
});

export interface SheetCloseProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const SheetClose = component<SheetCloseProps>((props) => {
	const sheet = inject(SheetContext);
	return html`<button
		type="button"
		data-slot="sheet-close"
		class="${() => cn(read(props.class))}"
		@click="${() => sheet.setOpen(false)}"
	>${slot(props.children)}</button>`;
});

export interface SheetOverlayProps {
	class?: Reactive<string>;
}

export const SheetOverlay = component<SheetOverlayProps>(
	(props) => html`<div
		data-slot="sheet-overlay"
		class="${() => cn(dialogBackdropClasses, read(props.class))}"
	></div>`,
);

export interface SheetContentProps {
	children?: Parts;
	/** Which edge it comes from. Default `"right"`. */
	side?: Side;
	showCloseButton?: boolean;
	/** The corner cross's accessible name. Default `"Close"`. */
	closeLabel?: string;
	class?: Reactive<string>;
}

/**
 * The panel.
 *
 * NAMED DEVIATION FROM NEBULA'S OWN PAST — there is no `sheet-body` wrapper
 * any more. Upstream puts the padding on the header and footer and leaves the
 * middle to the caller, and an extra flex child here would not sit where a
 * design copied from upstream expects it. A long middle scrolls by wrapping it
 * in `flex-1 overflow-y-auto`, which is what upstream's own examples do.
 */
export const SheetContent = component<SheetContentProps>((props) => {
	const sheet = inject(SheetContext);
	const body = props.children?.();
	sheet.register({
		body,
		side: props.side ?? "right",
		showCloseButton: props.showCloseButton ?? true,
		closeLabel: props.closeLabel ?? "Close",
		class: props.class,
	});
	return html``;
});

export interface SheetSectionProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const SheetHeader = component<SheetSectionProps>(
	(props) => html`<div
		data-slot="sheet-header"
		class="${() => cn("flex flex-col gap-0.5 p-4", read(props.class))}"
	>${slot(props.children)}</div>`,
);

export const SheetFooter = component<SheetSectionProps>(
	(props) => html`<div
		data-slot="sheet-footer"
		class="${() => cn("mt-auto flex flex-col gap-2 p-4", read(props.class))}"
	>${slot(props.children)}</div>`,
);

export interface SheetTitleProps {
	children?: Slot;
	/** Keep it for screen readers but out of the layout. */
	srOnly?: boolean;
	class?: Reactive<string>;
}

export const SheetTitle = component<SheetTitleProps>((props) => {
	const sheet = inject(SheetContext);
	sheet.declareTitle();
	return html`<h2
		id="${sheet.titleId}"
		data-slot="sheet-title"
		class="${() =>
			cn(
				"font-heading text-base font-medium text-foreground",
				props.srOnly === true ? "sr-only" : "",
				read(props.class),
			)}"
	>${slot(props.children)}</h2>`;
});

export const SheetDescription = component<SheetSectionProps>((props) => {
	const sheet = inject(SheetContext);
	sheet.declareDescription();
	return html`<p
		id="${sheet.descriptionId}"
		data-slot="sheet-description"
		class="${() => cn("text-sm text-muted-foreground", read(props.class))}"
	>${slot(props.children)}</p>`;
});

interface SurfaceIds {
	readonly panel: Ref<HTMLElement>;
	readonly titleId: string | undefined;
	readonly descriptionId: string | undefined;
	close(): void;
}

function renderSurface(
	registered: RegisteredContent,
	ids: SurfaceIds,
): TemplateResult {
	const corner = registered.showCloseButton
		? html`<button
				type="button"
				data-slot="sheet-close"
				class="${cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "absolute top-3 right-3")}"
				@click="${() => ids.close()}"
			>${XIcon()}<span class="sr-only">${registered.closeLabel}</span></button>`
		: null;
	return html`<div data-slot="sheet-portal" class="fixed inset-0 z-50">
		<div data-slot="sheet-overlay" class="${dialogBackdropClasses}"></div>
		<div
			data-slot="sheet-content"
			data-side="${registered.side}"
			ref=${ids.panel}
			role="dialog"
			aria-modal="true"
			aria-labelledby="${ids.titleId}"
			aria-describedby="${ids.descriptionId}"
			tabindex="-1"
			class="${cn(panelClasses, read(registered.class))}"
		>${registered.body}${corner}</div>
	</div>`;
}

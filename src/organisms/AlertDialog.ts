/**
 * AlertDialog — a modal that interrupts to ask a question.
 *
 *   AlertDialog({ children: () => html`
 *     ${AlertDialogTrigger({ children: "Delete" })}
 *     ${AlertDialogContent({ children: () => html`
 *       ${AlertDialogHeader({ children: html`
 *         ${AlertDialogTitle({ children: "Delete this?" })}
 *         ${AlertDialogDescription({ children: "It cannot be undone." })}
 *       ` })}
 *       ${AlertDialogFooter({ children: html`
 *         ${AlertDialogCancel({ children: "Cancel" })}
 *         ${AlertDialogAction({ children: "Delete", variant: "destructive" })}
 *       ` })}
 *     ` })}
 *   ` })
 *
 * Everything that distinguishes it from a Dialog is about refusing to let the
 * question be dismissed by accident:
 *
 * - `role="alertdialog"`, which tells a screen reader this interrupts.
 * - No outside-click dismissal. A decision has to be made, and clicking past
 *   it is not one.
 * - Focus lands on the CANCEL button, not the confirming action. The safe
 *   choice is the one a hurried Enter should hit.
 *
 * Escape still closes, and it cancels rather than confirms — it is the
 * keyboard spelling of the same safe way out.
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
import { type ButtonVariants, buttonVariants } from "../atoms/Button.js";
import type { Child, Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { zoomInOut } from "../lib/motion.js";
import { type Reactive, read } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import { modalSurface } from "../primitives/modalSurface.js";
import { portalOnMount } from "../primitives/portal.js";
import { dialogBackdropClasses } from "./Dialog.js";

const panelClasses =
	"group/alert-dialog-content fixed top-1/2 left-1/2 z-50 grid w-full -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl bg-popover p-4 text-popover-foreground ring-1 ring-foreground/10 duration-100 outline-none data-[size=default]:max-w-xs data-[size=sm]:max-w-xs data-[size=default]:sm:max-w-sm";

interface RegisteredContent {
	readonly body: Child;
	readonly size: "default" | "sm";
	readonly class?: Reactive<string>;
}

interface AlertDialogApi {
	readonly titleId: string;
	readonly descriptionId: string;
	readonly open: () => boolean;
	confirm(): void;
	cancel(): void;
	/** A trigger announcing its button: where the focus returns. */
	declareTrigger(button: Ref<HTMLElement>): void;
	/** Open from one of the triggers, which then gets the focus back. */
	openFrom(button: Ref<HTMLElement>): void;
	/** Bound to each Cancel button: the first one is where the focus lands. */
	bindCancel(button: HTMLElement): () => void;
	declareTitle(): void;
	declareDescription(): void;
	register(content: RegisteredContent): void;
}

const AlertDialogContext = createContext<AlertDialogApi>("AlertDialog");

export interface AlertDialogProps {
	open?: Reactive<boolean>;
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	onConfirm?: () => void;
	onCancel?: () => void;
	children?: Parts;
}

export const AlertDialog = component<AlertDialogProps>((props) => {
	const panel = ref<HTMLElement>();
	const cancels = new Set<HTMLElement>();
	let trigger: Ref<HTMLElement> | undefined;
	const titleId = uid("alert-dialog-title");
	const descriptionId = uid("alert-dialog-description");
	let hasTitle = false;
	let hasDescription = false;
	let content: RegisteredContent | undefined;

	const state = controllable<boolean>({
		value: props.open,
		initial: props.defaultOpen ?? false,
		onChange: props.onOpenChange,
	});

	function cancel(): void {
		props.onCancel?.();
		state.set(false);
	}

	function confirm(): void {
		props.onConfirm?.();
		state.set(false);
	}

	provide<AlertDialogApi>(AlertDialogContext, {
		titleId,
		descriptionId,
		open: () => state.current(),
		confirm,
		cancel,
		declareTrigger(button) {
			trigger ??= button;
		},
		openFrom(button) {
			trigger = button;
			state.set(true);
		},
		bindCancel(button) {
			cancels.add(button);
			return () => cancels.delete(button);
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
				"nebula: an AlertDialog has no AlertDialogTitle. It will be announced only as “alertdialog”.",
			);
		}
		modalSurface({
			open: () => state.current(),
			// Escape cancels rather than confirms: the keyboard spelling of the
			// safe way out.
			onClose: cancel,
			panel: () => panel(),
			initialFocus: () => cancels.values().next().value ?? null,
			returnFocus: () => trigger?.() ?? null,
			dismissOnOutside: false,
			content: () =>
				renderSurface(registered, {
					panel,
					titleId: hasTitle ? titleId : undefined,
					descriptionId: hasDescription ? descriptionId : undefined,
				}),
		});
	}

	return html`${parts}`;
});

export interface AlertDialogTriggerProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const AlertDialogTrigger = component<AlertDialogTriggerProps>(
	(props) => {
		const dialog = inject(AlertDialogContext);
		const button = ref<HTMLElement>();
		dialog.declareTrigger(button);
		return html`<button
			type="button"
			data-slot="alert-dialog-trigger"
			ref=${button}
			aria-haspopup="dialog"
			aria-expanded="${() => (dialog.open() ? "true" : "false")}"
			data-state="${() => (dialog.open() ? "open" : "closed")}"
			class="${() => cn(read(props.class))}"
			@click="${() => dialog.openFrom(button)}"
		>${slot(props.children)}</button>`;
	},
);

export interface AlertDialogContentProps {
	children?: Parts;
	size?: "default" | "sm";
	class?: Reactive<string>;
}

export const AlertDialogContent = component<AlertDialogContentProps>(
	(props) => {
		const dialog = inject(AlertDialogContext);
		dialog.register({
			body: props.children?.(),
			size: props.size ?? "default",
			class: props.class,
		});
		return html``;
	},
);

export interface AlertDialogSectionProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const AlertDialogOverlay = component<AlertDialogSectionProps>(
	(props) => html`<div
		data-slot="alert-dialog-overlay"
		class="${() => cn(dialogBackdropClasses, read(props.class))}"
	></div>`,
);

export interface AlertDialogPortalProps {
	children?: Slot;
	container?: () => Element | null;
}

/**
 * Mount children outside the component's own DOM position.
 *
 * `AlertDialogContent` does not need it — the dialog portals its whole overlay
 * through `modalSurface`, which also owns the trap and the scroll lock. It is
 * exported because upstream exports it, doing here what its name says rather
 * than standing in as a passthrough.
 */
export const AlertDialogPortal = component<AlertDialogPortalProps>((props) => {
	portalOnMount(html`${slot(props.children)}`, {
		container: props.container,
		slot: "alert-dialog-portal",
	});
	return html``;
});

export const AlertDialogHeader = component<AlertDialogSectionProps>(
	(props) => html`<div
		data-slot="alert-dialog-header"
		class="${() =>
			cn(
				"grid grid-rows-[auto_1fr] place-items-center gap-1.5 text-center has-data-[slot=alert-dialog-media]:grid-rows-[auto_auto_1fr] has-data-[slot=alert-dialog-media]:gap-x-4 sm:group-data-[size=default]/alert-dialog-content:place-items-start sm:group-data-[size=default]/alert-dialog-content:text-left sm:group-data-[size=default]/alert-dialog-content:has-data-[slot=alert-dialog-media]:grid-rows-[auto_1fr]",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`,
);

export const AlertDialogFooter = component<AlertDialogSectionProps>(
	(props) => html`<div
		data-slot="alert-dialog-footer"
		class="${() =>
			cn(
				"-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 group-data-[size=sm]/alert-dialog-content:grid group-data-[size=sm]/alert-dialog-content:grid-cols-2 sm:flex-row sm:justify-end",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`,
);

/** An icon block above the title — a warning glyph, a product mark. */
export const AlertDialogMedia = component<AlertDialogSectionProps>(
	(props) => html`<div
		data-slot="alert-dialog-media"
		class="${() =>
			cn(
				"mb-2 inline-flex size-10 items-center justify-center rounded-md bg-muted sm:group-data-[size=default]/alert-dialog-content:row-span-2 *:[svg:not([class*='size-'])]:size-6",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`,
);

export const AlertDialogTitle = component<AlertDialogSectionProps>((props) => {
	const dialog = inject(AlertDialogContext);
	dialog.declareTitle();
	return html`<h2
		id="${dialog.titleId}"
		data-slot="alert-dialog-title"
		class="${() =>
			cn(
				"font-heading text-base font-medium sm:group-data-[size=default]/alert-dialog-content:group-has-data-[slot=alert-dialog-media]/alert-dialog-content:col-start-2",
				read(props.class),
			)}"
	>${slot(props.children)}</h2>`;
});

export const AlertDialogDescription = component<AlertDialogSectionProps>(
	(props) => {
		const dialog = inject(AlertDialogContext);
		dialog.declareDescription();
		return html`<p
			id="${dialog.descriptionId}"
			data-slot="alert-dialog-description"
			class="${() =>
				cn(
					"text-sm text-balance text-muted-foreground md:text-pretty *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
					read(props.class),
				)}"
		>${slot(props.children)}</p>`;
	},
);

export interface AlertDialogButtonProps {
	children?: Slot;
	variant?: ButtonVariants["variant"];
	size?: ButtonVariants["size"];
	class?: Reactive<string>;
}

/** The confirming action. */
export const AlertDialogAction = component<AlertDialogButtonProps>((props) => {
	const dialog = inject(AlertDialogContext);
	return html`<button
		type="button"
		data-slot="alert-dialog-action"
		class="${() =>
			cn(
				buttonVariants({
					variant: props.variant ?? "default",
					size: props.size ?? "default",
				}),
				read(props.class),
			)}"
		@click="${() => dialog.confirm()}"
	>${slot(props.children)}</button>`;
});

/**
 * The way out, and where focus lands.
 *
 * The safe choice is the one a hurried Enter should hit, which is why the
 * surface focuses this rather than the action beside it.
 */
export const AlertDialogCancel = component<AlertDialogButtonProps>((props) => {
	const dialog = inject(AlertDialogContext);
	return html`<button
		type="button"
		data-slot="alert-dialog-cancel"
		ref=${dialog.bindCancel}
		class="${() =>
			cn(
				buttonVariants({
					variant: props.variant ?? "outline",
					size: props.size ?? "default",
				}),
				read(props.class),
			)}"
		@click="${() => dialog.cancel()}"
	>${slot(props.children)}</button>`;
});

interface SurfaceIds {
	readonly panel: Ref<HTMLElement>;
	readonly titleId: string | undefined;
	readonly descriptionId: string | undefined;
}

function renderSurface(
	registered: RegisteredContent,
	ids: SurfaceIds,
): TemplateResult {
	return html`<div data-slot="alert-dialog-portal" class="fixed inset-0 z-50">
		<div data-slot="alert-dialog-overlay" class="${dialogBackdropClasses}"></div>
		<div
			data-slot="alert-dialog-content"
			data-size="${registered.size}"
			ref=${ids.panel}
			role="alertdialog"
			aria-modal="true"
			aria-labelledby="${ids.titleId}"
			aria-describedby="${ids.descriptionId}"
			tabindex="-1"
			class="${cn(panelClasses, zoomInOut, read(registered.class))}"
		>${registered.body}</div>
	</div>`;
}

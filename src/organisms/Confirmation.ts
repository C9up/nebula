/**
 * Confirmation — asks the person for a yes or a no before a tool runs.
 *
 *   Confirmation({ approval, state, children: () => html`
 *     ${ConfirmationMedia({ children: TerminalIcon() })}
 *     ${ConfirmationTitle({ children: "Run rm -rf dist?", description: "The command runs in this project." })}
 *     ${ConfirmationActions({ children: html`
 *       ${ConfirmationAction({ variant: "outline", onClick: deny, children: "Deny" })}
 *       ${ConfirmationAction({ onClick: approve, children: "Approve" })}
 *     ` })}
 *   ` })
 *
 * The parts and their props follow Vercel's AI Elements `confirmation.tsx`
 * (https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc.,
 * Apache License 2.0). This file is a rewrite: the question is an outlined
 * nebula Item, as shadcn's AI Elements page draws it, where Vercel's is an
 * Alert.
 *
 * It shows once the call has an approval and is past its input. The actions
 * show only while the question is open. `ConfirmationRequest`,
 * `ConfirmationAccepted` and `ConfirmationRejected` show their content in
 * those cases, so the item can stay and say what was answered. shadcn's way is
 * to show it only while `state` is `"approval-requested"`, then a `Tool` line.
 *
 * The root is `role="alert"`, as Vercel's Alert: the agent stopped and waits,
 * so a screen reader says so when the question appears. Focus is not moved.
 *
 * NAMED DEVIATION — `ConfirmationMedia`, and `description` on
 * `ConfirmationTitle`, are nebula's: shadcn's recipe has an icon and a
 * description that Vercel's parts have no place for.
 */

import {
	component,
	createContext,
	html,
	inject,
	memo,
	provide,
} from "@c9up/aurora";
import { Button, type ButtonProps } from "../atoms/Button.js";
import type { Child, Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { type Reactive, read } from "../lib/props.js";
import {
	ItemActions,
	ItemContent,
	ItemDescription,
	ItemMedia,
	ItemTitle,
	itemVariants,
} from "../molecules/Item.js";
import type { ToolApproval, ToolState } from "./Tool.js";

interface ConfirmationApi {
	readonly approval: () => ToolApproval | undefined;
	readonly state: () => ToolState;
}

const ConfirmationContext = createContext<ConfirmationApi>("Confirmation");

export interface ConfirmationProps {
	/** The call's approval. Nothing shows without one. */
	approval?: Reactive<ToolApproval | undefined>;
	state: Reactive<ToolState>;
	class?: Reactive<string>;
	/** The parts, built in `() =>`. */
	children?: Parts;
}

export const Confirmation = component<ConfirmationProps>((props) => {
	const approval = (): ToolApproval | undefined => read(props.approval);
	const state = (): ToolState => read(props.state);
	provide<ConfirmationApi>(ConfirmationContext, { approval, state });
	const shown = memo(() => {
		const current = state();
		return (
			approval() !== undefined &&
			current !== "input-streaming" &&
			current !== "input-available"
		);
	});
	return html`${() =>
		shown()
			? html`<div
					data-slot="confirmation"
					data-variant="outline"
					data-size="sm"
					data-state="${state}"
					role="alert"
					class="${() =>
						itemVariants({
							variant: "outline",
							size: "sm",
							class: read(props.class),
						})}"
				>${props.children?.()}</div>`
			: null}`;
});

export interface ConfirmationMediaProps {
	/** The glyph of the tool. */
	children?: Slot;
	class?: Reactive<string>;
}

export const ConfirmationMedia = component<ConfirmationMediaProps>((props) =>
	ItemMedia({ variant: "icon", class: props.class, children: props.children }),
);

export interface ConfirmationTitleProps {
	/** The question: "Run rm -rf dist?". */
	children?: Slot;
	/** A line under it: what the call will do. */
	description?: Child;
	class?: Reactive<string>;
}

export const ConfirmationTitle = component<ConfirmationTitleProps>((props) =>
	ItemContent({
		class: props.class,
		children: html`${ItemTitle({ children: props.children })}${
			props.description === undefined
				? null
				: ItemDescription({ children: props.description })
		}`,
	}),
);

export interface ConfirmationShowProps {
	children?: Slot;
}

/** Answered: past the request, in one of the states that follow it. */
function answered(state: ToolState): boolean {
	return (
		state === "approval-responded" ||
		state === "output-denied" ||
		state === "output-available"
	);
}

/** Its content while the question waits for an answer. */
export const ConfirmationRequest = component<ConfirmationShowProps>((props) => {
	const confirmation = inject(ConfirmationContext);
	const content = slot(props.children);
	return html`${() =>
		confirmation.state() === "approval-requested" ? content() : null}`;
});

/** Its content once the call was approved. */
export const ConfirmationAccepted = component<ConfirmationShowProps>(
	(props) => {
		const confirmation = inject(ConfirmationContext);
		const content = slot(props.children);
		return html`${() =>
			confirmation.approval()?.approved === true &&
			answered(confirmation.state())
				? content()
				: null}`;
	},
);

/** Its content once the call was denied. */
export const ConfirmationRejected = component<ConfirmationShowProps>(
	(props) => {
		const confirmation = inject(ConfirmationContext);
		const content = slot(props.children);
		return html`${() =>
			confirmation.approval()?.approved === false &&
			answered(confirmation.state())
				? content()
				: null}`;
	},
);

export interface ConfirmationActionsProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** The buttons. Shown only while the question waits for an answer. */
export const ConfirmationActions = component<ConfirmationActionsProps>(
	(props) => {
		const confirmation = inject(ConfirmationContext);
		return html`${() =>
			confirmation.state() === "approval-requested"
				? ItemActions({ class: props.class, children: props.children })
				: null}`;
	},
);

/** One answer. A `Button`, `size: "sm"` by default, as shadcn's. */
export const ConfirmationAction = component<ButtonProps>((props) =>
	Button({ ...props, size: props.size ?? "sm" }),
);

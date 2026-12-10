/**
 * MessageBranch — the versions of one answer, read one at a time: "2 of 3",
 * with a previous and a next button.
 *
 *   MessageBranch({ defaultBranch: 0, onBranchChange: save, children: () => html`
 *     ${MessageBranchContent({ children: versions.map((text) => Message({ children: text })) })}
 *     ${MessageBranchSelector({ children: html`
 *       ${MessageBranchPrevious({})}${MessageBranchPage({})}${MessageBranchNext({})}
 *     ` })}
 *   ` })
 *
 * A regenerated answer does not replace the one before it: each version stays
 * a branch, and the reader goes back and forth between them.
 *
 * The part names and props follow Vercel's AI Elements (`message.tsx`,
 * https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc.,
 * Apache License 2.0), where the `Branch*` parts of the old `branch.tsx`
 * became `MessageBranch*`. This file is a rewrite, and changes:
 *
 * - **The ends stop.** Previous is disabled on the first branch and next on
 *   the last; Vercel's wrap around. `loop` brings the wrapping back. The
 *   buttons are disabled with `aria-disabled`, not `disabled`, so the button
 *   that reached an end keeps the focus.
 * - **A change is announced.** A polite live region says "Branch 2 of 3"; the
 *   focus stays on the button that was pressed.
 * - **The other branches are `hidden`,** on the server too: only the branch
 *   shown is in the accessibility tree, and a page whose script is late shows
 *   one answer, not all of them.
 * - **`branch`** makes the index controlled, as `open` does elsewhere.
 *
 * A change of branch changes the message's height. Inside a `MessageScroller`
 * the scroller measures it (its items are observed for resizes): at the end
 * of the conversation the view keeps following the end. Higher up, the
 * scroller does not yet hold an in-view row that grows in place (see
 * tests/browser/message-branch.test.ts).
 */

import {
	component,
	createContext,
	effect,
	html,
	inject,
	memo,
	onMount,
	provide,
	type ReadSignal,
	signal,
	untrack,
} from "@c9up/aurora";
import { type ButtonVariants, buttonVariants } from "../atoms/Button.js";
import type { Child, Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { ChevronLeftIcon, ChevronRightIcon } from "../lib/icons.js";
import { type Reactive, read } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";

interface MessageBranchApi {
	/** The branch shown, kept within the branches there are. */
	readonly current: ReadSignal<number>;
	/** How many branches the content holds. */
	readonly total: () => number;
	readonly hasPrevious: () => boolean;
	readonly hasNext: () => boolean;
	goToPrevious(): void;
	goToNext(): void;
	/** The content says how many branches it holds. */
	register(count: () => number): void;
}

const MessageBranchContext = createContext<MessageBranchApi>("MessageBranch");

/** `Branch 2 of 3`. */
const defaultAnnouncement = (page: number, total: number): string =>
	`Branch ${page} of ${total}`;

export interface MessageBranchProps {
	/** The branch shown first, from 0. Default `0`. */
	defaultBranch?: number;
	/** The branch shown, from 0, when the caller holds it. */
	branch?: Reactive<number | undefined>;
	/** Called with the new index when the reader changes branch. */
	onBranchChange?: (branchIndex: number) => void;
	/** Wrap from the last branch to the first and back, as Vercel's. Default `false`. */
	loop?: boolean;
	/** What the live region says on a change. Default `"Branch 2 of 3"`. */
	announcement?: (page: number, total: number) => string;
	/** The content and the selector, in a `() =>`. */
	children?: Parts;
	class?: Reactive<string>;
}

/** The branches' state, and the live region that announces a change. */
export const MessageBranch = component<MessageBranchProps>((props) => {
	const loop = props.loop === true;
	const state = controllable<number>({
		value: props.branch,
		initial: props.defaultBranch ?? 0,
		onChange: props.onBranchChange,
	});

	let source: () => number = () => 0;
	const registered = signal(0);
	const total = memo(() => {
		registered();
		return Math.max(0, source());
	});
	const current = memo(() =>
		Math.min(Math.max(0, state.current()), Math.max(0, total() - 1)),
	);
	const hasPrevious = (): boolean => total() > 1 && (loop || current() > 0);
	const hasNext = (): boolean =>
		total() > 1 && (loop || current() < total() - 1);

	function goTo(index: number): void {
		const count = untrack(() => total());
		if (count <= 1) return;
		const next = loop
			? (index + count) % count
			: Math.min(Math.max(0, index), count - 1);
		if (next === untrack(() => current())) return;
		state.set(next);
	}

	provide<MessageBranchApi>(MessageBranchContext, {
		current,
		total,
		hasPrevious,
		hasNext,
		goToPrevious: () => goTo(untrack(() => current()) - 1),
		goToNext: () => goTo(untrack(() => current()) + 1),
		register(count) {
			source = count;
			registered(untrack(() => registered()) + 1);
		},
	});

	// Empty at first, so nothing is read when the page loads.
	const announced = signal("");
	const announcement = props.announcement ?? defaultAnnouncement;
	onMount(() => {
		let shown = untrack(() => current());
		return effect(() => {
			const index = current();
			const count = total();
			if (index === shown) return;
			shown = index;
			announced(announcement(index + 1, count));
		});
	});

	const parts = props.children?.();
	return html`<div
		data-slot="message-branch"
		class="${() => cn("grid w-full gap-2 [&>div]:pb-0", read(props.class))}"
	>${parts}<span
			data-slot="message-branch-status"
			class="sr-only"
			aria-live="polite"
		>${announced}</span></div>`;
});

export interface MessageBranchContentProps {
	/** One entry per branch, oldest first: each is shown on its own. */
	children?: Reactive<readonly Child[]>;
	/** Merged into each branch's classes. */
	class?: Reactive<string>;
}

/**
 * The branches. Each is wrapped in a box; all but the one shown are `hidden`,
 * so they keep their state and leave the accessibility tree.
 */
export const MessageBranchContent = component<MessageBranchContentProps>(
	(props) => {
		const branch = inject(MessageBranchContext);
		const list = (): readonly Child[] => read(props.children) ?? [];
		branch.register(() => list().length);
		return html`${() =>
			list().map(
				(content, index) => html`<div
					data-slot="message-branch-content"
					data-branch="${index}"
					?hidden="${() => branch.current() !== index}"
					class="${() => cn("grid gap-2 overflow-hidden [&>div]:pb-0", read(props.class))}"
				>${content}</div>`,
			)}`;
	},
);

export interface MessageBranchSelectorProps {
	/** `MessageBranchPrevious`, `MessageBranchPage`, `MessageBranchNext`. */
	children?: Slot;
	/** The group's name, when the buttons and the page do not say enough. */
	label?: string;
	class?: Reactive<string>;
}

/** The previous and next buttons and the page, hidden with a single branch. */
export const MessageBranchSelector = component<MessageBranchSelectorProps>(
	(props) => {
		const branch = inject(MessageBranchContext);
		return html`<div
			data-slot="message-branch-selector"
			role="group"
			aria-label="${props.label}"
			?hidden="${() => branch.total() <= 1}"
			class="${() => cn("flex w-fit items-center gap-1", read(props.class))}"
		>${slot(props.children)}</div>`;
	},
);

interface StepButtonProps {
	children?: Slot;
	/** The button's name. */
	label?: string;
	/** Default `"ghost"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"icon-sm"`. */
	size?: ButtonVariants["size"];
	class?: Reactive<string>;
}

export interface MessageBranchPreviousProps extends StepButtonProps {}
export interface MessageBranchNextProps extends StepButtonProps {}

/** Disabled the WAI-ARIA way: still focusable, announced as unavailable. */
const DISABLED_CLASSES =
	"aria-disabled:pointer-events-none aria-disabled:opacity-50";

function stepButton(
	props: StepButtonProps,
	options: {
		slot: string;
		label: string;
		glyph: () => Child;
		enabled: () => boolean;
		go: () => void;
	},
) {
	const variant = props.variant ?? "ghost";
	const size = props.size ?? "icon-sm";
	return html`<button
		type="button"
		data-slot="${options.slot}"
		data-variant="${variant}"
		data-size="${size}"
		aria-label="${props.label ?? options.label}"
		aria-disabled="${() => (options.enabled() ? undefined : "true")}"
		class="${() =>
			buttonVariants({
				variant,
				size,
				class: cn(DISABLED_CLASSES, read(props.class)),
			})}"
		@click="${() => {
			if (options.enabled()) options.go();
		}}"
	>${props.children === undefined ? options.glyph() : slot(props.children)}</button>`;
}

/** The button to the branch before. */
export const MessageBranchPrevious = component<MessageBranchPreviousProps>(
	(props) => {
		const branch = inject(MessageBranchContext);
		return stepButton(props, {
			slot: "message-branch-previous",
			label: "Previous branch",
			glyph: () => ChevronLeftIcon({ class: "rtl:rotate-180" }),
			enabled: branch.hasPrevious,
			go: branch.goToPrevious,
		});
	},
);

/** The button to the branch after. */
export const MessageBranchNext = component<MessageBranchNextProps>((props) => {
	const branch = inject(MessageBranchContext);
	return stepButton(props, {
		slot: "message-branch-next",
		label: "Next branch",
		glyph: () => ChevronRightIcon({ class: "rtl:rotate-180" }),
		enabled: branch.hasNext,
		go: branch.goToNext,
	});
});

/** `2 of 3`. */
const defaultPage = (page: number, total: number): string =>
	`${page} of ${total}`;

export interface MessageBranchPageProps {
	/** The text, from the page (from 1) and the count. Default `"2 of 3"`. */
	format?: (page: number, total: number) => string;
	class?: Reactive<string>;
}

/** Where the reader is: "2 of 3". */
export const MessageBranchPage = component<MessageBranchPageProps>((props) => {
	const branch = inject(MessageBranchContext);
	const format = props.format ?? defaultPage;
	return html`<span
		data-slot="message-branch-page"
		class="${() =>
			cn(
				"px-1 text-sm font-medium text-muted-foreground tabular-nums",
				read(props.class),
			)}"
	>${() => format(branch.current() + 1, branch.total())}</span>`;
});

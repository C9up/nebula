/**
 * Context — how much of the model's context window the conversation has used.
 *
 *   Context({ usedTokens: used, maxTokens: 128_000, usage, children: () => html`
 *     ${ContextTrigger({})}
 *     ${ContextContent({ children: html`
 *       ${ContextContentHeader({})}
 *       ${ContextContentBody({ children: html`
 *         ${ContextInputUsage({})}${ContextOutputUsage({})}${ContextReasoningUsage({})}
 *       ` })}
 *     ` })}
 *   ` })
 *
 * A Hover Card on a small outline button. The button shows the share used;
 * the card shows the tokens used out of the window, a Progress bar, and one
 * row per kind of token.
 *
 * The counts are `Reactive`: usage grows while a reply streams, and every
 * figure follows it.
 *
 * The part names and props follow Vercel's AI Elements (`context.tsx`,
 * Copyright 2023 Vercel, Inc., Apache License 2.0). Changed here: the parts
 * are aurora components, the look is shadcn's (an outline button reading
 * "8% context", a card with a title row), and costs come from the app.
 *
 * NAMED DEVIATION — Vercel computes costs with the `tokenlens` package and the
 * model's id. nebula adds no dependency and holds no price list that would go
 * stale: `cost` is the total the app computed, and the usage rows show tokens
 * only.
 */

import {
	component,
	createContext,
	html,
	inject,
	provide,
	type TemplateResult,
} from "@c9up/aurora";
import { Button, type ButtonVariants } from "../atoms/Button.js";
import { Progress } from "../atoms/Progress.js";
import { type Child, type Parts, type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { type Reactive, read } from "../lib/props.js";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "./HoverCard.js";

/** The token counts of a turn, as the AI SDK's `LanguageModelUsage` names them. */
export interface ContextUsage {
	readonly inputTokens?: number;
	readonly outputTokens?: number;
	readonly reasoningTokens?: number;
	readonly cachedInputTokens?: number;
}

/** What every part reads from the enclosing `Context`. */
export interface ContextValue {
	readonly usedTokens: () => number;
	readonly maxTokens: () => number;
	readonly usage: () => ContextUsage | undefined;
	readonly modelId: () => string | undefined;
	readonly cost: () => number | undefined;
	/** The share used, from 0 to 1. */
	readonly ratio: () => number;
	/** The share used, formatted: "8%". */
	readonly percent: () => string;
	/** A token count, formatted: "10.7K". */
	formatTokens(tokens: number): string;
	/** The cost, formatted in `currency`: "$0.04". */
	formatCost(cost: number): string;
}

const ContextContext = createContext<ContextValue | undefined>(
	"Context",
	undefined,
);

/**
 * The enclosing `Context`'s figures, for a part of your own. Call it during
 * a component's setup, inside `Context`.
 */
export function useContextValue(): ContextValue {
	const value = inject(ContextContext);
	if (value === undefined) {
		throw new Error("Context components must be used within Context.");
	}
	return value;
}

export interface ContextProps {
	/** The tokens the conversation holds now. */
	usedTokens: Reactive<number>;
	/** The model's context window. */
	maxTokens: Reactive<number>;
	/** The counts by kind, for the usage rows. */
	usage?: Reactive<ContextUsage | undefined>;
	/** The model the counts are for. Read by parts of your own. */
	modelId?: Reactive<string | undefined>;
	/** The total cost the app computed, in `currency`. Shown by the footer. */
	cost?: Reactive<number | undefined>;
	/** Default `"USD"`. */
	currency?: string;
	/** The locale numbers are formatted in. Default `"en-US"`. */
	locale?: string;
	/** Default `0`, as Vercel's. */
	openDelay?: number;
	/** Default `0`, as Vercel's. */
	closeDelay?: number;
	open?: Reactive<boolean>;
	defaultOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
	/** The trigger and the content, in a `() =>`. */
	children?: Parts;
}

/** The figures and the hover card. Renders no element of its own. */
export const Context = component<ContextProps>((props) => {
	const locale = props.locale ?? "en-US";
	// A fixed locale by default: the server and the browser format the same
	// numbers, so hydration does not see two different texts.
	const percentFormat = new Intl.NumberFormat(locale, {
		style: "percent",
		maximumFractionDigits: 0,
	});
	const tokenFormat = new Intl.NumberFormat(locale, {
		notation: "compact",
		maximumFractionDigits: 1,
	});
	const costFormat = new Intl.NumberFormat(locale, {
		style: "currency",
		currency: props.currency ?? "USD",
	});
	const usedTokens = (): number => read(props.usedTokens);
	const maxTokens = (): number => read(props.maxTokens);
	const ratio = (): number => {
		const max = maxTokens();
		// No window means nothing to measure against; 0 rather than Infinity.
		if (!(max > 0)) return 0;
		return Math.min(Math.max(usedTokens() / max, 0), 1);
	};
	provide<ContextValue | undefined>(ContextContext, {
		usedTokens,
		maxTokens,
		usage: () => read(props.usage),
		modelId: () => read(props.modelId),
		cost: () => read(props.cost),
		ratio,
		percent: () => percentFormat.format(ratio()),
		formatTokens: (tokens) => tokenFormat.format(tokens),
		formatCost: (cost) => costFormat.format(cost),
	});
	return HoverCard({
		open: props.open,
		defaultOpen: props.defaultOpen,
		onOpenChange: props.onOpenChange,
		openDelay: props.openDelay ?? 0,
		closeDelay: props.closeDelay ?? 0,
		children: props.children,
	});
});

export interface ContextTriggerProps {
	/** Replaces the button's text. Default: "8% context". */
	children?: Slot;
	/** Default `"outline"`. */
	variant?: ButtonVariants["variant"];
	/** Default `"sm"`. */
	size?: ButtonVariants["size"];
	class?: Reactive<string>;
}

/**
 * The button the pointer rests on. A real button, so the keyboard reaches it
 * and focus opens the card too.
 */
export const ContextTrigger = component<ContextTriggerProps>((props) => {
	const context = useContextValue();
	return HoverCardTrigger({
		children: Button({
			variant: props.variant ?? "outline",
			size: props.size ?? "sm",
			class: props.class,
			children: props.children ?? (() => `${context.percent()} context`),
		}),
	});
});

export interface ContextContentProps {
	children?: Slot;
	side?: "top" | "right" | "bottom" | "left";
	align?: "start" | "center" | "end";
	sideOffset?: number;
	class?: Reactive<string>;
}

/** The card, 256 px wide, its sections stacked. */
export const ContextContent = component<ContextContentProps>((props) =>
	HoverCardContent({
		side: props.side,
		align: props.align,
		sideOffset: props.sideOffset,
		class: () => cn("flex w-64 flex-col gap-3", read(props.class)),
		children: props.children,
	}),
);

export interface ContextContentHeaderProps {
	/** Replaces the title row and the bar. */
	children?: Slot;
	/** The title row's text. Default `"Context"`. */
	title?: Slot;
	/** The bar's accessible name. Default `"Context used"`. */
	progressLabel?: string;
	class?: Reactive<string>;
}

/** "Context  10.7K / 128K", then the bar. */
export const ContextContentHeader = component<ContextContentHeaderProps>(
	(props) => {
		const context = useContextValue();
		return html`<div
			data-slot="context-content-header"
			class="${() => cn("flex flex-col gap-3", read(props.class))}"
		>${
			props.children === undefined
				? html`<div class="flex items-center justify-between gap-3 text-sm">
						<span class="font-medium">${slot(props.title ?? "Context")}</span>
						<span class="text-muted-foreground tabular-nums">${() =>
							`${context.formatTokens(context.usedTokens())} / ${context.formatTokens(context.maxTokens())}`}</span>
					</div>
					${Progress({
						value: () => Math.round(context.ratio() * 100),
						label: props.progressLabel ?? "Context used",
					})}`
				: slot(props.children)
		}</div>`;
	},
);

export interface ContextContentBodyProps {
	children?: Slot;
	class?: Reactive<string>;
}

/** The usage rows. */
export const ContextContentBody = component<ContextContentBodyProps>(
	(props) => html`<div
		data-slot="context-content-body"
		class="${() => cn("flex flex-col gap-1 text-sm", read(props.class))}"
	>${slot(props.children)}</div>`,
);

export interface ContextContentFooterProps {
	/** Replaces the cost row. */
	children?: Slot;
	/** Default `"Total cost"`. */
	label?: Slot;
	class?: Reactive<string>;
}

/**
 * "Total cost  $0.04", from `Context`'s `cost`. With no cost and no
 * children it renders nothing, rather than a misleading "$0.00".
 */
export const ContextContentFooter = component<ContextContentFooterProps>(
	(props) => {
		const context = useContextValue();
		const classes = (): string =>
			cn(
				"flex items-center justify-between gap-3 border-t pt-3 text-sm",
				read(props.class),
			);
		if (props.children !== undefined) {
			return html`<div data-slot="context-content-footer" class="${classes}">${slot(props.children)}</div>`;
		}
		return html`${(): Child => {
			const cost = context.cost();
			if (cost === undefined) return null;
			return html`<div data-slot="context-content-footer" class="${classes}">
				<span class="text-muted-foreground">${slot(props.label ?? "Total cost")}</span>
				<span class="tabular-nums">${context.formatCost(cost)}</span>
			</div>`;
		}}`;
	},
);

export interface ContextUsageRowProps {
	/** Replaces the row. */
	children?: Slot;
	/** The row's label. Defaults to the kind in English: "Input", "Output"… */
	label?: Slot;
	class?: Reactive<string>;
}

type UsageKind = keyof ContextUsage;

/**
 * One kind of token. A kind the usage does not report, or reports as zero,
 * renders nothing, as Vercel's rows do.
 */
function usageRow(
	slotName: string,
	kind: UsageKind,
	fallbackLabel: string,
): (props?: ContextUsageRowProps) => TemplateResult {
	return component<ContextUsageRowProps>((props) => {
		const context = useContextValue();
		if (props.children !== undefined) return html`${slot(props.children)}`;
		return html`${() => {
			const usage: ContextUsage = context.usage() ?? {};
			const tokens = usage[kind] ?? 0;
			if (!(tokens > 0)) return null;
			return html`<div
				data-slot="${slotName}"
				class="${() => cn("flex justify-between gap-3", read(props.class))}"
			>
				<span class="text-muted-foreground">${slot(props.label ?? fallbackLabel)}</span>
				<span class="tabular-nums">${context.formatTokens(tokens)}</span>
			</div>`;
		}}`;
	});
}

/** The prompt's tokens. */
export const ContextInputUsage = usageRow(
	"context-input-usage",
	"inputTokens",
	"Input",
);

/** The reply's tokens. */
export const ContextOutputUsage = usageRow(
	"context-output-usage",
	"outputTokens",
	"Output",
);

/** The tokens spent thinking. */
export const ContextReasoningUsage = usageRow(
	"context-reasoning-usage",
	"reasoningTokens",
	"Reasoning",
);

/** The prompt's tokens read from the provider's cache. */
export const ContextCacheUsage = usageRow(
	"context-cache-usage",
	"cachedInputTokens",
	"Cache",
);

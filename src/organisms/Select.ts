/**
 * Select — choose one option from a list.
 *
 * A custom listbox, not a styled `<select>`. This is the one place nebula
 * gives up native behaviour, and the reason is that a `<select>` popup is
 * drawn by the operating system: its font, its colours and its checkmarks
 * cannot be styled at all, and options cannot contain anything but text. A
 * design system that can style every control except this one is not a design
 * system.
 *
 *   Select({ name: "plan", children: () => html`
 *     ${SelectTrigger({ children: SelectValue({ placeholder: "Pick one" }) })}
 *     ${SelectContent({ children: () => html`
 *       ${SelectGroup({ children: html`
 *         ${SelectLabel({ children: "Plans" })}
 *         ${SelectItem({ value: "free", children: "Free" })}
 *         ${SelectItem({ value: "pro", children: "Pro" })}
 *       ` })}
 *     ` })}
 *   ` })
 *
 * The items REGISTER themselves as they are built: what each one is called and
 * whether it is disabled, by value. WHICH options exist and in what order is
 * read from the mounted list, as Radix's collection reads it — so options built
 * in an accessor follow a signal:
 *
 *     SelectContent({ children: () => html`${() => roles().map((role) =>
 *       SelectItem({ value: role.id, children: role.name }))}` })
 *
 * Closed, the list is still mounted, outside the document, as Radix renders a
 * closed select's content into a DocumentFragment: the options exist, so the
 * trigger shows the chosen one's label and the keyboard can walk them. Focus
 * stays on the trigger and only `aria-activedescendant` moves, so the walk is
 * over those options, not over focusable elements.
 *
 * What a native `<select>` was doing for free, and all of which has to be put
 * back by hand:
 *
 * - `role="combobox"` on the trigger, `role="listbox"` on the panel,
 *   `role="option"` with `aria-selected` on each entry.
 * - `aria-activedescendant` rather than moving DOM focus — it is what lets a
 *   screen reader announce the highlighted option without the focus ring
 *   jumping.
 * - Type-ahead, arrows, Home/End, Enter and Escape.
 * - A hidden input, so the control still posts with a plain HTML form.
 *
 * The list opens over the trigger with the chosen option lying on it, as
 * Radix's default item-aligned position does, or beside it with
 * `position: "popper"`. Either way it stays on screen, so a hundred-option
 * list scrolls rather than running off it.
 *
 * Every `SelectItem` is built, as it registers by being built. A long list is
 * given as data to `SelectItems`, which builds only the options in view: the
 * select walks, seeks and picks all of them, built or not, and the list
 * scrolls to the one the keyboard reaches.
 */

import {
	component,
	createContext,
	each,
	effect,
	html,
	inject,
	memo,
	onMount,
	onUnmount,
	provide,
	render,
	signal,
	type TemplateResult,
	untrack,
} from "@c9up/aurora";
import type { Child, Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from "../lib/icons.js";
import { uid } from "../lib/id.js";
import { accessor, type Reactive, read, readOr } from "../lib/props.js";
import { controllable } from "../primitives/controllable.js";
import { isRightToLeft } from "../primitives/direction.js";
import type {
	Align,
	AutoPosition,
	Placement,
	Side,
} from "../primitives/floating.js";
import { floatingSurface } from "../primitives/floatingSurface.js";
import { focusSilently } from "../primitives/focusable.js";
import { slidUnderMouse } from "../primitives/layerSurface.js";
import { listLayer } from "../primitives/listLayer.js";
import { platform } from "../primitives/platform.js";
import {
	stickyFlowMargin,
	type VirtualList,
	virtualList,
} from "../primitives/virtualList.js";

/** Keys on `data-size` and `data-placeholder`, which the trigger writes. */
export const selectTriggerClasses =
	"flex w-fit items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-sm whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-placeholder:text-muted-foreground data-[size=default]:h-8 data-[size=sm]:h-7 data-[size=sm]:rounded-[min(var(--radius-md),10px)] *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-1.5 dark:bg-input/30 dark:hover:bg-input/50 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

/**
 * nova's content. The panel is its own scroll container, where Radix scrolls
 * a viewport inside it. In the popper position, `min-w-36` also takes the
 * trigger's width when that is wider, which Radix's viewport does with
 * `min-w-(--radix-select-trigger-width)`, and the popper's `translate-y-1`
 * nudge is the 4px `sideOffset`. In the item-aligned position the custom
 * properties are not written, so `max-h` and the anchor width fall away, as
 * Radix's `--radix-select-content-available-height` does there.
 */
export const selectContentClasses =
	"relative z-50 max-h-(--nebula-available-height) min-w-[max(--spacing(36),var(--nebula-anchor-width,0px))] origin-(--nebula-transform-origin) overflow-x-hidden overflow-y-auto rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-[align-trigger=true]:animate-none data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 motion-reduce:animate-none";

/**
 * An option is highlighted on `pointermove`, as in Radix, never on
 * `pointerenter`: the keyboard scrolls the list, and Chromium reports the
 * option that slides under a resting pointer as entered, which would take the
 * highlight back from the keyboard.
 */
/**
 * NAMED DEVIATION — `data-highlighted:` where nova writes `focus:`. Radix
 * moves DOM focus onto the highlighted option; here focus stays on the trigger
 * and only `aria-activedescendant` moves (see above), so the option carries
 * Radix's `data-highlighted` instead and the classes key on that.
 */
const itemClasses =
	"relative flex w-full cursor-default items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground not-data-[variant=destructive]:data-highlighted:**:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2";

const scrollButtonClasses =
	"z-10 flex cursor-default items-center justify-center bg-popover py-1 [&_svg:not([class*='size-'])]:size-4";

/** One registered option. Built by `SelectItem` as the parts are assembled. */
interface RegisteredItem {
	readonly value: string;
	readonly id: string;
	/** What type-ahead matches against. */
	readonly textValue: string;
	readonly disabled: boolean;
}

/**
 * The options of a `SelectItems`, built or not. Its block in a mounted list
 * carries `data-source` with this id, which is where its options sit among
 * the others.
 */
interface SelectSource {
	readonly id: string;
	items(): readonly RegisteredItem[];
	get(value: string): RegisteredItem | undefined;
	/** The panel opened: start reading the blocks mounted in it. */
	opened(panel: HTMLElement): void;
	/** Scroll the open list to the option, which builds it. */
	reveal(value: string): void;
}

interface RegisteredContent {
	readonly body: Child;
	readonly position: SelectPosition;
	readonly side: Side;
	readonly align: Align;
	readonly sideOffset: number;
	readonly class?: Reactive<string>;
}

interface SelectApi {
	/**
	 * The trigger's id: the one it was given, or one minted here. Claimed as the
	 * trigger is built, which is before anything that reads it — the anchor,
	 * the list's `aria-labelledby`, the focus return — first runs.
	 */
	claimTriggerId(id: string | undefined): string;
	/** The trigger's id, once claimed. */
	triggerId(): string;
	readonly listId: string;
	readonly open: () => boolean;
	readonly value: () => string | undefined;
	readonly active: () => string | undefined;
	readonly disabled: () => boolean;
	readonly invalid: () => boolean;
	readonly required: boolean;
	/** The label of the chosen option, for `SelectValue`. */
	readonly chosenLabel: () => string | undefined;
	/** This select's id for a value. Per instance: ids must be unique on a page. */
	itemId(value: string): string;
	toggle(): void;
	choose(value: string): void;
	setActive(value: string | undefined): void;
	onTriggerKeyDown(event: KeyboardEvent): void;
	registerItem(item: RegisteredItem): void;
	/**
	 * An option's element is in a mounted list; the returned function says it
	 * left. Counted, because the list can be mounted twice for a moment — the
	 * closing panel still fading out, the closed copy already in place.
	 */
	attachItem(value: string): () => void;
	registerContent(content: RegisteredContent): void;
	/** A `SelectItems` joins, for as long as the select lives. */
	registerSource(source: SelectSource): void;
	/**
	 * A block of a `SelectItems` is in a mounted list; the returned function
	 * says it left. Counted, as `attachItem`.
	 */
	attachSource(id: string): () => void;
}

const SelectContext = createContext<SelectApi>("Select");

export interface SelectProps {
	name?: string;
	value?: Reactive<string | undefined>;
	defaultValue?: string;
	disabled?: Reactive<boolean>;
	invalid?: Reactive<boolean>;
	required?: boolean;
	onValueChange?: (value: string) => void;
	class?: Reactive<string>;
	children?: Parts;
}

export const Select = component<SelectProps>((props) => {
	let triggerId = uid("select-trigger");
	const listId = uid("select-list");
	/** What each value's option is called, latest registration first. */
	const registry = new Map<string, RegisteredItem>();
	/** Moves whenever an option registers, so the chosen label follows. */
	const revision = signal(0);
	/** How many mounted lists hold each value's option. */
	const attached = new Map<string, number>();
	/** How many mounted lists hold each `SelectItems`' block. */
	const attachedSources = new Map<string, number>();
	/** Whether a list has been mounted at all — never, on the server. */
	let mountedOnce = false;
	// Untracked read: called while the accessor building an option runs, and
	// reading the counter there would make that accessor re-run on every change.
	const bump = (): void => {
		revision(untrack(() => revision()) + 1);
	};
	/** The open panel, once it has rendered. */
	let panel: HTMLElement | null = null;
	/** Where the list is mounted while closed — outside the document. */
	let closedHost: HTMLElement | null = null;
	/** Per instance, not per module: two selects may offer the same value. */
	const optionIds = new Map<string, string>();
	let content: RegisteredContent | undefined;
	const sources = new Set<SelectSource>();

	/** The option of a value, written as a part or given as data. */
	function find(value: string): RegisteredItem | undefined {
		const item = registry.get(value);
		if (item !== undefined) return item;
		for (const source of sources) {
			const found = source.get(value);
			if (found !== undefined) return found;
		}
		return undefined;
	}

	const open = signal(false);
	const selection = controllable<string | undefined>({
		value: props.value,
		initial: props.defaultValue,
		onChange: (next) => {
			if (next !== undefined) props.onValueChange?.(next);
		},
	});
	/** The option the keyboard is on. Distinct from the selected one. */
	const active = signal<string | undefined>(undefined);

	/**
	 * The options the list holds now, in its order. Read from the mounted list,
	 * which is what drops an option a signal removed and places one it added;
	 * before anything is mounted (on the server), in registration order.
	 */
	function items(): readonly RegisteredItem[] {
		if (platform().layers !== null) return laidOutItems();
		const root = open() && panel?.isConnected === true ? panel : closedHost;
		if (root === null) {
			const out = [...registry.values()];
			for (const source of sources) out.push(...source.items());
			return out;
		}
		const out: RegisteredItem[] = [];
		for (const element of root.querySelectorAll<HTMLElement>(
			"[data-slot=select-item], [data-slot=select-items]",
		)) {
			if (element.dataset.slot === "select-items") {
				// Every option of the block, built or not, where the block sits.
				for (const source of sources) {
					if (source.id === element.dataset.source) out.push(...source.items());
				}
				continue;
			}
			// Built by a block, which counted it already.
			if (element.closest("[data-slot=select-items]") !== null) continue;
			const item = registry.get(element.dataset.value ?? "");
			if (item !== undefined && item.id === element.id) out.push(item);
		}
		return out;
	}

	/** The same where there is no DOM, by where the options are laid out. */
	function laidOutItems(): readonly RegisteredItem[] {
		const byId = new Map<string, readonly RegisteredItem[]>();
		for (const item of registry.values()) {
			if (!mountedOnce || attached.has(item.value)) byId.set(item.id, [item]);
		}
		for (const source of sources) byId.set(source.id, source.items());
		const shown = platform().inOrder([...byId.keys()]);
		const order = shown.length > 0 ? shown : [...byId.keys()];
		return order.flatMap((id) => byId.get(id) ?? []);
	}

	const enabled = (): readonly RegisteredItem[] =>
		items().filter((item) => !item.disabled);

	function choose(value: string): void {
		selection.set(value);
		active(value);
		open(false);
		// Without a DOM, `listLayer` hands the focus back.
		if (platform().layers !== null) return;
		focusSilently(document.getElementById(triggerId));
	}

	/**
	 * Highlight an option from the keyboard, and scroll the open list to it: a
	 * `SelectItems` builds it there, and an option written as a part comes into
	 * view. The pointer highlights what it is already over, and calls
	 * `active` itself.
	 */
	function reach(value: string | undefined): void {
		active(value);
		if (platform().layers !== null) {
			// The focus is on the option there, which scrolls the list to it.
			const id = value === undefined ? undefined : find(value)?.id;
			if (id === undefined || !open()) return;
			build(value);
			platform().focus(id);
			return;
		}
		if (value === undefined || !open() || panel?.isConnected !== true) return;
		if (registry.has(value)) {
			const id = registry.get(value)?.id;
			if (id !== undefined) {
				panel
					.querySelector(`#${CSS.escape(id)}`)
					?.scrollIntoView({ block: "nearest" });
			}
			return;
		}
		// Every block that has it: only the one mounted in the panel scrolls.
		for (const source of sources) {
			if (source.get(value) !== undefined) source.reveal(value);
		}
	}

	/** Where there is no DOM: a source builds the option, and scrolls to it. */
	function build(value: string | undefined): void {
		if (value === undefined) return;
		for (const source of sources) {
			if (source.get(value) !== undefined) source.reveal(value);
		}
	}

	function moveActive(delta: number): void {
		const list = enabled();
		if (list.length === 0) return;
		const from = list.findIndex((item) => item.value === active());
		const next = from === -1 ? (delta > 0 ? 0 : list.length - 1) : from + delta;
		const clamped = Math.min(Math.max(next, 0), list.length - 1);
		const target = list[clamped];
		if (target !== undefined) reach(target.value);
	}

	/**
	 * Type-ahead over the registered options, not over elements.
	 *
	 * The shared primitive walks DOM nodes, which works for menus where focus
	 * moves. Here focus stays on the trigger and only `aria-activedescendant`
	 * moves, so the search runs over the registration list instead.
	 */
	let buffer = "";
	let bufferTimer: ReturnType<typeof setTimeout> | undefined;

	function seekByText(character: string): void {
		buffer += character.toLowerCase();
		if (bufferTimer !== undefined) clearTimeout(bufferTimer);
		bufferTimer = setTimeout(() => {
			buffer = "";
		}, 1000);

		const list = enabled();
		const from = list.findIndex((item) => item.value === active());
		for (let i = 1; i <= list.length; i += 1) {
			const item = list[(Math.max(from, 0) + i) % list.length];
			if (item === undefined) continue;
			if (item.textValue.toLowerCase().startsWith(buffer)) {
				reach(item.value);
				return;
			}
		}
	}

	onUnmount(() => {
		if (bufferTimer !== undefined) clearTimeout(bufferTimer);
	});

	function onTriggerKeyDown(event: KeyboardEvent): void {
		if (readOr(props.disabled, false)) return;

		if (!open()) {
			if (
				event.key === "ArrowDown" ||
				event.key === "Enter" ||
				event.key === " "
			) {
				event.preventDefault();
				active(selection.current() ?? enabled()[0]?.value);
				open(true);
			}
			return;
		}

		if (
			platform().layers !== null &&
			(event.key === "Escape" || event.key === "Tab")
		) {
			event.preventDefault();
			event.stopPropagation();
			open(false);
		} else if (event.key === "ArrowDown") {
			event.preventDefault();
			moveActive(1);
		} else if (event.key === "ArrowUp") {
			event.preventDefault();
			moveActive(-1);
		} else if (event.key === "Home") {
			event.preventDefault();
			reach(enabled()[0]?.value);
		} else if (event.key === "End") {
			event.preventDefault();
			const all = enabled();
			reach(all[all.length - 1]?.value);
		} else if (event.key === " " && buffer !== "") {
			// Radix's `isTypingAhead`: mid-search, a space is part of the text.
			event.preventDefault();
			seekByText(event.key);
		} else if (event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			const current = active();
			if (current !== undefined) choose(current);
		} else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey) {
			seekByText(event.key);
		}
	}

	provide<SelectApi>(SelectContext, {
		claimTriggerId(id) {
			if (id !== undefined) triggerId = id;
			return triggerId;
		},
		triggerId: () => triggerId,
		listId,
		open: () => open(),
		value: () => selection.current(),
		active: () => active(),
		disabled: () => readOr(props.disabled, false),
		invalid: () => read(props.invalid) === true,
		required: props.required === true,
		chosenLabel: () => {
			revision();
			const current = selection.current();
			if (current === undefined) return undefined;
			for (const source of sources) {
				// A block no list holds any more is not offered.
				if (mountedOnce && !attachedSources.has(source.id)) continue;
				const given = source.get(current);
				if (given !== undefined) return given.textValue;
			}
			// An option a signal removed keeps its registration, but not its
			// place in a list: its label must not stay on the trigger.
			if (mountedOnce && !attached.has(current)) return undefined;
			return registry.get(current)?.textValue;
		},
		itemId(value) {
			for (const source of sources) {
				const given = source.get(value);
				if (given !== undefined) return given.id;
			}
			let id = optionIds.get(value);
			if (id === undefined) {
				id = uid("select-item");
				optionIds.set(value, id);
			}
			return id;
		},
		toggle() {
			active(selection.current() ?? enabled()[0]?.value);
			open(!open());
		},
		choose,
		setActive: (value) => active(value),
		onTriggerKeyDown,
		registerItem(item) {
			registry.set(item.value, item);
			bump();
		},
		attachItem(value) {
			mountedOnce = true;
			attached.set(value, (attached.get(value) ?? 0) + 1);
			bump();
			return () => {
				const left = (attached.get(value) ?? 1) - 1;
				if (left > 0) attached.set(value, left);
				else attached.delete(value);
				bump();
			};
		},
		registerContent(registered) {
			content = registered;
		},
		registerSource(source) {
			sources.add(source);
			bump();
		},
		attachSource(id) {
			mountedOnce = true;
			attachedSources.set(id, (attachedSources.get(id) ?? 0) + 1);
			bump();
			return () => {
				const left = (attachedSources.get(id) ?? 1) - 1;
				if (left > 0) attachedSources.set(id, left);
				else attachedSources.delete(id);
				bump();
			};
		},
	});

	// Built HERE: every item registers during this call, in document order,
	// which is the order the arrows and type-ahead walk.
	const parts = props.children?.();

	if (content !== undefined) {
		const registered = content;
		const placement: Placement =
			registered.align === "center"
				? registered.side
				: `${registered.side}-${registered.align}`;
		const itemAligned = registered.position === "item-aligned";
		const wired = listLayer({
			triggerId,
			valueId: partId(triggerId, "value"),
			listId,
			open: () => open(),
			onClose: () => open(false),
			content: () =>
				renderList(registered, { listId, triggerId }, onTriggerKeyDown),
			chosen() {
				const current = active();
				const id = current === undefined ? undefined : find(current)?.id;
				return id === undefined
					? undefined
					: { id, textId: partId(id, "text") };
			},
			build: () => build(active()),
			...(itemAligned
				? {}
				: { beside: { placement, offset: registered.sideOffset } }),
		});
		if (wired) return renderSelect();
		floatingSurface({
			anchor: () => document.getElementById(triggerId),
			open: () => open(),
			onClose: () => open(false),
			placement,
			offset: registered.sideOffset,
			matchWidth: true,
			position: itemAligned
				? (trigger, list, wrapper) =>
						alignOverTrigger(trigger, list, wrapper, () => {
							const current = selection.current() ?? enabled()[0]?.value;
							const id = current === undefined ? undefined : find(current)?.id;
							return id === undefined
								? null
								: list.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
						})
				: undefined,
			// Focus never enters the panel — the listbox pattern keeps it on the
			// trigger — so nothing here traps or moves it.
			content: () => renderList(registered, { listId, triggerId }),
			onOpened: (element) => {
				panel = element;
				// Once laid out: an item-aligned list has no height of its own
				// before it is laid on the trigger, and a block reading it then
				// would build every option.
				for (const source of sources) source.opened(element);
				// Item-aligned has already scrolled the chosen option to the trigger.
				if (!itemAligned) scrollActiveIntoView(element);
			},
		});

		onMount(() => {
			let unmountClosed: (() => void) | null = null;
			const stop = effect(() => {
				if (open()) {
					unmountClosed?.();
					unmountClosed = null;
					closedHost = null;
					return;
				}
				if (unmountClosed !== null) return;
				const host = document.createElement("div");
				// Untracked: what the options read belongs to their own bindings,
				// not to this effect, which only follows `open`.
				unmountClosed = untrack(() => render(html`${registered.body}`, host));
				closedHost = host;
			});
			return () => {
				stop();
				unmountClosed?.();
			};
		});
	}

	/**
	 * Bring the highlighted option into view when the panel opens.
	 *
	 * Opening a two-hundred-option select on the one already chosen and showing
	 * the top of the list is the standard failure of a custom select.
	 */
	function scrollActiveIntoView(panel: HTMLElement): void {
		const current = active() ?? selection.current();
		if (current === undefined) return;
		if (!registry.has(current)) {
			for (const source of sources) {
				if (source.get(current) !== undefined) source.reveal(current);
			}
			return;
		}
		const id = registry.get(current)?.id;
		if (id === undefined) return;
		panel
			.querySelector(`#${CSS.escape(id)}`)
			?.scrollIntoView({ block: "nearest" });
	}

	// `contents`: Radix renders no box around the trigger, so a trigger given
	// `w-full` fills the select's parent, as shadcn's demo does.
	function renderSelect(): TemplateResult {
		return html`<div
		data-slot="select"
		class="${() => cn("contents", read(props.class))}"
	>${parts}<input
			type="hidden"
			name="${props.name}"
			.value="${() => selection.current() ?? ""}"
		/></div>`;
	}
	return renderSelect();
});

/** The id of a part `listLayer` measures. */
function partId(id: string, part: "text" | "value"): string {
	return `${id}-${part}`;
}

/**
 * What an option binds where there is no DOM: it takes the focus, and the
 * mouse is told by `mouseenter`. Nothing in a browser.
 */
function optionWithoutDom(id: () => string, onEnter: () => void) {
	if (platform().layers === null) return {};
	return {
		tabindex: "-1",
		textId: () => partId(id(), "text"),
		enter(event: unknown) {
			if (slidUnderMouse(event)) return;
			onEnter();
			platform().focus(id());
		},
	};
}

/**
 * `id`, `label`, `labelledBy` and `describedBy`, as on `Combobox`: upstream's
 * trigger takes every button prop, and these are the ones that name it — a
 * `FieldLabel` points its `for` at the `id`, and a `<label for>` names a
 * `<button>`. Without them the combobox's only name was the value it showed.
 */
export interface SelectTriggerProps {
	children?: Slot;
	size?: "default" | "sm";
	id?: string;
	/** Accessible name (`aria-label`), for a select no `<label>` names. */
	label?: Reactive<string | undefined>;
	/** Id(s) of the element(s) that name it (`aria-labelledby`). */
	labelledBy?: Reactive<string | undefined>;
	describedBy?: Reactive<string | undefined>;
	class?: Reactive<string>;
}

export const SelectTrigger = component<SelectTriggerProps>((props) => {
	const select = inject(SelectContext);
	return html`<button
		type="button"
		data-slot="select-trigger"
		id="${select.claimTriggerId(props.id)}"
		aria-label="${accessor(props.label, undefined)}"
		aria-labelledby="${accessor(props.labelledBy, undefined)}"
		aria-describedby="${accessor(props.describedBy, undefined)}"
		role="combobox"
		aria-haspopup="listbox"
		aria-expanded="${() => (select.open() ? "true" : "false")}"
		aria-controls="${() => (select.open() ? select.listId : undefined)}"
		aria-activedescendant="${() => activeDescendant(select)}"
		aria-invalid="${() => (select.invalid() ? "true" : undefined)}"
		aria-required="${select.required ? "true" : undefined}"
		data-size="${props.size ?? "default"}"
		data-state="${() => (select.open() ? "open" : "closed")}"
		data-placeholder="${() => (select.value() === undefined ? "" : undefined)}"
		?disabled="${() => select.disabled()}"
		class="${() => cn(selectTriggerClasses, read(props.class))}"
		@click="${() => select.toggle()}"
		@keydown="${(event: KeyboardEvent) => select.onTriggerKeyDown(event)}"
	>${slot(props.children)}${ChevronDownIcon({ class: "pointer-events-none size-4 text-muted-foreground" })}</button>`;
});

function activeDescendant(select: SelectApi): string | undefined {
	if (!select.open()) return undefined;
	const current = select.active();
	return current === undefined ? undefined : select.itemId(current);
}

export interface SelectValueProps {
	/** Shown until something is chosen. */
	placeholder?: string;
	class?: Reactive<string>;
}

/** The chosen option's text, or the placeholder. */
export const SelectValue = component<SelectValueProps>((props) => {
	const select = inject(SelectContext);
	return html`<span
		data-slot="select-value"
		id="${() => (platform().layers === null ? undefined : partId(select.triggerId(), "value"))}"
		class="${() => cn("truncate", read(props.class))}"
	>${() => select.chosenLabel() ?? props.placeholder ?? "Select…"}</span>`;
});

/**
 * `"item-aligned"` (the default, as nova's): the list opens over its trigger
 * with the chosen option, or the first one, lying exactly on it, like a
 * native menu. `"popper"`: it opens beside the trigger like a popover, and
 * `side`, `align` and `sideOffset` apply.
 */
export type SelectPosition = "item-aligned" | "popper";

export interface SelectContentProps {
	children?: Parts;
	position?: SelectPosition;
	side?: Side;
	align?: Align;
	sideOffset?: number;
	class?: Reactive<string>;
}

/**
 * The listbox.
 *
 * Renders nothing where it is written — the select portals it on open — and
 * builds its items HERE, during setup, which is both what puts them within
 * reach of the context and what fixes their order.
 */
export const SelectContent = component<SelectContentProps>((props) => {
	const select = inject(SelectContext);
	const body = props.children?.();
	select.registerContent({
		body,
		position: props.position ?? "item-aligned",
		side: props.side ?? "bottom",
		// nova passes `align = "center"` to Radix's content.
		align: props.align ?? "center",
		sideOffset: props.sideOffset ?? 4,
		class: props.class,
	});
	return html``;
});

export interface SelectGroupProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const SelectGroup = component<SelectGroupProps>(
	(props) => html`<div
		data-slot="select-group"
		role="group"
		class="${() => cn("scroll-my-1 p-1", read(props.class))}"
	>${slot(props.children)}</div>`,
);

export interface SelectLabelProps {
	children?: Slot;
	class?: Reactive<string>;
}

export const SelectLabel = component<SelectLabelProps>(
	(props) => html`<div
		data-slot="select-label"
		class="${() => cn("px-1.5 py-1 text-xs text-muted-foreground", read(props.class))}"
	>${slot(props.children)}</div>`,
);

export interface SelectItemProps {
	value: string;
	children?: Slot;
	/**
	 * What type-ahead matches against.
	 *
	 * Defaults to the children when they are a plain string. An item built from
	 * markup has no text a component can read before it is in the DOM, so one
	 * that wants type-ahead says so.
	 */
	textValue?: string;
	disabled?: boolean;
	class?: Reactive<string>;
}

export const SelectItem = component<SelectItemProps>((props) => {
	const select = inject(SelectContext);
	const id = select.itemId(props.value);
	const children = props.children;
	select.registerItem({
		value: props.value,
		id,
		textValue:
			props.textValue ??
			(typeof children === "string" ? children : props.value),
		disabled: props.disabled === true,
	});

	// On each mount, not once: the same option is mounted again every time the
	// list opens or closes, and unmounted when a signal drops it.
	onMount(() => select.attachItem(props.value));

	const chosen = (): boolean => select.value() === props.value;
	const bare = optionWithoutDom(
		() => id,
		() => {
			if (props.disabled !== true) select.setActive(props.value);
		},
	);
	return html`<div
		data-slot="select-item"
		id="${id}"
		role="option"
		data-value="${props.value}"
		aria-selected="${() => (chosen() ? "true" : "false")}"
		data-active="${() => (select.active() === props.value ? "" : undefined)}"
		data-highlighted="${() => (select.active() === props.value ? "" : undefined)}"
		data-state="${() => (chosen() ? "checked" : "unchecked")}"
		data-disabled="${props.disabled === true ? "" : undefined}"
		class="${() => cn(itemClasses, read(props.class))}"
		@click="${() => {
			if (props.disabled !== true) select.choose(props.value);
		}}"
		@pointermove="${() => {
			if (props.disabled !== true && select.active() !== props.value) {
				select.setActive(props.value);
			}
		}}"
		tabindex="${bare.tabindex}"
		@mouseenter="${props.disabled === true ? undefined : bare.enter}"
	><span
			data-slot="select-item-indicator"
			class="pointer-events-none absolute right-2 flex size-4 items-center justify-center"
		>${() => (chosen() ? CheckIcon({ class: "pointer-events-none" }) : null)}</span><span
			id="${bare.textId}"
			>${slot(children)}</span></div>`;
});

export interface SelectItemsProps<T> {
	/** The options, as data. An accessor or a signal to follow a list that changes. */
	items: Reactive<readonly T[]>;
	/** The option's value, unique in the select: what is chosen and posted. */
	value: (item: T) => string;
	/**
	 * What type-ahead matches, the trigger shows once chosen and, without
	 * `render`, the option shows. Default: the value.
	 */
	textValue?: (item: T) => string;
	/** Shown dimmed, skipped by the keyboard, and cannot be picked. */
	disabled?: (item: T) => boolean;
	/**
	 * The label the option sits under. Options that follow one another with
	 * the same label share it.
	 */
	group?: (item: T) => string | undefined;
	/** The option's content. Default: its `textValue`. */
	render?: (item: T) => Slot;
	/** An option's height before it is measured, in pixels. Default 28. */
	itemHeight?: number;
	class?: Reactive<string>;
}

interface ItemsLabelRow {
	readonly kind: "label";
	readonly key: string;
	readonly text: string;
}

interface ItemsOptionRow<T> {
	readonly kind: "option";
	readonly key: string;
	readonly data: T;
	readonly item: RegisteredItem;
}

type ItemsRow<T> = ItemsLabelRow | ItemsOptionRow<T>;

/** A row built, with its place in the list and, for a label, its group. */
interface BuiltRow<T> {
	readonly row: ItemsRow<T>;
	readonly index: number;
	/** A label's group length, and the margin that ends its wrapper. */
	readonly group: { readonly size: number; readonly margin: number };
}

/** What a `SelectItems` derives from its data, once per list it is given. */
interface ItemsData<T> {
	readonly list: readonly T[];
	readonly items: readonly RegisteredItem[];
	readonly byValue: ReadonlyMap<string, RegisteredItem>;
	/** The labels and the options, in the order they show. */
	readonly rows: readonly ItemsRow<T>[];
	/** The row of each value. */
	readonly rowOf: ReadonlyMap<string, number>;
	/** Where each option sits, from 1, for `aria-posinset`. */
	readonly place: ReadonlyMap<string, number>;
}

/** `SelectLabel`'s height: `py-1` around a `text-xs` line. */
const LABEL_HEIGHT = 24;

/**
 * A long list of options, given as data, inside `SelectContent`: only the
 * ones in view are built.
 *
 * The select walks, seeks and picks every option, built or not, and the
 * trigger shows the chosen one's label before the list ever opened. The
 * keyboard scrolls the list to the option it reaches, which builds it; the
 * list opens on the chosen option, laid on the trigger or scrolled to. The
 * options lie between two empty blocks that hold the height of those not
 * built, and each is measured once built.
 *
 * Generic, as `DataTable`, and a plain function rather than a component: the
 * select mounts its list twice — closed outside the document, and in the
 * panel — and each mount builds its own window, under one set of options.
 */
export function SelectItems<T>(props: SelectItemsProps<T>): TemplateResult {
	const select = inject(SelectContext);
	const sourceId = uid("select-items");
	/** Option ids by value, minted here: they hold while the list changes. */
	const ids = new Map<string, string>();
	const idOf = (value: string): string => {
		let id = ids.get(value);
		if (id === undefined) {
			id = `${sourceId}-${ids.size}`;
			ids.set(value, id);
		}
		return id;
	};

	// Derived on demand and kept while the list is the same: no memo, which
	// would be owned by whichever mount built it first and end with it.
	let cache: ItemsData<T> | undefined;
	function data(): ItemsData<T> {
		const list = read(props.items);
		if (cache !== undefined && cache.list === list) return cache;
		const items: RegisteredItem[] = [];
		const byValue = new Map<string, RegisteredItem>();
		const rows: ItemsRow<T>[] = [];
		const rowOf = new Map<string, number>();
		const place = new Map<string, number>();
		let label: string | undefined;
		for (const entry of list) {
			const value = props.value(entry);
			const item: RegisteredItem = {
				value,
				id: idOf(value),
				textValue: props.textValue?.(entry) ?? value,
				disabled: props.disabled?.(entry) === true,
			};
			const group = props.group?.(entry);
			if (group !== undefined && group !== label) {
				rows.push({ kind: "label", key: `label:${value}`, text: group });
			}
			label = group;
			items.push(item);
			byValue.set(value, item);
			rowOf.set(value, rows.length);
			place.set(value, items.length);
			rows.push({ kind: "option", key: `option:${value}`, data: entry, item });
		}
		cache = { list, items, byValue, rows, rowOf, place };
		return cache;
	}

	const blocks = new Set<{
		container: () => HTMLElement | null;
		list: VirtualList;
	}>();

	select.registerSource({
		id: sourceId,
		items: () => data().items,
		get: (value) => data().byValue.get(value),
		opened(panel) {
			for (const block of blocks) {
				const element = block.container();
				if (element !== null && panel.contains(element)) block.list.attach();
			}
		},
		reveal(value) {
			const { rows, rowOf } = data();
			const index = rowOf.get(value);
			if (index === undefined) return;
			// The first option of a group shows its label with it. A block not
			// attached — the closed copy — does nothing.
			const target =
				index > 0 && rows[index - 1]?.kind === "label" ? index - 1 : index;
			platform().layers?.reveal(sourceId, rows[target]?.key);
			for (const block of blocks) block.list.scrollToIndex(target);
		},
	});

	/** The options in view, where the platform is what tells them. */
	const lazily = component(() => {
		onMount(() => select.attachSource(sourceId));
		return html`<div id="${sourceId}">${each(
			() => data().rows,
			(row) => row.key,
			(row, index) => {
				let last = row();
				const now = () => {
					last = row();
					return last;
				};
				if (last.kind === "label") {
					return SelectLabel({
						children: () => {
							const label = now();
							return label.kind === "label" ? label.text : "";
						},
					});
				}
				let option: ItemsOptionRow<T> = last;
				// Scrolled away, the option takes the focus with it: the list
				// keeps the keyboard.
				return component(() => {
					onUnmount(() => {
						if (
							untrack(select.open) &&
							untrack(select.active) === option.item.value
						)
							platform().focus(select.listId);
					});
					return renderItemsOption(
						select,
						() => {
							const given = now();
							if (given.kind === "option") option = given;
							return option;
						},
						index,
						() => data(),
						props.render,
					);
				})();
			},
			{ lazy: { estimate: props.itemHeight ?? 28 } },
		)}</div>`;
	});

	const block = component(() => {
		const blockId = uid("select-items-block");
		let element: HTMLElement | null = null;
		const container = (): HTMLElement | null => {
			if (element === null || !element.isConnected) {
				element = document.getElementById(blockId);
			}
			return element;
		};
		const height = (index: number): number =>
			data().rows[index]?.kind === "label"
				? LABEL_HEIGHT
				: (props.itemHeight ?? 28);

		// The panel's first window holds the option it opens on: an item-aligned
		// list lays that option on the trigger before anything is measured.
		// Twice the window's height, centred on it, covers any place the panel
		// can take. The closed copy builds the first options only.
		let initialOffset = 0;
		let initialViewport = 0;
		if (untrack(() => select.open()) && typeof window !== "undefined") {
			const screen = window.innerHeight;
			const current = untrack(() => select.active() ?? select.value());
			const index =
				current === undefined ? undefined : data().rowOf.get(current);
			let start = 0;
			for (let row = 0; row < (index ?? 0); row++) start += height(row);
			initialOffset = Math.max(0, start - screen);
			initialViewport = screen * 2;
		}

		const windowed = virtualList({
			container,
			scrollElement: () =>
				container()?.closest<HTMLElement>("[data-slot=select-content]") ?? null,
			count: () => data().rows.length,
			size: height,
			measure: true,
			overscan: 5,
			initialOffset,
			initialViewport,
			getKey: (index) => data().rows[index]?.key ?? index,
			// A label stays at the top while its options scroll under it.
			sticky: (index) => data().rows[index]?.kind === "label",
		});
		const entry = { container, list: windowed };
		blocks.add(entry);
		onMount(() => select.attachSource(sourceId));
		onUnmount(() => {
			blocks.delete(entry);
			windowed.destroy();
		});

		const built = memo((): readonly BuiltRow<T>[] => {
			const all = data().rows;
			const items = windowed.items();
			const out: BuiltRow<T>[] = [];
			items.forEach((item, position) => {
				const row = all[item.index];
				if (row === undefined) return;
				out.push({
					row,
					index: item.index,
					group: {
						size: item.groupSize ?? item.size,
						margin: stickyFlowMargin(items, position),
					},
				});
			});
			return out;
		});
		const above = memo(() => windowed.items()[0]?.start ?? 0);
		const below = memo(() => {
			const last = windowed.items().at(-1);
			return last === undefined
				? 0
				: Math.max(0, windowed.totalSize() - last.start - last.size);
		});
		const spacer = (size: () => number) =>
			html`<div aria-hidden="true" .style="${() => `height:${size()}px`}"></div>`;

		return html`<div id="${blockId}">${() => (above() > 0 ? spacer(above) : null)}${each(
			built,
			(entry) => entry.row.key,
			(entry) => {
				const index = () => entry().index;
				const row = () => entry().row;
				// The key holds the kind: a row stays a label or an option, and
				// keeps its last value of that kind.
				const initial = row();
				if (initial.kind === "label") {
					let last: ItemsLabelRow = initial;
					return renderItemsLabel(
						() => {
							const now = row();
							if (now.kind === "label") last = now;
							return last;
						},
						index,
						() => entry().group,
					);
				}
				let last: ItemsOptionRow<T> = initial;
				return renderItemsOption(
					select,
					() => {
						const now = row();
						if (now.kind === "option") last = now;
						return last;
					},
					index,
					() => data(),
					props.render,
				);
			},
		)}${() => (below() > 0 ? spacer(below) : null)}</div>`;
	});

	// One block per mount: the accessor runs again each time the list is
	// mounted. `SelectGroup`'s padding, around the block the list measures.
	return html`<div
		data-slot="select-items"
		data-source="${sourceId}"
		role="presentation"
		class="${() => cn("scroll-my-1 p-1", read(props.class))}"
	>${() => (platform().layers === null ? block() : lazily())}</div>`;
}

/**
 * The label, `sticky` in a wrapper as long as its group: it stays at the top
 * while its options pass under it, and the next label pushes it out. Clicks
 * go through the wrapper to the options it lies over.
 */
function renderItemsLabel(
	label: () => ItemsLabelRow,
	index: () => number,
	group: () => { readonly size: number; readonly margin: number },
): TemplateResult {
	return html`<div
		data-slot="select-items-group"
		role="presentation"
		class="pointer-events-none relative z-10"
		.style="${() => `height:${group().size}px;margin-bottom:${group().margin}px`}"
	><div
		data-slot="select-items-label"
		role="presentation"
		data-index="${index}"
		class="pointer-events-auto sticky top-0 bg-popover px-1.5 py-1 text-xs text-muted-foreground"
	>${() => label().text}</div></div>`;
}

function renderItemsOption<T>(
	select: SelectApi,
	option: () => ItemsOptionRow<T>,
	index: () => number,
	data: () => ItemsData<T>,
	render: ((item: T) => Slot) | undefined,
): TemplateResult {
	const item = (): RegisteredItem => option().item;
	const chosen = (): boolean => select.value() === item().value;
	const active = (): boolean => select.active() === item().value;
	const bare = optionWithoutDom(
		() => item().id,
		() => {
			if (!item().disabled) select.setActive(item().value);
		},
	);
	return html`<div
		data-slot="select-item"
		id="${() => item().id}"
		role="option"
		data-index="${index}"
		data-value="${() => item().value}"
		aria-setsize="${() => data().items.length}"
		aria-posinset="${() => data().place.get(item().value)}"
		aria-selected="${() => (chosen() ? "true" : "false")}"
		aria-disabled="${() => (item().disabled ? "true" : undefined)}"
		data-active="${() => (active() ? "" : undefined)}"
		data-highlighted="${() => (active() ? "" : undefined)}"
		data-state="${() => (chosen() ? "checked" : "unchecked")}"
		data-disabled="${() => (item().disabled ? "" : undefined)}"
		class="${itemClasses}"
		@click="${() => {
			if (!item().disabled) select.choose(item().value);
		}}"
		@pointermove="${() => {
			if (!item().disabled && select.active() !== item().value) {
				select.setActive(item().value);
			}
		}}"
		tabindex="${bare.tabindex}"
		@mouseenter="${bare.enter}"
	><span
			data-slot="select-item-indicator"
			class="pointer-events-none absolute right-2 flex size-4 items-center justify-center"
		>${() => (chosen() ? CheckIcon({ class: "pointer-events-none" }) : null)}</span><span
			id="${bare.textId}"
			>${() => (render === undefined ? item().textValue : slot(render(option().data))())}</span></div>`;
}

export interface SelectSeparatorProps {
	class?: Reactive<string>;
}

export const SelectSeparator = component<SelectSeparatorProps>(
	(props) => html`<div
		data-slot="select-separator"
		role="separator"
		class="${() => cn("pointer-events-none -mx-1 my-1 h-px bg-border", read(props.class))}"
	></div>`,
);

export interface SelectScrollButtonProps {
	class?: Reactive<string>;
}

/**
 * Scroll affordances for a list taller than its panel.
 *
 * Upstream shows them because Radix's item-aligned position hides the native
 * scrollbar. The panel here scrolls natively, so these are an affordance
 * rather than the only way down — which is why they scroll while hovered and
 * need no keyboard equivalent.
 */
export const SelectScrollUpButton = component<SelectScrollButtonProps>(
	(props) => scrollButton("up", props),
);

export const SelectScrollDownButton = component<SelectScrollButtonProps>(
	(props) => scrollButton("down", props),
);

const SCROLL_STEP_PX = 24;

function scrollButton(
	direction: "up" | "down",
	props: SelectScrollButtonProps,
): TemplateResult {
	let timer: ReturnType<typeof setInterval> | undefined;
	function stop(): void {
		if (timer !== undefined) clearInterval(timer);
		timer = undefined;
	}
	function start(event: Event): void {
		stop();
		const target = event.currentTarget;
		if (!(target instanceof Element)) return;
		const panel = target.closest("[data-slot='select-content']");
		if (panel === null) return;
		timer = setInterval(() => {
			panel.scrollTop += direction === "up" ? -SCROLL_STEP_PX : SCROLL_STEP_PX;
		}, 50);
	}
	onUnmount(stop);
	return html`<div
		data-slot="${`select-scroll-${direction}-button`}"
		aria-hidden="true"
		class="${() => cn(scrollButtonClasses, read(props.class))}"
		@pointerenter="${start}"
		@pointerleave="${stop}"
	>${direction === "up" ? ChevronUpIcon() : ChevronDownIcon()}</div>`;
}

function renderList(
	registered: RegisteredContent,
	ids: { listId: string; triggerId: string },
	/** Where the focus is in the list: an app without a DOM. */
	onKeyDown?: (event: KeyboardEvent) => void,
): TemplateResult {
	return html`<div
		data-slot="select-content"
		data-align-trigger="${registered.position === "item-aligned" ? "true" : "false"}"
		data-position="${registered.position}"
		id="${ids.listId}"
		role="listbox"
		aria-labelledby="${ids.triggerId}"
		tabindex="${onKeyDown ? "-1" : undefined}"
		data-state="${onKeyDown ? "open" : undefined}"
		@keydown="${onKeyDown}"
		class="${cn(selectContentClasses, read(registered.class))}"
	>${registered.body}</div>`;
}

/** Radix's `CONTENT_MARGIN`: the gap kept to the viewport's edges. */
const CONTENT_MARGIN = 10;

/**
 * Radix's `SelectItemAlignedPosition`: lay the list over its trigger so the
 * chosen option's text sits exactly on the trigger's value text.
 *
 * The list's start edge is placed so the option's text lines up with the
 * value's, and clamped to the viewport's start edge. Vertically, the bare
 * wrapper reaches from the option's middle, laid on the trigger's middle, to
 * the bottom edge (or from the top edge when the list would overflow above),
 * and the list scrolls so the option is still on the trigger. The geometry
 * is Radix's line for line, with the panel as its own viewport.
 *
 * NAMED DEVIATION — Radix grows the wrapper as the list scrolls toward an
 * edge it had cut short (`shouldExpandOnScroll`). Here the cut list scrolls
 * natively inside the height it opened with.
 */
function alignOverTrigger(
	trigger: HTMLElement,
	list: HTMLElement,
	wrapper: HTMLElement,
	chosen: () => HTMLElement | null,
): AutoPosition {
	wrapper.style.position = "fixed";
	wrapper.style.display = "flex";
	wrapper.style.flexDirection = "column";
	list.style.boxSizing = "border-box";
	list.style.maxHeight = "100%";

	function update(): void {
		const item = chosen();
		const value = trigger.querySelector<HTMLElement>(
			"[data-slot=select-value]",
		);
		// The option's text: the last span, after the check indicator.
		const itemText = item?.lastElementChild;
		if (item === null || value === null || !(itemText instanceof HTMLElement)) {
			return;
		}
		const zIndex = getComputedStyle(list).zIndex;
		wrapper.style.zIndex = zIndex === "auto" ? "" : zIndex;

		const triggerRect = trigger.getBoundingClientRect();
		const listRect = list.getBoundingClientRect();
		const valueRect = value.getBoundingClientRect();
		const textRect = itemText.getBoundingClientRect();

		if (!isRightToLeft(trigger)) {
			const textOffset = textRect.left - listRect.left;
			const left = valueRect.left - textOffset;
			const leftDelta = triggerRect.left - left;
			const minWidth = triggerRect.width + leftDelta;
			const width = Math.max(minWidth, listRect.width);
			const rightEdge = window.innerWidth - CONTENT_MARGIN;
			wrapper.style.minWidth = `${minWidth}px`;
			wrapper.style.right = "";
			wrapper.style.left = `${clampBetween(left, CONTENT_MARGIN, Math.max(CONTENT_MARGIN, rightEdge - width))}px`;
		} else {
			const textOffset = listRect.right - textRect.right;
			const right = window.innerWidth - valueRect.right - textOffset;
			const rightDelta = window.innerWidth - triggerRect.right - right;
			const minWidth = triggerRect.width + rightDelta;
			const width = Math.max(minWidth, listRect.width);
			const leftEdge = window.innerWidth - CONTENT_MARGIN;
			wrapper.style.minWidth = `${minWidth}px`;
			wrapper.style.left = "";
			wrapper.style.right = `${clampBetween(right, CONTENT_MARGIN, Math.max(CONTENT_MARGIN, leftEdge - width))}px`;
		}

		const options = list.querySelectorAll<HTMLElement>(
			"[data-slot=select-item]:not([data-disabled])",
		);
		const availableHeight = window.innerHeight - CONTENT_MARGIN * 2;
		const style = getComputedStyle(list);
		const borderTop = Number.parseInt(style.borderTopWidth, 10) || 0;
		const paddingTop = Number.parseInt(style.paddingTop, 10) || 0;
		const borderBottom = Number.parseInt(style.borderBottomWidth, 10) || 0;
		const paddingBottom = Number.parseInt(style.paddingBottom, 10) || 0;
		// The panel is its own viewport: `scrollHeight` and an option's
		// `offsetTop` already count its padding, which Radix adds separately.
		const fullHeight = borderTop + list.scrollHeight + borderBottom;
		const minHeight = Math.min(item.offsetHeight * 5, fullHeight);

		const topEdgeToTriggerMiddle =
			triggerRect.top + triggerRect.height / 2 - CONTENT_MARGIN;
		const triggerMiddleToBottomEdge = availableHeight - topEdgeToTriggerMiddle;
		const itemHalfHeight = item.offsetHeight / 2;
		const listTopToItemMiddle = borderTop + item.offsetTop + itemHalfHeight;
		const itemMiddleToListBottom = fullHeight - listTopToItemMiddle;

		// An option of `SelectItems` says where it sits among all of them, the
		// ones not built included.
		const place = Number(item.getAttribute("aria-posinset") ?? Number.NaN);
		const size = Number(item.getAttribute("aria-setsize") ?? Number.NaN);
		const given = !Number.isNaN(place);

		if (listTopToItemMiddle <= topEdgeToTriggerMiddle) {
			const isLast = given
				? place === size
				: item === options[options.length - 1];
			wrapper.style.top = "";
			wrapper.style.bottom = "0px";
			const clamped = Math.max(
				triggerMiddleToBottomEdge,
				itemHalfHeight + (isLast ? paddingBottom : 0) + borderBottom,
			);
			wrapper.style.height = `${listTopToItemMiddle + clamped}px`;
		} else {
			const isFirst = given ? place === 1 : item === options[0];
			wrapper.style.bottom = "";
			wrapper.style.top = "0px";
			const clamped = Math.max(
				topEdgeToTriggerMiddle,
				borderTop + (isFirst ? paddingTop : 0) + itemHalfHeight,
			);
			wrapper.style.height = `${clamped + itemMiddleToListBottom}px`;
			list.scrollTop = listTopToItemMiddle - topEdgeToTriggerMiddle;
		}
		wrapper.style.margin = `${CONTENT_MARGIN}px 0`;
		wrapper.style.minHeight = `${minHeight}px`;
		wrapper.style.maxHeight = `${availableHeight}px`;
	}

	update();
	// Radix closes the select on resize; here it is laid on the trigger again.
	const onResize = (): void => update();
	window.addEventListener("resize", onResize);
	let stopped = false;
	return {
		update,
		stop(): void {
			if (stopped) return;
			stopped = true;
			window.removeEventListener("resize", onResize);
		},
	};
}

function clampBetween(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), max);
}

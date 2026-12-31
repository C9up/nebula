import { renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	Kanban,
	type KanbanCard,
	type KanbanChange,
	type KanbanProps,
	placeAtRank,
	placeOf,
	rankOf,
} from "../../src/organisms/Kanban.js";
import { edgeSpeed } from "../../src/primitives/heldDrag.js";
import { type Mounted, mount, portalContent, press, tick } from "./helpers.js";

const columns = [
	{ key: "todo", label: "To do" },
	{ key: "doing", label: "Doing" },
	{ key: "done", label: "Done" },
];
const start: readonly KanbanCard[] = [
	{ key: "a", column: "todo", title: "Alpha" },
	{ key: "b", column: "todo", title: "Beta", detail: "Tomorrow" },
	{ key: "c", column: "todo", title: "Gamma" },
	{ key: "d", column: "done", title: "Delta" },
];

describe("kanban places", () => {
	it("tells where a card is, by the card that follows", () => {
		expect(start.map((card) => placeOf(start, card).before)).toEqual([
			"b",
			"c",
			null,
			null,
		]);
	});

	it("ranks a place without counting the card that moves", () => {
		// "a" before "c": after "b" alone, once "a" is lifted.
		expect(rankOf(start, { column: "todo", before: "c" }, "a")).toBe(1);
		expect(rankOf(start, { column: "todo", before: null }, "a")).toBe(2);
		expect(rankOf(start, { column: "doing", before: null }, "a")).toBe(0);
	});

	it("puts a place at the end when the card it was before has left", () => {
		expect(rankOf(start, { column: "todo", before: "gone" }, "d")).toBe(3);
	});

	it("keeps a rank within the column", () => {
		const place = (rank: number) =>
			placeAtRank(start, "todo", rank, "a").before;
		expect([-1, 0, 1, 2, 9].map(place)).toEqual(["b", "b", "c", null, null]);
	});

	it("scrolls faster and faster near an end, and not at all in the middle", () => {
		expect(edgeSpeed(200, 0, 400)).toBe(0);
		expect(edgeSpeed(30, 0, 400)).toBeLessThan(0);
		expect(edgeSpeed(5, 0, 400)).toBeLessThan(edgeSpeed(30, 0, 400));
		expect(edgeSpeed(395, 0, 400)).toBeGreaterThan(edgeSpeed(370, 0, 400));
		expect(edgeSpeed(900, 0, 400)).toBe(edgeSpeed(400, 0, 400));
		expect(edgeSpeed(0, 0, 0)).toBe(0);
	});
});

describe("Kanban", () => {
	let mounted: Mounted | undefined;
	let changes: KanbanChange[] = [];
	const cards = signal<readonly KanbanCard[]>(start);

	beforeEach(() => {
		changes = [];
		cards(start);
	});
	afterEach(() => {
		mounted?.dispose();
		mounted = undefined;
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	/** What an application does with a move, when it accepts it. */
	const apply = ({ card, column, before }: KanbanChange): void => {
		const rest = cards().filter((c) => c.key !== card.key);
		const at = rest.findIndex((c) => c.key === before);
		const moved = { ...card, column };
		cards(
			at === -1
				? [...rest, moved]
				: [...rest.slice(0, at), moved, ...rest.slice(at)],
		);
	};
	const show = (props: Partial<KanbanProps> = {}): HTMLElement => {
		mounted = mount(
			Kanban({
				label: "Tasks",
				columns,
				cards,
				onMove: (change) => {
					changes.push(change);
				},
				...props,
			}),
		);
		return mounted.host;
	};
	const all = (slot: string): HTMLElement[] => [
		...(mounted?.host.querySelectorAll<HTMLElement>(`[data-slot="${slot}"]`) ??
			[]),
	];
	const one = (slot: string, key: string): HTMLElement => {
		const found = all(slot).find((e) => e.dataset.key === key);
		if (found === undefined) throw new Error(`no ${slot} ${key}`);
		return found;
	};
	const card = (key: string): HTMLElement => one("kanban-card", key);
	const type = (key: string, ...names: string[]): void => {
		for (const name of names) card(key).dispatchEvent(press(name));
	};
	const status = (): string =>
		mounted?.host.querySelector('[role="status"]')?.textContent ?? "";
	const summary = (): unknown[] =>
		changes.map((c) => [c.card.key, c.column, c.before, c.index]);
	const listed = (column: string): string[] =>
		[
			...one("kanban-column", column).querySelectorAll<HTMLElement>(
				'[data-slot="kanban-card"]',
			),
		].map((e) => e.dataset.key ?? "");

	it("draws the cards of each column in their order, and leaves out the others", () => {
		cards([...start, { key: "x", column: "elsewhere", title: "Lost" }]);
		show();
		expect(["todo", "doing", "done"].map(listed)).toEqual([
			["a", "b", "c"],
			[],
			["d"],
		]);
		expect(all("kanban-count").map((e) => e.textContent)).toEqual([
			"3",
			"0",
			"1",
		]);
		expect(one("kanban-end", "doing").textContent).toContain("No cards");
		expect(card("b").getAttribute("aria-label")).toBe("Beta, Tomorrow");
	});

	it("is a readable list before any script", () => {
		resetIds();
		const markup = renderToString(
			Kanban({ label: "Tasks", columns, cards: start, onMove: () => {} }),
		);
		for (const text of ["To do", "Alpha", "Tomorrow", "Delta"])
			expect(markup).toContain(text);
		expect(markup).not.toMatch(/\sstyle=/);
	});

	it("has one tab stop, and the arrows walk the cards", async () => {
		show();
		const tabbable = (): string[] =>
			all("kanban-card")
				.filter((e) => e.tabIndex === 0)
				.map((e) => e.dataset.key ?? "");
		expect(tabbable()).toEqual(["a"]);
		const steps: [string, string][] = [
			["ArrowDown", "b"],
			["End", "c"],
			// "Doing" is empty: the next column with cards.
			["ArrowRight", "d"],
			["ArrowLeft", "a"],
			["ArrowUp", "a"],
		];
		let at = "a";
		card(at).focus();
		for (const [key, expected] of steps) {
			type(at, key);
			await tick();
			expect(document.activeElement).toBe(card(expected));
			expect(tabbable()).toEqual([expected]);
			at = expected;
		}
		expect(changes).toEqual([]);
	});

	it("mirrors left and right in a right-to-left page", async () => {
		const host = show();
		host.dir = "rtl";
		host.style.direction = "rtl";
		card("a").focus();
		type("a", "ArrowLeft");
		await tick();
		expect(document.activeElement).toBe(card("d"));
	});

	it("moves a card with the keyboard, telling each step", () => {
		show();
		card("a").focus();
		type("a", " ");
		expect(status()).toContain("Alpha picked up");
		expect(card("a").getAttribute("aria-pressed")).toBe("true");
		type("a", "ArrowDown");
		expect(status()).toBe("Alpha: To do, 2 of 3.");
		expect(one("kanban-item", "c").dataset.drop).toBe("");
		type("a", "ArrowRight");
		expect(status()).toBe("Alpha: Doing, 1 of 1.");
		expect(one("kanban-end", "doing").dataset.drop).toBe("");
		expect(one("kanban-column", "doing").dataset.over).toBe("");
		expect(changes).toEqual([]);
		type("a", "Enter");
		expect(summary()).toEqual([["a", "doing", null, 0]]);
		expect(status()).toBe("Alpha moved to Doing.");
		// Nothing moved by itself: the caller has not agreed yet.
		expect(listed("todo")).toEqual(["a", "b", "c"]);
		expect(all("kanban-item").some((e) => e.dataset.drop === "")).toBe(false);
	});

	it("reorders within a column", () => {
		show({ onMove: apply });
		card("a").focus();
		type("a", " ", "ArrowDown", " ");
		expect(listed("todo")).toEqual(["b", "a", "c"]);
	});

	it("gives a rank that does not count the card itself", () => {
		show();
		card("a").focus();
		type("a", " ", "ArrowDown", "ArrowDown", "Enter");
		expect(changes).toEqual([
			{ card: start[0], column: "todo", before: null, index: 2 },
		]);
	});

	it("says nothing to the caller when a card lands where it was", () => {
		show();
		card("b").focus();
		type("b", " ", "ArrowRight", "ArrowLeft", "Enter");
		type("b", " ", "ArrowRight", "Escape");
		expect(changes).toEqual([]);
		expect(status()).toBe("Beta put back.");
		expect(card("b").getAttribute("aria-pressed")).toBeNull();
	});

	it("puts the card back when the focus leaves", () => {
		show();
		card("a").focus();
		type("a", " ", "ArrowRight");
		card("a").blur();
		expect(status()).toBe("Alpha put back.");
		expect(changes).toEqual([]);
	});

	it("keeps Escape from closing what is around the board", () => {
		const host = show();
		const outside = vi.fn();
		host.addEventListener("keydown", outside);
		card("a").focus();
		type("a", " ", "Escape");
		expect(outside).toHaveBeenCalledTimes(1);
		type("a", "Escape");
		expect(outside).toHaveBeenCalledTimes(2);
	});

	it("takes the focus along, at once or when the server has answered", async () => {
		show({ onMove: apply });
		card("a").focus();
		type("a", " ", "ArrowRight", "Enter");
		await tick();
		expect(listed("doing")).toEqual(["a"]);
		expect(document.activeElement).toBe(card("a"));

		mounted?.dispose();
		cards(start);
		show();
		card("b").focus();
		type("b", " ", "ArrowRight", "Enter");
		// Something else changes first.
		cards(cards().map((c) => (c.key === "d" ? { ...c, title: "New" } : c)));
		await tick();
		expect(document.activeElement).toBe(card("b"));
		for (const change of changes) apply(change);
		await tick();
		expect(listed("doing")).toEqual(["b"]);
		expect(document.activeElement).toBe(card("b"));
	});

	it("leaves the focus to a reader who went on to something else", async () => {
		const field = document.createElement("input");
		document.body.append(field);
		show();
		card("a").focus();
		type("a", " ", "ArrowRight", "Enter");
		field.focus();
		for (const change of changes) apply(change);
		await tick();
		field.blur();
		cards([...cards()]);
		await tick();
		expect(document.activeElement).toBe(document.body);
		field.remove();
	});

	it("passes over a column that refuses the card", () => {
		show({ canMove: (_card, column) => column.key !== "doing" });
		card("a").focus();
		type("a", " ", "ArrowRight", "Enter");
		expect(summary()).toEqual([["a", "done", "d", 0]]);
	});

	it("only offers the column when the order is not the reader's", () => {
		show({ reorder: false });
		card("a").focus();
		type("a", " ", "ArrowDown", "Enter");
		expect(changes).toEqual([]);
		type("a", " ", "ArrowRight");
		expect(status()).toBe("Alpha: Doing.");
		expect(one("kanban-column", "doing").dataset.over).toBe("");
		expect(one("kanban-end", "doing").dataset.drop).toBeUndefined();
		type("a", "ArrowRight", "Enter");
		expect(summary()).toEqual([["a", "done", null, 1]]);
	});

	it("moves a card through its menu, and gives it the focus", async () => {
		show({
			onMove: apply,
			canMove: (_card, column) => column.key !== "doing",
		});
		const trigger = one("kanban-item", "a").querySelector("button");
		expect(trigger?.getAttribute("aria-label")).toBe("Move Alpha");
		trigger?.click();
		await tick();
		const items = [
			...(portalContent()?.querySelectorAll<HTMLElement>('[role="menuitem"]') ??
				[]),
		];
		expect(items.map((e) => e.textContent?.trim())).toEqual(["Done"]);
		items[0]?.click();
		await tick();
		expect(listed("done")).toEqual(["d", "a"]);
		expect(document.activeElement).toBe(card("a"));
	});

	it("has no menu when it is turned off, or when a card cannot move", () => {
		show({ moveMenu: false });
		expect(mounted?.host.querySelector("button")).toBeNull();
		mounted?.dispose();
		cards([{ key: "a", column: "todo", title: "Alpha", movable: false }]);
		show();
		expect(mounted?.host.querySelector("button")).toBeNull();
		type("a", " ", "ArrowRight", "Enter");
		expect(changes).toEqual([]);
	});

	it("is not a button when nothing can be done with it", () => {
		show({ onMove: undefined });
		expect(card("a").getAttribute("role")).toBeNull();
		expect(card("a").getAttribute("tabindex")).toBeNull();
	});

	it("opens a card by a click or Enter", () => {
		const onActivate = vi.fn();
		show({ onActivate });
		card("a").click();
		type("b", "Enter");
		expect(onActivate.mock.calls.map(([c]) => c.key)).toEqual(["a", "b"]);
	});

	it("leaves the keys typed inside a card to what is in it", () => {
		const input = document.createElement("input");
		show({ renderCard: (c) => (c().key === "a" ? input : "") });
		input.dispatchEvent(press(" "));
		input.dispatchEvent(press("ArrowRight"));
		expect(status()).toBe("");
	});

	it("lets go of a card that someone else removed", () => {
		show();
		card("a").focus();
		type("a", " ", "ArrowRight");
		cards(start.slice(1));
		expect(one("kanban-column", "doing").dataset.over).toBeUndefined();
		cards(start);
		expect(card("a").dataset.held).toBeUndefined();
	});

	it("leaves the card to a finger that moves before the long press", () => {
		vi.useFakeTimers();
		show();
		const send = (target: EventTarget, name: string, clientY: number): void => {
			target.dispatchEvent(
				new PointerEvent(name, {
					bubbles: true,
					button: 0,
					clientY,
					isPrimary: true,
					pointerId: 7,
					pointerType: "touch",
				}),
			);
		};
		const isHeld = (): boolean => card("a").dataset.held === "";
		send(card("a"), "pointerdown", 0);
		send(window, "pointermove", 30);
		vi.advanceTimersByTime(1000);
		expect(isHeld()).toBe(false);
		send(window, "pointerup", 30);
		// A finger is never quite still.
		send(card("a"), "pointerdown", 0);
		send(window, "pointermove", 3);
		vi.advanceTimersByTime(1000);
		expect(isHeld()).toBe(true);
		send(window, "pointercancel", 3);
		expect(isHeld()).toBe(false);
		expect(changes).toEqual([]);
	});

	it("shows a count of its own when there are more cards than given", () => {
		show({ columns: [{ key: "todo", label: "To do", count: 240 }] });
		expect(all("kanban-count").map((e) => e.textContent)).toEqual(["240"]);
	});

	it("writes its words in another language", () => {
		show({
			labels: { empty: "Nothing yet", grabbed: "{title} taken." },
		});
		card("a").focus();
		type("a", " ");
		expect(status()).toBe("Alpha taken.");
		expect(one("kanban-end", "doing").textContent).toContain("Nothing yet");
	});
});

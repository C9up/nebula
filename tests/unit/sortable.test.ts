import { html, hydrate, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	moveItem,
	Sortable,
	type SortableChange,
	type SortableProps,
} from "../../src/organisms/Sortable.js";
import { disposeAll, mount, tick } from "./helpers.js";

interface Step {
	id: string;
	name: string;
}
const start: readonly Step[] = [
	{ id: "a", name: "Alpha" },
	{ id: "b", name: "Beta" },
	{ id: "c", name: "Gamma" },
];

const steps = signal<readonly Step[]>(start);
let changes: SortableChange<Step>[] = [];

beforeEach(() => {
	resetIds();
	steps(start);
	changes = [];
});
afterEach(disposeAll);

const list = (props: Partial<SortableProps<Step>> = {}) =>
	Sortable<Step>({
		label: "Steps",
		items: steps,
		itemKey: (step) => step.id,
		itemLabel: (step) => step.name,
		onMove: (change) => {
			changes.push(change);
			steps(moveItem(steps(), change.from, change.to));
		},
		...props,
	});

const handles = (host: Element): HTMLButtonElement[] => [
	...host.querySelectorAll<HTMLButtonElement>('[data-slot="sortable-handle"]'),
];
const handle = (host: Element, name: string): HTMLButtonElement => {
	const found = handles(host).find(
		(one) => one.getAttribute("aria-label") === `Move ${name}`,
	);
	if (found === undefined) throw new Error(`no handle for ${name}`);
	return found;
};
/** A key on that handle, whatever has the focus. */
const press = (on: HTMLElement, key: string): void => {
	on.focus();
	on.dispatchEvent(
		new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
	);
};
const order = (host: Element): (string | undefined)[] =>
	[...host.querySelectorAll('[data-slot="sortable-content"]')].map((one) =>
		one.textContent?.trim(),
	);
const said = (host: Element): string | undefined =>
	host.querySelector('[role="status"]')?.textContent?.trim();

describe("moveItem", () => {
	it("takes an item out and puts it at its new rank", () => {
		const letters = ["a", "b", "c", "d"];
		expect(moveItem(letters, 0, 2)).toEqual(["b", "c", "a", "d"]);
		expect(moveItem(letters, 3, 0)).toEqual(["d", "a", "b", "c"]);
		expect(letters).toEqual(["a", "b", "c", "d"]);
	});
});

describe("Sortable with the keyboard", () => {
	it("moves by one with the arrows, announces it and keeps the focus", async () => {
		const { host } = mount(list());
		handle(host, "Alpha").focus();
		press(handle(host, "Alpha"), "ArrowDown");
		await tick();
		expect(changes).toEqual([{ item: start[0], from: 0, to: 1 }]);
		expect(order(host)).toEqual(["Beta", "Alpha", "Gamma"]);
		expect(said(host)).toBe("Alpha: 2 of 3.");
		expect(document.activeElement).toBe(handle(host, "Alpha"));
	});

	it("moves twice in a row, each press from where the last one led", async () => {
		const { host } = mount(list());
		handle(host, "Alpha").focus();
		press(handle(host, "Alpha"), "ArrowDown");
		press(handle(host, "Alpha"), "ArrowDown");
		await tick();
		expect(order(host)).toEqual(["Beta", "Gamma", "Alpha"]);
		expect(said(host)).toBe("Alpha: 3 of 3.");
		expect(document.activeElement).toBe(handle(host, "Alpha"));
	});

	it("reaches the ends with Home and End, and stops there without a word", async () => {
		const { host } = mount(list());
		press(handle(host, "Beta"), "End");
		await tick();
		expect(order(host)).toEqual(["Alpha", "Gamma", "Beta"]);
		press(handle(host, "Beta"), "Home");
		await tick();
		expect(order(host)).toEqual(["Beta", "Alpha", "Gamma"]);
		press(handle(host, "Beta"), "ArrowUp");
		press(handle(host, "Beta"), "Home");
		await tick();
		expect(changes).toHaveLength(2);
		expect(said(host)).toBe("Beta: 1 of 3.");
	});

	it("leaves a shortcut with a modifier to the page", () => {
		const { host } = mount(list());
		const event = new KeyboardEvent("keydown", {
			key: "ArrowDown",
			altKey: true,
			bubbles: true,
			cancelable: true,
		});
		handle(host, "Alpha").dispatchEvent(event);
		expect(event.defaultPrevented).toBe(false);
		expect(changes).toEqual([]);
	});

	it("moves nothing once disabled", () => {
		const disabled = signal(false);
		const { host } = mount(list({ disabled }));
		disabled(true);
		expect(handles(host).every((one) => one.disabled)).toBe(true);
		press(handle(host, "Alpha"), "ArrowDown");
		expect(changes).toEqual([]);
	});
});

describe("Sortable is controlled", () => {
	it("says nothing of a move that is refused", async () => {
		const onMove = vi.fn();
		const { host } = mount(list({ onMove }));
		press(handle(host, "Alpha"), "ArrowDown");
		await tick();
		expect(onMove).toHaveBeenCalledOnce();
		expect(order(host)).toEqual(["Alpha", "Beta", "Gamma"]);
		expect(said(host)).toBe("");
	});

	it("announces a move that a server agrees to later, and gives the focus back", async () => {
		const { host } = mount(list({ onMove: () => {} }));
		handle(host, "Alpha").focus();
		press(handle(host, "Alpha"), "ArrowDown");
		await tick();
		expect(said(host)).toBe("");
		steps(moveItem(start, 0, 1));
		await tick();
		expect(said(host)).toBe("Alpha: 2 of 3.");
		expect(document.activeElement).toBe(handle(host, "Alpha"));
	});

	it("does not take the focus back from someone who went on", async () => {
		const { host } = mount(list({ onMove: () => {} }));
		const elsewhere = document.createElement("input");
		document.body.append(elsewhere);
		press(handle(host, "Alpha"), "ArrowDown");
		elsewhere.focus();
		steps(moveItem(start, 0, 1));
		await tick();
		expect(document.activeElement).toBe(elsewhere);
		elsewhere.remove();
	});

	it("follows items that come, go and change their name", async () => {
		const { host } = mount(list());
		steps([
			{ id: "c", name: "Gamma ray" },
			{ id: "d", name: "Delta" },
		]);
		await tick();
		expect(order(host)).toEqual(["Gamma ray", "Delta"]);
		press(handle(host, "Delta"), "ArrowUp");
		await tick();
		expect(said(host)).toBe("Delta: 1 of 2.");
	});
});

describe("Sortable's markup", () => {
	it("is a named list whose handles say what they are for", () => {
		const { host } = mount(list());
		const ul = host.querySelector("ul");
		expect(ul?.getAttribute("aria-label")).toBe("Steps");
		expect(ul?.querySelectorAll("li:not([role=presentation])")).toHaveLength(3);
		const hint = handle(host, "Alpha").getAttribute("aria-describedby");
		expect(document.getElementById(hint ?? "")?.textContent).toMatch(/Arrow/);
	});

	it("takes other words, and draws a row as the caller wants", async () => {
		const { host } = mount(
			list({
				labels: {
					handle: "Déplacer {label}",
					moved: "{label} : {position} sur {count}",
				},
				renderItem: (step) => html`* ${() => step().name}`,
			}),
		);
		expect(order(host)[0]).toBe("* Alpha");
		const [first] = handles(host);
		if (first === undefined) throw new Error("no handle");
		expect(first.getAttribute("aria-label")).toBe("Déplacer Alpha");
		press(first, "ArrowDown");
		await tick();
		expect(said(host)).toBe("Alpha : 2 sur 3");
	});

	it("reads on the server, and moves once hydrated", async () => {
		const page = await renderToString(list());
		expect(page).toContain("Alpha");
		expect(page).not.toContain("style=");
		const host = document.createElement("div");
		host.innerHTML = page;
		document.body.append(host);
		resetIds();
		const stop = hydrate(host, () => list());
		press(handle(host, "Gamma"), "ArrowUp");
		await tick();
		expect(order(host)).toEqual(["Alpha", "Gamma", "Beta"]);
		stop();
		host.remove();
	});

	it("starts again after it was taken away", async () => {
		mount(list()).dispose();
		const { host } = mount(list());
		press(handle(host, "Alpha"), "ArrowDown");
		await tick();
		expect(order(host)).toEqual(["Beta", "Alpha", "Gamma"]);
	});
});

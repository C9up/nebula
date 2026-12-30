/**
 * The virtualized lists on a page the server rendered, in Chromium, with ids
 * that differ between server and browser. Their elements are reached through
 * refs, so each measures right once hydrated, answers the keyboard, and leaves
 * no listener on the window or the document once unmounted.
 */

import "../../nebula.css";
import {
	component,
	html,
	hydrate,
	onMount,
	ref,
	renderToString,
} from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { uid } from "../../src/lib/id.js";
import { CommitGraph } from "../../src/organisms/CommitGraph.js";
import { DataTable } from "../../src/organisms/DataTable.js";
import { DiffView } from "../../src/organisms/DiffView.js";
import {
	FileTree,
	FileTreeFile,
	FileTreeFolder,
} from "../../src/organisms/FileTree.js";
import { LogView } from "../../src/organisms/LogView.js";
import {
	MessageScroller,
	MessageScrollerContent,
	MessageScrollerItem,
	MessageScrollerItems,
	MessageScrollerProvider,
	MessageScrollerViewport,
} from "../../src/organisms/MessageScroller.js";
import { Terminal } from "../../src/organisms/Terminal.js";
import { Tree } from "../../src/organisms/Tree.js";
import { VirtualGrid } from "../../src/organisms/VirtualGrid.js";
import { virtualList } from "../../src/primitives/virtualList.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;
/** Listeners on the window and the document not removed yet. */
let listening: { target: EventTarget; type: string; listener: unknown }[] = [];
const errors: string[] = [];
const onError = (event: ErrorEvent): void => {
	errors.push(event.message);
};

beforeEach(() => {
	host = document.createElement("div");
	host.style.width = "900px";
	document.body.appendChild(host);
	errors.length = 0;
	window.addEventListener("error", onError);
});

afterEach(() => {
	dispose?.();
	dispose = undefined;
	vi.restoreAllMocks();
	host.remove();
	window.removeEventListener("error", onError);
});

function watchListeners(): void {
	listening = [];
	const targets: EventTarget[] = [window, document];
	for (const target of targets) {
		const add = target.addEventListener.bind(target);
		const remove = target.removeEventListener.bind(target);
		vi.spyOn(target, "addEventListener").mockImplementation(
			(type, listener, options) => {
				listening.push({ target, type, listener });
				add(type, listener, options);
			},
		);
		vi.spyOn(target, "removeEventListener").mockImplementation(
			(type, listener, options) => {
				listening = listening.filter(
					(entry) =>
						entry.target !== target ||
						entry.type !== type ||
						entry.listener !== listener,
				);
				remove(type, listener, options);
			},
		);
	}
}

const frame = () =>
	new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function settle(frames = 6): Promise<void> {
	for (let i = 0; i < frames; i++) await frame();
}

/** Render on the server with ids shifted, then hydrate in the browser. */
async function hydrated(view: () => unknown): Promise<void> {
	let server = true;
	const Page = component(() => {
		// The server mints ids the browser will not.
		if (server) for (let i = 0; i < 20; i++) uid("shift");
		return html`<div>${view()}</div>`;
	});
	host.innerHTML = renderToString(Page());
	server = false;
	watchListeners();
	dispose = hydrate(host, Page);
	await settle();
}

async function unmounted(): Promise<void> {
	dispose?.();
	dispose = undefined;
	await settle();
	expect(listening.map((entry) => entry.type)).toEqual([]);
	expect(errors).toEqual([]);
}

function find(selector: string): HTMLElement {
	const found = host.querySelector<HTMLElement>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

const atEnd = (box: HTMLElement): boolean =>
	box.scrollHeight - box.scrollTop - box.clientHeight <= 2;

/** The element `aria-activedescendant` names, which must exist. */
function descendant(owner: HTMLElement): HTMLElement {
	const id = owner.getAttribute("aria-activedescendant");
	const found = id === null ? null : document.getElementById(id);
	if (found === null) throw new Error(`no element "${id}"`);
	return found;
}

const names = Array.from({ length: 500 }, (_, index) => `Entry ${index}`);

describe("hydrated virtualized lists", () => {
	it("LogView opens at the end and follows the scroll", async () => {
		await hydrated(() => LogView({ lines: names }));
		const box = find("[data-slot=log-view] [role=region]");
		expect(box.scrollHeight).toBeGreaterThan(5000);
		expect(atEnd(box)).toBe(true);
		expect(box.textContent).toContain("Entry 499");
		box.scrollTop = 0;
		await vi.waitFor(() => expect(find("[data-slot=log-jump]")).toBeDefined());
		await unmounted();
	});

	it("DiffView builds the rows of its viewport", async () => {
		const before = names.join("\n");
		const after = names.map((name) => `${name}!`).join("\n");
		await hydrated(() => DiffView({ before, after }));
		const box = find("[role=table]");
		const rows = host.querySelectorAll("[data-slot=diff-row], [role=row]");
		expect(rows.length).toBeGreaterThan(10);
		expect(rows.length).toBeLessThan(100);
		expect(box.closest("[data-slot=diff-view]")).not.toBeNull();
		await unmounted();
	});

	it("VirtualGrid reads its columns and reaches the last cell", async () => {
		await hydrated(() =>
			VirtualGrid({ items: names, render: (name) => name, rowHeight: 40 }),
		);
		const grid = find("[role=grid]");
		expect(grid.getAttribute("aria-colcount")).toBe("4");
		grid.focus();
		await userEvent.keyboard("{Control>}{End}{/Control}");
		await settle();
		expect(descendant(grid).textContent).toBe("Entry 499");
		await unmounted();
	});

	it("CommitGraph moves its active option to the end", async () => {
		await hydrated(() =>
			CommitGraph({
				rows: names,
				commit: (name) => ({ id: name, parents: [] }),
				columns: [{ key: "name", header: "Name", cell: (name) => name }],
			}),
		);
		const list = find("[role=listbox]");
		list.focus();
		await userEvent.keyboard("{End}");
		await settle();
		expect(descendant(list).textContent).toContain("Entry 499");
		await unmounted();
	});

	it("Tree moves its active row to the end", async () => {
		await hydrated(() => Tree({ items: names, itemId: (name) => name }));
		const tree = find("[role=tree]");
		tree.focus();
		await userEvent.keyboard("{End}");
		await settle();
		expect(descendant(tree).textContent).toContain("Entry 499");
		// A typed letter starts the typeahead's delay, which unmounting ends.
		await userEvent.keyboard("e");
		await unmounted();
	});

	it("DataTable builds its window and sets the pinned offsets", async () => {
		await hydrated(() =>
			DataTable<string>({
				columns: [
					{ key: "name", header: "Name", cell: (name) => name, pin: "left" },
					{ key: "again", header: "Again", cell: (name) => name, pin: "left" },
				],
				rows: names,
				rowKey: (name) => name,
				virtual: true,
				scrollClass: "max-h-72",
			}),
		);
		const table = find("table");
		await vi.waitFor(() =>
			expect(table.style.getPropertyValue("--pin-l-1")).not.toBe(""),
		);
		const box = find("[data-slot=table-container]");
		box.scrollTop = box.scrollHeight;
		await settle();
		expect(table.textContent).toContain("Entry 499");
		await unmounted();
	});

	it("MessageScroller opens at the end, built and given messages", async () => {
		await hydrated(
			() =>
				html`<div style="height:300px">${MessageScrollerProvider({
					autoScroll: true,
					children: () =>
						MessageScroller({
							children: () =>
								MessageScrollerViewport({
									children: MessageScrollerContent({
										children: () =>
											html`${MessageScrollerItems<string>({
												items: names,
												messageId: (name) => name,
												render: (name) => () => name(),
											})}${MessageScrollerItem({
												messageId: "last",
												children: "The end",
											})}`,
									}),
								}),
						}),
				})}</div>`,
		);
		const box = find("[data-slot=message-scroller-viewport]");
		await vi.waitFor(() => expect(atEnd(box)).toBe(true));
		expect(box.textContent).toContain("Entry 499");
		await unmounted();
	});

	it("a list scrolled by the window ends its listeners", async () => {
		const Probe = component(() => {
			const box = ref<HTMLElement>();
			const list = virtualList({
				container: () => box(),
				scrollElement: () => window,
				count: 100,
				size: 20,
			});
			onMount(() => list.attach());
			// No `destroy()`: what aurora ends is what is asserted.
			return html`<div ref=${box}></div>`;
		});
		await hydrated(() => Probe());
		expect(listening.map((entry) => entry.type)).toEqual(
			expect.arrayContaining(["scroll", "resize"]),
		);
		await unmounted();
	});

	it("FileTree moves the focus with the arrows", async () => {
		await hydrated(() =>
			FileTree({
				defaultExpanded: new Set(["app"]),
				children: () => [
					FileTreeFolder({
						path: "app",
						name: "app",
						children: () => [FileTreeFile({ path: "app/a.ts", name: "a.ts" })],
					}),
				],
			}),
		);
		find("[data-slot=file-tree-folder]").focus();
		await userEvent.keyboard("{ArrowDown}");
		expect(document.activeElement).toBe(find("[data-slot=file-tree-file]"));
		await unmounted();
	});

	it("Terminal keeps the end of its output in view", async () => {
		await hydrated(() =>
			Terminal({ output: names.join("\n"), defaultOpen: true }),
		);
		const code = find("pre");
		expect(code.scrollHeight).toBeGreaterThan(code.clientHeight);
		await vi.waitFor(() => expect(atEnd(code)).toBe(true));
		await unmounted();
	});
});

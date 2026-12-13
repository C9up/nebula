/**
 * Tree in Chromium: 100,000 open nodes, of which only the rows in view are
 * built; the keyboard scrolls the active row into view; End reaches the last
 * node and a branch closed far down shrinks the list.
 */

import "../../nebula.css";
import { render } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Tree } from "../../src/organisms/Tree.js";

interface Entry {
	id: string;
	name: string;
	children?: Entry[];
}

const roots: Entry[] = Array.from({ length: 100 }, (_, folder) => ({
	id: `f${folder}`,
	name: `Folder ${folder}`,
	children: Array.from({ length: 999 }, (_, file) => ({
		id: `f${folder}/${file}`,
		name: `File ${folder}.${file}`,
	})),
}));

let host: HTMLElement;
const cleanups: (() => void)[] = [];
const errors: string[] = [];
const onError = (event: ErrorEvent): void => {
	errors.push(event.message);
};

beforeEach(() => {
	host = document.createElement("div");
	host.style.width = "400px";
	document.body.appendChild(host);
	errors.length = 0;
	window.addEventListener("error", onError);
});

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
	window.removeEventListener("error", onError);
});

const frame = () =>
	new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function settle(frames = 4): Promise<void> {
	for (let i = 0; i < frames; i++) await frame();
}

function mountTree(onAction?: (entry: Entry) => void): HTMLElement {
	cleanups.push(
		render(
			Tree<Entry>({
				items: roots,
				itemId: (entry) => entry.id,
				childrenOf: (entry) => entry.children,
				textValue: (entry) => entry.name,
				defaultExpanded: new Set(roots.map((root) => root.id)),
				onAction,
			}),
			host,
		),
	);
	const tree = host.querySelector<HTMLElement>("[role=tree]");
	if (tree === null) throw new Error("no tree");
	return tree;
}

const rows = (): HTMLElement[] => [
	...host.querySelectorAll<HTMLElement>("[role=treeitem]"),
];

function activeRow(tree: HTMLElement): HTMLElement | null {
	const id = tree.getAttribute("aria-activedescendant");
	return id === null ? null : document.getElementById(id);
}

async function press(tree: HTMLElement, key: string): Promise<void> {
	tree.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
	await settle(3);
}

function inView(tree: HTMLElement, row: HTMLElement | null): boolean {
	if (row === null) return false;
	const box = tree.getBoundingClientRect();
	const rect = row.getBoundingClientRect();
	return rect.top >= box.top - 0.5 && rect.bottom <= box.bottom + 0.5;
}

describe("Tree in a browser", () => {
	it("builds fewer than 50 of 100,000 open nodes, wherever it scrolls", async () => {
		const tree = mountTree();
		await settle(6);
		// 100 folders and 99,900 files, and the list's padding.
		expect(tree.scrollHeight).toBe(100_000 * 32 + 8);
		expect(rows().length).toBeLessThan(50);
		for (const offset of [0, 1_234_567, tree.scrollHeight]) {
			tree.scrollTop = offset;
			await settle(4);
			const box = tree.getBoundingClientRect();
			const built = rows().map((row) => row.getBoundingClientRect());
			expect(built.some((rect) => rect.top <= box.top + 4.5)).toBe(true);
			expect(built.some((rect) => rect.bottom >= box.bottom - 4.5)).toBe(true);
			expect(rows().length).toBeLessThan(50);
		}
		expect(errors).toEqual([]);
	});

	it("keeps the active row in view as the keyboard moves it", async () => {
		const tree = mountTree();
		await settle(6);
		tree.focus();
		await settle(2);
		expect(activeRow(tree)?.textContent).toContain("Folder 0");
		for (let step = 0; step < 30; step++) await press(tree, "ArrowDown");
		expect(activeRow(tree)?.textContent).toContain("File 0.29");
		expect(inView(tree, activeRow(tree))).toBe(true);
		await press(tree, "End");
		expect(activeRow(tree)?.textContent).toContain("File 99.998");
		expect(activeRow(tree)?.getAttribute("aria-posinset")).toBe("999");
		expect(inView(tree, activeRow(tree))).toBe(true);
		// Left goes up to the folder, a second Left closes it.
		await press(tree, "ArrowLeft");
		expect(activeRow(tree)?.textContent).toContain("Folder 99");
		const before = tree.scrollHeight;
		await press(tree, "ArrowLeft");
		expect(tree.scrollHeight).toBe(before - 999 * 32);
		expect(inView(tree, activeRow(tree))).toBe(true);
		await press(tree, "PageUp");
		expect(inView(tree, activeRow(tree))).toBe(true);
		expect(rows().length).toBeLessThan(50);
		expect(errors).toEqual([]);
	});

	it("names no row scrolled out of the built ones, and keeps the active row", async () => {
		const acted: string[] = [];
		const tree = mountTree((entry) => acted.push(entry.name));
		await settle(6);
		tree.focus();
		await settle(2);
		for (let step = 0; step < 3; step++) await press(tree, "ArrowDown");
		const id = tree.getAttribute("aria-activedescendant");
		expect(activeRow(tree)?.textContent).toContain("File 0.2");

		// The wheel takes the active row far out of the built ones.
		tree.scrollTop = 1_234_567;
		await settle(4);
		expect(document.getElementById(id ?? "")).toBeNull();
		expect(tree.hasAttribute("aria-activedescendant")).toBe(false);

		await press(tree, "Enter");
		expect(acted).toEqual(["File 0.2"]);
		// The next key goes on from it, back into view and named.
		await press(tree, "ArrowDown");
		expect(activeRow(tree)?.textContent).toContain("File 0.3");
		expect(inView(tree, activeRow(tree))).toBe(true);
		expect(errors).toEqual([]);
	});
});

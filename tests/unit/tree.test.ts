/**
 * Tree, in jsdom and on the server: the flattened rows, the keyboard of the
 * WAI-ARIA tree pattern, selection, children that load, and what the server
 * sends. Scrolling 100,000 open nodes is in `tests/browser/tree.test.ts`.
 */

import { html, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import { flattenTree, Tree, type TreeProps } from "../../src/organisms/Tree.js";
import { mount, press, tick } from "./helpers.js";

interface Entry {
	id: string;
	name: string;
	children?: Entry[];
}

const files: Entry[] = [
	{
		id: "src",
		name: "src",
		children: [
			{
				id: "src/app",
				name: "app",
				children: [{ id: "src/app/page.ts", name: "page.ts" }],
			},
			{
				id: "src/lib",
				name: "lib",
				children: [{ id: "src/lib/a.ts", name: "a.ts" }],
			},
			{ id: "src/index.ts", name: "index.ts" },
		],
	},
	{ id: "docs", name: "docs", children: [{ id: "docs/a.md", name: "a.md" }] },
	{ id: "readme", name: "README.md" },
];

function tree(extra: Partial<TreeProps<Entry>> = {}) {
	return Tree<Entry>({
		items: files,
		itemId: (entry) => entry.id,
		childrenOf: (entry) => entry.children,
		textValue: (entry) => entry.name,
		label: "Files",
		...extra,
	});
}

const rows = (host: HTMLElement): HTMLElement[] => [
	...host.querySelectorAll<HTMLElement>("[role=treeitem]"),
];

const names = (host: HTMLElement): string[] =>
	rows(host).map((row) => row.textContent?.trim() ?? "");

function treeOf(host: HTMLElement): HTMLElement {
	const element = host.querySelector<HTMLElement>("[role=tree]");
	if (element === null) throw new Error("no tree");
	return element;
}

/** The name of the row `aria-activedescendant` points at. */
function active(host: HTMLElement): string | undefined {
	const id = treeOf(host).getAttribute("aria-activedescendant");
	if (id === null) return undefined;
	return document.getElementById(id)?.textContent?.trim();
}

async function key(host: HTMLElement, name: string, init = {}): Promise<void> {
	treeOf(host).dispatchEvent(press(name, init));
	await tick();
}

afterEach(() => {
	document.body.innerHTML = "";
	document.documentElement.removeAttribute("dir");
});

describe("flattenTree", () => {
	it("lists the roots and the children of the open branches, depth first", () => {
		const flat = flattenTree(files, {
			itemId: (entry) => entry.id,
			childrenOf: (entry) => entry.children,
			isBranch: (entry) => (entry.children?.length ?? 0) > 0,
			expanded: new Set(["src", "src/app"]),
		});
		expect(flat.map((node) => node.id)).toEqual([
			"src",
			"src/app",
			"src/app/page.ts",
			"src/lib",
			"src/index.ts",
			"docs",
			"readme",
		]);
		const lib = flat[3];
		expect(lib?.level).toBe(2);
		expect(lib?.posinset).toBe(2);
		expect(lib?.setsize).toBe(3);
		expect(lib?.parent).toBe(0);
		expect(lib?.branch).toBe(true);
		expect(lib?.expanded).toBe(false);
		expect(flat[2]?.level).toBe(3);
		expect(flat[2]?.parent).toBe(1);
		expect(flat[6]?.posinset).toBe(3);
		expect(flat[6]?.parent).toBe(-1);
	});

	it("goes deep without exhausting the stack", () => {
		const deep: Entry = { id: "0", name: "0" };
		let tip = deep;
		const open = new Set<string>(["0"]);
		for (let level = 1; level < 20_000; level++) {
			const next: Entry = { id: String(level), name: String(level) };
			tip.children = [next];
			tip = next;
			open.add(next.id);
		}
		const flat = flattenTree([deep], {
			itemId: (entry) => entry.id,
			childrenOf: (entry) => entry.children,
			isBranch: (entry) => entry.children !== undefined,
			expanded: open,
		});
		expect(flat).toHaveLength(20_000);
		expect(flat.at(-1)?.level).toBe(20_000);
	});
});

describe("Tree on the server", () => {
	it("sends the first rows of 100,000 open nodes, with their levels and no style", () => {
		const roots: Entry[] = Array.from({ length: 100 }, (_, folder) => ({
			id: `f${folder}`,
			name: `Folder ${folder}`,
			children: Array.from({ length: 999 }, (_, file) => ({
				id: `f${folder}/${file}`,
				name: `File ${file}`,
			})),
		}));
		resetIds();
		const out = renderToString(
			Tree<Entry>({
				items: roots,
				itemId: (entry) => entry.id,
				childrenOf: (entry) => entry.children,
				textValue: (entry) => entry.name,
				defaultExpanded: new Set(roots.map((root) => root.id)),
			}),
		);
		const built = out.match(/role="treeitem"/g) ?? [];
		expect(built.length).toBeGreaterThan(5);
		expect(built.length).toBeLessThan(40);
		expect(out).toContain('role="tree"');
		expect(out).toContain('aria-level="2"');
		expect(out).toContain('aria-setsize="999"');
		expect(out).toContain('aria-expanded="true"');
		// CSP: the heights and offsets are set by the script.
		expect(out).not.toContain("style=");
	});
});

describe("Tree", () => {
	it("is a named tree whose rows carry their level, size and position", () => {
		const view = mount(tree({ defaultExpanded: new Set(["src"]) }));
		const element = treeOf(view.host);
		expect(element.getAttribute("aria-label")).toBe("Files");
		expect(element.getAttribute("tabindex")).toBe("0");
		expect(names(view.host)).toEqual([
			"src",
			"app",
			"lib",
			"index.ts",
			"docs",
			"README.md",
		]);
		const [src, app, , index] = rows(view.host);
		expect(src?.getAttribute("aria-expanded")).toBe("true");
		expect(app?.getAttribute("aria-expanded")).toBe("false");
		expect(app?.getAttribute("aria-level")).toBe("2");
		expect(app?.getAttribute("aria-posinset")).toBe("1");
		expect(app?.getAttribute("aria-setsize")).toBe("3");
		expect(index?.hasAttribute("aria-expanded")).toBe(false);
		// A leaf of level 2 is indented once.
		expect(index?.querySelectorAll("span.w-4[aria-hidden]")).toHaveLength(1);
		view.dispose();
	});

	it("moves, opens and closes with the arrows, Home and End", async () => {
		const view = mount(tree());
		treeOf(view.host).focus();
		await tick();
		expect(active(view.host)).toBe("src");
		await key(view.host, "ArrowRight");
		expect(names(view.host)).toContain("app");
		expect(active(view.host)).toBe("src");
		await key(view.host, "ArrowRight");
		expect(active(view.host)).toBe("app");
		await key(view.host, "ArrowRight");
		await key(view.host, "ArrowDown");
		expect(active(view.host)).toBe("page.ts");
		// A leaf: Right does nothing, Left goes up to the parent.
		await key(view.host, "ArrowRight");
		expect(active(view.host)).toBe("page.ts");
		await key(view.host, "ArrowLeft");
		expect(active(view.host)).toBe("app");
		await key(view.host, "ArrowLeft");
		expect(names(view.host)).not.toContain("page.ts");
		await key(view.host, "ArrowLeft");
		expect(active(view.host)).toBe("src");
		await key(view.host, "End");
		expect(active(view.host)).toBe("README.md");
		await key(view.host, "Home");
		expect(active(view.host)).toBe("src");
		view.dispose();
	});

	it("opens every sibling with *, and finds a row by its first letters", async () => {
		const view = mount(tree({ defaultExpanded: new Set(["src"]) }));
		treeOf(view.host).focus();
		await key(view.host, "ArrowDown");
		expect(active(view.host)).toBe("app");
		await key(view.host, "*");
		expect(names(view.host)).toEqual(
			expect.arrayContaining(["page.ts", "a.ts"]),
		);
		// `docs` is not a sibling of `app`: it stays closed.
		expect(names(view.host)).not.toContain("a.md");
		await key(view.host, "r");
		expect(active(view.host)).toBe("README.md");
		await key(view.host, "Home");
		await new Promise((resolve) => setTimeout(resolve, 1100));
		await key(view.host, "i");
		expect(active(view.host)).toBe("index.ts");
		view.dispose();
	});

	it("turns the other way in a right-to-left page", async () => {
		document.documentElement.setAttribute("dir", "rtl");
		const view = mount(tree());
		treeOf(view.host).focus();
		await key(view.host, "ArrowLeft");
		expect(names(view.host)).toContain("app");
		await key(view.host, "ArrowRight");
		expect(names(view.host)).not.toContain("app");
		view.dispose();
	});

	it("selects one row with Enter or a click, and acts on it", async () => {
		const selected = signal<ReadonlySet<string>>(new Set());
		const onAction = vi.fn();
		const view = mount(
			tree({ selected, onSelectedChange: selected, onAction }),
		);
		treeOf(view.host).focus();
		await key(view.host, "End");
		await key(view.host, "Enter");
		expect([...selected()]).toEqual(["readme"]);
		expect(onAction).toHaveBeenCalledWith(files[2]);
		expect(rows(view.host)[2]?.getAttribute("aria-selected")).toBe("true");
		rows(view.host)[1]?.click();
		await tick();
		expect([...selected()]).toEqual(["docs"]);
		expect(treeOf(view.host).hasAttribute("aria-multiselectable")).toBe(false);
		view.dispose();
	});

	it("adds and removes rows of a multiple selection", async () => {
		const selected = signal<ReadonlySet<string>>(new Set());
		const view = mount(
			tree({ selectionMode: "multiple", selected, onSelectedChange: selected }),
		);
		expect(treeOf(view.host).getAttribute("aria-multiselectable")).toBe("true");
		treeOf(view.host).focus();
		await key(view.host, " ");
		await key(view.host, "End");
		await key(view.host, " ");
		expect([...selected()].sort()).toEqual(["readme", "src"]);
		rows(view.host)[0]?.click();
		await tick();
		expect([...selected()]).toEqual(["readme"]);
		view.dispose();
	});

	it("has no selection in mode none, where Enter toggles a branch", async () => {
		const view = mount(tree({ selectionMode: "none" }));
		expect(rows(view.host)[0]?.hasAttribute("aria-selected")).toBe(false);
		treeOf(view.host).focus();
		await key(view.host, "Enter");
		expect(names(view.host)).toContain("app");
		view.dispose();
	});

	it("moves the active row up to a branch closed above it", async () => {
		const view = mount(tree({ defaultExpanded: new Set(["src", "src/app"]) }));
		treeOf(view.host).focus();
		await key(view.host, "ArrowDown");
		await key(view.host, "ArrowDown");
		expect(active(view.host)).toBe("page.ts");
		const toggle = rows(view.host)[0]?.querySelector<HTMLElement>(
			"[data-slot=tree-toggle]",
		);
		toggle?.click();
		await tick();
		expect(names(view.host)).not.toContain("page.ts");
		expect(active(view.host)).toBe("src");
		view.dispose();
	});

	it("says a branch is busy while its children load, then shows them", async () => {
		let resolve: (children: readonly Entry[]) => void = () => {};
		const childrenOf = vi.fn(
			() =>
				new Promise<readonly Entry[]>((done) => {
					resolve = done;
				}),
		);
		const view = mount(
			Tree<Entry>({
				items: [{ id: "remote", name: "remote" }],
				itemId: (entry) => entry.id,
				childrenOf,
				isBranch: () => true,
				textValue: (entry) => entry.name,
			}),
		);
		// Nothing loads before the branch opens.
		expect(childrenOf).not.toHaveBeenCalled();
		treeOf(view.host).focus();
		await key(view.host, "ArrowRight");
		const row = rows(view.host)[0];
		expect(row?.getAttribute("aria-busy")).toBe("true");
		expect(row?.textContent).toContain("loading");
		resolve([{ id: "remote/a", name: "a" }]);
		await tick();
		expect(rows(view.host)[0]?.hasAttribute("aria-busy")).toBe(false);
		expect(names(view.host)).toEqual(["remote", "a"]);
		expect(childrenOf).toHaveBeenCalledTimes(1);
		view.dispose();
	});

	it("says a load failed, and tries again when the branch opens again", async () => {
		let attempt = 0;
		const view = mount(
			Tree<Entry>({
				items: [{ id: "remote", name: "remote" }],
				itemId: (entry) => entry.id,
				childrenOf: () => {
					attempt++;
					return attempt === 1
						? Promise.reject(new Error("offline"))
						: Promise.resolve([{ id: "remote/a", name: "a" }]);
				},
				isBranch: () => true,
				textValue: (entry) => entry.name,
				labels: {
					error: "échec",
					loadFailed: (text) => `Impossible de charger ${text}.`,
				},
			}),
		);
		treeOf(view.host).focus();
		await key(view.host, "ArrowRight");
		await tick();
		expect(rows(view.host)[0]?.textContent).toContain("échec");
		expect(
			view.host.querySelector("[data-slot=tree-announcer]")?.textContent,
		).toBe("Impossible de charger remote.");
		await key(view.host, "ArrowRight");
		await tick();
		expect(attempt).toBe(2);
		expect(names(view.host)).toEqual(["remote", "a"]);
		view.dispose();
	});

	it("follows a controlled expanded set", async () => {
		const expanded = signal<ReadonlySet<string>>(new Set());
		const view = mount(tree({ expanded, onExpandedChange: expanded }));
		expect(names(view.host)).not.toContain("app");
		expanded(new Set(["src"]));
		await tick();
		expect(names(view.host)).toContain("app");
		treeOf(view.host).focus();
		await key(view.host, "ArrowLeft");
		expect(expanded().has("src")).toBe(false);
		view.dispose();
	});

	it("renders a row of its own, and a message when there is no root", () => {
		const view = mount(
			tree({ render: (entry) => html`[${() => entry().name}]` }),
		);
		expect(names(view.host)[0]).toBe("[src]");
		view.dispose();
		const empty = mount(tree({ items: [], emptyMessage: "Rien." }));
		expect(treeOf(empty.host).hidden).toBe(true);
		expect(empty.host.textContent).toContain("Rien.");
		empty.dispose();
	});
});

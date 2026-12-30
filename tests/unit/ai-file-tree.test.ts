import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	FileTree,
	FileTreeActions,
	FileTreeFile,
	FileTreeFolder,
	FileTreeName,
} from "../../src/organisms/FileTree.js";
import { mount, press } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

function tree(
	options: {
		expanded?: ReadonlySet<string>;
		selected?: ReturnType<typeof signal<string | undefined>>;
	} = {},
) {
	return FileTree({
		defaultExpanded: options.expanded ?? new Set(["app", "components"]),
		selectedPath: options.selected,
		onSelect: options.selected,
		children: () => [
			FileTreeFolder({
				path: "app",
				name: "app",
				children: () => [
					FileTreeFile({ path: "app/page.tsx", name: "page.tsx" }),
				],
			}),
			FileTreeFolder({
				path: "components",
				name: "components",
				children: () => [
					FileTreeFile({
						path: "components/button.tsx",
						name: "button.tsx",
						children: html`${FileTreeName({ children: "button.tsx" })}${FileTreeActions({ children: "…" })}`,
					}),
				],
			}),
		],
	});
}

const item = (root: ParentNode, name: string): HTMLElement | undefined =>
	[...root.querySelectorAll<HTMLElement>("[role=treeitem]")].find(
		(row) =>
			row.querySelector("[data-slot=file-tree-name]")?.textContent === name ||
			(row.dataset.slot === "file-tree-file" &&
				row.textContent?.includes(name) === true),
	);

describe("FileTree", () => {
	it("is a tree of items with levels, one of them in the tab order", () => {
		const view = mount(tree());
		const root = view.host.querySelector("[role=tree]");
		expect(root?.getAttribute("aria-label")).toBe("Files");
		const app = item(view.host, "app");
		const page = item(view.host, "page.tsx");
		expect(app?.getAttribute("aria-level")).toBe("1");
		expect(app?.getAttribute("aria-expanded")).toBe("true");
		expect(page?.getAttribute("aria-level")).toBe("2");
		expect(page?.getAttribute("aria-selected")).toBe("false");
		expect(page?.closest("[role=group]")).not.toBeNull();
		expect(
			view.host.querySelectorAll("[role=treeitem][tabindex='0']"),
		).toHaveLength(1);
		expect(app?.getAttribute("tabindex")).toBe("0");
		view.dispose();
	});

	it("toggles a folder on click and picks a file", () => {
		const selected = signal<string | undefined>(undefined);
		const view = mount(tree({ selected }));
		const app = item(view.host, "app");
		app?.click();
		expect(app?.getAttribute("aria-expanded")).toBe("false");
		const button = item(view.host, "button.tsx");
		button?.click();
		expect(selected()).toBe("components/button.tsx");
		expect(button?.getAttribute("aria-selected")).toBe("true");
		// The file's click did not reach its folder.
		expect(item(view.host, "components")?.getAttribute("aria-expanded")).toBe(
			"true",
		);
		view.dispose();
	});

	it("keeps a click in the actions from picking the file", () => {
		const selected = signal<string | undefined>(undefined);
		const view = mount(tree({ selected }));
		view.host
			.querySelector<HTMLElement>("[data-slot=file-tree-actions]")
			?.click();
		expect(selected()).toBeUndefined();
		view.dispose();
	});

	it("lets a key in the actions reach the page, without moving in the tree", () => {
		const view = mount(tree({ expanded: new Set(["components"]) }));
		const actions = view.host.querySelector<HTMLElement>(
			"[data-slot=file-tree-actions]",
		);
		const seen: string[] = [];
		const onKey = (event: KeyboardEvent): void => {
			seen.push(event.key);
		};
		document.addEventListener("keydown", onKey);
		const before = document.activeElement;
		actions?.dispatchEvent(press("ArrowDown"));
		actions?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }),
		);
		document.removeEventListener("keydown", onKey);
		expect(seen).toEqual(["ArrowDown", "k"]);
		expect(document.activeElement).toBe(before);
		view.dispose();
	});

	it("moves with the arrows over the shown items only", () => {
		const view = mount(tree({ expanded: new Set(["components"]) }));
		const app = item(view.host, "app");
		app?.focus();
		app?.dispatchEvent(press("ArrowDown"));
		// app is closed: its page is skipped.
		expect(document.activeElement).toBe(item(view.host, "components"));
		document.activeElement?.dispatchEvent(press("ArrowRight"));
		expect(document.activeElement).toBe(item(view.host, "button.tsx"));
		document.activeElement?.dispatchEvent(press("ArrowLeft"));
		expect(document.activeElement).toBe(item(view.host, "components"));
		document.activeElement?.dispatchEvent(press("ArrowLeft"));
		expect(item(view.host, "components")?.getAttribute("aria-expanded")).toBe(
			"false",
		);
		document.activeElement?.dispatchEvent(press("Home"));
		expect(document.activeElement).toBe(app);
		app?.dispatchEvent(press("ArrowRight"));
		expect(app?.getAttribute("aria-expanded")).toBe("true");
		expect(app?.getAttribute("tabindex")).toBe("0");
		view.dispose();
	});

	it("picks the focused file with Enter", () => {
		const selected = signal<string | undefined>(undefined);
		const view = mount(tree({ selected }));
		const page = item(view.host, "page.tsx");
		page?.focus();
		page?.dispatchEvent(press("Enter"));
		expect(selected()).toBe("app/page.tsx");
		expect(page?.getAttribute("tabindex")).toBe("0");
		view.dispose();
	});
});

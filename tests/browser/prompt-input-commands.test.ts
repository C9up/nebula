/**
 * PromptInputCommands in Chromium: real keys, a real caret and a real finger.
 * Whether a press takes the focus, and whether a finger scrolls or chooses, is
 * decided by the browser and nowhere else.
 */

/// <reference types="@vitest/browser-playwright" />

import "../../nebula.css";
import { html, render, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import {
	PromptInput,
	PromptInputFooter,
	PromptInputSubmit,
	PromptInputTextarea,
} from "../../src/organisms/PromptInput.js";
import {
	type PromptInputCommand,
	PromptInputCommands,
	type PromptInputCommandsProps,
} from "../../src/organisms/PromptInputCommands.js";
import { dismissable, layerCount } from "../../src/primitives/dismissable.js";

const base: readonly PromptInputCommand[] = [
	{ name: "deploy", description: "Ship the app" },
	{ name: "review", description: "Read the diff" },
	{ name: "rollback", disabled: true },
	{ name: "test", keywords: ["vitest"] },
];

let host: HTMLElement;
let sent: string[] = [];
const commands = signal<readonly PromptInputCommand[]>(base);
const cleanups: (() => void)[] = [];

beforeEach(async () => {
	await page.viewport(800, 700);
	sent = [];
	commands(base);
	host = document.createElement("div");
	host.style.width = "500px";
	host.style.paddingTop = "320px";
	document.body.append(host);
});
afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	host.remove();
});

function show(props: Partial<PromptInputCommandsProps> = {}): void {
	cleanups.push(
		render(
			PromptInput({
				onSubmit: ({ text }) => {
					sent.push(text);
				},
				children: () => html`
					${PromptInputCommands({ commands, ...props })}
					${PromptInputTextarea({ label: "Message" })}
					${PromptInputFooter({ children: () => PromptInputSubmit({ class: "ms-auto" }) })}
				`,
			}),
			host,
		),
	);
}

function find(selector: string): HTMLElement {
	const found = host.querySelector<HTMLElement>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}
const field = (): HTMLTextAreaElement => {
	const found = host.querySelector("textarea");
	if (found === null) throw new Error("no field");
	return found;
};
const list = (): HTMLElement | null => host.querySelector('[role="listbox"]');
const names = (): string[] =>
	[...host.querySelectorAll('[role="option"]')].map(
		(option) => option.querySelector(".font-medium")?.textContent ?? "",
	);
const selected = (): string | undefined =>
	host.querySelector('[role="option"][aria-selected="true"] .font-medium')
		?.textContent ?? undefined;
const announced = (): string => find('[role="status"]').textContent ?? "";
const wait = (ms = 30) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

async function type(text: string): Promise<void> {
	await userEvent.click(field());
	await userEvent.keyboard(text);
	await wait();
}
async function press(keys: string): Promise<void> {
	await userEvent.keyboard(keys);
	await wait();
}

interface Point {
	x: number;
	y: number;
}
const center = (element: Element): Point => {
	const rect = element.getBoundingClientRect();
	return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
};
/** The tests run in a frame: the browser counts from the corner of the page. */
function onPage({ x, y }: Point): Point {
	const frame = window.frameElement;
	if (frame === null) return { x, y };
	const rect = frame.getBoundingClientRect();
	const scale = rect.width / window.innerWidth;
	return { x: rect.left + x * scale, y: rect.top + y * scale };
}
async function touch(
	type: "touchStart" | "touchMove" | "touchEnd",
	at?: Point,
): Promise<void> {
	await cdp().send("Input.dispatchTouchEvent", {
		type,
		touchPoints: at === undefined ? [] : [onPage(at)],
	});
}

describe("PromptInputCommands", () => {
	it("opens on the trigger and filters with the message itself", async () => {
		show();
		await type("/");
		expect(names()).toEqual(["/deploy", "/review", "/rollback", "/test"]);
		expect(selected()).toBe("/deploy");
		expect(announced()).toBe("4 results");
		expect(list()?.getAttribute("aria-label")).toBe("Commands");
		expect(field().getAttribute("aria-autocomplete")).toBe("list");
		expect(field().getAttribute("aria-controls")).toBe(list()?.id);
		expect(field().getAttribute("aria-activedescendant")).toBe(
			find('[role="option"]').id,
		);
		expect(field().hasAttribute("aria-expanded")).toBe(false);
		await press("vit");
		expect(names()).toEqual(["/test"]);
		expect(announced()).toBe("1 result");
		expect(
			host.querySelectorAll("textarea, input:not([type=file])"),
		).toHaveLength(1);
	});

	it("is drawn above the group, which does not clip it", async () => {
		show();
		await type("/");
		const panel = list();
		if (panel === null) throw new Error("closed");
		const box = panel.getBoundingClientRect();
		const group = find('[data-slot="input-group"]').getBoundingClientRect();
		expect(box.bottom).toBeLessThanOrEqual(group.top);
		for (const y of [box.top + 6, box.bottom - 6]) {
			const hit = document.elementFromPoint(box.left + box.width / 2, y);
			expect(panel.contains(hit)).toBe(true);
		}
	});

	it("walks the enabled options with the arrows, around", async () => {
		show();
		await type("/");
		const walk: (string | undefined)[] = [];
		for (const key of [
			"{ArrowDown}",
			"{ArrowDown}",
			"{ArrowDown}",
			"{ArrowUp}",
		]) {
			await press(key);
			walk.push(selected());
		}
		expect(walk).toEqual(["/review", "/test", "/deploy", "/test"]);
		expect(field().selectionStart).toBe(1);
	});

	it("chooses with Enter and with Tab, without sending", async () => {
		show();
		await type("/rev");
		await press("{Enter}");
		expect(field().value).toBe("/review ");
		expect(field().selectionStart).toBe(8);
		expect(list()).toBeNull();
		expect(field().hasAttribute("aria-controls")).toBe(false);
		expect(field().hasAttribute("aria-activedescendant")).toBe(false);
		expect(sent).toEqual([]);
		await userEvent.clear(field());
		await type("/dep");
		await press("{Tab}");
		expect(field().value).toBe("/deploy ");
		expect(document.activeElement).toBe(field());
		expect(sent).toEqual([]);
	});

	it("keeps the rest of the message, and opens only with the caret in the first word", async () => {
		show();
		await type("/x to prod");
		expect(list()).toBeNull();
		field().setSelectionRange(2, 2);
		await wait();
		expect(list()).toBeNull();
		await press("{Backspace}de");
		expect(names()).toEqual(["/deploy"]);
		await press("{Enter}");
		expect(field().value).toBe("/deploy to prod");
		expect(field().selectionStart).toBe(8);
		await userEvent.clear(field());
		await type("see /dep");
		expect(list()).toBeNull();
		await userEvent.clear(field());
		await type("/de");
		await press("{Home}");
		expect(list()).toBeNull();
		await press("{End}");
		expect(list()).not.toBeNull();
	});

	it("closes on Escape, keeps the text and stays closed until it changes", async () => {
		let bubbled = 0;
		host.addEventListener("keydown", (event) => {
			if (event.key === "Escape") bubbled += 1;
		});
		show();
		await type("/de");
		await press("{Escape}");
		expect(list()).toBeNull();
		expect(field().value).toBe("/de");
		expect(bubbled).toBe(0);
		await press("{ArrowLeft}{ArrowRight}");
		field().blur();
		await userEvent.click(field());
		await wait();
		expect(list()).toBeNull();
		await press("p");
		expect(names()).toEqual(["/deploy"]);
		await press("{Escape}{Backspace}");
		expect(field().value).toBe("/de");
		expect(list()).not.toBeNull();
	});

	it("takes Escape before the dialog it stands in, and only while open", async () => {
		const reasons: string[] = [];
		const dialog = dismissable({
			element: () => host,
			onDismiss: (reason) => reasons.push(reason),
		});
		cleanups.push(() => dialog.remove());
		show();
		await type("/de");
		expect(layerCount()).toBe(2);
		await press("{Escape}");
		expect(list()).toBeNull();
		expect(reasons).toEqual([]);
		expect(layerCount()).toBe(1);
		await press("{Escape}");
		expect(reasons).toEqual(["escape"]);
	});

	it("sends on Enter once the whole name is typed", async () => {
		show();
		await type("/deploy");
		expect(list()).toBeNull();
		await press("{Enter}");
		expect(sent).toEqual(["/deploy"]);
	});

	it("lets Shift+Enter add a line, and closes when the field is left", async () => {
		show();
		await type("/de");
		await press("{Shift>}{Enter}{/Shift}");
		expect(field().value).toBe("/de\n");
		expect(sent).toEqual([]);
		await userEvent.clear(field());
		await type("/");
		field().blur();
		await wait();
		expect(list()).toBeNull();
	});

	it("does nothing while an input method composes", async () => {
		show();
		await type("/de");
		field().dispatchEvent(
			new CompositionEvent("compositionstart", { bubbles: true }),
		);
		const enter = new KeyboardEvent("keydown", {
			key: "Enter",
			bubbles: true,
			cancelable: true,
			isComposing: true,
		});
		field().dispatchEvent(enter);
		expect(enter.defaultPrevented).toBe(false);
		await press("{Escape}");
		expect(list()).not.toBeNull();
		expect(field().value).toBe("/de");
		expect(sent).toEqual([]);
	});

	it("leaves a key the application took", async () => {
		cleanups.push(
			render(
				PromptInput({
					onSubmit: () => {},
					children: () => html`
						${PromptInputCommands({ commands })}
						${PromptInputTextarea({ onKeyDown: (event) => event.key === "Enter" && event.preventDefault() })}
					`,
				}),
				host,
			),
		);
		await type("/de");
		await press("{Enter}");
		expect(field().value).toBe("/de");
		expect(list()).not.toBeNull();
	});

	it("chooses with the mouse, and leaves the focus in the field", async () => {
		show();
		await type("/");
		const options = host.querySelectorAll('[role="option"]');
		const review = options[1];
		const rollback = options[2];
		if (review === undefined || rollback === undefined)
			throw new Error("no option");
		await userEvent.hover(review);
		expect(selected()).toBe("/review");
		await userEvent.click(rollback, { force: true });
		expect(field().value).toBe("/");
		expect(document.activeElement).toBe(field());
		await userEvent.click(review);
		await wait();
		expect(field().value).toBe("/review ");
		expect(document.activeElement).toBe(field());
	});

	it("chooses with a tap, and nothing with a finger that scrolls", async () => {
		commands(
			Array.from({ length: 30 }, (_unused, i) => ({ name: `skill-${i}` })),
		);
		show();
		await type("/");
		const panel = list();
		if (panel === null) throw new Error("closed");
		const start = center(panel);
		await touch("touchStart", start);
		for (let step = 1; step <= 8; step++)
			await touch("touchMove", { x: start.x, y: start.y - step * 12 });
		await touch("touchEnd");
		await wait(300);
		// A tap on a list that still glides stops it, and chooses nothing.
		let last = -1;
		await expect
			.poll(
				() => {
					const still = panel.scrollTop === last;
					last = panel.scrollTop;
					return still;
				},
				{ interval: 100 },
			)
			.toBe(true);
		expect(panel.scrollTop).toBeGreaterThan(0);
		expect(field().value).toBe("/");
		expect(document.activeElement).toBe(field());
		const box = panel.getBoundingClientRect();
		const target = [...panel.querySelectorAll('[role="option"]')].find(
			(option) => option.getBoundingClientRect().top > box.top + 20,
		);
		if (target === undefined) throw new Error("no option in view");
		const name = target.querySelector(".font-medium")?.textContent;
		await touch("touchStart", center(target));
		await touch("touchEnd");
		await expect.poll(() => field().value).toBe(`${name} `);
		expect(document.activeElement).toBe(field());
		expect(sent).toEqual([]);
	});

	it("scrolls to the option the arrows reach", async () => {
		commands(
			Array.from({ length: 30 }, (_unused, i) => ({ name: `skill-${i}` })),
		);
		show();
		await type("/");
		await press("{ArrowUp}");
		expect(selected()).toBe("/skill-29");
		const panel = list()?.getBoundingClientRect();
		const last = find(
			'[role="option"][aria-selected="true"]',
		).getBoundingClientRect();
		expect(last.bottom).toBeLessThanOrEqual((panel?.bottom ?? 0) + 1);
	});

	it("follows a list that changes while open", async () => {
		show({ emptyMessage: "No command" });
		await type("/");
		await press("{ArrowDown}");
		commands([{ name: "audit" }, ...base]);
		await wait();
		expect(names()[0]).toBe("/audit");
		expect(selected()).toBe("/review");
		commands([{ name: "audit", description: "Look again" }]);
		await wait();
		expect(selected()).toBe("/audit");
		expect(list()?.textContent).toContain("Look again");
		commands([]);
		await wait();
		expect(list()).toBeNull();
		expect(find('[data-slot="prompt-input-commands-empty"]').textContent).toBe(
			"No command",
		);
		expect(announced()).toBe("No command");
		expect(field().hasAttribute("aria-controls")).toBe(false);
		commands(base);
		await wait();
		expect(names()).toHaveLength(4);
		// The option the arrows had reached is found again by its name.
		await press("{Enter}");
		expect(field().value).toBe("/review ");
	});

	it("sends on Enter when nothing can be chosen", async () => {
		show();
		await type("/zzz");
		expect(list()).toBeNull();
		await press("{Enter}");
		await userEvent.clear(field());
		await type("/roll");
		expect(names()).toEqual(["/rollback"]);
		expect(field().hasAttribute("aria-activedescendant")).toBe(false);
		await press("{Enter}");
		expect(sent).toEqual(["/zzz", "/roll"]);
	});

	it("lets the application do otherwise with a choice", async () => {
		const chosen: string[] = [];
		show({
			onSelect: (command, event) => {
				chosen.push(command.name);
				event.preventDefault();
			},
		});
		await type("/de");
		await press("{Enter}");
		expect(chosen).toEqual(["deploy"]);
		expect(field().value).toBe("/de");
		expect(list()).toBeNull();
		expect(sent).toEqual([]);
	});

	it("takes another trigger and draws its own options", async () => {
		show({
			trigger: "@",
			renderCommand: (command) =>
				html`<b class="font-medium">${() => command().name}</b>`,
		});
		await type("/");
		expect(list()).toBeNull();
		await userEvent.clear(field());
		await type("@te");
		expect(names()).toEqual(["test"]);
		await press("{Enter}");
		expect(field().value).toBe("@test ");
	});

	it("leaves nothing behind once unmounted", async () => {
		const there = signal(true);
		cleanups.push(
			render(
				PromptInput({
					onSubmit: ({ text }) => {
						sent.push(text);
					},
					children: () => html`
						${() => (there() ? PromptInputCommands({ commands }) : null)}
						${PromptInputTextarea({})}
					`,
				}),
				host,
			),
		);
		await type("/de");
		expect(list()).not.toBeNull();
		there(false);
		await wait();
		expect(layerCount()).toBe(0);
		expect(list()).toBeNull();
		expect(field().hasAttribute("aria-autocomplete")).toBe(false);
		await press("{Enter}");
		expect(sent).toEqual(["/de"]);
		there(true);
		await wait();
		await type("/re");
		expect(names()).toEqual(["/review"]);
	});
});

import {
	html,
	hydrate,
	renderToString,
	resetIds,
	signal,
	type TemplateResult,
} from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	WEB_PREVIEW_SANDBOX,
	WebPreview,
	WebPreviewBody,
	WebPreviewConsole,
	type WebPreviewLog,
	WebPreviewNavigation,
	WebPreviewNavigationButton,
	type WebPreviewProps,
	WebPreviewUrl,
} from "../../src/organisms/WebPreview.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

function one<T extends Element>(
	selector: string,
	type: new () => T,
	root: ParentNode = document,
): T {
	const found = root.querySelector(selector);
	if (!(found instanceof type)) throw new Error(`no ${selector}`);
	return found;
}

const frame = (): HTMLIFrameElement => one("iframe", HTMLIFrameElement);
const field = (): HTMLInputElement =>
	one("[data-slot='web-preview-url']", HTMLInputElement);

function enter(input: HTMLInputElement, text: string): KeyboardEvent {
	input.value = text;
	input.dispatchEvent(new Event("input", { bubbles: true }));
	const event = new KeyboardEvent("keydown", {
		key: "Enter",
		bubbles: true,
		cancelable: true,
	});
	input.dispatchEvent(event);
	return event;
}

const preview = (
	props: Omit<WebPreviewProps, "children"> = {},
	body: () => TemplateResult = () => html`${WebPreviewBody({})}`,
) =>
	WebPreview({
		...props,
		children: () =>
			html`${WebPreviewNavigation({
				children: html`${WebPreviewNavigationButton({
					tooltip: "Reload",
					children: "R",
				})}${WebPreviewUrl({})}`,
			})}${body()}`,
	});

describe("WebPreview", () => {
	it("loads the first address in a named, sandboxed frame", () => {
		const view = mount(preview({ defaultUrl: "https://example.com/" }));
		expect(document.querySelector("[data-slot='web-preview']")).not.toBeNull();
		const iframe = frame();
		expect(iframe.getAttribute("src")).toBe("https://example.com/");
		expect(iframe.getAttribute("title")).toBe("Preview");
		expect(iframe.getAttribute("sandbox")).toBe(WEB_PREVIEW_SANDBOX);
		expect(iframe.getAttribute("sandbox")).not.toContain("allow-same-origin");
		expect(iframe.getAttribute("referrerpolicy")).toBe("no-referrer");
		expect(field().value).toBe("https://example.com/");
		view.dispose();
	});

	it("loads the address typed on Enter, and says so to its owner", async () => {
		const onUrlChange = vi.fn();
		const view = mount(preview({ onUrlChange }));
		expect(frame().hasAttribute("src")).toBe(false);
		const event = enter(field(), "  https://example.org/page  ");
		await tick();
		expect(event.defaultPrevented).toBe(true);
		expect(frame().getAttribute("src")).toBe("https://example.org/page");
		expect(onUrlChange).toHaveBeenCalledWith("https://example.org/page");
		expect(field().hasAttribute("aria-invalid")).toBe(false);
		view.dispose();
	});

	it("refuses an address that is not http or https, and says why", async () => {
		const view = mount(preview({ defaultUrl: "https://example.com/" }));
		enter(field(), "javascript:alert(1)");
		await tick();
		expect(frame().getAttribute("src")).toBe("https://example.com/");
		expect(field().getAttribute("aria-invalid")).toBe("true");
		const message = one("[data-slot='web-preview-url-message']", HTMLElement);
		expect(field().getAttribute("aria-describedby")).toBe(message.id);
		expect(message.getAttribute("role")).toBe("status");
		expect(message.textContent).toBe("Enter an http or https address.");
		field().value = "https://e";
		field().dispatchEvent(new Event("input", { bubbles: true }));
		await tick();
		expect(field().hasAttribute("aria-invalid")).toBe(false);
		expect(message.textContent).toBe("");
		view.dispose();
	});

	it("never loads another scheme given as the address", () => {
		const view = mount(preview({ defaultUrl: "data:text/html,<p>x</p>" }));
		expect(frame().hasAttribute("src")).toBe(false);
		view.dispose();
	});

	it("follows a controlled address, in the frame and the field", async () => {
		const url = signal<string | undefined>("https://a.example/");
		const view = mount(preview({ url, onUrlChange: url }));
		url("https://b.example/");
		await tick();
		expect(frame().getAttribute("src")).toBe("https://b.example/");
		expect(field().value).toBe("https://b.example/");
		view.dispose();
	});

	it("loads the body's own address, under its own name", () => {
		const view = mount(
			preview({ defaultUrl: "https://example.com/" }, () =>
				WebPreviewBody({
					src: "https://preview.example/build/1",
					title: "Landing page",
				}),
			),
		);
		expect(frame().getAttribute("src")).toBe("https://preview.example/build/1");
		expect(frame().getAttribute("title")).toBe("Landing page");
		expect(frame().hasAttribute("srcdoc")).toBe(false);
		view.dispose();
	});

	it("takes a wider sandbox only when asked", () => {
		const view = mount(
			preview({}, () =>
				WebPreviewBody({ sandbox: "allow-scripts allow-forms" }),
			),
		);
		expect(frame().getAttribute("sandbox")).toBe("allow-scripts allow-forms");
		view.dispose();
	});

	it("names the navigation buttons and the address field", () => {
		const view = mount(
			WebPreview({
				children: () =>
					html`${WebPreviewNavigation({
						children: html`${WebPreviewNavigationButton({
							label: "Back",
							children: "<",
						})}${WebPreviewUrl({ label: "Adresse" })}`,
					})}`,
			}),
		);
		const button = one(
			"[data-slot='web-preview-navigation-button']",
			HTMLButtonElement,
		);
		expect(button.getAttribute("aria-label")).toBe("Back");
		expect(field().getAttribute("aria-label")).toBe("Adresse");
		expect(field().getAttribute("placeholder")).toBe("Enter URL...");
		view.dispose();
	});

	it("keeps an address typed before the script ran", () => {
		const page = () => preview({ defaultUrl: "https://example.com/" });
		const host = document.createElement("div");
		document.body.appendChild(host);
		resetIds();
		host.innerHTML = renderToString(page());
		one("input", HTMLInputElement, host).value = "https://typed.example/";
		hydrate(host, page);
		expect(one("input", HTMLInputElement, host).value).toBe(
			"https://typed.example/",
		);
	});

	it("renders no style attribute on the server", () => {
		resetIds();
		const markup = renderToString(
			preview({ defaultUrl: "https://example.com/" }),
		);
		expect(markup).toContain('src="https://example.com/"');
		expect(markup).not.toMatch(/\sstyle=/);
	});
});

describe("WebPreviewConsole", () => {
	const at = new Date("2026-01-02T03:04:05Z");
	const console = (logs: () => readonly WebPreviewLog[]) =>
		WebPreview({
			children: () =>
				html`${WebPreviewConsole({
					logs,
					formatTime: () => "03:04:05",
				})}`,
		});

	it("is folded under a button that opens it", async () => {
		const view = mount(console(() => []));
		const trigger = one(
			"[data-slot='web-preview-console-trigger']",
			HTMLButtonElement,
		);
		const content = one(
			"[data-slot='web-preview-console-content']",
			HTMLElement,
		);
		expect(trigger.textContent?.trim()).toBe("Console");
		expect(trigger.getAttribute("aria-expanded")).toBe("false");
		expect(content.hidden).toBe(true);
		trigger.click();
		await tick();
		expect(trigger.getAttribute("aria-expanded")).toBe("true");
		expect(content.hidden).toBe(false);
		expect(content.textContent).toContain("No console output");
		view.dispose();
	});

	it("lists each line with its level, time and text, in a log", async () => {
		const logs = signal<readonly WebPreviewLog[]>([
			{ level: "log", message: "ready", timestamp: at },
		]);
		const view = mount(console(logs));
		const log = one("[role='log']", HTMLElement);
		expect(log.getAttribute("aria-label")).toBe("Console");
		const first = log.querySelector("[data-slot='web-preview-console-line']");
		logs([
			...logs(),
			{ level: "warn", message: "slow", timestamp: at },
			{ level: "error", message: "boom", timestamp: at },
		]);
		await tick();
		const lines = log.querySelectorAll(
			"[data-slot='web-preview-console-line']",
		);
		expect(lines).toHaveLength(3);
		// The first line is kept, so only the new ones are read.
		expect(lines[0]).toBe(first);
		expect(lines[1]?.getAttribute("data-level")).toBe("warn");
		expect(lines[1]?.textContent).toBe("Warning: 03:04:05 slow");
		expect(lines[2]?.textContent).toBe("Error: 03:04:05 boom");
		expect(lines[2]?.querySelector("time")?.getAttribute("datetime")).toBe(
			at.toISOString(),
		);
		expect(log.textContent).not.toContain("No console output");
		view.dispose();
	});

	it("takes its texts from props", () => {
		const view = mount(
			WebPreview({
				children: () =>
					html`${WebPreviewConsole({
						label: "Journal",
						emptyLabel: "Rien",
						levelLabels: { error: "Erreur : " },
						defaultOpen: true,
						formatTime: () => "t",
						logs: [{ level: "error", message: "x", timestamp: at }],
					})}`,
			}),
		);
		expect(one("[role='log']", HTMLElement).getAttribute("aria-label")).toBe(
			"Journal",
		);
		expect(
			one("[data-slot='web-preview-console-line']", HTMLElement).textContent,
		).toBe("Erreur : t x");
		view.dispose();
	});

	it("turns its chevron only for its own open state, and not under reduced motion", () => {
		const view = mount(console(() => []));
		const chevron = one(
			"[data-slot='web-preview-console-trigger'] svg",
			SVGElement,
		);
		const classes = chevron.getAttribute("class") ?? "";
		expect(classes).toContain(
			"group-data-[state=open]/console-trigger:rotate-180",
		);
		expect(classes).toContain("motion-reduce:transition-none");
		view.dispose();
	});
});

import { html, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	Artifact,
	ArtifactAction,
	ArtifactActions,
	ArtifactClose,
	ArtifactContent,
	ArtifactDescription,
	ArtifactHeader,
	type ArtifactProps,
	ArtifactTitle,
} from "../../src/organisms/Artifact.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

function one<T extends Element>(selector: string, type: new () => T): T {
	const found = document.querySelector(selector);
	if (!(found instanceof type)) throw new Error(`no ${selector}`);
	return found;
}

const panel = (
	props: Omit<ArtifactProps, "children"> = {},
	onClose?: () => void,
) =>
	Artifact({
		...props,
		children: () =>
			html`${ArtifactHeader({
				children: html`<div>${ArtifactTitle({ children: "Dijkstra's algorithm" })}${ArtifactDescription({ children: "Updated 1 minute ago" })}</div>${ArtifactActions(
					{
						children: html`${ArtifactAction({
							tooltip: "Copy to clipboard",
							icon: "C",
						})}${ArtifactAction({ label: "Run", children: "R" })}${ArtifactClose({ onClick: onClose })}`,
					},
				)}`,
			})}${ArtifactContent({ children: html`<pre>code</pre>` })}`,
	});

describe("Artifact", () => {
	it("is a region named by its title and described by its description", () => {
		const view = mount(panel());
		const section = one("[data-slot='artifact']", HTMLElement);
		expect(section.localName).toBe("section");
		const title = one("[data-slot='artifact-title']", HTMLElement);
		const description = one("[data-slot='artifact-description']", HTMLElement);
		expect(section.getAttribute("aria-labelledby")).toBe(title.id);
		expect(section.getAttribute("aria-describedby")).toBe(description.id);
		expect(title.textContent).toBe("Dijkstra's algorithm");
		expect(one("[data-slot='artifact-content']", HTMLElement).textContent).toBe(
			"code",
		);
		view.dispose();
	});

	it("points at no title it does not have", () => {
		const view = mount(
			Artifact({
				children: () => html`${ArtifactContent({ children: "x" })}`,
			}),
		);
		const section = one("[data-slot='artifact']", HTMLElement);
		expect(section.hasAttribute("aria-labelledby")).toBe(false);
		expect(section.hasAttribute("aria-describedby")).toBe(false);
		view.dispose();
	});

	it("names every action, by its label or its tooltip", () => {
		const view = mount(panel());
		const names = [
			...document.querySelectorAll("[data-slot='artifact-action']"),
		].map((button) => button.getAttribute("aria-label"));
		expect(names).toEqual(["Copy to clipboard", "Run"]);
		expect(
			one("[data-slot='artifact-close']", HTMLButtonElement).getAttribute(
				"aria-label",
			),
		).toBe("Close");
		view.dispose();
	});

	it("calls an action's handler", () => {
		const run = vi.fn();
		const view = mount(
			Artifact({
				children: () =>
					html`${ArtifactAction({ label: "Run", onClick: run, children: "R" })}`,
			}),
		);
		one("[data-slot='artifact-action']", HTMLButtonElement).click();
		expect(run).toHaveBeenCalledOnce();
		view.dispose();
	});

	it("gives the focus back to what opened it when it closes", async () => {
		const opener = document.createElement("button");
		opener.textContent = "Open";
		document.body.append(opener);
		opener.focus();
		const open = signal(true);
		const view = mount(
			html`${() =>
				open()
					? panel({}, () => {
							open(false);
						})
					: null}`,
		);
		one("[data-slot='artifact-close']", HTMLButtonElement).focus();
		one("[data-slot='artifact-close']", HTMLButtonElement).click();
		await tick();
		expect(document.querySelector("[data-slot='artifact']")).toBeNull();
		expect(document.activeElement).toBe(opener);
		view.dispose();
	});

	it("sends the focus where `returnFocus` says", () => {
		const target = document.createElement("textarea");
		document.body.append(target);
		const view = mount(panel({ returnFocus: () => target }));
		one("[data-slot='artifact-close']", HTMLButtonElement).click();
		expect(document.activeElement).toBe(target);
		view.dispose();
	});

	it("takes the close button's name from props", () => {
		const view = mount(
			Artifact({
				children: () => html`${ArtifactClose({ label: "Fermer" })}`,
			}),
		);
		expect(
			one("[data-slot='artifact-close']", HTMLButtonElement).getAttribute(
				"aria-label",
			),
		).toBe("Fermer");
		view.dispose();
	});

	it("renders named on the server, with no style attribute", () => {
		resetIds();
		const markup = renderToString(panel());
		expect(markup).toMatch(/<section[^>]*aria-labelledby="[^"]+"/);
		expect(markup).toContain("Dijkstra");
		expect(markup).not.toMatch(/\sstyle=/);
	});
});

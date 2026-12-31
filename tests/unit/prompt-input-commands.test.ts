// The server's markup, and its adoption by the script.
import { html, hydrate, renderToString, resetIds } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	PromptInput,
	PromptInputTextarea,
} from "../../src/organisms/PromptInput.js";
import { PromptInputCommands } from "../../src/organisms/PromptInputCommands.js";
import { press, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const view = () =>
	PromptInput({
		defaultValue: "/",
		onSubmit: () => {},
		children: () => html`
			${PromptInputCommands({ commands: [{ name: "deploy" }] })}
			${PromptInputTextarea({ label: "Message" })}
		`,
	});

describe("PromptInputCommands on the server", () => {
	it("renders no list and no combobox attribute, even on the trigger", () => {
		resetIds();
		const markup = renderToString(view());
		expect(markup).not.toContain('role="listbox"');
		expect(markup).not.toContain("aria-autocomplete");
		expect(markup).not.toContain("aria-controls");
		expect(markup).not.toContain("aria-activedescendant");
	});

	it("opens once hydrated, in a field focused before the script ran", async () => {
		const host = document.createElement("div");
		document.body.append(host);
		resetIds();
		host.innerHTML = renderToString(view());
		const field = host.querySelector("textarea");
		if (field === null) throw new Error("no field");
		field.focus();
		field.setSelectionRange(1, 1);
		const dispose = hydrate(host, view);
		await tick();
		expect(host.querySelector('[role="listbox"]')).not.toBeNull();
		expect(field.getAttribute("aria-autocomplete")).toBe("list");
		field.dispatchEvent(press("Enter", { cancelable: true }));
		await tick();
		expect(field.value).toBe("/deploy ");
		dispose();
	});
});

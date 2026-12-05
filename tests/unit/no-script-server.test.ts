// @vitest-environment node
/**
 * What the server sends, for a page whose script is slow, blocked or broken:
 * fields carry their bounds, the prompt posts as a classic form, the
 * conversation is visible, and icons have a size before any stylesheet.
 */

import { html, renderToString, resetIds } from "@c9up/aurora";
import { describe, expect, it } from "vitest";
import { Input } from "../../src/atoms/Input.js";
import { NativeSelect } from "../../src/atoms/NativeSelect.js";
import { Spinner } from "../../src/atoms/Spinner.js";
import { CheckIcon } from "../../src/lib/icons.js";
import {
	MessageScroller,
	MessageScrollerContent,
	MessageScrollerItem,
	MessageScrollerProvider,
	MessageScrollerViewport,
} from "../../src/organisms/MessageScroller.js";
import {
	PromptInput,
	PromptInputSubmit,
	PromptInputTextarea,
} from "../../src/organisms/PromptInput.js";

describe("on the server", () => {
	it("renders an Input's minlength and maxlength", () => {
		const page = renderToString(
			Input({
				type: "password",
				name: "password",
				minlength: 12,
				maxlength: 128,
				required: true,
			}),
		);
		expect(page).toContain('minlength="12"');
		expect(page).toContain('maxlength="128"');
		expect(page).toMatch(/<input[^>]*required/);
	});

	it("renders an Input without bounds with neither attribute", () => {
		const page = renderToString(Input({ name: "email" }));
		expect(page).not.toContain("minlength");
		expect(page).not.toContain("maxlength");
	});

	it("renders a PromptInput that posts, to its action, with a send button that can be pressed", () => {
		resetIds();
		const page = renderToString(
			PromptInput({
				action: "/assistant",
				onSubmit: () => {},
				children: () =>
					html`${PromptInputTextarea({ name: "question" })}${PromptInputSubmit({})}`,
			}),
		);
		expect(page).toMatch(/<form[^>]*method="post"[^>]*action="\/assistant"/);
		expect(page).toMatch(/<textarea[^>]*name="question"/);
		const button = page.match(/<button[^>]*type="submit"[^>]*>/)?.[0] ?? "";
		expect(button).not.toBe("");
		// The attribute, not the `disabled:` variants in its classes.
		expect(button).not.toMatch(/\sdisabled(?=[\s>=])/);
	});

	it("keeps a PromptInput's method when one is given", () => {
		resetIds();
		const page = renderToString(
			PromptInput({ method: "get", onSubmit: () => {} }),
		);
		expect(page).toMatch(/<form[^>]*method="get"/);
	});

	it("renders the conversation visible, for a page whose script does not run", () => {
		resetIds();
		const oneCall = renderToString(
			MessageScroller({
				children: MessageScrollerItem({ messageId: "m1", children: "Hello" }),
			}),
		);
		resetIds();
		const parts = renderToString(
			MessageScrollerProvider({
				children: () =>
					MessageScrollerViewport({
						children: MessageScrollerContent({
							children: MessageScrollerItem({
								messageId: "m1",
								children: "Hello",
							}),
						}),
					}),
			}),
		);
		for (const page of [oneCall, parts]) {
			expect(page).toContain("Hello");
			expect(page).not.toContain("data-pending-scroll=");
		}
	});

	it("sizes every 24-grid glyph before the stylesheet applies", () => {
		const pages = [
			renderToString(CheckIcon({ class: "size-4" })),
			renderToString(Spinner({})),
			renderToString(NativeSelect({ options: [{ value: "a", label: "A" }] })),
		];
		for (const page of pages) {
			expect(page).toMatch(/<svg[^>]*width="24"[^>]*height="24"/);
			expect(page).toContain('class="');
		}
	});
});

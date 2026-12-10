// @vitest-environment node
/**
 * MessageActions, MessageBranch and OpenIn on the server: the markup must
 * stand on its own before the script runs.
 */

import { html, renderToString, resetIds } from "@c9up/aurora";
import { describe, expect, it } from "vitest";
import {
	MessageAction,
	MessageActions,
} from "../../src/organisms/MessageActions.js";
import {
	MessageBranch,
	MessageBranchContent,
	MessageBranchNext,
	MessageBranchPage,
	MessageBranchPrevious,
	MessageBranchSelector,
} from "../../src/organisms/MessageBranch.js";
import {
	OpenIn,
	OpenInClaude,
	OpenInContent,
	OpenInTrigger,
} from "../../src/organisms/OpenInChat.js";

describe("AI message tools > server", () => {
	it("renders the actions as plain buttons, each its own tab stop", () => {
		resetIds();
		const markup = renderToString(
			MessageActions({
				children: html`${MessageAction({ label: "Retry" })}${MessageAction({
					label: "Copy",
					copy: "text",
					tooltip: "Copy",
				})}`,
			}),
		);
		expect(markup).toContain('role="toolbar"');
		expect(markup).toContain('aria-label="Retry"');
		expect(markup).not.toContain('tabindex="-1"');
		expect(markup).not.toMatch(/\sstyle=/);
	});

	it("shows only the current branch", () => {
		resetIds();
		const markup = renderToString(
			MessageBranch({
				defaultBranch: 1,
				children: () =>
					html`${MessageBranchContent({ children: ["Alpha", "Beta", "Gamma"] })}${MessageBranchSelector(
						{
							children: html`${MessageBranchPrevious({})}${MessageBranchPage({})}${MessageBranchNext({})}`,
						},
					)}`,
			}),
		);
		const boxes = markup.match(
			/<div[^>]*data-slot="message-branch-content"[^>]*>/g,
		);
		expect(boxes).toHaveLength(3);
		expect(boxes?.filter((box) => /\shidden/.test(box))).toHaveLength(2);
		expect(boxes?.[1]).not.toMatch(/\shidden/);
		expect(markup).toContain("2 of 3");
		expect(markup).not.toMatch(/\sstyle=/);
	});

	it("renders the OpenIn trigger without its portalled menu", () => {
		resetIds();
		const markup = renderToString(
			OpenIn({
				query: "q",
				children: () =>
					html`${OpenInTrigger({})}${OpenInContent({
						children: () => OpenInClaude({}),
					})}`,
			}),
		);
		expect(markup).toContain("Open in chat");
		expect(markup).not.toContain("Open in Claude");
		expect(markup).not.toMatch(/\sstyle=/);
	});
});

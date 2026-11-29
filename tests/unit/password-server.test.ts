// @vitest-environment node
/**
 * The password field and its meter rendered on the server, where there is no
 * document: the field arrives hidden and unchecked by any spell checker, the
 * meter empty, both before any script runs.
 */

import { html, renderToString, resetIds } from "@c9up/aurora";
import { describe, expect, it } from "vitest";
import { PasswordStrength } from "../../src/atoms/PasswordStrength.js";
import { PasswordInput } from "../../src/molecules/PasswordInput.js";

describe("on the server", () => {
	it("renders the field hidden, its eye a toggle that does not submit", () => {
		resetIds();
		const page = renderToString(
			html`<form>${PasswordInput({ name: "password", autocomplete: "new-password" })}</form>`,
		);
		expect(page).toMatch(/<input[^>]*type="password"/);
		expect(page).toContain('autocomplete="new-password"');
		expect(page).toContain('spellcheck="false"');
		expect(page).toContain('autocapitalize="off"');
		expect(page).toMatch(
			/<button[^>]*type="button"[^>]*data-slot="password-input-toggle"/,
		);
		expect(page).toContain('aria-pressed="false"');
		expect(page).toContain('aria-label="Show password"');
	});

	it("renders the meter for the password it is given, without a style attribute", () => {
		const page = renderToString(
			html`${PasswordStrength({ password: "correct horse battery staple" })}${PasswordStrength({ password: "" })}`,
		);
		expect(page).toContain('aria-valuenow="5"');
		expect(page).toContain('aria-valuetext="Very strong"');
		expect(page).toContain('aria-valuenow="0"');
		expect(page.match(/bg-green-600/g)).toHaveLength(5);
		expect(page).not.toContain("style=");
	});
});

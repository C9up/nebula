/**
 * PasswordInput and PasswordStrength in a document: the eye shows and hides
 * the password without losing it, the meter follows what is typed.
 */

import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	estimatePasswordStrength,
	PasswordStrength,
} from "../../src/atoms/PasswordStrength.js";
import { PasswordInput } from "../../src/molecules/PasswordInput.js";
import { type Mounted, mount, tick } from "./helpers.js";

const mounted: Mounted[] = [];
afterEach(() => {
	for (const m of mounted.splice(0)) m.dispose();
});

function render(template: Parameters<typeof mount>[0]): HTMLElement {
	const m = mount(template);
	mounted.push(m);
	return m.host;
}

function parts(host: HTMLElement) {
	const input = host.querySelector("input");
	const toggle = host.querySelector<HTMLButtonElement>(
		'[data-slot="password-input-toggle"]',
	);
	if (!(input instanceof HTMLInputElement) || toggle === null) {
		throw new Error("no field or toggle");
	}
	return { input, toggle };
}

describe("PasswordInput", () => {
	it("shows and hides the password, saying what a press does", async () => {
		const host = render(PasswordInput({ name: "password" }));
		const { input, toggle } = parts(host);
		expect(input.type).toBe("password");
		expect(input.getAttribute("autocomplete")).toBe("current-password");
		expect(input.getAttribute("spellcheck")).toBe("false");
		expect(input.getAttribute("autocapitalize")).toBe("off");
		expect(toggle.type).toBe("button");
		expect(toggle.getAttribute("aria-controls")).toBe(input.id);
		expect(toggle.getAttribute("aria-pressed")).toBe("false");
		expect(toggle.getAttribute("aria-label")).toBe("Show password");

		input.value = "s3cret!";
		toggle.click();
		await tick();
		expect(input.type).toBe("text");
		expect(input.value).toBe("s3cret!");
		expect(toggle.getAttribute("aria-pressed")).toBe("true");
		expect(toggle.getAttribute("aria-label")).toBe("Hide password");
		toggle.click();
		await tick();
		expect(input.type).toBe("password");
	});

	it("keeps the focus in the field when the eye is pressed with a mouse", () => {
		const host = render(PasswordInput({}));
		const { toggle } = parts(host);
		const press = new MouseEvent("mousedown", {
			bubbles: true,
			cancelable: true,
		});
		toggle.dispatchEvent(press);
		expect(press.defaultPrevented).toBe(true);
	});

	it("hides the password again when its form is submitted, and never submits itself", async () => {
		let submitted = 0;
		const host = render(
			html`<form @submit="${(event: Event) => {
				event.preventDefault();
				submitted++;
			}}">${PasswordInput({ name: "password", autocomplete: "new-password" })}</form>`,
		);
		const { input, toggle } = parts(host);
		expect(input.getAttribute("autocomplete")).toBe("new-password");
		toggle.click();
		await tick();
		expect(input.type).toBe("text");
		expect(submitted).toBe(0);

		host.querySelector("form")?.requestSubmit();
		expect(input.type).toBe("password");
		expect(submitted).toBe(1);
		await tick();
		expect(toggle.getAttribute("aria-pressed")).toBe("false");
	});

	it("follows a visibility the caller owns, with its own labels", async () => {
		const visible = signal(true);
		const seen: boolean[] = [];
		const host = render(
			PasswordInput({
				visible,
				onVisibleChange: (next) => {
					seen.push(next);
					visible(next);
				},
				showLabel: "Afficher le mot de passe",
				hideLabel: "Masquer le mot de passe",
			}),
		);
		const { input, toggle } = parts(host);
		expect(input.type).toBe("text");
		expect(toggle.getAttribute("aria-label")).toBe("Masquer le mot de passe");
		toggle.click();
		await tick();
		expect(seen).toEqual([false]);
		expect(input.type).toBe("password");
		expect(toggle.getAttribute("aria-label")).toBe("Afficher le mot de passe");
		visible(true);
		await tick();
		expect(input.type).toBe("text");
	});

	it("disables the eye with the field, and passes the field's props through", () => {
		const host = render(
			PasswordInput({
				id: "pw",
				disabled: true,
				invalid: true,
				defaultVisible: true,
				label: "Password",
			}),
		);
		const { input, toggle } = parts(host);
		expect(input.id).toBe("pw");
		expect(input.disabled).toBe(true);
		expect(input.type).toBe("text");
		expect(input.getAttribute("aria-label")).toBe("Password");
		expect(toggle.disabled).toBe(true);
		expect(
			host
				.querySelector('[data-slot="input-group"]')
				?.getAttribute("aria-invalid"),
		).toBe("true");
	});
});

describe("PasswordStrength", () => {
	function meter(host: HTMLElement) {
		const element = host.querySelector('[role="meter"]');
		const label = host.querySelector('[data-slot="password-strength-label"]');
		const bars = [
			...host.querySelectorAll('[data-slot="password-strength-bar"]'),
		];
		if (element === null || label === null) throw new Error("no meter");
		return {
			value: element.getAttribute("aria-valuenow"),
			text: element.getAttribute("aria-valuetext"),
			label: label.textContent,
			filled: bars.filter((bar) => !bar.classList.contains("bg-muted")).length,
			colours: bars.map((bar) =>
				[...bar.classList].find((name) =>
					/^bg-(red|orange|yellow|lime|green)-/.test(name),
				),
			),
		};
	}

	it("fills as many bars as the score, in the level's colour, as the password changes", async () => {
		const password = signal("");
		const host = render(PasswordStrength({ password, id: "strength" }));
		expect(
			host.querySelectorAll('[data-slot="password-strength-bar"]'),
		).toHaveLength(5);
		expect(meter(host)).toMatchObject({
			value: "0",
			text: "",
			label: "",
			filled: 0,
		});
		expect(host.querySelector("#strength")?.getAttribute("aria-live")).toBe(
			"polite",
		);

		password("password");
		await tick();
		expect(meter(host)).toMatchObject({
			value: "1",
			label: "Very weak",
			filled: 1,
		});
		expect(meter(host).colours[0]).toBe("bg-red-500");

		password("correct horse battery staple");
		await tick();
		const strong = meter(host);
		expect(strong).toMatchObject({
			value: "5",
			label: "Very strong",
			filled: 5,
		});
		expect(new Set(strong.colours)).toEqual(new Set(["bg-green-600"]));
		expect(
			host
				.querySelector('[data-slot="password-strength"]')
				?.getAttribute("data-strength"),
		).toBe("5");
	});

	it("takes another estimate and other names for the levels", async () => {
		const host = render(
			PasswordStrength({
				password: "anything",
				estimate: () => 3.4,
				labels: ["Très faible", "Faible", "Moyen", "Fort", "Très fort"],
				label: "Force du mot de passe",
			}),
		);
		const element = host.querySelector('[role="meter"]');
		expect(element?.getAttribute("aria-label")).toBe("Force du mot de passe");
		expect(meter(host)).toMatchObject({
			value: "3",
			label: "Moyen",
			filled: 3,
		});
		expect(meter(host).colours.slice(0, 3)).toEqual([
			"bg-yellow-500",
			"bg-yellow-500",
			"bg-yellow-500",
		]);
	});

	it("reads an odd estimate as a score from 0 to 5, an empty password as 0", () => {
		const score = (answer: number, password = "x") =>
			meter(render(PasswordStrength({ password, estimate: () => answer })))
				.value;
		expect(score(Number.NaN)).toBe("0");
		expect(score(-2)).toBe("0");
		expect(score(0.2)).toBe("1");
		expect(score(4.6)).toBe("5");
		expect(score(99)).toBe("5");
		expect(score(5, "")).toBe("0");
	});
});

describe("the built-in estimate", () => {
	const cases: [string, number][] = [
		["", 0],
		["password", 1],
		["P@ssw0rd!", 1],
		["azerty123", 1],
		["Soleil2024!", 1],
		["trustno1", 1],
		["aaaaaaaaaaaaaaaa", 1],
		["abcdefghijkl", 1],
		["qwertyuiopasdf", 1],
		["abcabcabcabc", 1],
		["Kx9#mP", 2],
		["Kx9#mPq2", 3],
		["Kx9#mPq2Lw7!", 4],
		["correct horse battery staple", 5],
		["Vg7$kL2!pQ9@xZ4&", 5],
	];
	for (const [password, expected] of cases) {
		it(`scores '${password}' ${expected}`, () => {
			expect(estimatePasswordStrength(password)).toBe(expected);
		});
	}

	it("counts the user's own name and email as nothing to guess", () => {
		const strong = estimatePasswordStrength("JeanDupont-Lausanne");
		const known = estimatePasswordStrength("JeanDupont-Lausanne", [
			"jean.dupont@example.ch",
			"Lausanne",
		]);
		expect(known).toBeLessThan(strong);
		expect(known).toBeLessThanOrEqual(2);
	});

	it("counts letters beyond ASCII as a wider alphabet", () => {
		expect(estimatePasswordStrength("ÉtéÀGenèveMëlï")).toBeGreaterThanOrEqual(
			4,
		);
	});
});

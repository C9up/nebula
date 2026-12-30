/**
 * Fields a person typed into or ticked on the server's page, then hydrated, in
 * Chromium: the control keeps it and the app is told.
 */

import "../../nebula.css";
import { component, html, hydrate, renderToString, signal } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { Checkbox } from "../../src/atoms/Checkbox.js";
import { Input } from "../../src/atoms/Input.js";
import { NativeSelect } from "../../src/atoms/NativeSelect.js";
import { Switch } from "../../src/atoms/Switch.js";
import { Textarea } from "../../src/atoms/Textarea.js";
import { RadioGroup, RadioGroupItem } from "../../src/molecules/RadioGroup.js";

let host: HTMLElement;
let dispose: (() => void) | undefined;

beforeEach(() => {
	host = document.createElement("div");
	document.body.appendChild(host);
});

afterEach(() => {
	dispose?.();
	dispose = undefined;
	host.remove();
});

/** Show the server's markup, let the person act on it, then hydrate. */
async function hydrated(
	view: () => unknown,
	before: () => Promise<unknown>,
): Promise<void> {
	const Page = component(() => html`<div>${view()}</div>`);
	host.innerHTML = renderToString(Page());
	await before();
	dispose = hydrate(host, Page);
}

function find<T extends HTMLElement>(selector: string): T {
	const found = host.querySelector<T>(selector);
	if (found === null) throw new Error(`no ${selector}`);
	return found;
}

const options = [
	{ value: "fr", label: "French" },
	{ value: "de", label: "German" },
];

describe("typed before hydration", () => {
	for (const controlled of [false, true]) {
		const how = controlled ? "controlled" : "uncontrolled";

		it(`Input, ${how}`, async () => {
			const value = signal("");
			await hydrated(
				() =>
					Input({
						value: controlled ? () => value() : undefined,
						onInput: (next) => value(next),
					}),
				() => userEvent.type(find("input"), "hello"),
			);
			expect(find<HTMLInputElement>("input").value).toBe("hello");
			expect(value()).toBe("hello");
		});

		it(`Textarea, ${how}`, async () => {
			const value = signal("");
			await hydrated(
				() =>
					Textarea({
						value: controlled ? () => value() : undefined,
						onInput: (next) => value(next),
					}),
				() => userEvent.type(find("textarea"), "one{Enter}two"),
			);
			expect(find<HTMLTextAreaElement>("textarea").value).toBe("one\ntwo");
			expect(value()).toBe("one\ntwo");
		});

		for (const [name, field] of [
			["Checkbox", Checkbox],
			["Switch", Switch],
		] as const) {
			it(`${name}, ${how}`, async () => {
				const on = signal(false);
				await hydrated(
					() =>
						field({
							checked: controlled ? () => on() : undefined,
							onCheckedChange: (next) => on(next),
						}),
					() => userEvent.click(find("input")),
				);
				expect(find<HTMLInputElement>("input").checked).toBe(true);
				expect(find("input").dataset.state).toBe("checked");
				expect(on()).toBe(true);
			});
		}

		it(`RadioGroup, ${how}`, async () => {
			const value = signal("a");
			await hydrated(
				() =>
					RadioGroup({
						name: "plan",
						value: controlled ? () => value() : undefined,
						defaultValue: controlled ? undefined : "a",
						onValueChange: (next) => value(next),
						children: () =>
							html`${RadioGroupItem({ value: "a", children: "A" })}${RadioGroupItem({ value: "b", children: "B" })}`,
					}),
				() => userEvent.click(find("input[value=b]")),
			);
			expect(find<HTMLInputElement>("input[value=b]").checked).toBe(true);
			expect(find("input[value=b]").dataset.state).toBe("checked");
			expect(find("input[value=a]").dataset.state).toBe("unchecked");
			expect(value()).toBe("b");
		});

		it(`NativeSelect, ${how}`, async () => {
			const value = signal("fr");
			await hydrated(
				() =>
					NativeSelect({
						options,
						value: controlled ? () => value() : undefined,
						onValueChange: (next) => value(next),
					}),
				() => userEvent.selectOptions(find("select"), "de"),
			);
			expect(find<HTMLSelectElement>("select").value).toBe("de");
			expect(value()).toBe("de");
		});
	}

	it("says nothing when nothing was touched", async () => {
		const heard: string[] = [];
		const hear = (what: string) => () => {
			heard.push(what);
		};
		await hydrated(
			() =>
				html`${Input({ value: "a", onInput: hear("input") })}${Input({ type: "range", onInput: hear("range") })}${Input({ onInput: hear("free") })}${Textarea({ value: "a\r\nb", onInput: hear("textarea") })}${Checkbox({ defaultChecked: true, onCheckedChange: hear("checkbox") })}${Switch({ onCheckedChange: hear("switch") })}${NativeSelect({ options, onValueChange: hear("select") })}${NativeSelect({ options, placeholder: "Pick", onValueChange: hear("placeholder") })}${NativeSelect({ options, value: "zz", onValueChange: hear("unknown") })}`,
			async () => {},
		);
		expect(heard).toEqual([]);
	});

	it("says nothing for fields made in the browser", () => {
		const heard: string[] = [];
		const hear = (what: string) => () => {
			heard.push(what);
		};
		const Page = component(
			() =>
				html`<div>${Input({ value: "a", onInput: hear("input") })}${Textarea({ value: "a\r\nb", onInput: hear("textarea") })}${NativeSelect({ options, value: "de", onValueChange: hear("select") })}${Checkbox({ checked: true, onCheckedChange: hear("checkbox") })}</div>`,
		);
		dispose = hydrate(host, Page);
		expect(heard).toEqual([]);
	});
});

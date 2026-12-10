import { html, hydrate, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThumbsUpIcon } from "../../src/lib/icons.js";
import { Rating, ratingFill } from "../../src/molecules/Rating.js";
import { mount } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

function radios(host: HTMLElement): HTMLInputElement[] {
	return [...host.querySelectorAll("input")].filter(
		(input) => input.type === "radio",
	);
}

function radio(host: HTMLElement, value: string): HTMLInputElement {
	const found = radios(host).find((input) => input.value === value);
	if (found === undefined) throw new Error(`no radio ${value}`);
	return found;
}

function fills(host: HTMLElement): (string | undefined)[] {
	return [
		...host.querySelectorAll<HTMLElement>("[data-slot='rating-item']"),
	].map((item) => item.dataset.state);
}

function checked(host: HTMLElement): string[] {
	return radios(host)
		.filter((input) => input.checked)
		.map((input) => input.value);
}

describe("ratingFill", () => {
	it("fills whole stars, then a half, rounding to the nearest half", () => {
		expect([1, 2, 3, 4, 5].map((p) => ratingFill(3.5, p))).toEqual([
			"full",
			"full",
			"full",
			"half",
			"empty",
		]);
		expect(ratingFill(4.2, 5)).toBe("empty");
		expect(ratingFill(4.3, 5)).toBe("half");
		expect(ratingFill(4.8, 5)).toBe("full");
		expect(ratingFill(0, 1)).toBe("empty");
	});
});

describe("Rating", () => {
	it("is a radio group of real radios sharing a name, one per value, each named", () => {
		const view = mount(Rating({ name: "score", label: "Your score" }));
		const group = view.host.querySelector("[data-slot='rating']");
		expect(group?.getAttribute("role")).toBe("radiogroup");
		expect(group?.getAttribute("aria-label")).toBe("Your score");
		const all = radios(view.host);
		expect(all.map((input) => input.value)).toEqual(["1", "2", "3", "4", "5"]);
		expect(all.every((input) => input.name === "score")).toBe(true);
		expect(all[0]?.getAttribute("aria-label")).toBe("1 star out of 5");
		expect(all[2]?.getAttribute("aria-label")).toBe("3 stars out of 5");
		view.dispose();
	});

	it("takes the names of its values, and its stars count from max", () => {
		const view = mount(
			Rating({
				name: "score",
				max: 3,
				itemLabel: (value, max) => `${value} étoiles sur ${max}`,
			}),
		);
		expect(radios(view.host).map((r) => r.getAttribute("aria-label"))).toEqual([
			"1 étoiles sur 3",
			"2 étoiles sur 3",
			"3 étoiles sur 3",
		]);
		expect(fills(view.host)).toHaveLength(3);
		view.dispose();
	});

	it("starts on defaultValue: its radio checked and the stars filled up to it", () => {
		const view = mount(Rating({ name: "score", defaultValue: 3 }));
		expect(checked(view.host)).toEqual(["3"]);
		expect(fills(view.host)).toEqual([
			"full",
			"full",
			"full",
			"empty",
			"empty",
		]);
		view.dispose();
	});

	it("chooses the clicked value and reports it", () => {
		const onValueChange = vi.fn();
		const view = mount(Rating({ name: "score", onValueChange }));
		radio(view.host, "4").click();
		expect(onValueChange).toHaveBeenLastCalledWith(4);
		expect(checked(view.host)).toEqual(["4"]);
		expect(fills(view.host)).toEqual(["full", "full", "full", "full", "empty"]);
		view.dispose();
	});

	it("keeps the chosen value on a second click unless clearable", () => {
		const view = mount(Rating({ name: "score", defaultValue: 2 }));
		radio(view.host, "2").click();
		expect(checked(view.host)).toEqual(["2"]);
		view.dispose();

		const onValueChange = vi.fn();
		const clearable = mount(
			Rating({
				name: "score",
				defaultValue: 2,
				clearable: true,
				onValueChange,
			}),
		);
		radio(clearable.host, "2").click();
		expect(onValueChange).toHaveBeenLastCalledWith(0);
		expect(checked(clearable.host)).toEqual([]);
		expect(fills(clearable.host)).toEqual([
			"empty",
			"empty",
			"empty",
			"empty",
			"empty",
		]);
		// Another value is still chosen as usual.
		radio(clearable.host, "5").click();
		expect(onValueChange).toHaveBeenLastCalledWith(5);
		expect(checked(clearable.host)).toEqual(["5"]);
		clearable.dispose();
	});

	it("scores by half a star with allowHalf: two radios a star, the half filled", () => {
		const view = mount(Rating({ name: "score", allowHalf: true, max: 3 }));
		expect(radios(view.host).map((input) => input.value)).toEqual([
			"0.5",
			"1",
			"1.5",
			"2",
			"2.5",
			"3",
		]);
		expect(radio(view.host, "2.5").getAttribute("aria-label")).toBe(
			"2.5 stars out of 3",
		);
		radio(view.host, "2.5").click();
		expect(fills(view.host)).toEqual(["full", "full", "half"]);
		view.dispose();
	});

	it("previews the value under the pointer, and shows the chosen one once it leaves", () => {
		const view = mount(Rating({ name: "score", defaultValue: 1 }));
		const group = view.host.querySelector("[data-slot='rating']");
		radio(view.host, "4").dispatchEvent(new Event("pointerenter"));
		expect(fills(view.host)).toEqual(["full", "full", "full", "full", "empty"]);
		expect(group?.hasAttribute("data-hover")).toBe(true);
		group?.dispatchEvent(new Event("pointerleave"));
		expect(fills(view.host)).toEqual([
			"full",
			"empty",
			"empty",
			"empty",
			"empty",
		]);
		expect(checked(view.host)).toEqual(["1"]);
		view.dispose();
	});

	it("follows a controlled value", () => {
		const score = signal<number | undefined>(2);
		const view = mount(Rating({ name: "score", value: score }));
		expect(checked(view.host)).toEqual(["2"]);
		score(5);
		expect(checked(view.host)).toEqual(["5"]);
		expect(fills(view.host)).toEqual(["full", "full", "full", "full", "full"]);
		view.dispose();
	});

	it("goes back to a controlled value the caller does not update", () => {
		const view = mount(Rating({ name: "score", value: 2 }));
		radio(view.host, "4").click();
		expect(checked(view.host)).toEqual(["2"]);
		view.dispose();
	});

	it("disables its radios and previews nothing while disabled", () => {
		const view = mount(Rating({ name: "score", disabled: true }));
		expect(radios(view.host).every((input) => input.disabled)).toBe(true);
		radio(view.host, "3").dispatchEvent(new Event("pointerenter"));
		expect(fills(view.host)[0]).toBe("empty");
		view.dispose();
	});

	it("wires into a Field: id, labelledby, describedby, required and invalid", () => {
		const view = mount(
			Rating({
				name: "score",
				id: "field-1",
				labelledBy: "field-1-label",
				describedBy: "field-1-description field-1-error",
				required: true,
				invalid: true,
			}),
		);
		const group = view.host.querySelector("[data-slot='rating']");
		expect(group?.id).toBe("field-1");
		expect(group?.getAttribute("aria-labelledby")).toBe("field-1-label");
		expect(group?.getAttribute("aria-describedby")).toBe(
			"field-1-description field-1-error",
		);
		expect(group?.getAttribute("aria-invalid")).toBe("true");
		expect(group?.getAttribute("aria-required")).toBe("true");
		expect(radios(view.host).every((input) => input.required)).toBe(true);
		view.dispose();
	});

	it("draws the icon it is given", () => {
		const view = mount(Rating({ name: "score", icon: ThumbsUpIcon, max: 2 }));
		// Two copies a star: the outline and the filled one.
		expect(view.host.querySelectorAll("svg")).toHaveLength(4);
		expect(view.host.querySelector("path")?.getAttribute("d")).toContain(
			"M15 5.88",
		);
		view.dispose();
	});
});

describe("Rating, unmounted", () => {
	it("leaves nothing behind", () => {
		for (const props of [
			{ name: "score", defaultValue: 3 },
			{ value: 2, readOnly: true },
		]) {
			const view = mount(Rating(props));
			view.dispose();
			expect(view.host.innerHTML).toBe("");
		}
	});
});

describe("Rating, read-only", () => {
	it("is one named image, with no controls", () => {
		const view = mount(Rating({ value: 4.5, readOnly: true }));
		const image = view.host.querySelector("[data-slot='rating']");
		expect(image?.getAttribute("role")).toBe("img");
		expect(image?.getAttribute("aria-label")).toBe("Rating: 4.5 out of 5");
		expect(radios(view.host)).toHaveLength(0);
		expect(view.host.querySelector("button")).toBeNull();
		expect(fills(view.host)).toEqual(["full", "full", "full", "full", "half"]);
		view.dispose();
	});

	it("takes its name in another language", () => {
		const view = mount(
			Rating({
				value: 4.5,
				readOnly: true,
				valueLabel: (value, max) =>
					`Note ${value.toLocaleString("fr-CH")} sur ${max}`,
			}),
		);
		expect(
			view.host
				.querySelector("[data-slot='rating']")
				?.getAttribute("aria-label"),
		).toBe("Note 4,5 sur 5");
		view.dispose();
	});

	it("still posts its value when named", () => {
		const view = mount(Rating({ name: "score", value: 3, readOnly: true }));
		const hidden = view.host.querySelector("input");
		expect(hidden?.type).toBe("hidden");
		expect(hidden?.value).toBe("3");
		view.dispose();
	});
});

describe("Rating before its script", () => {
	it("renders checked radios on the server, and no style attribute", () => {
		resetIds();
		const page = renderToString(
			html`<form>${Rating({ name: "score", defaultValue: 3, allowHalf: true })}</form>`,
		);
		expect(page.match(/type="radio"/g)).toHaveLength(10);
		expect(page).toMatch(/<input[^>]*value="3"[^>]*checked/);
		expect(page).not.toContain("style=");
	});

	it("keeps a value chosen before hydration, and reports it", () => {
		const onValueChange = vi.fn();
		const page = () =>
			html`<form>${Rating({ name: "score", defaultValue: 1, onValueChange })}</form>`;
		const host = document.createElement("div");
		document.body.appendChild(host);
		resetIds();
		host.innerHTML = renderToString(page());
		radio(host, "4").checked = true;
		hydrate(host, page);
		expect(checked(host)).toEqual(["4"]);
		expect(onValueChange).toHaveBeenLastCalledWith(4);
		expect(fills(host)).toEqual(["full", "full", "full", "full", "empty"]);
	});
});

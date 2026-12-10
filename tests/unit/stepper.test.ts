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
	Stepper,
	StepperContent,
	StepperDescription,
	StepperIndicator,
	StepperItem,
	StepperNext,
	StepperPrevious,
	type StepperProps,
	StepperSeparator,
	StepperTitle,
	StepperTrigger,
} from "../../src/molecules/Stepper.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const TITLES = ["Cart", "Shipping", "Payment"];

interface Options {
	valid?: Partial<Record<number, () => boolean>>;
	error?: Partial<Record<number, () => boolean>>;
	headings?: boolean;
}

/** A three-step order, as the docs' demo builds it. */
function order(
	props: Omit<StepperProps, "children"> = {},
	options: Options = {},
): TemplateResult {
	return Stepper({
		...props,
		children: () =>
			html`${TITLES.map((title, index) =>
				StepperItem({
					step: index + 1,
					valid: options.valid?.[index + 1],
					error: options.error?.[index + 1],
					children: () =>
						html`${StepperTrigger({
							children: html`${StepperIndicator()}${StepperTitle({ children: title })} ${StepperDescription({ children: `About ${title}` })}`,
						})}${index < TITLES.length - 1 ? StepperSeparator() : null}`,
				}),
			)}${TITLES.map((title, index) =>
				StepperContent({
					step: index + 1,
					children: html`${options.headings === false ? null : html`<h2>${title}</h2>`}<input name="${title.toLowerCase()}" />${StepperPrevious()}${StepperNext()}`,
				}),
			)}`,
	});
}

function triggers(host: HTMLElement): HTMLButtonElement[] {
	return [
		...host.querySelectorAll<HTMLButtonElement>(
			"[data-slot='stepper-trigger']",
		),
	];
}

function contents(host: HTMLElement): HTMLElement[] {
	return [
		...host.querySelectorAll<HTMLElement>("[data-slot='stepper-content']"),
	];
}

function states(host: HTMLElement): (string | undefined)[] {
	return [
		...host.querySelectorAll<HTMLElement>("[data-slot='stepper-item']"),
	].map((item) => item.dataset.state);
}

function visible(host: HTMLElement): number[] {
	return contents(host)
		.map((content, index) => (content.hidden ? 0 : index + 1))
		.filter((step) => step > 0);
}

function announcer(host: HTMLElement): string {
	return (
		host.querySelector("[data-slot='stepper-announcer']")?.textContent ?? ""
	);
}

function button(scope: Element | undefined, slot: string): HTMLButtonElement {
	const found = scope?.querySelector(`[data-slot='${slot}']`);
	if (!(found instanceof HTMLButtonElement)) throw new Error(`no ${slot}`);
	return found;
}

describe("Stepper", () => {
	it("marks the current step with aria-current and a state per step", () => {
		const view = mount(order({ defaultValue: 2 }));
		const [cart, shipping, payment] = triggers(view.host);
		expect(shipping?.getAttribute("aria-current")).toBe("step");
		expect(cart?.hasAttribute("aria-current")).toBe(false);
		expect(states(view.host)).toEqual(["completed", "active", "upcoming"]);
		expect(payment?.dataset.state).toBe("upcoming");
		view.dispose();
	});

	it("tells completed and failing steps by glyph and in words, not colour alone", () => {
		const view = mount(
			order({ defaultValue: 2 }, { error: { 3: () => true } }),
		);
		const [cart, shipping, payment] = triggers(view.host);
		const indicator = (trigger: Element | undefined) =>
			trigger?.querySelector("[data-slot='stepper-indicator']");

		expect(indicator(cart)?.querySelector("svg path")?.getAttribute("d")).toBe(
			"M20 6 9 17l-5-5",
		);
		expect(indicator(shipping)?.textContent).toBe("2");
		expect(indicator(payment)?.querySelector("svg")).not.toBeNull();
		expect(indicator(cart)?.getAttribute("aria-hidden")).toBe("true");
		expect(cart?.textContent?.replace(/\s+/g, " ").trim()).toBe(
			"Cart About Cart Completed",
		);
		expect(payment?.textContent).toContain("Error");
		expect(states(view.host)).toEqual(["completed", "active", "error"]);
		view.dispose();
	});

	it("takes its state words in another language", () => {
		const view = mount(
			order({
				defaultValue: 2,
				completedLabel: "Terminée",
				errorLabel: "Erreur",
			}),
		);
		expect(triggers(view.host)[0]?.textContent).toContain("Terminée");
		view.dispose();
	});

	it("shows only the current step's content once mounted, and moves on a trigger", () => {
		const onValueChange = vi.fn();
		const view = mount(order({ onValueChange }));
		expect(visible(view.host)).toEqual([1]);
		triggers(view.host)[2]?.click();
		expect(onValueChange).toHaveBeenLastCalledWith(3);
		expect(visible(view.host)).toEqual([3]);
		expect(triggers(view.host)[2]?.getAttribute("aria-current")).toBe("step");
		view.dispose();
	});

	it("moves focus to the new step's title and announces it", async () => {
		const view = mount(order());
		expect(announcer(view.host)).toBe("");
		triggers(view.host)[1]?.click();
		await tick();
		const heading = contents(view.host)[1]?.querySelector("h2");
		expect(document.activeElement).toBe(heading);
		expect(heading?.getAttribute("tabindex")).toBe("-1");
		expect(announcer(view.host)).toBe("Step 2 of 3: Shipping");
		view.dispose();
	});

	it("focuses the content, named by the title, when it has no heading", async () => {
		const view = mount(
			order(
				{
					announcement: (position, total, title) =>
						`Étape ${position} sur ${total} : ${title}`,
				},
				{ headings: false },
			),
		);
		const panel = contents(view.host)[2];
		const title = triggers(view.host)[2]?.querySelector(
			"[data-slot='stepper-title']",
		);
		expect(panel?.getAttribute("aria-labelledby")).toBe(title?.id);
		triggers(view.host)[2]?.click();
		await tick();
		expect(document.activeElement).toBe(panel);
		expect(announcer(view.host)).toBe("Étape 3 sur 3 : Payment");
		view.dispose();
	});

	it("does not move focus on first render", async () => {
		const view = mount(order({ defaultValue: 2 }));
		await tick();
		expect(document.activeElement).toBe(document.body);
		expect(announcer(view.host)).toBe("");
		view.dispose();
	});

	it("follows a controlled value, and announces it", async () => {
		const step = signal<number | undefined>(1);
		const view = mount(order({ value: step }));
		step(3);
		expect(visible(view.host)).toEqual([3]);
		await tick();
		expect(announcer(view.host)).toBe("Step 3 of 3: Payment");
		view.dispose();
	});

	it("moves with Next and Back, which disable at the ends", () => {
		const view = mount(order());
		const first = contents(view.host)[0];
		expect(button(first, "stepper-previous").disabled).toBe(true);
		expect(button(first, "stepper-previous").textContent).toBe("Back");
		button(first, "stepper-next").click();
		expect(visible(view.host)).toEqual([2]);
		button(contents(view.host)[1], "stepper-next").click();
		expect(visible(view.host)).toEqual([3]);
		expect(button(contents(view.host)[2], "stepper-next").disabled).toBe(true);
		button(contents(view.host)[2], "stepper-previous").click();
		expect(visible(view.host)).toEqual([2]);
		view.dispose();
	});

	it("lets any step be reached when not linear", () => {
		const view = mount(order({}, { valid: { 1: () => false } }));
		expect(triggers(view.host)[2]?.hasAttribute("aria-disabled")).toBe(false);
		triggers(view.host)[2]?.click();
		expect(visible(view.host)).toEqual([3]);
		view.dispose();
	});
});

describe("Stepper, unmounted", () => {
	it("leaves nothing behind", () => {
		const view = mount(order());
		view.dispose();
		expect(view.host.innerHTML).toBe("");
	});
});

describe("Stepper, linear", () => {
	it("keeps an upcoming step out of reach while a step before it is not valid", () => {
		const cartDone = signal(false);
		const onInvalidStep = vi.fn();
		const view = mount(
			order(
				{ linear: true, onInvalidStep },
				{ valid: { 1: () => cartDone(), 2: () => false } },
			),
		);
		const [, shipping, payment] = triggers(view.host);
		expect(shipping?.getAttribute("aria-disabled")).toBe("true");
		expect(payment?.getAttribute("aria-disabled")).toBe("true");

		shipping?.click();
		expect(visible(view.host)).toEqual([1]);
		expect(onInvalidStep).toHaveBeenLastCalledWith(1);
		button(contents(view.host)[0], "stepper-next").click();
		expect(visible(view.host)).toEqual([1]);

		cartDone(true);
		expect(shipping?.hasAttribute("aria-disabled")).toBe(false);
		expect(payment?.getAttribute("aria-disabled")).toBe("true");
		payment?.click();
		expect(onInvalidStep).toHaveBeenLastCalledWith(2);
		shipping?.click();
		expect(visible(view.host)).toEqual([2]);
		view.dispose();
	});

	it("always lets the person go back", () => {
		const view = mount(
			order(
				{ linear: true, defaultValue: 3 },
				{ valid: { 1: () => false, 2: () => false } },
			),
		);
		triggers(view.host)[0]?.click();
		expect(visible(view.host)).toEqual([1]);
		view.dispose();
	});

	it("does not count an invalid step behind the current one as completed", () => {
		const view = mount(
			order({ linear: true, defaultValue: 3 }, { valid: { 1: () => false } }),
		);
		expect(states(view.host)).toEqual(["upcoming", "completed", "active"]);
		view.dispose();
	});
});

describe("Stepper, vertical", () => {
	it("lays its items out in a column, with a content inside its item", () => {
		const view = mount(
			Stepper({
				orientation: "vertical",
				children: () =>
					html`${[1, 2].map((step) =>
						StepperItem({
							step,
							children: () =>
								html`${StepperTrigger({
									children: html`${StepperIndicator()}${StepperTitle({ children: `Step ${step}` })}`,
								})}${StepperSeparator()}${StepperContent({ children: `Body ${step}` })}`,
						}),
					)}`,
			}),
		);
		const root = view.host.querySelector("[data-slot='stepper']");
		expect(root?.getAttribute("data-orientation")).toBe("vertical");
		expect(root?.classList.contains("data-vertical:flex-col")).toBe(true);
		expect(visible(view.host)).toEqual([1]);
		triggers(view.host)[1]?.click();
		expect(visible(view.host)).toEqual([2]);
		view.dispose();
	});
});

describe("Stepper before its script", () => {
	it("shows every step in order, and no Back or Next", () => {
		resetIds();
		const page = renderToString(
			html`<form>${order({ defaultValue: 2 })}</form>`,
		);
		const host = document.createElement("div");
		host.innerHTML = page;
		expect(contents(host).map((content) => content.hidden)).toEqual([
			false,
			false,
			false,
		]);
		expect(
			[...host.querySelectorAll("input")].map((input) => input.name),
		).toEqual(["cart", "shipping", "payment"]);
		expect(
			[...host.querySelectorAll("[data-slot='stepper-next']")].every((next) =>
				next.hasAttribute("hidden"),
			),
		).toBe(true);
		expect(page).toContain('aria-current="step"');
		expect(page).not.toContain("style=");
	});

	it("hides the other steps once hydrated, keeping what was typed", () => {
		const page = () => html`<form>${order()}</form>`;
		const host = document.createElement("div");
		document.body.appendChild(host);
		resetIds();
		host.innerHTML = renderToString(page());
		const shipping = host.querySelector<HTMLInputElement>(
			"input[name='shipping']",
		);
		if (shipping !== null) shipping.value = "Rue du Lac 1";
		hydrate(host, page);
		expect(visible(host)).toEqual([1]);
		expect(
			host.querySelector<HTMLInputElement>("input[name='shipping']")?.value,
		).toBe("Rue du Lac 1");
		expect(
			button(contents(host)[0], "stepper-next").hasAttribute("hidden"),
		).toBe(false);
	});
});

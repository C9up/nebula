import {
	html,
	hydrate,
	renderToString,
	resetIds,
	signal,
	type TemplateResult,
} from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Slider } from "../../src/atoms/Slider.js";
import { Field, FieldLabel, fieldIds } from "../../src/molecules/Field.js";
import { ColorPicker } from "../../src/organisms/ColorPicker.js";
import { mount, portals, press } from "./helpers.js";

afterEach(() => {
	vi.unstubAllGlobals();
	document.body.innerHTML = "";
});

function element<T extends Element>(
	selector: string,
	type: new () => T,
	root: ParentNode = document,
): T {
	const found = root.querySelector(selector);
	if (!(found instanceof type)) throw new Error(`no ${selector}`);
	return found;
}

const trigger = (): HTMLButtonElement =>
	element("[data-slot=color-picker-trigger]", HTMLButtonElement);
const hidden = (): HTMLInputElement =>
	element("input[type=hidden]", HTMLInputElement);
const thumb = (): HTMLElement =>
	element("[data-slot=color-picker-thumb]", HTMLElement);
const range = (slot: string): HTMLInputElement =>
	element(`[data-slot=${slot}] input[type=range]`, HTMLInputElement);
const textField = (): HTMLInputElement =>
	element("[data-slot=color-picker-text]", HTMLInputElement);

function slide(input: HTMLInputElement, value: number): void {
	input.value = String(value);
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

function enter(input: HTMLInputElement, text: string): void {
	input.value = text;
	input.dispatchEvent(new Event("input", { bubbles: true }));
	input.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("ColorPicker > before the script", () => {
	it("renders a native colour input with the name, the value and no style attribute", () => {
		resetIds();
		const page = renderToString(
			ColorPicker({
				id: "brand",
				name: "brand",
				defaultValue: "rgb(59 130 246 / 0.5)",
				format: "rgb",
				swatches: ["#ef4444", { value: "#22c55e", label: "Green" }],
			}),
		);
		expect(page).toMatch(
			/<input[^>]*type="color"[^>]*id="brand"[^>]*name="brand"[^>]*value="#3b82f6"/,
		);
		// The native control only knows hex: the swatches are offered as such.
		expect(page).toMatch(
			/<datalist[^>]*>(<!--\$-->)?<option value="#ef4444"><\/option><option value="#22c55e">/,
		);
		expect(page).not.toContain("style=");
		expect(page).not.toContain('type="hidden"');
		expect(page).not.toContain("color-picker-trigger");
	});

	it("takes the native input's place once mounted", () => {
		const view = mount(ColorPicker({ name: "brand", defaultValue: "#3b82f6" }));
		expect(view.host.querySelector("input[type=color]")).toBeNull();
		expect(trigger().textContent).toContain("#3b82f6");
		expect(hidden().name).toBe("brand");
		expect(hidden().value).toBe("#3b82f6");
		view.dispose();
	});

	it("adopts a colour chosen in the native input before hydration", () => {
		const onValueChange = vi.fn<(value: string) => void>();
		const page = (): TemplateResult =>
			html`<form>${ColorPicker({ name: "brand", defaultValue: "#3b82f6", onValueChange })}</form>`;
		const host = document.createElement("div");
		document.body.appendChild(host);
		resetIds();
		host.innerHTML = renderToString(page());
		element("input[type=color]", HTMLInputElement, host).value = "#ff0000";
		hydrate(host, page);
		expect(element("input[type=hidden]", HTMLInputElement, host).value).toBe(
			"#ff0000",
		);
		expect(onValueChange).toHaveBeenCalledWith("#ff0000");
		expect(host.querySelector("input[type=color]")).toBeNull();
	});

	it("keeps the value when nothing was chosen before hydration", () => {
		const onValueChange = vi.fn<(value: string) => void>();
		const page = (): TemplateResult =>
			ColorPicker({ name: "brand", defaultValue: "#3B82F6", onValueChange });
		const host = document.createElement("div");
		document.body.appendChild(host);
		resetIds();
		host.innerHTML = renderToString(page());
		hydrate(host, page);
		expect(element("input[type=hidden]", HTMLInputElement, host).value).toBe(
			"#3b82f6",
		);
		expect(onValueChange).not.toHaveBeenCalled();
	});
});

describe("ColorPicker > the popup", () => {
	it("opens a named dialog with focus on the square's thumb", () => {
		const view = mount(ColorPicker({ defaultValue: "#3b82f6" }));
		expect(trigger().getAttribute("aria-haspopup")).toBe("dialog");
		expect(trigger().getAttribute("aria-expanded")).toBe("false");
		trigger().click();
		expect(portals()).toHaveLength(1);
		const dialog = element("[role=dialog]", HTMLElement);
		expect(dialog.getAttribute("aria-label")).toBe("Choose a color");
		expect(trigger().getAttribute("aria-controls")).toBe(dialog.id);
		expect(document.activeElement).toBe(thumb());
		document.dispatchEvent(press("Escape"));
		expect(portals()).toHaveLength(0);
		expect(document.activeElement).toBe(trigger());
		view.dispose();
	});

	it("names every control and gives its value in words", () => {
		const view = mount(ColorPicker({ defaultValue: "hsl(210 100% 50%)" }));
		trigger().click();
		expect(thumb().getAttribute("role")).toBe("slider");
		expect(thumb().getAttribute("aria-label")).toBe(
			"Saturation and brightness",
		);
		expect(thumb().getAttribute("aria-valuetext")).toBe(
			"saturation 100%, brightness 100%",
		);
		expect(range("color-picker-hue").getAttribute("aria-label")).toBe("Hue");
		expect(range("color-picker-hue").getAttribute("aria-valuetext")).toBe(
			"hue 210°",
		);
		expect(range("color-picker-alpha").getAttribute("aria-label")).toBe(
			"Opacity",
		);
		expect(range("color-picker-alpha").getAttribute("aria-valuetext")).toBe(
			"opacity 100%",
		);
		expect(textField().getAttribute("aria-label")).toBe("Color value");
		view.dispose();
	});

	it("takes every text from labels", () => {
		const view = mount(
			ColorPicker({
				defaultValue: "hsl(210 100% 50%)",
				swatches: ["#ff0000"],
				labels: {
					dialog: "Choisir une couleur",
					area: "Saturation et luminosité",
					areaValue: (s, v) => `saturation ${s} %, luminosité ${v} %`,
					hue: "Teinte",
					hueValue: (h) => `teinte ${h}°`,
					alpha: "Opacité",
					alphaValue: (a) => `opacité ${a} %`,
					input: "Valeur de la couleur",
					swatches: "Couleurs prédéfinies",
				},
			}),
		);
		trigger().click();
		expect(
			element("[role=dialog]", HTMLElement).getAttribute("aria-label"),
		).toBe("Choisir une couleur");
		expect(thumb().getAttribute("aria-valuetext")).toBe(
			"saturation 100 %, luminosité 100 %",
		);
		expect(range("color-picker-hue").getAttribute("aria-valuetext")).toBe(
			"teinte 210°",
		);
		expect(range("color-picker-alpha").getAttribute("aria-label")).toBe(
			"Opacité",
		);
		expect(textField().getAttribute("aria-label")).toBe("Valeur de la couleur");
		expect(
			element("[data-slot=color-picker-swatches]", HTMLElement).getAttribute(
				"aria-label",
			),
		).toBe("Couleurs prédéfinies");
		view.dispose();
	});

	it("moves the square's thumb with the arrows, by ten with Shift", () => {
		const onValueChange = vi.fn<(value: string) => void>();
		const view = mount(
			ColorPicker({
				defaultValue: "hsl(0 100% 25%)",
				format: "hsl",
				onValueChange,
			}),
		);
		trigger().click();
		// hsl(0 100% 25%) is HSV 0° 100% 50%.
		expect(thumb().getAttribute("aria-valuetext")).toBe(
			"saturation 100%, brightness 50%",
		);
		thumb().dispatchEvent(press("ArrowUp"));
		expect(thumb().getAttribute("aria-valuetext")).toBe(
			"saturation 100%, brightness 51%",
		);
		thumb().dispatchEvent(press("ArrowLeft", { shiftKey: true }));
		expect(thumb().getAttribute("aria-valuetext")).toBe(
			"saturation 90%, brightness 51%",
		);
		thumb().dispatchEvent(press("ArrowDown", { shiftKey: true }));
		thumb().dispatchEvent(press("ArrowRight"));
		expect(thumb().getAttribute("aria-valuetext")).toBe(
			"saturation 91%, brightness 41%",
		);
		expect(onValueChange).toHaveBeenCalledTimes(4);
		expect(hidden().value).toBe(onValueChange.mock.lastCall?.[0]);
		expect(hidden().value).toMatch(/^hsl\(0 /);
		view.dispose();
	});

	it("stops at the square's edges", () => {
		const view = mount(ColorPicker({ defaultValue: "#ffffff" }));
		trigger().click();
		thumb().dispatchEvent(press("ArrowUp", { shiftKey: true }));
		thumb().dispatchEvent(press("ArrowLeft", { shiftKey: true }));
		expect(thumb().getAttribute("aria-valuetext")).toBe(
			"saturation 0%, brightness 100%",
		);
		expect(hidden().value).toBe("#ffffff");
		view.dispose();
	});

	it("places the colour under the pointer and follows a drag", () => {
		const view = mount(ColorPicker({ defaultValue: "#ff0000" }));
		trigger().click();
		const area = element("[data-slot=color-picker-area]", HTMLElement);
		vi.spyOn(area, "getBoundingClientRect").mockReturnValue(
			new DOMRect(0, 0, 200, 100),
		);
		area.dispatchEvent(
			new MouseEvent("pointerdown", {
				bubbles: true,
				button: 0,
				clientX: 100,
				clientY: 25,
			}),
		);
		expect(thumb().getAttribute("aria-valuetext")).toBe(
			"saturation 50%, brightness 75%",
		);
		expect(document.activeElement).toBe(thumb());
		area.dispatchEvent(
			new MouseEvent("pointermove", {
				bubbles: true,
				clientX: 300,
				clientY: 0,
			}),
		);
		expect(hidden().value).toBe("#ff0000");
		area.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
		area.dispatchEvent(
			new MouseEvent("pointermove", { bubbles: true, clientX: 0, clientY: 0 }),
		);
		expect(hidden().value).toBe("#ff0000");
		view.dispose();
	});

	it("changes the hue and the opacity with their sliders", () => {
		const view = mount(ColorPicker({ defaultValue: "#ff0000" }));
		trigger().click();
		slide(range("color-picker-hue"), 120);
		expect(hidden().value).toBe("#00ff00");
		expect(range("color-picker-hue").getAttribute("aria-valuetext")).toBe(
			"hue 120°",
		);
		slide(range("color-picker-alpha"), 50);
		expect(hidden().value).toBe("#00ff0080");
		expect(range("color-picker-alpha").getAttribute("aria-valuetext")).toBe(
			"opacity 50%",
		);
		view.dispose();
	});

	it("keeps the hue of a colour taken to black", () => {
		const view = mount(ColorPicker({ defaultValue: "hsl(210 100% 50%)" }));
		trigger().click();
		for (let i = 0; i < 10; i += 1)
			thumb().dispatchEvent(press("ArrowDown", { shiftKey: true }));
		expect(hidden().value).toBe("#000000");
		expect(range("color-picker-hue").getAttribute("aria-valuetext")).toBe(
			"hue 210°",
		);
		view.dispose();
	});

	it("leaves out the opacity bar, and keeps values opaque, with alpha: false", () => {
		const view = mount(
			ColorPicker({ defaultValue: "#ff000080", alpha: false }),
		);
		expect(hidden().value).toBe("#ff0000");
		trigger().click();
		expect(document.querySelector("[data-slot=color-picker-alpha]")).toBeNull();
		enter(textField(), "rgb(0 0 255 / 0.5)");
		expect(hidden().value).toBe("#0000ff");
		view.dispose();
	});

	it("reads hex, rgb, hsl and oklch in the text field, and writes the format", () => {
		const view = mount(ColorPicker({ defaultValue: "#000000", format: "rgb" }));
		expect(hidden().value).toBe("rgb(0 0 0)");
		trigger().click();
		enter(textField(), "#ff0000");
		expect(hidden().value).toBe("rgb(255 0 0)");
		expect(textField().value).toBe("rgb(255 0 0)");
		enter(textField(), "hsl(120 100% 50%)");
		expect(hidden().value).toBe("rgb(0 255 0)");
		enter(textField(), "oklch(45.2% 0.3132 264.05)");
		expect(hidden().value).toBe("rgb(0 0 255)");
		enter(textField(), "rgb(0 0 255 / 0.25)");
		expect(hidden().value).toBe("rgb(0 0 255 / 0.25)");
		view.dispose();
	});

	it("marks an entry that is not a colour, and keeps the value", () => {
		const view = mount(ColorPicker({ defaultValue: "#3b82f6" }));
		trigger().click();
		enter(textField(), "not a colour");
		expect(textField().getAttribute("aria-invalid")).toBe("true");
		expect(hidden().value).toBe("#3b82f6");
		textField().value = "#fff";
		textField().dispatchEvent(new Event("input", { bubbles: true }));
		expect(textField().getAttribute("aria-invalid")).toBeNull();
		textField().dispatchEvent(press("Enter"));
		expect(hidden().value).toBe("#ffffff");
		expect(textField().value).toBe("#ffffff");
		view.dispose();
	});

	it("offers the swatches and marks the current one", () => {
		const onValueChange = vi.fn<(value: string) => void>();
		const view = mount(
			ColorPicker({
				defaultValue: "#ef4444",
				swatches: ["#ef4444", { value: "#22c55e", label: "Green" }, "nope"],
				onValueChange,
			}),
		);
		trigger().click();
		const swatches = [
			...document.querySelectorAll<HTMLButtonElement>(
				"[data-slot=color-picker-swatch]",
			),
		];
		// An unreadable swatch is left out.
		expect(swatches.map((swatch) => swatch.getAttribute("aria-label"))).toEqual(
			["#ef4444", "Green"],
		);
		expect(
			swatches.map((swatch) => swatch.getAttribute("aria-pressed")),
		).toEqual(["true", "false"]);
		swatches[1]?.click();
		expect(onValueChange).toHaveBeenCalledWith("#22c55e");
		expect(
			swatches.map((swatch) => swatch.getAttribute("aria-pressed")),
		).toEqual(["false", "true"]);
		expect(portals()).toHaveLength(1);
		view.dispose();
	});
});

describe("ColorPicker > EyeDropper", () => {
	it("is not offered when the browser has none", () => {
		const view = mount(ColorPicker({}));
		trigger().click();
		expect(
			document.querySelector("[data-slot=color-picker-eye-dropper]"),
		).toBeNull();
		view.dispose();
	});

	it("is offered when the browser has one, and keeps the opacity", async () => {
		const open = vi.fn(() => Promise.resolve({ sRGBHex: "#00ff00" }));
		vi.stubGlobal(
			"EyeDropper",
			class {
				open = open;
			},
		);
		const view = mount(ColorPicker({ defaultValue: "#ff000080" }));
		trigger().click();
		const button = element(
			"[data-slot=color-picker-eye-dropper]",
			HTMLButtonElement,
		);
		expect(button.getAttribute("aria-label")).toBe(
			"Pick a color from the screen",
		);
		button.click();
		await vi.waitFor(() => expect(hidden().value).toBe("#00ff0080"));
		expect(open).toHaveBeenCalledTimes(1);
		view.dispose();
	});

	it("changes nothing when the eyedropper is dismissed", async () => {
		const open = vi.fn(() =>
			Promise.reject(new DOMException("", "AbortError")),
		);
		vi.stubGlobal(
			"EyeDropper",
			class {
				open = open;
			},
		);
		const view = mount(ColorPicker({ defaultValue: "#ff0000" }));
		trigger().click();
		element("[data-slot=color-picker-eye-dropper]", HTMLButtonElement).click();
		await vi.waitFor(() => expect(open).toHaveBeenCalled());
		await Promise.resolve();
		expect(hidden().value).toBe("#ff0000");
		view.dispose();
	});
});

describe("ColorPicker > controlled", () => {
	it("follows a signal it updates", () => {
		const color = signal<string | undefined>("#ff0000");
		const view = mount(
			ColorPicker({ value: color, onValueChange: (next) => color(next) }),
		);
		trigger().click();
		slide(range("color-picker-hue"), 240);
		expect(color()).toBe("#0000ff");
		color("hsl(120 100% 50%)");
		expect(hidden().value).toBe("#00ff00");
		expect(range("color-picker-hue").value).toBe("120");
		view.dispose();
	});

	it("snaps back when the caller does not follow", () => {
		const onValueChange = vi.fn<(value: string) => void>();
		const view = mount(ColorPicker({ value: "#ff0000", onValueChange }));
		trigger().click();
		slide(range("color-picker-hue"), 240);
		expect(onValueChange).toHaveBeenCalledWith("#0000ff");
		expect(hidden().value).toBe("#ff0000");
		view.dispose();
	});

	it("keeps moving at a brightness where a step does not change the 8-bit colour", () => {
		const color = signal<string | undefined>("hsl(0 0% 1%)");
		const view = mount(
			ColorPicker({ value: color, onValueChange: (next) => color(next) }),
		);
		trigger().click();
		const before = thumb().getAttribute("aria-valuetext");
		thumb().dispatchEvent(press("ArrowRight"));
		expect(thumb().getAttribute("aria-valuetext")).not.toBe(before);
		view.dispose();
	});
});

describe("ColorPicker > in a field", () => {
	it("is named by the label and described by the field and its value", () => {
		const ids = fieldIds();
		const view = mount(
			Field({
				ids,
				children: () =>
					html`${FieldLabel({ children: "Brand color" })}${ColorPicker({
						id: ids.control,
						name: "brand",
						describedBy: ids.describedBy,
						invalid: true,
						defaultValue: "#3b82f6",
					})}`,
			}),
		);
		expect(trigger().id).toBe(ids.control);
		const describedBy = trigger().getAttribute("aria-describedby") ?? "";
		const valueId = element("[data-slot=color-picker-value]", HTMLElement).id;
		expect(describedBy.split(" ")).toEqual([
			valueId,
			...ids.describedBy.split(" "),
		]);
		expect(trigger().getAttribute("aria-invalid")).toBe("true");
		element("label", HTMLLabelElement).click();
		expect(portals()).toHaveLength(1);
		view.dispose();
	});

	it("names the native input before the script, too", () => {
		resetIds();
		const page = renderToString(
			ColorPicker({
				id: "c",
				label: "Accent",
				describedBy: "c-help",
				disabled: true,
			}),
		);
		expect(page).toMatch(
			/<input[^>]*aria-label="Accent"[^>]*aria-describedby="c-help"/,
		);
		expect(page).toMatch(/<input[^>]*type="color"[^>]*disabled/);
	});

	it("cannot be opened while disabled", () => {
		const view = mount(ColorPicker({ disabled: true }));
		expect(trigger().disabled).toBe(true);
		view.dispose();
	});
});

describe("Slider > valueText", () => {
	it("writes aria-valuetext, and nothing without it", () => {
		const view = mount(
			html`${Slider({ value: 30, valueText: (value) => `${value} percent` })}${Slider({ value: 30 })}`,
		);
		const [withText, without] = [
			...view.host.querySelectorAll<HTMLInputElement>("input[type=range]"),
		];
		expect(withText?.getAttribute("aria-valuetext")).toBe("30 percent");
		expect(without?.hasAttribute("aria-valuetext")).toBe(false);
		view.dispose();
	});
});

describe("ColorPicker > Content-Security-Policy", () => {
	it("writes no style attribute while mounting, opening and moving", () => {
		const names: string[] = [];
		const setAttribute = Element.prototype.setAttribute;
		const spy = vi
			.spyOn(Element.prototype, "setAttribute")
			.mockImplementation(function (this: Element, name, value) {
				names.push(name.toLowerCase());
				setAttribute.call(this, name, value);
			});
		const view = mount(
			ColorPicker({ defaultValue: "#3b82f6", swatches: ["#ef4444"] }),
		);
		trigger().click();
		thumb().dispatchEvent(press("ArrowLeft"));
		slide(range("color-picker-hue"), 90);
		spy.mockRestore();
		expect(names).not.toContain("style");
		// The positions are there all the same, through the CSSOM.
		expect(thumb().style.left).not.toBe("");
		view.dispose();
	});
});

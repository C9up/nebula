/// <reference lib="dom" />
/**
 * Tabs by the keyboard: in a browser, and where there is no DOM to ask (an
 * app drawn by orbit), through the `platform`.
 */
import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "../../src/molecules/Tabs.js";
import { orbitPlatform, usePlatform } from "../../src/primitives/platform.js";
import { press as keydown, mount } from "./helpers.js";
import { playOrbit } from "./orbit-parts.js";

afterEach(() => usePlatform(null));

const all = (selector: string) => [
	...document.querySelectorAll<HTMLElement>(selector),
];

/** Type a key where the focus is. */
function press(key: string, init: KeyboardEventInit = {}): void {
	document.activeElement?.dispatchEvent(keydown(key, init));
}

function tabs(
	options: {
		defaultValue?: string;
		orientation?: "horizontal" | "vertical";
		activateOnFocus?: boolean;
		late?: () => boolean;
	} = {},
) {
	const { late = () => true, ...props } = options;
	return Tabs({
		...props,
		children: () =>
			html`${TabsList({
				children: html`${TabsTrigger({ value: "a", children: "A" })}${() =>
					late()
						? TabsTrigger({ value: "b", children: "B" })
						: null}${TabsTrigger({ value: "off", children: "Off", disabled: true })}${TabsTrigger({ value: "c", children: "C" })}`,
			})}${["a", "b", "off", "c"].map((value) => TabsContent({ value, children: value }))}`,
	});
}

const triggers = () => all("[role='tab']");
const selected = () =>
	triggers()
		.filter((tab) => tab.getAttribute("aria-selected") === "true")
		.map((tab) => tab.textContent);
const stops = () =>
	triggers()
		.filter((tab) => tab.getAttribute("tabindex") === "0")
		.map((tab) => tab.textContent);
const focused = () => document.activeElement?.textContent;

describe("Tabs by the keyboard", () => {
	it("moves with the arrows, round the ends, past a disabled tab", () => {
		const view = mount(tabs());
		triggers()[0]?.focus();
		press("ArrowRight");
		expect([focused(), selected(), stops()]).toEqual(["B", ["B"], ["B"]]);
		press("ArrowRight");
		press("ArrowRight");
		expect(focused()).toBe("A");
		press("End");
		expect([focused(), selected()]).toEqual(["C", ["C"]]);
		press("Home");
		expect(selected()).toEqual(["A"]);
		press("ArrowDown");
		press("ArrowRight", { ctrlKey: true });
		expect(selected()).toEqual(["A"]);
		view.dispose();
	});

	it("is entered by Tab on the selected tab", () => {
		const view = mount(tabs({ defaultValue: "c" }));
		expect(stops()).toEqual(["C"]);
		triggers()[1]?.click();
		expect(stops()).toEqual(["B"]);
		view.dispose();
	});

	it("waits for Enter or Space when moving does not select", () => {
		const view = mount(tabs({ activateOnFocus: false }));
		triggers()[0]?.focus();
		press("ArrowLeft");
		expect([focused(), selected()]).toEqual(["C", ["A"]]);
		press("Enter");
		expect(selected()).toEqual(["C"]);
		view.dispose();
	});

	it("follows the order on screen of tabs that come and go", () => {
		const late = signal(false);
		const view = mount(tabs({ late }));
		triggers()[0]?.focus();
		late(true);
		press("ArrowRight");
		expect(focused()).toBe("B");
		late(false);
		expect(stops()).toHaveLength(1);
		view.dispose();
	});

	it("moves the other way in a page read from right to left", () => {
		document.body.style.direction = "rtl";
		const view = mount(tabs());
		triggers()[0]?.focus();
		press("ArrowLeft");
		expect(focused()).toBe("B");
		view.dispose();
		document.body.style.direction = "";
	});

	it("asks the platform where there is no DOM", () => {
		const asked: string[] = [];
		const text = (id: string) => document.getElementById(id)?.textContent;
		usePlatform(
			orbitPlatform({
				...playOrbit(),
				// Laid out as C, then B on its line, A below; nothing else shows.
				boxOf: (id) => {
					const places: Record<string, [number, number]> = {
						C: [0, 1],
						B: [50, 0],
						A: [0, 30],
					};
					const place = places[text(id) ?? ""];
					return place
						? { x: place[0], y: place[1], width: 40, height: 20 }
						: null;
				},
				focus: (id) => asked.push(text(id) ?? ""),
			}),
		);
		const view = mount(tabs());
		const list = all("[role='tablist']")[0];
		const key = (name: string) =>
			list?.dispatchEvent(new KeyboardEvent("keydown", { key: name }));
		key("Home");
		key("ArrowRight");
		key("ArrowRight");
		expect(asked).toEqual(["C", "B", "A"]);
		expect(selected()).toEqual(["A"]);
		view.dispose();
	});
});

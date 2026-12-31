/** MapView without a layout: the server's list, the words and the selection. */

import { hydrate, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MapView, type MapViewProps } from "../../src/organisms/MapView.js";
import { disposeAll, mount, press } from "./helpers.js";

afterEach(() => {
	disposeAll();
	document.body.innerHTML = "";
	vi.useRealTimers();
});

const PLACES = [
	{ id: "a", name: "Geneva", lat: 46.2, lng: 6.14, description: "Office" },
	{ id: "b", name: "Bern", lat: 46.95, lng: 7.45 },
	{ id: "c", name: "Zurich", lat: 47.37, lng: 8.54 },
];
const TILES = { url: "/{z}/{x}/{y}.png", attribution: "© Survey" };

const show = (props: Partial<MapViewProps> = {}) =>
	mount(MapView({ label: "Offices", places: PLACES, tiles: TILES, ...props }));
const part = (root: ParentNode, slot: string): HTMLElement => {
	const found = root.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
	if (found === null) throw new Error(`no ${slot}`);
	return found;
};
const buttons = (root: ParentNode) => [
	...root.querySelectorAll<HTMLElement>('[data-slot="map-view-place"]'),
];

describe("MapView", () => {
	it("lists the places before the script, then becomes a map", () => {
		const view = () =>
			MapView({ label: "Offices", places: PLACES, tiles: TILES });
		const host = document.createElement("div");
		document.body.append(host);
		resetIds();
		host.innerHTML = renderToString(view());
		expect(
			[...host.querySelectorAll("li")].map((item) => item.textContent),
		).toEqual(["Geneva Office", "Bern", "Zurich"]);
		expect(host.querySelector("button, img, [tabindex], [style]")).toBeNull();
		const stop = hydrate(host, view);
		expect(buttons(host)).toHaveLength(3);
		expect(part(host, "map-view-frame").getAttribute("tabindex")).toBe("0");
		expect(part(host, "map-view-attribution").textContent).toBe("© Survey");
		stop();
	});

	it("selects a place, and none once it is pressed again", () => {
		const changes: (string | null)[] = [];
		const { host } = show({ onValueChange: (id) => changes.push(id) });
		const [geneva, bern] = buttons(host);
		expect(geneva?.getAttribute("aria-label")).toBe("Geneva, Office");
		geneva?.click();
		expect(geneva?.getAttribute("aria-pressed")).toBe("true");
		bern?.click();
		expect(geneva?.getAttribute("aria-pressed")).toBe("false");
		bern?.click();
		expect(changes).toEqual(["a", "b", null]);
		expect(host.querySelector('[aria-pressed="true"]')).toBeNull();
	});

	it("follows a value it does not own", () => {
		const value = signal<string | null>("b");
		const { host } = show({ value });
		const pressed = () =>
			buttons(host).map((button) => button.getAttribute("aria-pressed"));
		expect(pressed()).toEqual(["false", "true", "false"]);
		buttons(host)[0]?.click();
		expect(pressed()).toEqual(["false", "true", "false"]);
		value(null);
		expect(pressed()).toEqual(["false", "false", "false"]);
	});

	it("is one tab stop for its places, which the arrows go through", () => {
		const { host } = show({ defaultValue: "b" });
		const stops = () => buttons(host).map((button) => button.tabIndex);
		expect(stops()).toEqual([-1, 0, -1]);
		const all = buttons(host);
		const go = (key: string) =>
			document.activeElement?.dispatchEvent(press(key, { cancelable: true }));
		all[1]?.focus();
		go("ArrowRight");
		expect(document.activeElement).toBe(all[2]);
		expect(stops()).toEqual([-1, -1, 0]);
		go("ArrowDown");
		expect(document.activeElement).toBe(all[0]);
		go("ArrowLeft");
		expect(document.activeElement).toBe(all[2]);
		go("Home");
		expect(document.activeElement).toBe(all[0]);
		go("End");
		expect(document.activeElement).toBe(all[2]);
	});

	it("keeps a tab stop when the place that had it goes", () => {
		const places = signal(PLACES);
		const { host } = show({ places });
		buttons(host)[2]?.focus();
		places(PLACES.slice(0, 2));
		expect(buttons(host).map((button) => button.tabIndex)).toEqual([0, -1]);
	});

	it("leaves out a place with no real position", () => {
		const { host } = show({
			places: [...PLACES, { id: "x", name: "?", lat: Number.NaN, lng: 0 }],
		});
		expect(buttons(host)).toHaveLength(3);
	});

	it("says a zoom once it rests, in the application's words", () => {
		vi.useFakeTimers();
		const view = show({
			defaultView: { lat: 46, lng: 6, zoom: 5 },
			labels: { zoom: "Niveau {zoom}", zoomIn: "Agrandir" },
		});
		const status = part(view.host, "map-view-status");
		const button = part(view.host, "map-view-zoom-in");
		expect(button.getAttribute("aria-label")).toBe("Agrandir");
		button.click();
		vi.advanceTimersByTime(200);
		button.click();
		expect(status.textContent).toBe("");
		vi.advanceTimersByTime(300);
		expect(status.textContent).toBe("Niveau 7");
		button.click();
		view.dispose();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("keeps its buttons focusable at a bound", () => {
		const { host } = show({
			tiles: { ...TILES, minZoom: 4, maxZoom: 5 },
			defaultView: { lat: 46, lng: 6, zoom: 5 },
		});
		const bounds = () =>
			["map-view-zoom-in", "map-view-zoom-out"].map((slot) =>
				part(host, slot).getAttribute("aria-disabled"),
			);
		expect(bounds()).toEqual(["true", "false"]);
		part(host, "map-view-zoom-out").click();
		expect(bounds()).toEqual(["false", "true"]);
	});

	it("leaves the browser its own keys", () => {
		const { host } = show();
		const key = press("+", { ctrlKey: true, cancelable: true });
		part(host, "map-view-frame").dispatchEvent(key);
		expect(key.defaultPrevented).toBe(false);
	});
});

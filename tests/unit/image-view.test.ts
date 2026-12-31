/**
 * ImageView without a layout: what the server renders, what the script adds,
 * and what it leaves behind.
 */

import { hydrate, renderToString, resetIds, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImageView } from "../../src/organisms/ImageView.js";
import { disposeAll, mount, press } from "./helpers.js";

afterEach(() => {
	disposeAll();
	document.body.innerHTML = "";
	vi.useRealTimers();
});

const find = (root: ParentNode, slot: string): HTMLElement => {
	const found = root.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
	if (found === null) throw new Error(`no ${slot}`);
	return found;
};

describe("ImageView", () => {
	it("shows the image alone before the script, then adds its controls", () => {
		const view = () => ImageView({ src: "/plan.png", alt: "Plan" });
		const host = document.createElement("div");
		document.body.append(host);
		resetIds();
		host.innerHTML = renderToString(view());
		expect(find(host, "image-view-image").getAttribute("src")).toBe(
			"/plan.png",
		);
		expect(host.querySelector("button")).toBeNull();
		expect(host.querySelector("[tabindex]")).toBeNull();
		expect(host.querySelector("[style]")).toBeNull();
		const stop = hydrate(host, view);
		const frame = find(host, "image-view-frame");
		expect(frame.getAttribute("tabindex")).toBe("0");
		expect(frame.getAttribute("aria-label")).toBe("Plan");
		expect(host.querySelectorAll("button")).toHaveLength(3);
		stop();
	});

	it("takes its words from labels, and hides the buttons on demand", () => {
		const { host } = mount(
			ImageView({
				src: "/plan.png",
				alt: "Plan",
				labels: { zoomIn: "Agrandir", hint: "Aide" },
			}),
		);
		expect(find(host, "image-view-zoom-in").getAttribute("aria-label")).toBe(
			"Agrandir",
		);
		expect(host.textContent).toContain("Aide");
		const bare = mount(
			ImageView({ src: "/plan.png", alt: "Plan", controls: false }),
		);
		expect(bare.host.querySelector("button")).toBeNull();
	});

	it("says a scale once it rests, and nothing after unmount", () => {
		vi.useFakeTimers();
		const scales: number[] = [];
		const src = signal("/a.png");
		const view = mount(
			ImageView({
				src,
				alt: "Plan",
				onScaleChange: (scale) => scales.push(scale),
			}),
		);
		const frame = find(view.host, "image-view-frame");
		const status = find(view.host, "image-view-status");
		frame.dispatchEvent(press("+"));
		vi.advanceTimersByTime(100);
		frame.dispatchEvent(press("+"));
		expect(status.textContent).toBe("");
		vi.advanceTimersByTime(300);
		expect(status.textContent).toBe("225%");
		src("/b.png");
		expect(scales).toEqual([1.5, 2.25, 1]);
		view.dispose();
		expect(vi.getTimerCount()).toBe(0);
		src("/c.png");
		expect(scales).toEqual([1.5, 2.25, 1]);
	});

	it("leaves the arrows to the page at scale 1, and Ctrl keys to the browser", () => {
		const { host } = mount(ImageView({ src: "/a.png", alt: "Plan" }));
		const frame = find(host, "image-view-frame");
		const arrow = press("ArrowDown", { cancelable: true });
		frame.dispatchEvent(arrow);
		expect(arrow.defaultPrevented).toBe(false);
		const browser = press("+", { ctrlKey: true, cancelable: true });
		frame.dispatchEvent(browser);
		expect(browser.defaultPrevented).toBe(false);
	});
});

describe("ImageView mounted again", () => {
	it("starts from the whole image", () => {
		const view = () => ImageView({ src: "/a.png", alt: "Plan" });
		const first = mount(view());
		find(first.host, "image-view-frame").dispatchEvent(press("+"));
		first.dispose();
		const { host } = mount(view());
		expect(find(host, "image-view-frame").dataset.zoomed).toBeUndefined();
		expect(
			find(host, "image-view-zoom-out").getAttribute("aria-disabled"),
		).toBe("true");
	});
});

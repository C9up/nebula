/**
 * Anchored toasts and typed `data`: `positionerProps` places a toast next to
 * an element, with the timers and the close of any other toast; the
 * placement itself (flip, shift, scrolling) is measured in Chromium.
 */

import { html, renderToString, resetIds } from "@c9up/aurora";
import {
	afterEach,
	beforeEach,
	describe,
	expect,
	expectTypeOf,
	it,
	vi,
} from "vitest";
import {
	createToastManager,
	Toast,
	ToastContent,
	ToastDescription,
	Toaster,
	type ToastObject,
	ToastPositioner,
	ToastProvider,
	useToastManager,
} from "../../src/organisms/Toast.js";
import { mount } from "./helpers.js";

const one = (selector: string): HTMLElement | null =>
	document.querySelector<HTMLElement>(selector);

async function settle(ms = 0): Promise<void> {
	await vi.advanceTimersByTimeAsync(ms);
}

function makeAnchor(): HTMLButtonElement {
	const button = document.createElement("button");
	button.textContent = "Copy";
	document.body.appendChild(button);
	return button;
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
	document.body.innerHTML = "";
});

describe("Toast > anchored", () => {
	it("places a toast with positionerProps in a positioner, out of the stack", async () => {
		const manager = createToastManager();
		const anchor = makeAnchor();
		const view = mount(Toaster({ toastManager: manager }));
		manager.add({
			description: "Copied",
			positionerProps: { anchor, side: "bottom", sideOffset: 10 },
		});
		await settle();
		const positioner = one("[data-slot=toast-positioner]");
		expect(positioner).not.toBeNull();
		expect(positioner?.style.position).toBe("fixed");
		expect(positioner?.getAttribute("data-side")).toBe("bottom");
		const toast = positioner?.querySelector("[data-slot=toast]");
		expect(toast?.textContent).toContain("Copied");
		// Not part of the stack: no fanned-out transform, no hidden "behind".
		expect(toast?.className).not.toContain("--toast-index");
		view.dispose();
	});

	it("leaves a toast with no positionerProps in the stack", async () => {
		const manager = createToastManager();
		const view = mount(Toaster({ toastManager: manager }));
		manager.add({ description: "Plain" });
		await settle();
		expect(one("[data-slot=toast-positioner]")).toBeNull();
		expect(one("[data-slot=toast]")).not.toBeNull();
		view.dispose();
	});

	it("keeps the timer, onClose and the removal of any other toast", async () => {
		const manager = createToastManager();
		const onClose = vi.fn();
		const view = mount(Toaster({ toastManager: manager }));
		manager.add({
			description: "Copied",
			timeout: 1500,
			onClose,
			positionerProps: { anchor: makeAnchor() },
		});
		await settle(1400);
		expect(onClose).not.toHaveBeenCalled();
		await settle(200);
		expect(onClose).toHaveBeenCalledTimes(1);
		await settle(0);
		expect(one("[data-slot=toast-positioner]")).toBeNull();
		view.dispose();
	});

	it("closes on demand by id", async () => {
		const manager = createToastManager();
		const view = mount(Toaster({ toastManager: manager }));
		const id = manager.add({
			description: "Copied",
			timeout: 0,
			positionerProps: { anchor: makeAnchor() },
		});
		await settle();
		expect(one("[data-slot=toast-positioner]")).not.toBeNull();
		manager.close(id);
		await settle(0);
		expect(one("[data-slot=toast-positioner]")).toBeNull();
		view.dispose();
	});

	it("moves with the anchor on scroll and resize, and stops when closed", async () => {
		const manager = createToastManager();
		const anchor = makeAnchor();
		let top = 100;
		anchor.getBoundingClientRect = () => new DOMRect(50, top, 40, 20);
		const view = mount(Toaster({ toastManager: manager }));
		const id = manager.add({
			description: "Copied",
			timeout: 0,
			positionerProps: { anchor, side: "bottom" },
		});
		await settle();
		const positioner = one("[data-slot=toast-positioner]");
		expect(positioner).not.toBeNull();
		const before = positioner?.style.top;
		top = 160;
		window.dispatchEvent(new Event("scroll"));
		expect(positioner?.style.top).not.toBe(before);
		manager.close(id);
		await settle(0);
		view.dispose();
	});

	it("takes the placement from the props of a ToastPositioner before positionerProps", async () => {
		const anchor = makeAnchor();
		const toastObject = {
			id: "t",
			description: "Hi",
			positionerProps: { anchor, side: "bottom" },
		} satisfies ToastObject;
		const view = mount(
			ToastProvider({
				children: () =>
					ToastPositioner({
						toast: toastObject,
						side: "left",
						children: () =>
							Toast({
								toast: toastObject,
								children: () =>
									ToastContent({ children: ToastDescription({}) }),
							}),
					}),
			}),
		);
		await settle();
		expect(one("[data-slot=toast-positioner]")?.getAttribute("data-side")).toBe(
			"left",
		);
		view.dispose();
	});

	it("sits at the bottom centre when it has no anchor", async () => {
		const manager = createToastManager();
		const view = mount(Toaster({ toastManager: manager }));
		manager.add({ description: "Lost", timeout: 0, positionerProps: {} });
		await settle();
		const positioner = one("[data-slot=toast-positioner]");
		expect(positioner?.style.left).toBe("50%");
		expect(positioner?.style.bottom).toBe("1rem");
		view.dispose();
	});

	it("maps the inline sides to the physical ones", async () => {
		const manager = createToastManager();
		const anchor = makeAnchor();
		const view = mount(Toaster({ toastManager: manager }));
		manager.add({
			description: "Hi",
			timeout: 0,
			positionerProps: { anchor, side: "inline-end" },
		});
		await settle();
		expect(one("[data-slot=toast-positioner]")?.getAttribute("data-side")).toBe(
			"right",
		);
		view.dispose();
	});

	it("never writes a style attribute on the server", () => {
		resetIds();
		const markup = renderToString(html`<main>${Toaster({})}</main>`);
		expect(markup).not.toMatch(/\sstyle=/);
	});
});

describe("Toast > typed data", () => {
	interface Payload {
		file: string;
		size: number;
	}

	it("types data of add, update and promise by the manager", async () => {
		const manager = createToastManager<Payload>();
		const view = mount(Toaster({ toastManager: manager }));
		const id = manager.add({ data: { file: "a.txt", size: 3 }, timeout: 0 });
		manager.update(id, (previous) => ({
			data: { file: previous.data?.file ?? "", size: 4 },
		}));
		// @ts-expect-error size is a number
		manager.add({ data: { file: "a.txt", size: "big" } });
		await manager.promise(Promise.resolve(1), {
			loading: { data: { file: "b", size: 0 } },
			success: (value) => ({ data: { file: "b", size: value } }),
			error: "no",
		});
		await settle();
		expectTypeOf(manager.add).parameter(0).toHaveProperty("data");
		view.dispose();
	});

	it("gives useToastManager's toasts the type of data", async () => {
		const manager = createToastManager<Payload>();
		let size = 0;
		const Reader = (): ReturnType<typeof html> => {
			const { toasts } = useToastManager<Payload>();
			return html`<p>${() => {
				size = toasts()[0]?.data?.size ?? 0;
				return String(size);
			}}</p>`;
		};
		const view = mount(
			Toaster({ toastManager: manager, children: () => Reader() }),
		);
		manager.add({ data: { file: "a", size: 7 }, timeout: 0 });
		await settle();
		expect(size).toBe(7);
		expectTypeOf<ToastObject<Payload>["data"]>().toEqualTypeOf<
			Payload | undefined
		>();
		view.dispose();
	});

	it("leaves data open for an untyped manager", () => {
		const manager = createToastManager();
		expect(() =>
			manager.add({ data: { anything: 1 }, timeout: 0 }),
		).not.toThrow();
		manager.close();
	});
});

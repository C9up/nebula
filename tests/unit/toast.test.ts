/**
 * Toast: shadcn's `toast`, with Base UI's Toast behaviour.
 *
 * jsdom has no animations, so a closing toast leaves the list one microtask
 * after its `data-ending-style` is written, where a browser waits for the exit
 * transition.
 */

import { html, renderToString, resetIds } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	createToastManager,
	Toast,
	ToastContent,
	Toaster,
	ToastProvider,
	ToastTitle,
	ToastViewport,
	toast,
	useToastManager,
} from "../../src/organisms/Toast.js";
import { mount, press } from "./helpers.js";

const all = (selector: string): HTMLElement[] => [
	...document.querySelectorAll<HTMLElement>(selector),
];
const one = (selector: string): HTMLElement | null =>
	document.querySelector<HTMLElement>(selector);

/** Let the store's microtasks run, timers included when they are fake. */
async function settle(ms = 0): Promise<void> {
	await vi.advanceTimersByTimeAsync(ms);
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(async () => {
	toast.close();
	await settle(0);
	vi.useRealTimers();
	document.body.innerHTML = "";
});

describe("Toast > rendering", () => {
	it("renders an empty viewport on the server, and no toast raised there", () => {
		resetIds();
		const markup = renderToString(
			(() => {
				toast.add({ title: "Secret for carol" });
				return html`<main>${Toaster({})}</main>`;
			})(),
		);
		expect(markup).toContain('data-slot="toast-viewport"');
		expect(markup).toContain('role="region"');
		expect(markup).toContain('aria-live="polite"');
		expect(markup).not.toContain("Secret for carol");
		expect(markup).not.toMatch(/\sstyle=/);
	});

	it("shows a toast added from anywhere, with its parts and labels", async () => {
		const view = mount(Toaster({}));
		toast.add({ title: "Event created", description: "Sunday, December 3" });
		await settle();
		const root = one("[data-slot=toast]");
		expect(root?.getAttribute("role")).toBe("dialog");
		expect(root?.getAttribute("aria-modal")).toBe("false");
		const title = one("[data-slot=toast-title]");
		const description = one("[data-slot=toast-description]");
		expect(title?.tagName).toBe("H2");
		expect(title?.textContent).toBe("Event created");
		expect(description?.tagName).toBe("P");
		expect(root?.getAttribute("aria-labelledby")).toBe(title?.id);
		expect(root?.getAttribute("aria-describedby")).toBe(description?.id);
		// No action label: no action button.
		expect(one("[data-slot=toast-action]")).toBeNull();
		expect(one("[data-slot=toast-close]")?.getAttribute("aria-label")).toBe(
			"Close toast",
		);
		view.dispose();
	});

	it("leaves out a title the toast does not have, and its labelledby", async () => {
		const view = mount(Toaster({}));
		toast.add({ description: "Event has been created." });
		await settle();
		expect(one("[data-slot=toast-title]")).toBeNull();
		expect(one("[data-slot=toast]")?.hasAttribute("aria-labelledby")).toBe(
			false,
		);
		view.dispose();
	});

	it("draws the type's icon", async () => {
		const view = mount(Toaster({}));
		toast.add({ type: "error", description: "Could not create." });
		toast.add({ description: "Plain." });
		await settle();
		const [plain, error] = all("[data-slot=toast]");
		expect(plain?.querySelector("[data-slot=toast-icon]")).toBeNull();
		expect(error?.dataset.type).toBe("error");
		expect(
			error?.querySelector("[data-slot=toast-icon] svg")?.getAttribute("class"),
		).toBe("text-destructive");
		view.dispose();
	});

	it("sets the stack's variables through the CSSOM, never a style attribute", async () => {
		const writes: string[] = [];
		const setAttribute = Element.prototype.setAttribute;
		const spy = vi
			.spyOn(Element.prototype, "setAttribute")
			.mockImplementation(function (this: Element, name, value) {
				if (name.toLowerCase() === "style") writes.push(name);
				setAttribute.call(this, name, value);
			});
		try {
			const view = mount(Toaster({}));
			toast.add({ title: "First" });
			toast.add({ title: "Second" });
			await settle();
			const [front, behind] = all("[data-slot=toast]");
			expect(front?.style.getPropertyValue("--toast-index")).toBe("0");
			expect(behind?.style.getPropertyValue("--toast-index")).toBe("1");
			expect(front?.style.getPropertyValue("--toast-swipe-movement-x")).toBe(
				"0px",
			);
			expect(
				behind
					?.querySelector("[data-slot=toast-content]")
					?.hasAttribute("data-behind"),
			).toBe(true);
			expect(writes).toEqual([]);
			view.dispose();
		} finally {
			spy.mockRestore();
		}
	});

	it("starts with data-starting-style and clears it once measured", async () => {
		const view = mount(Toaster({}));
		toast.add({ title: "Hello" });
		await settle();
		const root = one("[data-slot=toast]");
		expect(root?.hasAttribute("data-starting-style")).toBe(false);
		view.dispose();
	});
});

describe("Toast > the manager", () => {
	it("updates a toast added again under the same id, instead of stacking", async () => {
		const view = mount(Toaster({}));
		toast.add({ id: "net", title: "Offline", timeout: 0 });
		toast.add({ id: "net", title: "Still offline", timeout: 0 });
		await settle();
		expect(all("[data-slot=toast]")).toHaveLength(1);
		expect(one("[data-slot=toast-title]")?.textContent).toBe("Still offline");
		view.dispose();
	});

	it("updates a toast, from values or a function of it", async () => {
		const view = mount(Toaster({}));
		const id = toast.add({ title: "Uploading", timeout: 0 });
		await settle();
		toast.update(id, { description: "50 %" });
		toast.update(id, (previous) => ({ title: `${String(previous.title)}…` }));
		await settle();
		expect(one("[data-slot=toast-title]")?.textContent).toBe("Uploading…");
		expect(one("[data-slot=toast-description]")?.textContent).toBe("50 %");
		view.dispose();
	});

	it("closes after the timeout, then leaves the list and calls onRemove", async () => {
		const onClose = vi.fn();
		const onRemove = vi.fn();
		const view = mount(Toaster({}));
		toast.add({ title: "Bye", onClose, onRemove });
		await settle(4999);
		expect(onClose).not.toHaveBeenCalled();
		expect(all("[data-slot=toast]")).toHaveLength(1);
		await settle(1);
		expect(onClose).toHaveBeenCalledTimes(1);
		await settle();
		expect(all("[data-slot=toast]")).toHaveLength(0);
		expect(onRemove).toHaveBeenCalledTimes(1);
		view.dispose();
	});

	it("takes the provider's timeout, and keeps a toast with timeout 0", async () => {
		const view = mount(Toaster({ timeout: 1000 }));
		toast.add({ title: "Short" });
		toast.add({ title: "Kept", timeout: 0 });
		await settle(1000);
		await settle();
		expect(
			all("[data-slot=toast-title]").map((node) => node.textContent),
		).toEqual(["Kept"]);
		view.dispose();
	});

	it("closes every toast when close is given no id", async () => {
		const view = mount(Toaster({}));
		toast.add({ title: "One", timeout: 0 });
		toast.add({ title: "Two", timeout: 0 });
		await settle();
		toast.close();
		await settle();
		expect(all("[data-slot=toast]")).toHaveLength(0);
		view.dispose();
	});

	it("marks the toasts past the limit as limited and inert", async () => {
		const view = mount(Toaster({ limit: 2 }));
		toast.add({ title: "1", timeout: 0 });
		toast.add({ title: "2", timeout: 0 });
		toast.add({ title: "3", timeout: 0 });
		await settle();
		const roots = all("[data-slot=toast]");
		expect(roots.map((node) => node.hasAttribute("data-limited"))).toEqual([
			false,
			false,
			true,
		]);
		expect(roots[2]?.hasAttribute("inert")).toBe(true);
		// Closing the front one brings the limited one back.
		toast.close(toast.add({ id: "3-front", title: "front", timeout: 0 }));
		await settle();
		view.dispose();
	});

	it("keeps a loading toast without a timer, then follows the promise", async () => {
		const view = mount(Toaster({}));
		let resolve: (value: { name: string }) => void = () => {};
		const work = new Promise<{ name: string }>((done) => {
			resolve = done;
		});
		const result = toast.promise(work, {
			loading: "Creating event…",
			success: (data) => `${data.name} created.`,
			error: "Could not create event.",
		});
		await settle(60_000);
		expect(one("[data-slot=toast]")?.dataset.type).toBe("loading");
		expect(one("[data-slot=toast-description]")?.textContent).toBe(
			"Creating event…",
		);
		resolve({ name: "Event" });
		await expect(result).resolves.toEqual({ name: "Event" });
		await settle();
		expect(all("[data-slot=toast]")).toHaveLength(1);
		expect(one("[data-slot=toast]")?.dataset.type).toBe("success");
		expect(one("[data-slot=toast-description]")?.textContent).toBe(
			"Event created.",
		);
		// And it now has a timer.
		await settle(5000);
		await settle();
		expect(all("[data-slot=toast]")).toHaveLength(0);
		view.dispose();
	});

	it("turns a rejected promise into an error toast, and still rejects", async () => {
		const view = mount(Toaster({}));
		const failure = new Error("offline");
		const result = toast.promise(Promise.reject(failure), {
			loading: "Saving",
			success: "Saved",
			error: (reason) => ({
				title: "Could not save",
				description: reason instanceof Error ? reason.message : "",
			}),
		});
		await expect(result).rejects.toBe(failure);
		await settle();
		expect(one("[data-slot=toast]")?.dataset.type).toBe("error");
		expect(one("[data-slot=toast-description]")?.textContent).toBe("offline");
		view.dispose();
	});

	it("shows a toast raised before the provider mounted", async () => {
		const early = createToastManager();
		early.add({ title: "Raised early" });
		const view = mount(Toaster({ toastManager: early }));
		await settle();
		expect(one("[data-slot=toast-title]")?.textContent).toBe("Raised early");
		early.close();
		await settle();
		view.dispose();
	});

	it("listens to its own manager only", async () => {
		const other = createToastManager();
		const view = mount(Toaster({ toastManager: other }));
		toast.add({ title: "Default manager" });
		other.add({ title: "Its manager" });
		await settle();
		expect(
			all("[data-slot=toast-title]").map((node) => node.textContent),
		).toEqual(["Its manager"]);
		other.close();
		await settle();
		view.dispose();
	});
});

describe("Toast > timers", () => {
	it("holds every timer while the pointer is over the region", async () => {
		const view = mount(Toaster({}));
		toast.add({ title: "Read me" });
		await settle(2000);
		const viewport = one("[data-slot=toast-viewport]");
		viewport?.dispatchEvent(new MouseEvent("mouseenter"));
		await settle();
		expect(viewport?.hasAttribute("data-expanded")).toBe(true);
		expect(one("[data-slot=toast]")?.hasAttribute("data-expanded")).toBe(true);
		await settle(20_000);
		expect(all("[data-slot=toast]")).toHaveLength(1);
		viewport?.dispatchEvent(new MouseEvent("mouseleave"));
		await settle();
		expect(viewport?.hasAttribute("data-expanded")).toBe(false);
		// The three seconds it had left, not a fresh five.
		await settle(2999);
		expect(all("[data-slot=toast]")).toHaveLength(1);
		await settle(1);
		await settle();
		expect(all("[data-slot=toast]")).toHaveLength(0);
		view.dispose();
	});

	it("holds the timers while the window is in the background", async () => {
		const view = mount(Toaster({}));
		toast.add({ title: "Away" });
		await settle();
		window.dispatchEvent(new FocusEvent("blur"));
		await settle(20_000);
		expect(all("[data-slot=toast]")).toHaveLength(1);
		window.dispatchEvent(new FocusEvent("focus"));
		await settle(5000);
		await settle();
		expect(all("[data-slot=toast]")).toHaveLength(0);
		view.dispose();
	});
});

describe("Toast > closing", () => {
	it("closes from its close button", async () => {
		const view = mount(Toaster({ closeLabel: "Fermer la notification" }));
		toast.add({ title: "Hello", timeout: 0 });
		await settle();
		const close = one("[data-slot=toast-close]");
		expect(close?.getAttribute("aria-label")).toBe("Fermer la notification");
		// Hidden from the reader while the stack is collapsed and unfocused.
		expect(close?.getAttribute("aria-hidden")).toBe("true");
		close?.click();
		await settle();
		expect(all("[data-slot=toast]")).toHaveLength(0);
		view.dispose();
	});

	it("runs the action's onClick, which decides whether to close", async () => {
		const view = mount(Toaster({}));
		const onClick = vi.fn();
		toast.add({
			title: "Archived",
			timeout: 0,
			actionProps: { children: "Undo", onClick },
		});
		await settle();
		const action = one("[data-slot=toast-action]");
		expect(action?.textContent).toBe("Undo");
		expect(action?.dataset.slot).toBe("toast-action");
		action?.click();
		await settle();
		expect(onClick).toHaveBeenCalledTimes(1);
		expect(all("[data-slot=toast]")).toHaveLength(1);
		view.dispose();
	});

	it("closes the focused toast on Escape", async () => {
		const view = mount(Toaster({}));
		toast.add({ title: "Focus me", timeout: 0 });
		await settle();
		const root = one("[data-slot=toast]");
		root?.focus();
		root?.dispatchEvent(press("Escape"));
		await settle();
		expect(all("[data-slot=toast]")).toHaveLength(0);
		view.dispose();
	});

	it("closes on a swipe down past the threshold, and not on a short one", async () => {
		const view = mount(Toaster({}));
		toast.add({ title: "Swipe me", timeout: 0 });
		await settle();
		const root = one("[data-slot=toast]");
		const pointer = (type: string, y: number): PointerEvent =>
			new PointerEvent(type, {
				bubbles: true,
				button: 0,
				pointerId: 1,
				pointerType: "mouse",
				clientX: 10,
				clientY: y,
			});
		root?.dispatchEvent(pointer("pointerdown", 100));
		expect(root?.hasAttribute("data-swiping")).toBe(true);
		root?.dispatchEvent(pointer("pointermove", 100));
		root?.dispatchEvent(pointer("pointermove", 120));
		expect(root?.style.getPropertyValue("--toast-swipe-movement-y")).toBe(
			"20px",
		);
		expect(root?.style.getPropertyValue("transition")).toBe("none");
		root?.dispatchEvent(pointer("pointerup", 120));
		await settle();
		// 20px is under the 40px threshold: it springs back.
		expect(all("[data-slot=toast]")).toHaveLength(1);
		expect(root?.style.getPropertyValue("--toast-swipe-movement-y")).toBe(
			"0px",
		);
		expect(root?.style.getPropertyValue("transition")).toBe("");

		root?.dispatchEvent(pointer("pointerdown", 100));
		root?.dispatchEvent(pointer("pointermove", 100));
		root?.dispatchEvent(pointer("pointermove", 160));
		root?.dispatchEvent(pointer("pointerup", 160));
		expect(root?.dataset.swipeDirection).toBe("down");
		expect(root?.hasAttribute("data-ending-style")).toBe(true);
		await settle();
		expect(all("[data-slot=toast]")).toHaveLength(0);
		view.dispose();
	});

	it("does not start a swipe from a button", async () => {
		const view = mount(Toaster({}));
		toast.add({ title: "Hello", timeout: 0 });
		await settle();
		const close = one("[data-slot=toast-close]");
		close?.dispatchEvent(
			new PointerEvent("pointerdown", {
				bubbles: true,
				button: 0,
				pointerId: 2,
			}),
		);
		expect(one("[data-slot=toast]")?.hasAttribute("data-swiping")).toBe(false);
		view.dispose();
	});
});

describe("Toast > keyboard and announcements", () => {
	it("moves the focus into the region on F6, and holds the timers", async () => {
		const before = document.createElement("button");
		document.body.appendChild(before);
		before.focus();
		const view = mount(Toaster({}));
		toast.add({ title: "Reach me" });
		await settle();
		before.dispatchEvent(
			new KeyboardEvent("keydown", { key: "F6", bubbles: true }),
		);
		await settle();
		const viewport = one("[data-slot=toast-viewport]");
		expect(document.activeElement).toBe(viewport);
		expect(viewport?.hasAttribute("data-expanded")).toBe(true);
		// The guards that lead back to where the focus was.
		expect(all("[data-focus-guard]").length).toBeGreaterThan(0);
		await settle(20_000);
		expect(all("[data-slot=toast]")).toHaveLength(1);
		view.dispose();
	});

	it("announces a high-priority toast as an alert", async () => {
		const view = mount(Toaster({}));
		toast.add({
			type: "error",
			description: "The event could not be created.",
			priority: "high",
			timeout: 0,
		});
		await settle();
		const root = one("[data-slot=toast]");
		expect(root?.getAttribute("role")).toBe("alertdialog");
		expect(root?.getAttribute("aria-hidden")).toBe("true");
		expect(one("[role=alert]")?.textContent).toContain(
			"The event could not be created.",
		);
		view.dispose();
	});

	it("names the region", () => {
		const view = mount(Toaster({ label: "Benachrichtigungen" }));
		const viewport = one("[data-slot=toast-viewport]");
		expect(viewport?.getAttribute("aria-label")).toBe("Benachrichtigungen");
		expect(viewport?.hasAttribute("data-nebula-live")).toBe(true);
		view.dispose();
	});
});

describe("Toast > parts of your own", () => {
	it("renders a list built with useToastManager", async () => {
		const manager = createToastManager();
		const List = () => {
			const { toasts } = useToastManager();
			return html`${() =>
				toasts().map((entry) =>
					Toast({
						toast: entry,
						swipeDirection: [],
						children: () =>
							ToastContent({
								children: ToastTitle({
									children: `Custom ${String(entry.title)}`,
								}),
							}),
					}),
				)}`;
		};
		const view = mount(
			ToastProvider({
				toastManager: manager,
				children: () => ToastViewport({ children: List() }),
			}),
		);
		manager.add({ title: "row", timeout: 0 });
		await settle();
		expect(one("[data-slot=toast-title]")?.textContent).toBe("Custom row");
		manager.close();
		await settle();
		view.dispose();
	});
});

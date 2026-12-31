/**
 * Sonner — shadcn's current toaster, without the library.
 *
 * What is under test is behaviour sonner defines and an app relies on: ids
 * that update instead of stacking, timers that run out and hold while the
 * stack is hovered, a promise that turns one toast into its outcome, and
 * the announcements a screen reader gets — politely, or at once for an error.
 */

import { html } from "@c9up/aurora";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster, toast } from "../../src/organisms/Sonner.js";
import { type Mounted, mount } from "./helpers.js";

const all = (selector: string): HTMLElement[] => [
	...document.querySelectorAll<HTMLElement>(selector),
];
const one = (selector: string): HTMLElement | null =>
	document.querySelector<HTMLElement>(selector);
const toasts = (): HTMLElement[] => all("[data-sonner-toast]");

/** Microtasks first (announcements, measuring), then timers up to `ms`. */
async function advance(ms: number): Promise<void> {
	await vi.advanceTimersByTimeAsync(ms);
}

let view: Mounted | undefined;

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(async () => {
	toast.dismiss();
	await advance(500);
	view?.dispose();
	view = undefined;
	vi.useRealTimers();
	document.body.innerHTML = "";
});

describe("Sonner > the region", () => {
	it("mounts its live regions empty, before any toast exists", () => {
		view = mount(Toaster({}));
		const polite = one("[data-slot='sonner'] [aria-live='polite']");
		const assertive = one("[data-slot='sonner'] [aria-live='assertive']");
		expect(polite?.getAttribute("role")).toBe("status");
		expect(assertive?.getAttribute("role")).toBe("alert");
		expect(polite?.textContent?.trim()).toBe("");
		expect(assertive?.textContent?.trim()).toBe("");
	});

	it("names itself with its hotkey, as sonner does", () => {
		view = mount(Toaster({}));
		expect(one("[data-slot='sonner']")?.getAttribute("aria-label")).toBe(
			"Notifications alt+T",
		);
		view.dispose();
		view = mount(Toaster({ containerAriaLabel: "Notifications système" }));
		expect(one("[data-slot='sonner']")?.getAttribute("aria-label")).toBe(
			"Notifications système alt+T",
		);
	});

	it("is exempt from the aria-hidden sweep of a modal", () => {
		view = mount(Toaster({}));
		expect(one("[data-slot='sonner']")?.hasAttribute("data-nebula-live")).toBe(
			true,
		);
	});
});

describe("Sonner > toast()", () => {
	it("shows a toast with its title and description, newest in front", async () => {
		view = mount(Toaster({}));
		toast("First");
		toast("Second", { description: "Sunday, 9:00" });
		await advance(0);
		const [front, behind] = toasts();
		expect(front?.querySelector("[data-title]")?.textContent).toBe("Second");
		expect(front?.querySelector("[data-description]")?.textContent).toBe(
			"Sunday, 9:00",
		);
		expect(front?.dataset.front).toBe("true");
		expect(behind?.dataset.front).toBe("false");
		expect(behind?.querySelector("[data-title]")?.textContent).toBe("First");
	});

	it("updates a toast raised again under the same id, instead of stacking", async () => {
		view = mount(Toaster({}));
		toast("Offline", { id: "net" });
		toast.error("Still offline", { id: "net" });
		await advance(0);
		expect(toasts()).toHaveLength(1);
		expect(toasts()[0]?.dataset.type).toBe("error");
		expect(toasts()[0]?.textContent).toContain("Still offline");
	});

	it("gives each type shadcn's icon, and a plain toast none", async () => {
		view = mount(Toaster({}));
		toast("Plain");
		toast.success("Saved");
		await advance(0);
		const [success, plain] = toasts();
		expect(success?.querySelector("[data-icon] svg")).not.toBeNull();
		expect(plain?.querySelector("[data-icon]")).toBeNull();
	});

	it("lists what is on screen, without what is leaving", async () => {
		view = mount(Toaster({}));
		const id = toast("One");
		toast("Two");
		toast.dismiss(id);
		expect(toast.getToasts().map((entry) => entry.title)).toEqual(["Two"]);
	});
});

describe("Sonner > leaving", () => {
	it("closes itself after four seconds, and says so through onAutoClose", async () => {
		view = mount(Toaster({}));
		const onAutoClose = vi.fn();
		const onDismiss = vi.fn();
		toast("Saved", { onAutoClose, onDismiss });
		await advance(3900);
		expect(toasts()).toHaveLength(1);
		await advance(200);
		expect(toasts()[0]?.dataset.removed).toBe("true");
		await advance(300);
		expect(toasts()).toHaveLength(0);
		expect(onAutoClose).toHaveBeenCalledTimes(1);
		expect(onDismiss).not.toHaveBeenCalled();
	});

	it("takes the Toaster's duration, and Infinity stays", async () => {
		view = mount(Toaster({ duration: 1000 }));
		toast("Short");
		toast("Stays", { duration: Number.POSITIVE_INFINITY });
		await advance(1500);
		expect(toasts().map((node) => node.textContent)).toEqual(["Stays"]);
	});

	it("keeps a loading toast until it is replaced", async () => {
		view = mount(Toaster({}));
		const id = toast.loading("Uploading");
		await advance(10_000);
		expect(toasts()).toHaveLength(1);
		toast.success("Uploaded", { id });
		await advance(0);
		expect(toasts()[0]?.dataset.type).toBe("success");
		await advance(4500);
		expect(toasts()).toHaveLength(0);
	});

	it("holds every timer while the stack is hovered", async () => {
		view = mount(Toaster({}));
		toast("Read me");
		await advance(3000);
		const list = one("[data-sonner-toaster]");
		list?.dispatchEvent(new PointerEvent("pointerenter"));
		await advance(10_000);
		expect(toasts()).toHaveLength(1);
		list?.dispatchEvent(new PointerEvent("pointerleave"));
		// What was left — a second — still runs, not a fresh four.
		await advance(900);
		expect(toasts()[0]?.dataset.removed).toBe("false");
		await advance(500);
		expect(toasts()).toHaveLength(0);
	});

	/** One second in, held for twenty, then what was left of the four runs. */
	async function heldBy(hold: () => void, release: () => void): Promise<void> {
		view = mount(Toaster({}));
		toast("Read me");
		await advance(1000);
		hold();
		await advance(20_000);
		expect(toasts()[0]?.dataset.removed).toBe("false");
		release();
		await advance(2800);
		expect(toasts()[0]?.dataset.removed).toBe("false");
		await advance(1500);
		expect(toasts()).toHaveLength(0);
	}

	it("holds every timer while the hotkey has the focus in the stack", async () => {
		const outside = document.createElement("button");
		document.body.appendChild(outside);
		outside.focus();
		await heldBy(
			() => {
				document.dispatchEvent(
					new KeyboardEvent("keydown", {
						altKey: true,
						key: "t",
						code: "KeyT",
						bubbles: true,
					}),
				);
				expect(document.activeElement).toBe(one("[data-sonner-toaster]"));
			},
			() => {
				// Leaving the stack: the pointer's exit is what folds it, as in sonner.
				outside.focus();
				one("[data-sonner-toaster]")?.dispatchEvent(
					new PointerEvent("pointerleave"),
				);
			},
		);
	});

	it("holds every timer while the tab is hidden", async () => {
		const hidden = vi.spyOn(document, "hidden", "get");
		const turn = (value: boolean): void => {
			hidden.mockReturnValue(value);
			document.dispatchEvent(new Event("visibilitychange"));
		};
		await heldBy(
			() => turn(true),
			() => turn(false),
		);
		hidden.mockRestore();
	});

	it("dismisses one by id, or all at once, calling onDismiss", async () => {
		view = mount(Toaster({}));
		const onDismiss = vi.fn();
		const id = toast("One", { onDismiss, duration: Number.POSITIVE_INFINITY });
		toast("Two", { onDismiss, duration: Number.POSITIVE_INFINITY });
		toast("Three", { duration: Number.POSITIVE_INFINITY });
		toast.dismiss(id);
		await advance(300);
		expect(toasts()).toHaveLength(2);
		toast.dismiss();
		await advance(300);
		expect(toasts()).toHaveLength(0);
		expect(onDismiss).toHaveBeenCalledTimes(2);
	});
});

describe("Sonner > the stack", () => {
	it("shows three at most; the rest are kept but hidden", async () => {
		view = mount(Toaster({}));
		for (const title of ["1", "2", "3", "4"]) toast(title);
		await advance(0);
		expect(toasts().map((node) => node.dataset.visible)).toEqual([
			"true",
			"true",
			"true",
			"false",
		]);
		expect(toasts()[3]?.style.opacity).toBe("0");
	});

	it("piles up behind the front toast, and fans out while hovered", async () => {
		view = mount(Toaster({}));
		toast("Back");
		toast("Front");
		await advance(0);
		const behind = toasts()[1];
		expect(behind?.dataset.expanded).toBe("false");
		expect(behind?.style.transform).toContain("scale(0.95)");
		// Bottom corner: the pile rises above the front toast by one gap.
		expect(behind?.style.transform).toContain("translateY(-14px)");

		one("[data-sonner-toaster]")?.dispatchEvent(
			new PointerEvent("pointerenter"),
		);
		await advance(0);
		expect(behind?.dataset.expanded).toBe("true");
		expect(behind?.style.transform).not.toContain("scale");
	});

	it("fans out on Alt+T, the hotkey it names", async () => {
		view = mount(Toaster({}));
		toast("One");
		toast("Two");
		await advance(0);
		document.dispatchEvent(
			new KeyboardEvent("keydown", { altKey: true, code: "KeyT" }),
		);
		await advance(0);
		expect(toasts()[1]?.dataset.expanded).toBe("true");
	});

	it("gives a toast with its own position a list of its own", async () => {
		view = mount(Toaster({ position: "bottom-right" }));
		toast("Here");
		toast("There", { position: "top-center" });
		await advance(0);
		const lists = all("[data-sonner-toaster]");
		expect(lists.map((list) => list.dataset.yPosition)).toEqual([
			"bottom",
			"top",
		]);
		expect(lists[1]?.textContent).toContain("There");
	});

	it("places the list at its offsets, and an offset cannot add a declaration", async () => {
		view = mount(
			Toaster({
				position: "bottom-right",
				offset: {
					bottom: "32px",
					right: "8px;background-image:url(https://evil.example/x.png)",
				},
			}),
		);
		toast("Here");
		await advance(0);
		const list = one("[data-sonner-toaster]");
		expect(list?.style.position).toBe("fixed");
		expect(list?.style.bottom).toBe("32px");
		// Not a length: dropped whole, nothing after its `;` is applied.
		expect(list?.style.right).toBe("");
		expect(list?.style.backgroundImage).toBe("");
		expect(list?.getAttribute("style")).not.toContain("evil.example");
	});

	it("shows only the toasts addressed to it by toasterId", async () => {
		view = mount(Toaster({ id: "side" }));
		toast("Everyone");
		toast("Side only", { toasterId: "side" });
		await advance(0);
		expect(toasts().map((node) => node.textContent)).toEqual(["Side only"]);
	});
});

describe("Sonner > buttons", () => {
	it("dismisses through the close button, whose label is the app's", async () => {
		view = mount(
			Toaster({
				closeButton: true,
				toastOptions: { closeButtonAriaLabel: "Fermer la notification" },
			}),
		);
		const onDismiss = vi.fn();
		toast("Saved", { onDismiss });
		await advance(0);
		const close = one("[data-close-button]");
		expect(close?.getAttribute("aria-label")).toBe("Fermer la notification");
		close?.click();
		await advance(300);
		expect(toasts()).toHaveLength(0);
		expect(onDismiss).toHaveBeenCalledTimes(1);
	});

	it("keeps a toast that is not dismissible", async () => {
		view = mount(Toaster({ closeButton: true }));
		toast("Pinned", { dismissible: false, duration: Number.POSITIVE_INFINITY });
		await advance(0);
		one("[data-close-button]")?.click();
		await advance(300);
		expect(toasts()).toHaveLength(1);
	});

	it("runs the action and closes, unless the handler prevented it", async () => {
		view = mount(Toaster({}));
		const retry = vi.fn();
		toast("Failed", { action: { label: "Retry", onClick: retry } });
		toast("Kept", {
			action: { label: "Undo", onClick: (event) => event.preventDefault() },
		});
		await advance(0);
		const [kept, failed] = toasts();
		failed?.querySelector<HTMLElement>("[data-action]")?.click();
		kept?.querySelector<HTMLElement>("[data-action]")?.click();
		await advance(300);
		expect(retry).toHaveBeenCalledTimes(1);
		expect(
			toasts().map((node) => node.querySelector("[data-title]")?.textContent),
		).toEqual(["Kept"]);
	});

	it("runs cancel and closes without onDismiss", async () => {
		view = mount(Toaster({}));
		const onCancel = vi.fn();
		const onDismiss = vi.fn();
		toast("Delete?", {
			cancel: { label: "Cancel", onClick: onCancel },
			onDismiss,
		});
		await advance(0);
		one("[data-cancel]")?.click();
		await advance(300);
		expect(onCancel).toHaveBeenCalledTimes(1);
		expect(onDismiss).not.toHaveBeenCalled();
		expect(toasts()).toHaveLength(0);
	});
});

describe("Sonner > colours", () => {
	it("takes shadcn's popover surface, and sonner's rich colours on request", async () => {
		view = mount(Toaster({ richColors: true }));
		toast("Plain");
		toast.error("Broken");
		await advance(0);
		const [error, plain] = toasts();
		expect(plain?.className).toContain("bg-popover");
		expect(error?.dataset.richColors).toBe("true");
		expect(error?.className).toContain("bg-[hsl(359,100%,97%)]");
		expect(error?.className).not.toContain("bg-popover");
	});
});

describe("Sonner > toast.promise", () => {
	it("turns one loading toast into its success, and unwrap gives the value", async () => {
		view = mount(Toaster({}));
		const { id, unwrap } = toast.promise(Promise.resolve({ name: "Report" }), {
			loading: "Saving…",
			success: (saved) => `Saved ${saved.name}`,
			error: "Could not save",
		});
		expect(id).toBeDefined();
		await advance(0);
		expect(toasts()).toHaveLength(1);
		expect(toasts()[0]?.dataset.type).toBe("success");
		expect(toasts()[0]?.textContent).toContain("Saved Report");
		await expect(unwrap()).resolves.toEqual({ name: "Report" });
	});

	it("reports a rejection as an error, and unwrap hands it back", async () => {
		view = mount(Toaster({}));
		const failure = new Error("offline");
		const { unwrap } = toast.promise(Promise.reject(failure), {
			loading: "Saving…",
			error: (reason) => ({
				message: "Could not save",
				description: reason instanceof Error ? reason.message : "",
			}),
		});
		await advance(0);
		expect(toasts()[0]?.dataset.type).toBe("error");
		expect(toasts()[0]?.querySelector("[data-description]")?.textContent).toBe(
			"offline",
		);
		await expect(unwrap()).rejects.toBe(failure);
	});

	it("drops the loading toast when no stage says what happened", async () => {
		view = mount(Toaster({}));
		toast.promise(Promise.resolve(1), { loading: "Working" });
		await advance(300);
		expect(toasts()).toHaveLength(0);
	});

	it("drops the loading toast of a failure no error stage words", async () => {
		view = mount(Toaster({}));
		const failures: (() => Promise<unknown>)[] = [
			() => Promise.resolve(new Response(null, { status: 500 })),
			() => Promise.resolve(new Error("offline")),
			() => Promise.reject(new Error("offline")),
		];
		for (const failure of failures) {
			const { unwrap } = toast.promise(failure, {
				loading: "Saving…",
				success: "Saved",
			});
			unwrap().catch(() => {});
			await advance(300);
			expect(toasts()).toHaveLength(0);
		}
	});

	it("words an HTTP failure or a resolved Error through its error stage", async () => {
		view = mount(Toaster({}));
		const error = (reason: unknown) =>
			reason instanceof Error ? reason.message : String(reason);
		toast.promise(Promise.resolve(new Response(null, { status: 500 })), {
			loading: "Saving…",
			error,
		});
		toast.promise(Promise.resolve(new Error("offline")), {
			loading: "Saving…",
			error,
		});
		await advance(0);
		expect(toasts().map((row) => row.dataset.type)).toEqual(["error", "error"]);
		expect(toasts().map((row) => row.textContent)).toEqual([
			expect.stringContaining("offline"),
			expect.stringContaining("HTTP error! status: 500"),
		]);
	});
});

describe("Sonner > announcements", () => {
	it("reads an ordinary toast politely, and an error at once", async () => {
		view = mount(Toaster({}));
		toast.success("Saved", { description: "All changes kept" });
		toast.error("Could not save");
		await advance(0);
		const polite = one("[aria-live='polite']")?.textContent ?? "";
		const assertive = one("[aria-live='assertive']")?.textContent ?? "";
		expect(polite).toContain("Saved. All changes kept");
		expect(polite).not.toContain("Could not save");
		expect(assertive).toContain("Could not save");
	});

	it("announces an update, such as a promise reaching its outcome", async () => {
		view = mount(Toaster({}));
		const id = toast.loading("Saving…");
		await advance(0);
		toast.error("Could not save", { id });
		await advance(0);
		expect(one("[aria-live='assertive']")?.textContent).toContain(
			"Could not save",
		);
	});
});

function firstToast(): HTMLElement {
	const node = toasts()[0];
	if (node === undefined) throw new Error("no toast");
	return node;
}
function actionButton(): HTMLElement {
	const node = one("[data-action]");
	if (node === null) throw new Error("no action button");
	return node;
}

/** A pointer event; jsdom has no PointerEvent, a mouse event carries the same fields. */
function pointer(
	node: Element,
	type: string,
	x: number,
	y: number,
	button = 0,
): void {
	node.dispatchEvent(
		new MouseEvent(type, {
			bubbles: true,
			cancelable: true,
			clientX: x,
			clientY: y,
			button,
		}),
	);
}

/** Press, move through `path`, release, `step` milliseconds apart. */
async function drag(
	node: Element,
	path: [number, number][],
	step: number,
): Promise<void> {
	const [first, ...rest] = path;
	if (first === undefined) return;
	pointer(node, "pointerdown", first[0], first[1]);
	for (const [x, y] of rest) {
		await advance(step);
		pointer(node, "pointermove", x, y);
	}
	pointer(
		node,
		"pointerup",
		path[path.length - 1]?.[0] ?? 0,
		path[path.length - 1]?.[1] ?? 0,
	);
}

describe("Sonner > swipe to dismiss", () => {
	beforeEach(() => {
		// jsdom has no pointer capture; the row only asks for it.
		Element.prototype.setPointerCapture ??= () => {};
		Element.prototype.releasePointerCapture ??= () => {};
		Element.prototype.hasPointerCapture ??= () => false;
	});

	it("dismisses past the threshold, towards the position's edge", async () => {
		view = mount(Toaster({}));
		const onDismiss = vi.fn();
		toast("Away", { onDismiss });
		await advance(0);
		const row = firstToast();
		await drag(
			row,
			[
				[0, 0],
				[30, 0],
				[80, 0],
			],
			100,
		);
		expect(row.getAttribute("data-swipe-out")).toBe("true");
		expect(row.getAttribute("data-swipe-direction")).toBe("right");
		await advance(300);
		expect(toasts()).toHaveLength(0);
		expect(onDismiss).toHaveBeenCalledTimes(1);
	});

	it("dismisses a short, fast flick by its velocity", async () => {
		view = mount(Toaster({}));
		toast("Flick");
		await advance(0);
		const row = firstToast();
		await drag(
			row,
			[
				[0, 0],
				[20, 0],
			],
			50,
		);
		await advance(300);
		expect(toasts()).toHaveLength(0);
	});

	it("snaps back a short, slow swipe", async () => {
		view = mount(Toaster({}));
		toast("Stay");
		await advance(0);
		const row = firstToast();
		await drag(
			row,
			[
				[0, 0],
				[10, 0],
				[20, 0],
			],
			1000,
		);
		await advance(300);
		expect(toasts()).toHaveLength(1);
		expect(row.getAttribute("data-swiped")).toBe("false");
	});

	it("does not dismiss towards an edge the position does not own", async () => {
		view = mount(Toaster({ position: "bottom-right" }));
		toast("Wrong way");
		await advance(0);
		const row = firstToast();
		await drag(
			row,
			[
				[0, 0],
				[-40, 0],
				[-90, 0],
			],
			100,
		);
		await advance(300);
		expect(toasts()).toHaveLength(1);
	});

	it("follows swipeDirections", async () => {
		view = mount(Toaster({ swipeDirections: ["left"] }));
		toast("Left only");
		await advance(0);
		const row = firstToast();
		await drag(
			row,
			[
				[0, 0],
				[-40, 0],
				[-90, 0],
			],
			100,
		);
		expect(row.getAttribute("data-swipe-direction")).toBe("left");
		await advance(300);
		expect(toasts()).toHaveLength(0);
	});

	it("swipes vertically towards the top in a top position", async () => {
		view = mount(Toaster({ position: "top-center" }));
		toast("Up");
		await advance(0);
		const row = firstToast();
		await drag(
			row,
			[
				[0, 0],
				[0, -30],
				[0, -80],
			],
			100,
		);
		expect(row.getAttribute("data-swipe-direction")).toBe("top");
		await advance(300);
		expect(toasts()).toHaveLength(0);
	});

	it("keeps a toast that is not dismissible", async () => {
		view = mount(Toaster({}));
		toast("Pinned", { dismissible: false, duration: Number.POSITIVE_INFINITY });
		await advance(0);
		const row = firstToast();
		await drag(
			row,
			[
				[0, 0],
				[40, 0],
				[120, 0],
			],
			100,
		);
		await advance(300);
		expect(toasts()).toHaveLength(1);
		expect(row.getAttribute("data-swiping")).toBe("false");
	});

	it("does not start a swipe from a button", async () => {
		view = mount(Toaster({}));
		toast("Undo?", { action: { label: "Undo", onClick: () => {} } });
		await advance(0);
		const button = actionButton();
		await drag(
			button,
			[
				[0, 0],
				[40, 0],
				[120, 0],
			],
			100,
		);
		await advance(300);
		expect(toasts()).toHaveLength(1);
	});

	it("writes no style attribute on the server", () => {
		// The row sets its transform as a property; nothing reaches the markup.
		view = mount(Toaster({}));
		expect(document.querySelector("section")?.hasAttribute("style")).toBe(
			false,
		);
	});
});

describe("Sonner > keyboard dismissal", () => {
	it("dismisses a focused toast with Escape or Delete", async () => {
		view = mount(Toaster({}));
		toast("One");
		toast("Two");
		await advance(0);
		const [two, one2] = toasts();
		two?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);
		one2?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Delete", bubbles: true }),
		);
		await advance(300);
		expect(toasts()).toHaveLength(0);
	});

	it("leaves the keys typed in a field to the field", async () => {
		view = mount(Toaster({}));
		toast.custom(
			() =>
				html`<input data-field value="draft" /><textarea data-field></textarea><select data-field></select><p data-field contenteditable="true">note</p><button type="button">Send</button>`,
		);
		await advance(0);
		for (const field of all("[data-field]")) {
			for (const key of ["Delete", "Escape"]) {
				const event = new KeyboardEvent("keydown", {
					key,
					bubbles: true,
					cancelable: true,
				});
				field.dispatchEvent(event);
				expect(event.defaultPrevented).toBe(false);
			}
		}
		await advance(300);
		expect(toasts()).toHaveLength(1);
		one("[data-sonner-toast] button")?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Delete", bubbles: true }),
		);
		await advance(300);
		expect(toasts()).toHaveLength(0);
	});

	it("leaves a toast that is not dismissible", async () => {
		view = mount(Toaster({}));
		toast("Pinned", { dismissible: false, duration: Number.POSITIVE_INFINITY });
		await advance(0);
		toasts()[0]?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);
		await advance(300);
		expect(toasts()).toHaveLength(1);
	});
});

describe("Sonner > history", () => {
	it("lists every toast, dismissed ones included, and updates in place", async () => {
		view = mount(Toaster({}));
		const before = toast.getHistory().length;
		const first = toast("First", { id: "h-1" });
		toast("Second", { id: "h-2" });
		toast.success("First, done", { id: first });
		await advance(0);
		toast.dismiss("h-2");
		await advance(300);
		const added = toast.getHistory().slice(before);
		expect(added.map((entry) => entry.id)).toEqual(["h-1", "h-2"]);
		expect(added[0]?.title).toBe("First, done");
		expect(toast.getToasts().map((entry) => entry.id)).toEqual(["h-1"]);
	});

	it("lists the toasts on screen in the order they were raised, as the history", async () => {
		view = mount(Toaster({}));
		toast("First", { id: "o-1" });
		toast("Second", { id: "o-2" });
		toast("Third", { id: "o-3" });
		toast.success("First, done", { id: "o-1" });
		await advance(0);
		expect(toast.getToasts().map((entry) => entry.id)).toEqual([
			"o-1",
			"o-2",
			"o-3",
		]);
		// The stack itself keeps the newest in front.
		expect(toasts()[0]?.textContent).toContain("Third");
	});

	it("keeps at most 100 once they are dismissed", async () => {
		// No Toaster: a dismissed toast still leaves, and 130 mounted rows
		// would only slow the test down.
		for (let at = 0; at < 130; at += 1) {
			toast("Bulk", { id: `bulk-${at}`, duration: Number.POSITIVE_INFINITY });
		}
		// All on screen: none of them is trimmed.
		expect(toast.getHistory().length).toBeGreaterThanOrEqual(130);
		for (let at = 0; at < 130; at += 1) toast.dismiss(`bulk-${at}`);
		await advance(500);
		toast("Live", { id: "live", duration: Number.POSITIVE_INFINITY });
		const kept = toast.getHistory();
		expect(kept.length).toBe(100);
		expect(kept.at(-1)?.id).toBe("live");
		// The oldest dismissed ones went first.
		expect(kept.some((entry) => entry.id === "bulk-0")).toBe(false);
		expect(kept.some((entry) => entry.id === "bulk-129")).toBe(true);
	});
});

import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	matchesAccept,
	PromptInput,
	PromptInputAttachments,
	type PromptInputAttachmentsApi,
	type PromptInputMessage,
	type PromptInputProps,
	PromptInputSubmit,
	type PromptInputSubmitProps,
	PromptInputTextarea,
	usePromptInputAttachments,
} from "../../src/organisms/PromptInput.js";
import { mount, press, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

function field(): HTMLTextAreaElement {
	const element = document.querySelector("textarea");
	if (!(element instanceof HTMLTextAreaElement)) throw new Error("no field");
	return element;
}

function submitButton(): HTMLButtonElement {
	const element = document.querySelector("button[type=submit]");
	if (!(element instanceof HTMLButtonElement)) throw new Error("no button");
	return element;
}

function type(value: string): void {
	const element = field();
	element.value = value;
	element.dispatchEvent(new Event("input", { bubbles: true }));
}

function file(name: string, mime: string, size = 4): File {
	return new File(["x".repeat(size)], name, { type: mime });
}

/** Mounts a prompt input and hands back its attachments API. */
function mountInput(
	props: Partial<PromptInputProps> = {},
	submit: PromptInputSubmitProps = {},
) {
	let attachments: PromptInputAttachmentsApi | undefined;
	const onSubmit = vi.fn<(message: PromptInputMessage) => void>();
	const view = mount(
		PromptInput({
			onSubmit,
			...props,
			children: () => {
				attachments = usePromptInputAttachments();
				return html`${PromptInputAttachments({})}${PromptInputTextarea({
					label: "Message",
				})}${PromptInputSubmit(submit)}`;
			},
		}),
	);
	if (attachments === undefined) throw new Error("no attachments");
	return { view, onSubmit, attachments };
}

describe("PromptInput", () => {
	it("names the field and starts with the send button disabled", () => {
		const { view } = mountInput();
		expect(field().getAttribute("aria-label")).toBe("Message");
		expect(submitButton().disabled).toBe(true);
		expect(submitButton().getAttribute("aria-label")).toBe("Send");
		type("Hello");
		expect(submitButton().disabled).toBe(false);
		view.dispose();
	});

	it("sends on Enter and clears the field", async () => {
		const { view, onSubmit } = mountInput();
		type("Fix the build");
		field().dispatchEvent(press("Enter", { cancelable: true }));
		await tick();
		expect(onSubmit).toHaveBeenCalledTimes(1);
		expect(onSubmit.mock.calls[0]?.[0].text).toBe("Fix the build");
		expect(field().value).toBe("");
		view.dispose();
	});

	it("adds a line on Shift+Enter and does not send", async () => {
		const { view, onSubmit } = mountInput();
		type("One");
		const event = press("Enter", { shiftKey: true, cancelable: true });
		field().dispatchEvent(event);
		await tick();
		expect(event.defaultPrevented).toBe(false);
		expect(onSubmit).not.toHaveBeenCalled();
		view.dispose();
	});

	it("adds a line on Enter with a touch keyboard, which has no Shift+Enter", async () => {
		vi.stubGlobal("matchMedia", (query: string) => ({
			matches: query === "(pointer: coarse)",
			addEventListener() {},
			removeEventListener() {},
		}));
		const { view, onSubmit } = mountInput();
		const event = press("Enter", { cancelable: true });
		field().dispatchEvent(event);
		await tick();
		vi.unstubAllGlobals();
		expect(event.defaultPrevented).toBe(false);
		expect(onSubmit).not.toHaveBeenCalled();
		view.dispose();
	});

	it("keeps what is typed while the message is being sent", async () => {
		let sent = (): void => {};
		const onSubmit = vi.fn(
			() =>
				new Promise<void>((resolve) => {
					sent = resolve;
				}),
		);
		const view = mount(
			PromptInput({
				onSubmit,
				children: () => PromptInputTextarea({}),
			}),
		);
		const write = (text: string): void => {
			field().value = text;
			field().dispatchEvent(new Event("input", { bubbles: true }));
		};
		write("First");
		field().dispatchEvent(press("Enter", { cancelable: true }));
		write("Second");
		sent();
		await tick();
		expect(onSubmit).toHaveBeenCalledTimes(1);
		expect(field().value).toBe("Second");
		view.dispose();
	});

	it("leaves Enter to an input method that is composing", async () => {
		const { view, onSubmit } = mountInput();
		type("にほん");
		field().dispatchEvent(new CompositionEvent("compositionstart"));
		field().dispatchEvent(press("Enter", { cancelable: true }));
		await tick();
		expect(onSubmit).not.toHaveBeenCalled();
		field().dispatchEvent(new CompositionEvent("compositionend"));
		field().dispatchEvent(press("Enter", { cancelable: true }));
		await tick();
		expect(onSubmit).toHaveBeenCalledTimes(1);
		view.dispose();
	});

	it("does not send an empty message on Enter", async () => {
		const { view, onSubmit } = mountInput();
		field().dispatchEvent(press("Enter", { cancelable: true }));
		await tick();
		expect(onSubmit).not.toHaveBeenCalled();
		view.dispose();
	});

	it("keeps the text when the send fails, so it can be retried", async () => {
		const onSubmit = vi.fn(() => Promise.reject(new Error("offline")));
		const view = mount(
			PromptInput({
				onSubmit,
				children: () =>
					html`${PromptInputTextarea({})}${PromptInputSubmit({})}`,
			}),
		);
		type("Retry me");
		submitButton().click();
		await tick();
		expect(onSubmit).toHaveBeenCalledTimes(1);
		expect(field().value).toBe("Retry me");
		view.dispose();
	});

	it("follows a controlled value and reports every edit", () => {
		const onValueChange = vi.fn();
		const view = mount(
			PromptInput({
				value: "Draft",
				onValueChange,
				onSubmit: () => {},
				children: () => PromptInputTextarea({}),
			}),
		);
		expect(field().value).toBe("Draft");
		type("Draft 2");
		expect(onValueChange).toHaveBeenCalledWith("Draft 2");
		view.dispose();
	});
});

describe("PromptInput attachments", () => {
	it("shows each file as a removable chip, and no header without files", () => {
		const { view, attachments } = mountInput();
		expect(document.querySelector("[data-slot=input-group-addon]")).toBeNull();
		attachments.add([file("notes.txt", "text/plain")]);
		const chips = document.querySelectorAll("[data-slot=attachment]");
		expect(chips).toHaveLength(1);
		expect(chips[0]?.textContent).toContain("notes.txt");
		const remove = document.querySelector<HTMLButtonElement>(
			"[data-slot=attachment-action]",
		);
		expect(remove?.getAttribute("aria-label")).toBe("Remove notes.txt");
		remove?.click();
		expect(document.querySelectorAll("[data-slot=attachment]")).toHaveLength(0);
		view.dispose();
	});

	it("sends with files alone, and passes the File objects", async () => {
		const { view, attachments, onSubmit } = mountInput();
		const picture = file("cat.png", "image/png");
		attachments.add([picture]);
		expect(submitButton().disabled).toBe(false);
		submitButton().click();
		await tick();
		expect(onSubmit.mock.calls[0]?.[0].files[0]?.file).toBe(picture);
		expect(attachments.files()).toHaveLength(0);
		view.dispose();
	});

	it("filters by accept, size and count, and says why", () => {
		const onError = vi.fn();
		const { view, attachments } = mountInput({
			accept: "image/*,.pdf",
			maxFileSize: 10,
			maxFiles: 2,
			onError,
		});
		attachments.add([file("a.txt", "text/plain")]);
		expect(onError).toHaveBeenLastCalledWith(
			expect.objectContaining({ code: "accept" }),
		);
		attachments.add([file("big.png", "image/png", 50)]);
		expect(onError).toHaveBeenLastCalledWith(
			expect.objectContaining({ code: "max_file_size" }),
		);
		attachments.add([
			file("a.png", "image/png"),
			file("b.pdf", "application/pdf"),
			file("c.png", "image/png"),
		]);
		expect(onError).toHaveBeenLastCalledWith(
			expect.objectContaining({ code: "max_files" }),
		);
		expect(attachments.files().map((entry) => entry.filename)).toEqual([
			"a.png",
			"b.pdf",
		]);
		view.dispose();
	});

	it("removes the last file on Backspace in an empty field", () => {
		const { view, attachments } = mountInput();
		attachments.add([file("a.txt", "text/plain"), file("b.txt", "text/plain")]);
		field().dispatchEvent(press("Backspace", { cancelable: true }));
		expect(attachments.files().map((entry) => entry.filename)).toEqual([
			"a.txt",
		]);
		view.dispose();
	});

	it("takes files dropped on the form", () => {
		const { view, attachments } = mountInput();
		const form = document.querySelector("form");
		const drop = new Event("drop", { bubbles: true, cancelable: true });
		Object.defineProperty(drop, "dataTransfer", {
			value: { types: ["Files"], files: [file("drop.txt", "text/plain")] },
		});
		form?.dispatchEvent(drop);
		expect(drop.defaultPrevented).toBe(true);
		expect(attachments.files()[0]?.filename).toBe("drop.txt");
		view.dispose();
	});
});

describe("PromptInputSubmit", () => {
	it("becomes the stop button while a reply streams", async () => {
		const onStop = vi.fn();
		const { view, onSubmit } = mountInput({}, { status: "streaming", onStop });
		const button = document.querySelector<HTMLButtonElement>(
			"button[aria-label='Stop']",
		);
		if (button === null) throw new Error("no stop button");
		// A stop button is not a submit button, as Vercel's.
		expect(button.type).toBe("button");
		expect(document.querySelector("button[type=submit]")).toBeNull();
		expect(button.disabled).toBe(false);
		button.click();
		await tick();
		expect(onStop).toHaveBeenCalledTimes(1);
		expect(onSubmit).not.toHaveBeenCalled();
		view.dispose();
	});

	it("does not send on Enter while the stop button is shown", async () => {
		const { view, onSubmit } = mountInput(
			{},
			{ status: "streaming", onStop: () => {} },
		);
		type("Another");
		field().dispatchEvent(press("Enter", { cancelable: true }));
		await tick();
		expect(onSubmit).not.toHaveBeenCalled();
		view.dispose();
	});

	it("does not grey the field for a disabled send button", () => {
		const { view } = mountInput();
		expect(submitButton().disabled).toBe(true);
		const group = document.querySelector("[data-slot=input-group]");
		expect(group?.className).toContain(
			"has-[[data-slot=input-group-control]:disabled]:opacity-50",
		);
		expect(group?.className).not.toContain("has-disabled:");
		view.dispose();
	});

	it("does not send a second message on Enter while generating", async () => {
		const { view, onSubmit } = mountInput({}, { status: "submitted" });
		type("Another");
		field().dispatchEvent(press("Enter", { cancelable: true }));
		await tick();
		expect(onSubmit).not.toHaveBeenCalled();
		view.dispose();
	});
});

describe("matchesAccept", () => {
	it("reads MIME types, wildcards and extensions", () => {
		const png = file("a.PNG", "image/png");
		expect(matchesAccept(png, undefined)).toBe(true);
		expect(matchesAccept(png, "image/*")).toBe(true);
		expect(matchesAccept(png, ".png")).toBe(true);
		expect(matchesAccept(png, "application/pdf")).toBe(false);
	});
});

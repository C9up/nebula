/**
 * What a scroll re-renders in a list given as data, which needs a layout: the
 * rows kept in view must not run again. The other interactions are counted in
 * `tests/unit/rerenders.test.ts`.
 */

import "../../nebula.css";
import { html } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	Combobox,
	ComboboxContent,
	ComboboxInput,
	ComboboxItems,
	ComboboxList,
} from "../../src/organisms/Combobox.js";
import {
	Command,
	CommandItems,
	CommandList,
} from "../../src/organisms/Command.js";
import {
	MessageScroller,
	MessageScrollerContent,
	MessageScrollerItems,
	MessageScrollerProvider,
	MessageScrollerViewport,
} from "../../src/organisms/MessageScroller.js";
import {
	Select,
	SelectContent,
	SelectItems,
	SelectTrigger,
	SelectValue,
} from "../../src/organisms/Select.js";
import { disposeAll, expectRerenders, mount, press } from "../unit/helpers.js";

afterEach(disposeAll);

async function settle(frames = 4): Promise<void> {
	for (let index = 0; index < frames; index++) {
		await new Promise((resolve) => requestAnimationFrame(resolve));
	}
}

describe("nebula > re-renders in a browser: SelectItems", () => {
	it("keeps the rows in view as the list scrolls by one option", async () => {
		const items = Array.from({ length: 300 }, (_unused, index) => `c${index}`);
		const view = mount(
			Select({
				children: () =>
					html`${SelectTrigger({
						children: SelectValue({ placeholder: "Pick" }),
					})}${SelectContent({
						position: "popper",
						children: () =>
							SelectItems({
								items,
								value: (code) => code,
								textValue: (code) => code,
							}),
					})}`,
			}),
		);
		view.host.querySelector("button")?.dispatchEvent(press("Enter"));
		await settle();
		const panel = document.querySelector<HTMLElement>(
			"[data-nebula-portal] [data-slot=select-content]",
		);
		if (panel === null) throw new Error("no panel");
		const option = panel.querySelector<HTMLElement>("[role=option]");
		const height = option?.offsetHeight ?? 0;
		expect(height).toBeGreaterThan(0);
		// Past the overscan first, so a row leaves as each new one comes in.
		panel.scrollTop = height * 20;
		await settle();

		// A ceiling, not a count: how many rows the window gains depends on the
		// panel's measured height. What must not happen is the bindings of the
		// rows that stay running again, some twelve for each of them.
		await expectRerenders(
			async () => {
				panel.scrollTop += height;
				await settle();
			},
			{
				effect: { atMost: 8 },
				memo: { atMost: 12 },
				list: 1,
				attribute: { atMost: 2 },
				property: { atMost: 2 },
				// No `slot`: the spacers standing in for the rows not built stay.
			},
		);
	});
});

const codes = Array.from({ length: 300 }, (_unused, index) => `c${index}`);

/**
 * Scroll `box` well into its list, then by one row, and count the second move.
 * Ceilings, as above: the bindings of the rows that stay, and the spacers
 * (`slot`), must not run again. A row has six bindings or more, so keeping
 * one quiet is what stays under these.
 */
async function expectQuietScroll(
	box: HTMLElement | null,
	row: string,
): Promise<void> {
	if (box === null) throw new Error("no scrolling box");
	const height = box.querySelector<HTMLElement>(row)?.offsetHeight ?? 0;
	expect(height).toBeGreaterThan(0);
	box.scrollTop = height * 20;
	await settle(8);
	await expectRerenders(
		async () => {
			box.scrollTop += height;
			await settle(8);
		},
		{
			effect: { atMost: 24 },
			memo: { atMost: 16 },
			list: { atMost: 1 },
			attribute: { atMost: 4 },
			property: { atMost: 4 },
		},
	);
}

describe("nebula > re-renders in a browser: scrolled lists", () => {
	it("keeps the rows and spacers of CommandItems", async () => {
		mount(
			Command({
				children: () =>
					CommandList({
						children: () =>
							CommandItems({ items: codes, value: (code) => code }),
					}),
			}),
		);
		await settle();
		await expectQuietScroll(
			document.querySelector("[data-slot=command-list]"),
			"[role=option]",
		);
	});

	it("keeps the rows and spacers of ComboboxItems", async () => {
		mount(
			Combobox({
				children: () =>
					html`${ComboboxInput({})}${ComboboxContent({
						children: () =>
							ComboboxList({
								children: () =>
									ComboboxItems({ items: codes, value: (code) => code }),
							}),
					})}`,
			}),
		);
		document.querySelector("input")?.click();
		await settle(8);
		await expectQuietScroll(
			document.querySelector("[data-nebula-portal] [data-slot=combobox-list]"),
			"[role=option]",
		);
	});

	it("keeps the rows and spacers of MessageScrollerItems", async () => {
		const view = mount(
			MessageScrollerProvider({
				defaultScrollPosition: "start",
				children: () =>
					html`${MessageScroller({
						children: html`${MessageScrollerViewport({
							children: MessageScrollerContent({
								children: () =>
									MessageScrollerItems({
										items: () => codes,
										messageId: (code) => code,
										estimateSize: 40,
										render: (code) =>
											html`<p style="height:40px">${() => code()}</p>`,
									}),
							}),
						})}`,
					})}`,
			}),
		);
		view.host.style.height = "400px";
		view.host.style.display = "flex";
		await settle(8);
		await expectQuietScroll(
			view.host.querySelector("[data-slot=message-scroller-viewport]"),
			"[data-slot=message-scroller-item]",
		);
	});
});

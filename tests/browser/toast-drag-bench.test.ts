/// <reference types="@vitest/browser-playwright" />
/**
 * Dragging a toast in Chromium with the processor slowed down: the frames lost
 * and the script time of each move. Sonner and Toast as they are, against a
 * copy of their markup moved by a `style` binding and by a `MotionValue`. The
 * copies run none of the swipe's own code. Skipped unless asked for:
 *
 *   VITE_BENCH=1 npx vitest run -c vitest.browser.config.ts tests/browser/toast-drag-bench.test.ts
 */

import "../../nebula.css";
import { html, MotionValue, render, signal } from "@c9up/aurora";
import { afterEach, describe, it } from "vitest";
import { cdp } from "vitest/browser";
import {
	Toaster as SonnerToaster,
	toast as sonner,
} from "../../src/organisms/Sonner.js";
import { Toaster, toast } from "../../src/organisms/Toast.js";

declare global {
	/** What Vite puts there; the project loads no types of Vite's own. */
	interface ImportMeta {
		readonly env: Readonly<Record<string, string | undefined>>;
	}
}

const MOVES = 240;
const ROUNDS = 3;
const RATES = [1, 6, 20];
/** Under both components' thresholds: the toast stays. */
const REACH = 30;
const FRAME_MS = 1000 / 60;

let host: HTMLElement | undefined;
let dispose: (() => void) | undefined;

function clear(): void {
	dispose?.();
	dispose = undefined;
	host?.remove();
	host = undefined;
}

afterEach(async () => {
	await throttle(1);
	clear();
	sonner.dismiss();
	toast.close();
});

const throttle = (rate: number) =>
	cdp().send("Emulation.setCPUThrottlingRate", { rate });
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const frame = () =>
	new Promise<number>((resolve) => requestAnimationFrame(resolve));

function fresh(): HTMLElement {
	host = document.createElement("div");
	document.body.appendChild(host);
	return host;
}

function found(root: ParentNode, selector: string): HTMLElement {
	const element = root.querySelector<HTMLElement>(selector);
	if (element === null) throw new Error(`no ${selector}`);
	return element;
}

interface Subject {
	readonly name: string;
	readonly front: string;
	/** Three toasts on screen, the front one draggable. */
	show(root: HTMLElement): () => void;
}

const SUBJECTS: readonly Subject[] = [
	{
		name: "Sonner",
		front: "[data-sonner-toast][data-front=true]",
		show(root) {
			for (const title of ["One", "Two", "Three"]) {
				sonner(title, {
					description: "Sunday, December 3 at 9:00",
					duration: Number.POSITIVE_INFINITY,
				});
			}
			const stop = render(SonnerToaster({}), root);
			return () => {
				sonner.dismiss();
				stop();
			};
		},
	},
	{
		name: "Toast",
		front: "[data-slot=toast]",
		show(root) {
			const stop = render(Toaster({}), root);
			for (const title of ["One", "Two", "Three"]) {
				toast.add({
					title,
					description: "Sunday, December 3 at 9:00",
					timeout: 0,
				});
			}
			return () => {
				toast.close();
				stop();
			};
		},
	},
];

type Way = "component" | "style" | "motion";

/** Puts the subject on screen and returns the element to drag. */
async function stage(subject: Subject, way: Way): Promise<HTMLElement> {
	const root = fresh();
	dispose = subject.show(root);
	await wait(700);
	const real = found(root, subject.front);
	if (way === "component") return real;

	const copy = root.cloneNode(true);
	if (!(copy instanceof HTMLElement)) throw new Error("no copy");
	const original = found(copy, subject.front);
	const style = `${original.getAttribute("style") ?? ""};transition:none`;
	const inner = [...original.childNodes];
	const slot = document.createElement("div");
	slot.style.display = "contents";
	original.replaceWith(slot);
	clear();
	document.body.appendChild(copy);
	host = copy;

	let move: (dx: number) => void;
	let stop: () => void;
	const classes = original.className;
	if (way === "motion") {
		const x = new MotionValue(0);
		move = (dx) => x.set(dx);
		stop = render(
			html`<div class="${classes}" .style="${style}" motion=${{ translateX: x }}></div>`,
			slot,
		);
	} else {
		const x = signal(0);
		move = (dx) => x(dx);
		stop = render(
			html`<div class="${classes}" .style="${() => `${style};translate:${x()}px 0`}"></div>`,
			slot,
		);
	}
	dispose = stop;
	const dragged = slot.firstElementChild;
	if (!(dragged instanceof HTMLElement)) throw new Error("nothing to drag");
	for (const { name, value } of original.attributes) {
		if (name !== "class" && name !== "style") dragged.setAttribute(name, value);
	}
	dragged.append(...inner);
	let from = 0;
	dragged.addEventListener("pointerdown", (event) => {
		from = event.clientX;
	});
	dragged.addEventListener("pointermove", (event) => {
		move(event.clientX - from);
	});
	return dragged;
}

interface Drag {
	readonly lost: number;
	readonly script: number;
	readonly travelled: number;
}

async function drag(element: HTMLElement): Promise<Drag> {
	const box = element.getBoundingClientRect();
	const at = { x: box.left + 8, y: box.top + 8 };
	const send = (type: string, dx: number): void => {
		element.dispatchEvent(
			new PointerEvent(type, {
				bubbles: true,
				cancelable: true,
				pointerId: 1,
				isPrimary: true,
				pointerType: "mouse",
				clientX: at.x + dx,
				clientY: at.y,
			}),
		);
	};
	send("pointerdown", 0);
	send("pointermove", 2);
	let lost = 0;
	let script = 0;
	let travelled = 0;
	let last = await frame();
	for (let i = 1; i <= MOVES; i += 1) {
		// Back and forth, a pixel or so a frame.
		const dx = 2 + REACH * Math.abs(Math.sin(i / 20));
		const start = performance.now();
		send("pointermove", dx);
		await Promise.resolve();
		script += performance.now() - start;
		const now = await frame();
		lost += Math.max(0, Math.round((now - last) / FRAME_MS) - 1);
		last = now;
		if (i % 60 === 31) {
			travelled = Math.max(
				travelled,
				Math.abs(element.getBoundingClientRect().left - box.left),
			);
		}
	}
	send("pointercancel", 0);
	return { lost, script: script / MOVES, travelled };
}

describe.skipIf(import.meta.env.VITE_BENCH !== "1")("dragging a toast", () => {
	for (const subject of SUBJECTS) {
		it(subject.name, { timeout: 300_000 }, async () => {
			for (const rate of RATES) {
				for (const way of ["component", "style", "motion"] as const) {
					const drags: Drag[] = [];
					for (let round = 0; round < ROUNDS; round += 1) {
						const element = await stage(subject, way);
						await throttle(rate);
						await wait(100);
						drags.push(await drag(element));
						await throttle(1);
						clear();
						await wait(300);
					}
					if (drags.some(({ travelled }) => travelled < REACH / 2)) {
						throw new Error(`${subject.name}, ${way}: the toast did not move`);
					}
					console.log(
						`${subject.name} x${rate} ${way}: lost ${drags.map(({ lost }) => lost).join("/")} of ${MOVES}, script ${drags.map(({ script }) => script.toFixed(2)).join("/")}ms a move`,
					);
				}
			}
		});
	}
});

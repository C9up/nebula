/**
 * The same 100,000 rows built two ways, timed in Chromium: nebula's
 * `virtualList` and aurora's `each(..., { lazy })`. Skipped unless asked for:
 *
 *   VITE_BENCH=1 npx vitest run -c vitest.browser.config.ts tests/browser/lazy-list-bench.test.ts
 *
 * Rows are 20, 40 or 60px high and both paths measure them. Times run from the
 * action to the first frame that holds the expected rows, the heap is read
 * after a collection.
 */

import {
	component,
	each,
	html,
	memo,
	onMount,
	onUnmount,
	ref,
	render,
	signal,
} from "@c9up/aurora";
import { afterEach, describe, it } from "vitest";
import { cdp } from "vitest/browser";
import { virtualList } from "../../src/primitives/virtualList.js";

declare global {
	/** What Vite puts there; the project loads no types of Vite's own. */
	interface ImportMeta {
		readonly env: Readonly<Record<string, string | undefined>>;
	}
}

const COUNT = 100_000;
const ROUNDS = 5;
const all = Array.from({ length: COUNT }, (_, index) => index);
const heightOf = (index: number): number => 20 * (1 + (index % 3));

const query = signal("");
const rows = memo(() => {
	const needle = query();
	return needle === ""
		? all
		: all.filter((index) => `row ${index}`.includes(needle));
});

const row = (index: () => number) =>
	html`<div .style="${() => `height:${heightOf(index())}px`}">row ${() => index()}</div>`;

const WithVirtualList = component(() => {
	const box = ref<HTMLElement>();
	const inner = ref<HTMLElement>();
	const list = virtualList({
		container: () => inner(),
		scrollElement: () => box(),
		count: () => rows().length,
		size: 40,
		measure: true,
		overscan: 10,
		initialViewport: 400,
		getKey: (index) => rows()[index] ?? index,
	});
	onMount(() => list.attach());
	onUnmount(() => list.destroy());
	return html`<div ref=${box} style="height:400px;overflow:auto">
		<div ref=${inner} style="position:relative" .style="${() => `position:relative;height:${list.totalSize()}px`}">
			${each(
				list.items,
				(item) => item.key,
				(item) =>
					html`<div data-index="${() => item().index}" style="position:absolute;inset-inline:0;top:0" .style="${() => `position:absolute;inset-inline:0;top:0;transform:translateY(${item().start}px)`}">${row(() => rows()[item().index] ?? 0)}</div>`,
			)}
		</div>
	</div>`;
});

const WithLazyEach = component(
	() => html`<div style="height:400px;overflow:auto">
		<div>${each(
			rows,
			(index) => index,
			(index) => row(index),
			{ lazy: { estimate: 40, overscan: 400 } },
		)}</div>
	</div>`,
);

let dispose: (() => void) | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
	dispose?.();
	host?.remove();
	query("");
});

const frame = () =>
	new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

async function heap(): Promise<number> {
	const session = cdp();
	await session.send("HeapProfiler.collectGarbage");
	const usage: unknown = await session.send("Runtime.getHeapUsage");
	// The JavaScript heap, the DOM's side of it, and the typed arrays.
	let total = 0;
	for (const part of [
		"usedSize",
		"embedderHeapUsedSize",
		"backingStorageSize",
	]) {
		const used: unknown =
			typeof usage === "object" && usage !== null
				? Reflect.get(usage, part)
				: undefined;
		if (typeof used === "number") total += used;
	}
	return total;
}

/** Whether the row of `index` is within the box's viewport. */
function shows(box: Element, index: number): boolean {
	const port = box.getBoundingClientRect();
	for (const element of box.querySelectorAll("div")) {
		if (element.textContent !== `row ${index}`) continue;
		const rect = element.getBoundingClientRect();
		return rect.bottom > port.top && rect.top < port.bottom;
	}
	return false;
}

async function time(action: () => void, done: () => boolean): Promise<number> {
	const start = performance.now();
	action();
	await frame();
	for (let waited = 0; !done() && waited < 600; waited++) await frame();
	if (!done()) throw new Error("the expected rows never showed");
	return performance.now() - start;
}

interface Sample {
	first: number;
	jump: number;
	filter: number;
	heapMB: number;
	built: number;
}

async function sample(view: typeof WithVirtualList): Promise<Sample> {
	const before = await heap();
	host = document.createElement("div");
	document.body.appendChild(host);
	const root = host;
	const box = (): Element => {
		const found = root.firstElementChild;
		if (found === null) throw new Error("no box");
		return found;
	};
	const first = await time(
		() => {
			dispose = render(view(), root);
		},
		() => shows(box(), 0),
	);
	// Once measured and settled.
	for (let i = 0; i < 6; i++) await frame();
	const heapMB = ((await heap()) - before) / 1_048_576;
	const built = box().querySelectorAll("div").length;
	const jump = await time(
		() => {
			// Half the scroll range, so near the row of the middle.
			box().scrollTop = box().scrollHeight / 2;
		},
		() => /row (49|50)\d{3}/.test(box().textContent ?? ""),
	);
	box().scrollTop = 0;
	await frame();
	await frame();
	// One keystroke: "7" keeps 40,951 of the rows.
	const filter = await time(
		() => query("7"),
		() => shows(box(), 17) && !/row 8(?!\d)/.test(box().textContent ?? ""),
	);
	dispose?.();
	dispose = undefined;
	host.remove();
	query("");
	return { first, jump, filter, heapMB, built };
}

const median = (values: number[]): number =>
	[...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

describe.skipIf(import.meta.env.VITE_BENCH !== "1")("100,000 rows", () => {
	it("virtualList against each lazy", { timeout: 300_000 }, async () => {
		for (const [name, view] of [
			["virtualList", WithVirtualList],
			["each lazy", WithLazyEach],
		] as const) {
			const samples: Sample[] = [];
			for (let round = 0; round < ROUNDS; round++) {
				samples.push(await sample(view));
			}
			const of = (key: keyof Sample): string =>
				median(samples.map((one) => one[key])).toFixed(1);
			console.log(
				`${name}: first ${of("first")}ms, jump ${of("jump")}ms, filter ${of("filter")}ms, heap ${of("heapMB")}MB, divs ${of("built")}`,
			);
		}
	});
});

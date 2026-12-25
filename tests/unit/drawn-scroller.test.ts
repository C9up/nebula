/**
 * The conversation's scroller where there is no DOM, over a column that lays
 * messages out 100 px tall in a 300 px view, with 10 px around and between.
 */

import { beforeEach, describe, expect, it } from "vitest";
import {
	type DrawnItem,
	type DrawnOptions,
	type DrawnScroller,
	type DrawnSource,
	drawnScroller,
} from "../../src/primitives/drawnScroller.js";
import type { LayerScroll, Layers } from "../../src/primitives/platform.js";
import { playOrbit } from "./orbit-parts.js";

const VIEW = 300;
const PAD = 10;

interface Message {
	id: string;
	height: number;
	mine?: boolean;
}

let log: Message[] = [];
let top = 0;
let tell: ((scroll: LayerScroll, byUser: boolean) => void) | undefined;
let scroller: DrawnScroller;
let smooth: number[] = [];
const mounted = new Map<string, () => void>();

const room = (): number =>
	Number(/height:(\d+)px/.exec(scroller.spacerStyle())?.[1]);
/** The spacer's gap is taken back, as its style asks. */
const taken = (): number =>
	Number(/margin-top:-?(\d+)px/.exec(scroller.spacerStyle())?.[1]);
const ends = (): number =>
	PAD + log.reduce((sum, { height }) => sum + height + PAD, 0);
const content = (): number => ends() - taken() + room() + PAD;
const topOf = (id: string): number => {
	let y = PAD;
	for (const message of log) {
		if (message.id === id) return y;
		y += message.height + PAD;
	}
	return Number.NaN;
};

function box(id: string) {
	const at = (y: number, height: number) => ({
		x: 0,
		y: y - top,
		width: 100,
		height,
	});
	if (id === "view") return { x: 0, y: 0, width: 100, height: VIEW };
	if (id === "content") return at(0, content());
	if (id === "spacer") return at(ends() - taken(), room());
	if (id === "block") return at(PAD, ends() - 2 * PAD);
	const message = log.find((one) => one.id === id);
	return message ? at(topOf(id), message.height) : null;
}

const now = (): LayerScroll => ({ top, height: VIEW, content: content() });
const clamp = (y: number): number => Math.max(0, Math.min(y, content() - VIEW));

const layers: Layers = {
	...playOrbit(),
	open: () => () => {},
	watchBox: () => () => {},
	boxOfEach: (ids) => ids.map(box),
	scrollOf: now,
	scrollTo(_, y, options) {
		if (options?.smooth) smooth.push(y);
		else top = clamp(y);
	},
	watchScroll(_, listener) {
		tell = listener;
		return () => {
			tell = undefined;
		};
	},
};

/** The scroller looks after each commit: more than one turn of the loop. */
async function settle(): Promise<void> {
	for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
	top = clamp(top);
}

function mountItem(message: Message, source?: DrawnSource): void {
	const item: DrawnItem = {
		id: message.id,
		messageId: message.id,
		anchor: () => message.mine === true,
		source,
	};
	mounted.set(message.id, scroller.add(item));
}

function start(options: Partial<DrawnOptions> = {}): void {
	scroller = drawnScroller(layers, {
		viewportId: "view",
		contentId: "content",
		spacerId: "spacer",
		autoScroll: true,
		defaultPosition: "end",
		threshold: 8,
		peek: 20,
		margin: 0,
		...options,
	});
	scroller.attach();
}

function add(...messages: Message[]): void {
	for (const message of messages) {
		log.push(message);
		mountItem(message);
	}
}

const some = (count: number, from = 1): Message[] =>
	Array.from({ length: count }, (_, i) => ({
		id: `m${from + i}`,
		height: 100,
	}));

/** The reader scrolls to `y`. */
function readerTo(y: number): void {
	top = clamp(y);
	tell?.(now(), true);
}

beforeEach(() => {
	log = [];
	top = 0;
	smooth = [];
	mounted.clear();
});

describe("a conversation without a DOM", () => {
	it("opens at the end, and shows once there", async () => {
		start();
		expect(scroller.pending()).toBe(true);
		add(...some(10));
		await settle();
		expect(scroller.pending()).toBe(false);
		expect(top).toBe(content() - VIEW);
		// The room under the last message is the padding, no gap added to it.
		expect(content()).toBe(topOf("m10") + 100 + PAD);
		expect(scroller.scrollable()).toEqual({ start: true, end: false });
	});

	it("follows a reply that grows, until the reader scrolls up", async () => {
		start();
		add(...some(10));
		await settle();
		add({ id: "reply", height: 40 });
		await settle();
		const reply = log.at(-1);
		if (reply) reply.height = 400;
		scroller.toEnd();
		await settle();
		expect(top).toBe(content() - VIEW);

		readerTo(top - 200);
		expect(scroller.scrollable()).toEqual({ start: true, end: true });
		const left = top;
		add({ id: "more", height: 100 });
		await settle();
		expect(top).toBe(left);

		readerTo(content());
		add({ id: "again", height: 100 });
		await settle();
		expect(top).toBe(content() - VIEW);
	});

	it("puts the reader's turn at the top, with room for its reply", async () => {
		start();
		add(...some(10));
		await settle();
		add({ id: "ask", height: 50, mine: true });
		await settle();
		await settle();
		// The padding and a peek of the turn before stay above it.
		expect(topOf("ask") - top).toBe(PAD + 20);
		expect(room()).toBeGreaterThan(0);

		// The reply takes that room, and the turn does not move.
		const at = top;
		add({ id: "reply", height: 60 });
		await settle();
		expect(top).toBe(at);
		const reply = log.at(-1);
		if (reply) reply.height = 600;
		add({ id: "end", height: 10 });
		await settle();
		await settle();
		expect(room()).toBe(0);
		expect(top).toBe(content() - VIEW);
	});

	it("holds the message read when older ones come above it", async () => {
		start();
		add(...some(10));
		await settle();
		readerTo(400);
		await settle();
		const before = topOf("m5") - top;
		const older = { id: "older", height: 170 };
		log.unshift(older);
		mountItem(older);
		await settle();
		expect(topOf("m5") - top).toBe(before);

		scroller.keepOnPrepend(false);
		const left = top;
		const oldest = { id: "oldest", height: 170 };
		log.unshift(oldest);
		mountItem(oldest);
		await settle();
		expect(top).toBe(left);
	});

	it("goes to a message, at the place asked for, and not to an unknown one", async () => {
		start();
		add(...some(20));
		await settle();
		expect(scroller.toMessage("nobody")).toBe(false);
		expect(scroller.toMessage("m10", { align: "center" })).toBe(true);
		await settle();
		expect(topOf("m10") - top).toBe(100);
		scroller.toMessage("m3", { behavior: "smooth" });
		await settle();
		expect(smooth).toEqual([topOf("m3") - PAD]);
		scroller.toStart();
		await settle();
		expect(top).toBe(0);
	});

	it("waits for a message asked for before there is any", async () => {
		start();
		expect(scroller.toMessage("m4")).toBe(true);
		add(...some(20));
		await settle();
		expect(topOf("m4") - top).toBe(PAD);
	});

	it("says which messages show, to those who ask", async () => {
		start({ defaultPosition: "start" });
		const [first, ...others] = some(10);
		add({ ...first, id: "ask", height: 100, mine: true }, ...others);
		await settle();
		expect(scroller.visibility().visibleMessageIds).toEqual([]);
		scroller.observe();
		await settle();
		expect(scroller.visibility()).toEqual({
			currentAnchorId: "ask",
			visibleMessageIds: ["ask", "m2", "m3"],
		});
		scroller.unobserve();
		expect(scroller.visibility().visibleMessageIds).toEqual([]);
	});

	it("measures the padding from the block, its first rows not built", async () => {
		start();
		log = some(100);
		const ids = log.map(({ id }) => id);
		const source: DrawnSource = {
			id: "block",
			ids: () => ids,
			indexOf: (id) => ids.indexOf(id),
			anchorAt: () => false,
		};
		scroller.addSource(source);
		for (const message of log.slice(95)) mountItem(message, source);
		await settle();
		expect(top).toBe(content() - VIEW);
		expect(content()).toBe(topOf("m100") + 100 + PAD);
	});
});

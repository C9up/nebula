import { html, signal } from "@c9up/aurora";
import { afterEach, describe, expect, it } from "vitest";
import {
	Trace,
	TraceCollapsible,
	TraceCollapsibleContent,
	TraceCollapsibleTrigger,
	TraceDescription,
	TraceIcon,
	TraceLine,
	TraceTitle,
} from "../../src/molecules/Trace.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

const one = (selector: string): HTMLElement | null =>
	document.querySelector<HTMLElement>(selector);

function step(status?: "running" | "error" | "pending") {
	return TraceLine({
		status,
		children: html`${TraceIcon({ children: "•" })}${TraceTitle({
			children: "Ran pnpm --version",
		})}${TraceDescription({ children: "2s" })}`,
	});
}

describe("Trace", () => {
	it("renders its parts under their slots", () => {
		const view = mount(Trace({ children: step() }));
		expect(one("[data-slot='trace']")).not.toBeNull();
		expect(one("[data-slot='trace-line']")?.hasAttribute("data-status")).toBe(
			false,
		);
		expect(one("[data-slot='trace-icon']")?.getAttribute("aria-hidden")).toBe(
			"true",
		);
		expect(one("[data-slot='trace-title']")?.textContent).toBe(
			"Ran pnpm --version",
		);
		expect(one("[data-slot='trace-description']")?.textContent).toBe("2s");
		view.dispose();
	});

	it("puts the status on the line, which its classes key on", () => {
		const status = signal<"running" | "error" | undefined>("running");
		const view = mount(
			Trace({ children: TraceLine({ status, children: "Thinking" }) }),
		);
		const line = one("[data-slot='trace-line']");
		expect(line?.dataset.status).toBe("running");
		expect(line?.className).toContain(
			"data-[status=running]:*:data-[slot=trace-title]:shimmer",
		);
		status("error");
		expect(line?.dataset.status).toBe("error");
		status(undefined);
		expect(line?.hasAttribute("data-status")).toBe(false);
		view.dispose();
	});

	it("takes a renamed slot and a live aria-busy", () => {
		const busy = signal(true);
		const view = mount(
			Trace({
				dataSlot: "plan",
				busy,
				children: TraceCollapsible({
					dataSlot: "plan-collapsible",
					children: () => step(),
				}),
			}),
		);
		const root = one("[data-slot='plan']");
		expect(one("[data-slot='trace']")).toBeNull();
		expect(root?.getAttribute("aria-busy")).toBe("true");
		expect(one("[data-slot='plan-collapsible']")).not.toBeNull();
		busy(false);
		expect(root?.hasAttribute("aria-busy")).toBe(false);
		view.dispose();
	});

	it("gives a line wrapped in a link the root's focus rules", () => {
		const view = mount(
			Trace({ children: html`<a href="#source">${step()}</a>` }),
		);
		const root = one("[data-slot='trace']");
		expect(root?.className).toContain(
			"*:has-[>[data-slot=trace-line]]:focus-visible:ring-3",
		);
		expect(one("a > [data-slot='trace-line']")).not.toBeNull();
		view.dispose();
	});

	it("unfolds a step from its trigger, with a turning chevron", async () => {
		const view = mount(
			TraceCollapsible({
				children: () =>
					html`${TraceCollapsibleTrigger({ children: step() })}${TraceCollapsibleContent(
						{ class: "whitespace-pre-wrap", children: "10.18.0" },
					)}`,
			}),
		);
		const trigger = one("[data-slot='trace-collapsible-trigger']");
		const content = one("[data-slot='trace-collapsible-content']");
		expect(one("[data-slot='trace-collapsible']")?.dataset.state).toBe(
			"closed",
		);
		expect(content?.hidden).toBe(true);
		expect(
			trigger?.querySelector("[data-slot='trace-icon'] svg"),
		).not.toBeNull();
		expect(
			trigger?.querySelector("[data-slot='trace-icon']:last-child")?.className,
		).toContain("group-aria-expanded/trace-collapsible-trigger:rotate-90");
		// The caller's classes sit on the inner box, as upstream.
		expect(
			one("[data-slot='trace-collapsible-content-inner']")?.className,
		).toContain("whitespace-pre-wrap");
		expect(content?.className).toContain("data-open:animate-accordion-down");

		trigger?.click();
		expect(trigger?.getAttribute("aria-expanded")).toBe("true");
		expect(content?.hidden).toBe(false);
		trigger?.click();
		await tick();
		expect(content?.hidden).toBe(true);
		view.dispose();
	});

	it("follows a controlled open state", () => {
		const open = signal(true);
		const view = mount(
			TraceCollapsible({
				open,
				onOpenChange: open,
				children: () =>
					html`${TraceCollapsibleTrigger({ children: step() })}${TraceCollapsibleContent(
						{ children: "Detail" },
					)}`,
			}),
		);
		expect(one("[data-slot='trace-collapsible-content']")?.hidden).toBe(false);
		one("[data-slot='trace-collapsible-trigger']")?.click();
		expect(open()).toBe(false);
		view.dispose();
	});
});

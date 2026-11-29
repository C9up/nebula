/**
 * The parts of shadcn's data table demo the component draws itself: a sort
 * header the keyboard reaches, a columns menu that hides columns, the count
 * of selected rows, and a Previous / Next pager.
 */

import { afterEach, describe, expect, it } from "vitest";
import { DataTable } from "../../src/organisms/DataTable.js";
import { mount, tick } from "./helpers.js";

afterEach(() => {
	document.body.innerHTML = "";
});

interface Payment {
	id: string;
	status: string;
	email: string;
	amount: number;
}

const payments: Payment[] = [
	{ id: "a", status: "success", email: "ken99@example.com", amount: 316 },
	{ id: "b", status: "success", email: "abe45@example.com", amount: 242 },
	{
		id: "c",
		status: "processing",
		email: "monserrat44@example.com",
		amount: 837,
	},
];

function table(pageSize = 10) {
	return mount(
		DataTable<Payment>({
			columns: [
				{ key: "status", header: "Status", sortable: false, hideable: true },
				{ key: "email", header: "Email", hideable: true },
				{ key: "amount", header: "Amount", sortable: false, hideable: true },
			],
			rows: payments,
			rowKey: (payment) => payment.id,
			selectable: true,
			pageSize,
			pagination: "simple",
			selectionSummary: (selected, total) =>
				`${selected} of ${total} row(s) selected.`,
		}),
	);
}

const headers = (): string[] =>
	[...document.querySelectorAll("th")].map(
		(cell) => cell.textContent?.trim() ?? "",
	);
const summary = (): string =>
	document.querySelector("[data-slot=data-table-footer] > div")?.textContent ??
	"";

describe("nebula > DataTable demo parts", () => {
	it("sorts from a header button, and leaves a fixed column as text", () => {
		table();
		const sort = document.querySelectorAll("[data-slot=data-table-sort]");
		expect(sort).toHaveLength(1);
		expect(sort[0]?.tagName).toBe("BUTTON");
		expect(sort[0]?.textContent?.trim()).toBe("Email");
	});

	it("hides and shows a column from the columns menu", async () => {
		table();
		document
			.querySelector<HTMLButtonElement>("[data-slot=dropdown-menu-trigger]")
			?.click();
		await tick();
		const statusItem = [
			...document.querySelectorAll("[role=menuitemcheckbox]"),
		].find((item) => item.textContent?.trim() === "status");
		expect(statusItem?.getAttribute("aria-checked")).toBe("true");
		if (statusItem instanceof HTMLElement) statusItem.click();
		await tick();
		expect(headers()).not.toContain("Status");
		expect(document.querySelector("tbody tr")?.children).toHaveLength(3);
	});

	it("counts the selected rows among those the filter keeps", () => {
		table();
		expect(summary()).toBe("0 of 3 row(s) selected.");
		document
			.querySelectorAll<HTMLInputElement>("tbody input[type=checkbox]")[1]
			?.click();
		expect(summary()).toBe("1 of 3 row(s) selected.");
	});

	it("pages with Previous and Next", () => {
		table(2);
		const [previous, next] = [
			...document.querySelectorAll<HTMLButtonElement>(
				"[data-slot=data-table-pager] button",
			),
		];
		expect(previous?.textContent).toBe("Previous");
		expect(previous?.disabled).toBe(true);
		expect(next?.disabled).toBe(false);
		next?.click();
		expect(document.querySelectorAll("tbody tr")).toHaveLength(1);
		expect(next?.disabled).toBe(true);
		expect(previous?.disabled).toBe(false);
	});
});

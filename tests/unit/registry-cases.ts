/**
 * One mount recipe per registry component.
 *
 * Shared by the suites that must cover the whole registry: the mount smoke
 * test and the Content-Security-Policy test. Each one asserts the list covers
 * every name in `registry.json`, so a new component cannot skip either.
 */

import { form, html, type TemplateResult } from "@c9up/aurora";
import * as atoms from "../../src/atoms/index.js";
import * as molecules from "../../src/molecules/index.js";
import * as organisms from "../../src/organisms/index.js";
import * as templates from "../../src/templates/index.js";

export interface Case {
	/** Registry name, so a failure names the component the user would install. */
	name: string;
	/** The `data-slot` the root element must carry. */
	slot: string;
	build: () => TemplateResult;
	/**
	 * Skip the unmount half of the check.
	 *
	 * Set only for an environment defect, never to paper over a leak — the
	 * reason belongs beside the flag.
	 */
	skipUnmount?: true;
}

const OPTIONS = [
	{ value: "a", label: "A" },
	{ value: "b", label: "B" },
];

export const cases: readonly Case[] = [
	// ─── atoms ─────────────────────────────────────────────────────────
	{
		name: "aspect-ratio",
		slot: "aspect-ratio",
		build: () => atoms.AspectRatio({ ratio: 16 / 9 }),
	},
	{
		name: "avatar",
		slot: "avatar",
		build: () =>
			atoms.Avatar({
				children: () => atoms.AvatarFallback({ children: "AB" }),
			}),
	},
	{
		name: "image",
		slot: "image",
		build: () =>
			atoms.Image({
				src: "/photo.jpg",
				alt: "A photo",
				width: 800,
				height: 600,
			}),
	},
	{
		name: "badge",
		slot: "badge",
		build: () => atoms.Badge({ children: "New" }),
	},
	{
		name: "button",
		slot: "button",
		build: () => atoms.Button({ children: "Save" }),
	},
	{
		name: "checkbox",
		slot: "checkbox",
		build: () => atoms.Checkbox({ label: "Agree" }),
	},
	{ name: "input", slot: "input", build: () => atoms.Input({ name: "email" }) },
	{
		name: "accessible-icon",
		slot: "accessible-icon",
		build: () =>
			atoms.AccessibleIcon({ label: "Delete", children: html`<svg></svg>` }),
	},
	{
		name: "visually-hidden",
		slot: "visually-hidden",
		build: () => atoms.VisuallyHidden({ children: "Delete" }),
	},
	{
		name: "toolbar",
		slot: "toolbar",
		build: () =>
			molecules.Toolbar({
				label: "Formatting",
				children: html`${molecules.ToolbarButton({ children: "B" })}`,
			}),
	},
	{ name: "kbd", slot: "kbd", build: () => atoms.Kbd({ children: "⌘K" }) },
	{
		name: "label",
		slot: "label",
		build: () => atoms.Label({ for: "email", children: "Email" }),
	},
	{
		name: "marker",
		slot: "marker",
		build: () => atoms.Marker({ label: "Yesterday" }),
	},
	{
		name: "native-select",
		slot: "native-select",
		build: () => atoms.NativeSelect({ options: OPTIONS, placeholder: "Pick" }),
	},
	{
		name: "password-strength",
		slot: "password-strength",
		build: () => atoms.PasswordStrength({ password: "correct horse" }),
	},
	{
		name: "ref-badge",
		slot: "ref-badge",
		build: () => atoms.RefBadge({ name: "main", head: true }),
	},
	{
		name: "progress",
		slot: "progress",
		build: () => atoms.Progress({ value: 40 }),
	},
	{
		name: "scroll-area",
		slot: "scroll-area",
		build: () => atoms.ScrollArea({ children: "x" }),
	},
	{ name: "separator", slot: "separator", build: () => atoms.Separator({}) },
	{
		name: "skeleton",
		slot: "skeleton",
		build: () => atoms.Skeleton({ class: "h-4" }),
	},
	{
		name: "slider",
		slot: "slider",
		build: () => atoms.Slider({ value: 50, label: "Volume" }),
	},
	{ name: "spinner", slot: "spinner", build: () => atoms.Spinner({}) },
	{
		name: "switch",
		slot: "switch",
		build: () => atoms.Switch({ label: "Dark mode" }),
	},
	{
		name: "textarea",
		slot: "textarea",
		build: () => atoms.Textarea({ name: "bio" }),
	},
	{
		name: "toggle",
		slot: "toggle",
		build: () => atoms.Toggle({ children: "B", label: "Bold" }),
	},

	// ─── molecules ─────────────────────────────────────────────────────
	{
		name: "direction",
		slot: "direction",
		build: () => atoms.DirectionProvider({ direction: "rtl", children: "a" }),
	},
	{
		name: "accordion",
		slot: "accordion",
		build: () =>
			molecules.Accordion({
				children: () =>
					molecules.AccordionItem({
						value: "a",
						children: () =>
							html`${molecules.AccordionTrigger({
								children: "A",
							})}${molecules.AccordionContent({ children: "Body" })}`,
					}),
			}),
	},
	{
		name: "alert",
		slot: "alert",
		build: () => molecules.Alert({ children: "Heads up" }),
	},
	{
		name: "attachment",
		slot: "attachment",
		build: () => molecules.Attachment({ name: "report.pdf", size: 2048 }),
	},
	{
		name: "bento",
		slot: "bento-grid",
		build: () =>
			molecules.BentoGrid({
				children: molecules.BentoItem({
					children: () =>
						molecules.BentoItemHeader({
							children: html`${molecules.BentoItemTitle({
								children: "Reports",
							})}${molecules.BentoItemDescription({
								children: "Weekly figures.",
							})}`,
						}),
				}),
			}),
	},
	{
		name: "breadcrumb",
		slot: "breadcrumb",
		build: () =>
			molecules.Breadcrumb({
				children: molecules.BreadcrumbList({
					children: html`${molecules.BreadcrumbItem({
						children: molecules.BreadcrumbLink({
							href: "/",
							children: "Home",
						}),
					})}${molecules.BreadcrumbSeparator({})}${molecules.BreadcrumbItem({
						children: molecules.BreadcrumbPage({ children: "Now" }),
					})}`,
				}),
			}),
	},
	{
		name: "bubble",
		slot: "bubble",
		build: () => molecules.Bubble({ children: "Hello" }),
	},
	{
		name: "button-group",
		slot: "button-group",
		build: () =>
			molecules.ButtonGroup({
				label: "Actions",
				children: atoms.Button({ children: "A" }),
			}),
	},
	{
		name: "card",
		slot: "card",
		build: () => molecules.Card({ children: "Body" }),
	},
	{
		name: "code-block",
		slot: "code-block",
		build: () =>
			molecules.CodeBlock({
				children: molecules.CodeBlockContent({ children: "const a = 1" }),
			}),
	},
	{
		name: "commit-graph-cell",
		slot: "commit-graph-cell",
		build: () =>
			molecules.CommitGraphCell({
				row: { lane: 0, before: [null], after: ["a"] },
				parents: ["a"],
			}),
	},
	{
		name: "collapsible",
		slot: "collapsible",
		build: () =>
			molecules.Collapsible({
				children: () =>
					html`${molecules.CollapsibleTrigger({
						children: "More",
					})}${molecules.CollapsibleContent({ children: "Detail" })}`,
			}),
	},
	{
		name: "trace",
		slot: "trace",
		build: () =>
			molecules.Trace({
				children: molecules.TraceLine({
					status: "running",
					children: molecules.TraceTitle({ children: "Thinking" }),
				}),
			}),
	},
	{
		name: "empty",
		slot: "empty",
		build: () => molecules.Empty({ children: "Nothing here" }),
	},
	{
		name: "field",
		slot: "field",
		build: () => {
			const ids = molecules.fieldIds();
			return molecules.Field({
				ids,
				children: () =>
					html`${molecules.FieldLabel({
						children: "Email",
					})}${atoms.Input({ id: ids.control })}${molecules.FieldDescription({
						children: "We never share it.",
					})}${molecules.FieldError({ children: undefined })}`,
			});
		},
	},
	{
		name: "input-group",
		slot: "input-group",
		build: () =>
			molecules.InputGroup({
				children: html`${molecules.InputGroupAddon({
					children: "@",
				})}${molecules.InputGroupInput({})}${molecules.InputGroupAddon({
					align: "inline-end",
					children: molecules.InputGroupText({ children: ".com" }),
				})}`,
			}),
	},
	{
		name: "password-input",
		slot: "input-group",
		build: () => molecules.PasswordInput({ name: "password" }),
	},
	{
		name: "input-otp",
		slot: "input-otp",
		build: () =>
			molecules.InputOTP({
				length: 6,
				children: () =>
					molecules.InputOTPGroup({
						children: Array.from({ length: 6 }, () =>
							molecules.InputOTPSlot({}),
						),
					}),
			}),
	},
	{
		name: "item",
		slot: "item",
		build: () => molecules.Item({ children: "Row" }),
	},
	{
		name: "markdown",
		slot: "markdown",
		build: () =>
			molecules.Markdown({
				children:
					"## Title\n\n**Bold**, [a link](https://example.com) and `code`.\n\n```ts\nconst a = 1\n```",
			}),
	},
	{
		name: "message",
		slot: "message",
		build: () => molecules.Message({ children: "Hi", author: "Ada" }),
	},
	{
		name: "picture",
		slot: "picture",
		build: () =>
			molecules.Picture({
				src: "/photo.jpg",
				alt: "A photo",
				width: 800,
				height: 600,
			}),
	},
	{
		name: "piece-map",
		slot: "piece-map",
		build: () =>
			molecules.PieceMap({
				groups: [[{ state: "have" }, { state: "missing" }]],
				tones: { have: "bg-primary", missing: "border" },
			}),
	},
	{
		name: "pagination",
		slot: "pagination",
		build: () =>
			molecules.Pagination({
				children: molecules.PaginationContent({
					children: html`${molecules.PaginationItem({
						children: molecules.PaginationPrevious({}),
					})}${molecules.PaginationItem({
						children: molecules.PaginationLink({
							children: "1",
							isActive: true,
						}),
					})}${molecules.PaginationItem({
						children: molecules.PaginationEllipsis({}),
					})}${molecules.PaginationItem({
						children: molecules.PaginationNext({}),
					})}`,
				}),
			}),
	},
	{
		name: "radio-group",
		slot: "radio-group",
		build: () =>
			molecules.RadioGroup({
				name: "plan",
				children: () =>
					OPTIONS.map((option) =>
						molecules.RadioGroupItem({
							value: option.value,
							children: option.label,
						}),
					),
			}),
	},
	{
		name: "resizable",
		slot: "resizable-panel-group",
		build: () =>
			molecules.ResizablePanelGroup({
				children: () =>
					html`${molecules.ResizablePanel({
						children: "L",
					})}${molecules.ResizableHandle({
						withHandle: true,
					})}${molecules.ResizablePanel({ children: "R" })}`,
			}),
	},
	{
		name: "table",
		slot: "table-container",
		build: () => molecules.Table({ children: "" }),
	},
	{
		name: "tabs",
		slot: "tabs",
		build: () =>
			molecules.Tabs({
				children: () =>
					html`${molecules.TabsList({
						children: molecules.TabsTrigger({ value: "a", children: "A" }),
					})}${molecules.TabsContent({ value: "a", children: "Panel" })}`,
			}),
	},
	{
		name: "timeline",
		slot: "timeline",
		build: () =>
			molecules.Timeline({
				children: molecules.TimelineGroup({
					label: "Today",
					children: molecules.TimelineItem({
						state: "current",
						children: html`${molecules.TimelineIndicator()}${molecules.TimelineSeparator()}${molecules.TimelineHeader({ children: html`${molecules.TimelineTitle({ children: "Outage" })}${molecules.TimelineTime({ dateTime: "2026-12-20T09:12", children: "09:12" })}` })}${molecules.TimelineContent({ children: "Valve" })}`,
					}),
				}),
			}),
	},

	{
		name: "toggle-group",
		slot: "toggle-group",
		build: () =>
			molecules.ToggleGroup({
				children: () =>
					molecules.ToggleGroupItem({ value: "a", children: "A" }),
			}),
	},
	{
		name: "typography",
		slot: "lead",
		build: () => molecules.Lead({ children: "Intro" }),
	},

	// ─── organisms ─────────────────────────────────────────────────────
	{
		name: "alert-dialog",
		slot: "alert-dialog-trigger",
		build: () =>
			organisms.AlertDialog({
				children: () =>
					html`${organisms.AlertDialogTrigger({
						children: "Delete",
					})}${organisms.AlertDialogContent({
						children: () => organisms.AlertDialogTitle({ children: "Sure?" }),
					})}`,
			}),
	},
	{
		name: "agenda",
		slot: "agenda",
		build: () =>
			organisms.Agenda({
				label: "Week",
				columns: [{ key: "mon", label: "Monday", date: "2026-11-16" }],
				ranges: [
					{
						key: "r",
						column: "mon",
						start: "08:00",
						end: "12:00",
						label: "Block",
					},
				],
				events: [
					{
						key: "e",
						column: "mon",
						start: "08:30",
						end: "09:00",
						title: "Visit",
						movable: true,
						resizable: true,
					},
				],
			}),
	},
	{ name: "calendar", slot: "calendar", build: () => organisms.Calendar({}) },
	{
		name: "image-view",
		slot: "image-view",
		build: () => organisms.ImageView({ src: "/plan.png", alt: "Plan" }),
	},
	{
		name: "map-view",
		slot: "map-view",
		build: () =>
			organisms.MapView({
				label: "Places",
				places: [{ id: "a", name: "Home", lat: 46.2, lng: 6.1 }],
				tiles: { url: "/tiles/{z}/{x}/{y}.png", attribution: "Survey" },
			}),
	},
	{
		name: "pdf-view",
		slot: "pdf-view",
		build: () =>
			organisms.PdfView({
				label: "Lease",
				pages: [{ width: 595, height: 842 }],
				loadPage: () => "/page.png",
			}),
	},
	{
		name: "tab-bar",
		slot: "tab-bar",
		build: () =>
			organisms.TabBar({
				children: organisms.TabBarItem({
					href: "/",
					icon: "⌂",
					label: "Home",
					count: 2,
				}),
			}),
	},
	{
		name: "qr-code",
		slot: "qr-code",
		build: () =>
			molecules.QrCode({
				value: "https://example.com",
				label: "Pair a phone",
			}),
	},
	{
		name: "code-editor",
		slot: "code-editor",
		build: () =>
			molecules.CodeEditor({ label: "Script", defaultValue: "a\n  b" }),
	},
	{
		name: "quote-selection",
		slot: "quote-selection",
		build: () =>
			organisms.QuoteSelection({
				onQuote: () => {},
				children: "Some words.",
			}),
	},
	{
		name: "prompt-input-commands",
		slot: "prompt-input",
		build: () =>
			organisms.PromptInput({
				onSubmit: () => {},
				children: () => organisms.PromptInputCommands({ commands: [] }),
			}),
	},
	{
		name: "message-queue",
		slot: "message-queue",
		build: () => organisms.MessageQueue({}),
	},
	{
		name: "sortable",
		slot: "sortable",
		build: () =>
			organisms.Sortable({
				label: "Steps",
				items: ["Write", "Read"],
				itemKey: (step) => step,
				itemLabel: (step) => step,
				onMove: () => {},
			}),
	},
	{
		name: "kanban",
		slot: "kanban",
		build: () =>
			organisms.Kanban({
				label: "Tasks",
				columns: [
					{ key: "todo", label: "To do", tone: "primary" },
					{ key: "done", label: "Done" },
				],
				cards: [
					{ key: "a", column: "todo", title: "Write", detail: "Tomorrow" },
					{ key: "b", column: "todo", title: "Read" },
				],
				onMove: () => {},
			}),
	},
	{
		name: "carousel",
		slot: "carousel",
		build: () =>
			organisms.Carousel({
				children: () =>
					html`${organisms.CarouselContent({
						children: html`${organisms.CarouselItem({
							children: "One",
						})}${organisms.CarouselItem({ children: "Two" })}`,
					})}${organisms.CarouselPrevious({})}${organisms.CarouselNext({})}`,
			}),
	},
	{
		name: "chart",
		slot: "chart",
		build: () =>
			organisms.Chart({
				label: "Revenue",
				categoryKey: "month",
				data: [{ month: "Jan", value: 10 }],
				series: [{ key: "value", label: "Value" }],
			}),
	},
	{
		name: "chart-horizontal",
		slot: "chart",
		build: () =>
			organisms.ChartHorizontalBars({
				label: "Revenue",
				categoryKey: "month",
				data: [{ month: "Jan", value: 10 }],
				series: [{ key: "value", label: "Value" }],
			}),
	},
	{
		name: "chart-parts",
		slot: "chart-container",
		build: () =>
			organisms.ChartContainer({
				config: { value: { label: "Value", color: "var(--chart-1)" } },
				children: "chart",
			}),
	},
	{
		name: "chart-polar",
		slot: "chart",
		build: () =>
			organisms.PieChart({
				label: "Share",
				dataKey: "value",
				nameKey: "name",
				data: [{ name: "A", value: 1 }],
			}),
	},
	{
		name: "chart-scatter",
		slot: "chart",
		build: () =>
			organisms.PolarScatterChart({
				label: "Points",
				series: [{ key: "a", label: "A" }],
				angleKey: "angle",
				radiusKey: "radius",
				labelKey: "name",
				data: [{ name: "P", angle: 0, radius: 0.5 }],
				sweep: true,
			}),
	},

	{
		name: "combobox",
		slot: "combobox",
		build: () => organisms.Combobox({ options: OPTIONS }),
	},
	{
		name: "commit-graph",
		slot: "commit-graph",
		build: () =>
			organisms.CommitGraph({
				rows: [
					{ id: "b", parents: ["a"], summary: "Second" },
					{ id: "a", parents: [], summary: "First" },
				],
				commit: (row: { id: string; parents: string[] }) => row,
				columns: [{ key: "summary", header: "Message" }],
			}),
	},
	{
		name: "tree",
		slot: "tree",
		build: () =>
			organisms.Tree({
				items: [{ id: "a", children: [{ id: "a/b" }] }, { id: "c" }],
				itemId: (item: { id: string }) => item.id,
				childrenOf: (item: { children?: { id: string }[] }) => item.children,
				defaultExpanded: new Set(["a"]),
			}),
	},
	{
		name: "diff-view",
		slot: "diff-view",
		build: () =>
			organisms.DiffView({
				before: "a\nb\nc",
				after: "a\nB\nc",
				path: "notes.txt",
			}),
	},
	{
		name: "log-view",
		slot: "log-view",
		build: () =>
			organisms.LogView({
				lines: ["\u001b[32mready\u001b[0m", { text: "slow", level: "warn" }],
			}),
	},
	{
		name: "virtual-grid",
		slot: "virtual-grid",
		build: () =>
			organisms.VirtualGrid<number>({
				items: [1, 2, 3],
				render: (item) => `Item ${item}`,
			}),
	},
	{
		name: "command",
		slot: "command",
		build: () =>
			organisms.Command({
				children: () =>
					html`${organisms.CommandInput({})}${organisms.CommandList({
						children: () =>
							organisms.CommandItem({ value: "a", children: "New file" }),
					})}`,
			}),
	},
	{
		name: "command-dialog",
		slot: "command-dialog-root",
		build: () =>
			organisms.CommandDialog({
				children: () =>
					html`${organisms.CommandInput({})}${organisms.CommandList({
						children: () =>
							organisms.CommandItem({ value: "a", children: "New file" }),
					})}`,
			}),
	},
	{
		name: "context-menu",
		slot: "context-menu-trigger",
		build: () =>
			organisms.ContextMenu({
				children: () =>
					html`${organisms.ContextMenuTrigger({
						children: "Region",
					})}${organisms.ContextMenuContent({
						children: () => organisms.ContextMenuItem({ children: "Cut" }),
					})}`,
			}),
	},
	{
		name: "data-table",
		slot: "data-table",
		build: () =>
			organisms.DataTable({
				columns: [{ key: "name", header: "Name" }],
				rows: [{ name: "Ada" }],
				rowKey: (row: { name: string }) => row.name,
			}),
	},
	{
		name: "date-picker",
		slot: "date-picker",
		build: () => organisms.DatePicker({}),
	},
	{
		name: "date-range-picker",
		slot: "date-range-picker",
		build: () => organisms.DateRangePicker({}),
	},
	{
		name: "dialog",
		slot: "dialog-trigger",
		build: () =>
			organisms.Dialog({
				children: () =>
					html`${organisms.DialogTrigger({
						children: "Open",
					})}${organisms.DialogContent({
						children: () => organisms.DialogTitle({ children: "Edit" }),
					})}`,
			}),
	},
	{
		name: "drawer",
		slot: "drawer-trigger",
		build: () =>
			organisms.Drawer({
				children: () =>
					html`${organisms.DrawerTrigger({
						children: "More",
					})}${organisms.DrawerContent({
						children: () => organisms.DrawerTitle({ children: "Filters" }),
					})}`,
			}),
	},
	{
		name: "dropdown-menu",
		slot: "dropdown-menu-trigger",
		build: () =>
			organisms.DropdownMenu({
				children: () =>
					html`${organisms.DropdownMenuTrigger({
						children: "Menu",
					})}${organisms.DropdownMenuContent({
						children: () => organisms.DropdownMenuItem({ children: "Cut" }),
					})}`,
			}),
	},
	{
		name: "form",
		slot: "form",
		build: () =>
			organisms.Form({
				form: form({ initial: { email: "" }, submit: async () => undefined }),
				children: "fields",
			}),
	},
	{
		name: "hover-card",
		slot: "hover-card-trigger",
		build: () =>
			organisms.HoverCard({
				children: () =>
					html`${organisms.HoverCardTrigger({
						children: "@ada",
					})}${organisms.HoverCardContent({ children: "Ada Lovelace" })}`,
			}),
	},
	{
		name: "menubar",
		slot: "menubar",
		build: () =>
			organisms.Menubar({
				children: () =>
					organisms.MenubarMenu({
						children: () =>
							html`${organisms.MenubarTrigger({
								children: "File",
							})}${organisms.MenubarContent({
								children: () => organisms.MenubarItem({ children: "New" }),
							})}`,
					}),
			}),
	},
	{
		name: "message-scroller",
		slot: "message-scroller",
		build: () => organisms.MessageScroller({ children: "log" }),
	},
	{
		name: "navigation-menu",
		slot: "navigation-menu",
		build: () =>
			organisms.NavigationMenu({
				children: () =>
					organisms.NavigationMenuList({
						children: organisms.NavigationMenuItem({
							children: () =>
								organisms.NavigationMenuLink({
									href: "/docs",
									children: "Docs",
								}),
						}),
					}),
			}),
	},
	{
		name: "popover",
		slot: "popover-trigger",
		build: () =>
			organisms.Popover({
				children: () =>
					html`${organisms.PopoverTrigger({
						children: "Open",
					})}${organisms.PopoverContent({ children: "Panel" })}`,
			}),
	},
	{
		name: "questionnaire",
		slot: "questionnaire",
		build: () =>
			organisms.Questionnaire({
				questions: [{ id: "q1", type: "text", prompt: "Name?" }],
				onComplete: () => {},
			}),
	},
	{
		name: "select",
		slot: "select",
		build: () =>
			organisms.Select({
				children: () =>
					html`${organisms.SelectTrigger({
						children: organisms.SelectValue({ placeholder: "Pick" }),
					})}${organisms.SelectContent({
						children: () =>
							OPTIONS.map((option) =>
								organisms.SelectItem({
									value: option.value,
									children: option.label,
								}),
							),
					})}`,
			}),
	},
	{
		name: "sheet",
		slot: "sheet-trigger",
		build: () =>
			organisms.Sheet({
				children: () =>
					html`${organisms.SheetTrigger({
						children: "Filters",
					})}${organisms.SheetContent({
						children: () => organisms.SheetTitle({ children: "Filters" }),
					})}`,
			}),
	},
	{
		name: "sidebar",
		slot: "sidebar-wrapper",
		build: () =>
			organisms.SidebarProvider({
				children: () =>
					html`${organisms.Sidebar({
						children: () =>
							organisms.SidebarContent({
								children: organisms.SidebarGroup({
									children: organisms.SidebarMenu({
										children: organisms.SidebarMenuItem({
											children: organisms.SidebarMenuButton({
												href: "/",
												children: "Home",
											}),
										}),
									}),
								}),
							}),
					})}${organisms.SidebarInset({ children: "page" })}`,
			}),
	},
	{ name: "sonner", slot: "sonner", build: () => organisms.Sonner({}) },
	{
		name: "toast",
		slot: "toast-viewport",
		build: () => organisms.Toaster({}),
	},
	{
		name: "tooltip",
		slot: "tooltip-trigger",
		build: () =>
			organisms.Tooltip({
				children: () =>
					html`${organisms.TooltipTrigger({
						children: "?",
					})}${organisms.TooltipContent({ children: "Help" })}`,
			}),
	},

	// ─── AI elements ───────────────────────────────────────────────────
	{
		name: "chain-of-thought",
		slot: "chain-of-thought",
		build: () =>
			organisms.ChainOfThought({
				children: () =>
					html`${organisms.ChainOfThoughtHeader({
						children: "Researched in 2 steps",
					})}${organisms.ChainOfThoughtContent({
						children: html`${organisms.ChainOfThoughtStep({
							label: "Read the log",
						})}${organisms.ChainOfThoughtStep({ label: "Searched the web" })}`,
					})}`,
			}),
	},
	{
		name: "checkpoint",
		slot: "checkpoint",
		build: () =>
			organisms.Checkpoint({
				children: html`${organisms.CheckpointIcon({})}Button renamed${organisms.CheckpointTrigger(
					{ label: "Restore to Button renamed", children: "Restore" },
				)}`,
			}),
	},
	{
		name: "confirmation",
		slot: "confirmation",
		build: () =>
			organisms.Confirmation({
				state: "approval-requested",
				approval: { id: "a1" },
				children: () =>
					html`${organisms.ConfirmationTitle({
						children: organisms.ConfirmationRequest({
							children: "Run rm -rf dist?",
						}),
					})}${organisms.ConfirmationActions({
						children: html`${organisms.ConfirmationAction({
							variant: "outline",
							children: "Deny",
						})}${organisms.ConfirmationAction({ children: "Approve" })}`,
					})}`,
			}),
	},
	{
		name: "context",
		slot: "hover-card-trigger",
		build: () =>
			organisms.Context({
				usedTokens: 12_000,
				maxTokens: 128_000,
				usage: { inputTokens: 9_000, outputTokens: 3_000 },
				children: () =>
					html`${organisms.ContextTrigger({})}${organisms.ContextContent({
						children: html`${organisms.ContextContentHeader({})}${organisms.ContextContentBody(
							{
								children: html`${organisms.ContextInputUsage({})}${organisms.ContextOutputUsage({})}`,
							},
						)}`,
					})}`,
			}),
	},
	{
		name: "conversation",
		slot: "message-scroller",
		build: () =>
			organisms.Conversation({
				children: () =>
					organisms.ConversationContent({
						children: organisms.MessageScrollerItem({
							messageId: "m1",
							children: "Hello",
						}),
					}),
			}),
	},
	{
		name: "file-tree",
		slot: "file-tree",
		build: () =>
			organisms.FileTree({
				defaultExpanded: new Set(["app"]),
				children: () => [
					organisms.FileTreeFolder({
						path: "app",
						name: "app",
						children: () => [
							organisms.FileTreeFile({
								path: "app/page.tsx",
								name: "page.tsx",
							}),
						],
					}),
				],
			}),
	},
	{
		name: "inline-citation",
		slot: "inline-citation",
		build: () =>
			organisms.InlineCitation({
				children: html`${organisms.InlineCitationText({
					children: "React suspends while data loads.",
				})}${organisms.InlineCitationCard({
					children: () =>
						html`${organisms.InlineCitationCardTrigger({
							sources: ["https://react.dev/reference/react/Suspense"],
						})}${organisms.InlineCitationCardBody({
							children: organisms.InlineCitationSource({
								title: "Suspense",
								url: "https://react.dev/reference/react/Suspense",
							}),
						})}`,
				})}`,
			}),
	},
	{
		name: "model-selector",
		slot: "dropdown-menu-trigger",
		build: () =>
			organisms.ModelSelector({
				children: () =>
					html`${organisms.ModelSelectorTrigger({
						label: "Model: GPT-5",
						children: "GPT-5",
					})}${organisms.ModelSelectorContent({
						children: () =>
							organisms.ModelSelectorList({
								value: "gpt-5",
								children: () =>
									organisms.ModelSelectorItem({
										value: "gpt-5",
										children: "GPT-5",
									}),
							}),
					})}`,
			}),
	},
	{
		name: "plan",
		slot: "plan",
		build: () =>
			organisms.Plan({
				children: () =>
					html`${organisms.PlanHeader({
						children: html`${organisms.PlanTitle({
							children: "Plan: migrate",
						})}${organisms.PlanDescription({ children: "1 of 2 done" })}`,
					})}${organisms.PlanContent({ children: "Install" })}`,
			}),
	},
	{
		name: "prompt-input",
		slot: "prompt-input",
		build: () =>
			organisms.PromptInput({
				onSubmit: () => {},
				children: () =>
					html`${organisms.PromptInputTextarea({
						label: "Message",
					})}${organisms.PromptInputSubmit({})}`,
			}),
	},
	{
		name: "queue",
		slot: "queue",
		build: () =>
			organisms.Queue({
				children: organisms.QueueSection({
					children: () =>
						html`${organisms.QueueSectionTrigger({
							children: organisms.QueueSectionLabel({
								count: 1,
								label: "to do",
							}),
						})}${organisms.QueueSectionContent({
							children: organisms.QueueList({
								children: organisms.QueueItem({
									children: html`${organisms.QueueItemIndicator()}${organisms.QueueItemContent(
										{ children: "Write the tests" },
									)}`,
								}),
							}),
						})}`,
				}),
			}),
	},
	{
		name: "reasoning",
		slot: "trace",
		build: () =>
			organisms.Reasoning({
				duration: 3,
				children: () =>
					html`${organisms.ReasoningTrigger({})}${organisms.ReasoningContent({
						children: "The user wants a summary.",
					})}`,
			}),
	},
	{
		name: "sources",
		slot: "trace",
		build: () =>
			organisms.Sources({
				children: () =>
					html`${organisms.SourcesTrigger({ count: 1 })}${organisms.SourcesContent(
						{
							children: organisms.Source({
								href: "https://react.dev",
								title: "React",
							}),
						},
					)}`,
			}),
	},
	{
		name: "stack-trace",
		slot: "stack-trace",
		build: () =>
			organisms.StackTrace({
				trace: "TypeError: x is undefined\n    at load (/app/src/load.ts:4:10)",
				children: () =>
					html`${organisms.StackTraceHeader({
						children: organisms.StackTraceError({}),
					})}${organisms.StackTraceContent({
						children: organisms.StackTraceFrames({}),
					})}`,
			}),
	},
	{
		name: "subagent",
		slot: "subagent",
		build: () =>
			organisms.Subagent({
				children: () =>
					html`${organisms.SubagentHeader({
						name: "Ran the research agent",
						model: "gpt-5",
					})}${organisms.SubagentContent({
						children: organisms.SubagentInstructions({
							children: "Find the cache key.",
						}),
					})}`,
			}),
	},
	{
		name: "suggestion",
		slot: "suggestions",
		build: () =>
			organisms.Suggestions({
				label: "Suggestions",
				children: html`${organisms.Suggestion({
					suggestion: "Summarise this page",
				})}${organisms.Suggestion({ suggestion: "Draft a reply" })}`,
			}),
	},
	{
		name: "task",
		slot: "task",
		build: () =>
			organisms.Task({
				children: () =>
					html`${organisms.TaskTrigger({
						title: "Found the project files",
					})}${organisms.TaskContent({
						children: organisms.TaskItem({
							children: html`Read ${organisms.TaskItemFile({
								children: "app/page.tsx",
							})}`,
						}),
					})}`,
			}),
	},
	{
		name: "terminal",
		slot: "terminal",
		build: () => organisms.Terminal({ output: "v24.18.0" }),
	},
	{
		name: "test-results",
		slot: "test-results",
		build: () =>
			organisms.TestResults({
				summary: { passed: 1, failed: 0, skipped: 0, total: 1, duration: 45 },
				children: () =>
					html`${organisms.TestResultsHeader({})}${organisms.TestResultsContent(
						{
							children: organisms.TestSuite({
								name: "payment.test.ts",
								status: "passed",
								children: () =>
									html`${organisms.TestSuiteName({})}${organisms.TestSuiteContent(
										{
											children: organisms.Test({
												name: "charges",
												status: "passed",
												duration: 45,
											}),
										},
									)}`,
							}),
						},
					)}`,
			}),
	},
	{
		name: "tool",
		slot: "tool",
		build: () =>
			organisms.Tool({
				state: "input-available",
				children: () =>
					html`${organisms.ToolHeader({
						title: "pnpm --version",
					})}${organisms.ToolContent({
						children: organisms.ToolInput({ input: { command: "pnpm" } }),
					})}`,
			}),
	},

	// ─── templates ─────────────────────────────────────────────────────
	{
		name: "app-shell",
		slot: "app-shell",
		build: () => templates.AppShell({ children: "Page" }),
	},
	{
		name: "auth-layout",
		slot: "auth-layout",
		build: () => templates.AuthLayout({ title: "Sign in", children: "form" }),
	},
	{
		name: "chat",
		slot: "chat",
		build: () =>
			templates.Chat({
				title: "New Thread",
				children: "thread",
				composer: "composer",
			}),
	},
	{
		name: "settings-layout",
		slot: "settings-layout",
		build: () =>
			templates.SettingsLayout({
				title: "Settings",
				sections: [{ label: "Profile", href: "/p", active: true }],
				children: "panel",
			}),
	},
	{
		name: "number-field",
		slot: "number-field",
		build: () =>
			molecules.NumberField({
				name: "quantity",
				label: "Quantity",
				defaultValue: 1,
				min: 0,
			}),
	},
	{
		name: "time-field",
		slot: "time-field",
		build: () => molecules.TimeField({}),
	},
	{
		name: "date-time-picker",
		slot: "date-time-picker",
		build: () => organisms.DateTimePicker({}),
	},
	{
		name: "tags-input",
		slot: "tags-input",
		build: () =>
			organisms.TagsInput({
				name: "tags",
				label: "Tags",
				defaultValue: ["design"],
			}),
	},
	{
		name: "file-dropzone",
		slot: "file-dropzone",
		build: () =>
			organisms.FileDropzone({
				name: "files",
				label: "Files",
				accept: "image/*,.pdf",
				multiple: true,
			}),
	},
	{
		name: "color-picker",
		slot: "color-picker",
		build: () =>
			organisms.ColorPicker({
				name: "color",
				defaultValue: "#3b82f6",
				swatches: ["#ef4444", "#22c55e"],
			}),
	},
	{
		name: "rating",
		slot: "rating",
		build: () => molecules.Rating({ name: "score", defaultValue: 3 }),
	},
	{
		name: "stepper",
		slot: "stepper",
		build: () =>
			molecules.Stepper({
				children: () =>
					html`${molecules.StepperItem({
						step: 1,
						children: () =>
							html`${molecules.StepperTrigger({
								children: html`${molecules.StepperIndicator()}${molecules.StepperTitle({ children: "Cart" })}`,
							})}${molecules.StepperSeparator()}`,
					})}${molecules.StepperItem({
						step: 2,
						children: () =>
							molecules.StepperTrigger({
								children: html`${molecules.StepperIndicator()}${molecules.StepperTitle({ children: "Pay" })}`,
							}),
					})}${molecules.StepperContent({ step: 1, children: "Cart" })}${molecules.StepperContent({ step: 2, children: "Pay" })}`,
			}),
	},
	{
		name: "shimmer",
		slot: "shimmer",
		build: () => atoms.Shimmer({ children: "Thinking", duration: 3 }),
	},
	{
		name: "generated-image",
		slot: "generated-image",
		build: () =>
			organisms.GeneratedImage({
				alt: "A lighthouse",
				width: 64,
				height: 64,
				isGenerating: true,
			}),
	},
	{
		name: "web-preview",
		slot: "web-preview",
		build: () =>
			organisms.WebPreview({
				defaultUrl: "https://example.com/",
				children: () =>
					html`${organisms.WebPreviewNavigation({
						children: html`${organisms.WebPreviewNavigationButton({ tooltip: "Reload", children: "R" })}${organisms.WebPreviewUrl({})}`,
					})}${organisms.WebPreviewBody({})}${organisms.WebPreviewConsole({
						logs: [{ level: "log", message: "ready", timestamp: new Date(0) }],
					})}`,
			}),
	},
	{
		name: "artifact",
		slot: "artifact",
		build: () =>
			organisms.Artifact({
				children: () =>
					html`${organisms.ArtifactHeader({
						children: html`${organisms.ArtifactTitle({ children: "a.ts" })}${organisms.ArtifactActions(
							{
								children: html`${organisms.ArtifactAction({ tooltip: "Copy", children: "C" })}${organisms.ArtifactClose({})}`,
							},
						)}`,
					})}${organisms.ArtifactContent({ children: "x" })}`,
			}),
	},
	{
		name: "message-actions",
		slot: "message-actions",
		build: () =>
			organisms.MessageActions({
				children: html`${organisms.MessageAction({ label: "Retry" })}${organisms.MessageAction({ label: "Copy", copy: "text" })}`,
			}),
	},
	{
		name: "message-branch",
		slot: "message-branch",
		build: () =>
			organisms.MessageBranch({
				children: () =>
					html`${organisms.MessageBranchContent({ children: ["One", "Two"] })}${organisms.MessageBranchSelector(
						{
							children: html`${organisms.MessageBranchPrevious({})}${organisms.MessageBranchPage({})}${organisms.MessageBranchNext({})}`,
						},
					)}`,
			}),
	},
	{
		name: "open-in-chat",
		slot: "dropdown-menu-trigger",
		build: () =>
			organisms.OpenIn({
				query: "q",
				children: () =>
					html`${organisms.OpenInTrigger({})}${organisms.OpenInContent({ children: () => organisms.OpenInChatGPT({}) })}`,
			}),
	},
	{
		name: "canvas",
		slot: "canvas",
		build: () =>
			organisms.Canvas({
				label: "Workflow",
				nodes: [
					{ id: "a", label: "Plan", position: { x: 0, y: 0 } },
					{ id: "b", label: "Search", position: { x: 300, y: 0 } },
				],
				edges: [{ id: "a-b", source: "a", target: "b", type: "animated" }],
				children: () =>
					html`${organisms.Controls()}${organisms.Panel({ children: "Run 12" })}`,
			}),
	},
	{
		name: "node",
		slot: "node",
		build: () =>
			organisms.Node({
				children: html`${organisms.NodeHeader({
					children: html`${organisms.NodeTitle({ children: "Search" })}${organisms.NodeDescription({ children: "Tool call" })}`,
				})}${organisms.NodeContent({ children: "Three sources." })}${organisms.NodeFooter({ children: "Done" })}`,
			}),
	},
];

/**
 * The component names `registry.json` ships. Primitives are items too, but
 * behaviour without markup: there is nothing of theirs to mount.
 */
export async function registryNames(): Promise<string[]> {
	const registry: unknown = (
		await import("../../registry.json", { with: { type: "json" } })
	).default;
	return extractNames(registry);
}

function extractNames(registry: unknown): string[] {
	if (typeof registry !== "object" || registry === null) return [];
	const items = Reflect.get(registry, "items");
	if (!Array.isArray(items)) return [];
	const names: string[] = [];
	for (const item of items) {
		if (typeof item !== "object" || item === null) continue;
		const name = Reflect.get(item, "name");
		if (Reflect.get(item, "layer") === "primitives") continue;
		if (typeof name === "string") names.push(name);
	}
	return names;
}

# @c9up/nebula

> shadcn/ui, ported to Aurora, organised as atomic design. Components with no runtime dependency, a copy-the-source registry, a swappable CSS engine.

Part of **[Ream](https://github.com/C9up/ream)** — a Rust-powered Node.js framework. Independent, publishable package.

## What this is

shadcn/ui is React. [Aurora](https://github.com/C9up/aurora) is a tagged-template DOM runtime with signals and no build step. nebula is the shadcn component set — the same markup, the same Tailwind classes, the same behaviour — written for Aurora. It follows shadcn's **radix-nova** style, the one shadcn's site shows: class strings, variants, sizes and parts are read from the radix-nova registry, component by component.

One hundred components across four atomic layers, plus the headless behaviour layer that Radix provides to shadcn. Every component in the radix-nova registry has a counterpart, and so does the Toast of shadcn's Base UI flavour. Some are narrower, and the [parity section](#parity-with-shadcn) says which. Thirty-four are not components in shadcn's registry, among them `PasswordInput`, a password field with an eye to show it, and `PasswordStrength`, the five bars that rate it.

## Installation

```bash
ream add @c9up/nebula --adapter tailwind
```

The same one-step install as every other ream package: it installs the package and dispatches to nebula's `configure()` hook, which writes `config/nebula.ts` and the stylesheet for your chosen engine, then prints the packages to install and the build command to register. It installs nothing itself and edits no `package.json` of yours.

Changing the adapter later is `ream configure @c9up/nebula --adapter unocss`.

## Two ways to use it

```ts
// Import it — quickest to try
import { Button, Card, CardHeader } from '@c9up/nebula'

// Or take the source — what the library is really for
// $ ream nebula:add button card
import { Button } from '#pages/atoms/Button.js'
```

`ream nebula:add` copies the component's source into your project and hands it over. No version, no upgrade path, no wrapper to fight when a design needs one class changed. That is shadcn's premise and nebula keeps it.

The bill for that premise is that a fix released here never reaches a project on its own, and nothing reports it — the files are local, no lockfile mentions them, `pnpm update` does not touch them. `ream nebula:diff` is where that becomes visible. It records the hash of what it copied, so it can separate a change you made from one you have not seen: `edited` is yours and needs nothing, `outdated` means the package moved while your copy stayed put and re-copying loses nothing, `conflict` means both moved. Components copied before the record existed report `unknown`, which is the honest answer — there is no way to tell which side moved.

```bash
ream nebula:list                    # everything in the registry
ream nebula:list --layer organisms
ream nebula:list --layer primitives  # behaviours that install alone: virtual-list…
ream nebula:add dialog data-table   # copies both, plus what they depend on
ream nebula:diff                    # which copies the package has since changed
ream nebula:add button --force      # overwrite your edited copy
ream nebula:add dialog --dry-run    # print what would be copied, write nothing
```

Command classes shipped by this package and registered in `reamrc.commands` by
`configure()` — the channel Ream provides for exactly this, which directory
discovery cannot see. `ream` forwards any unrecognised name to the app's
console kernel, so nothing is compiled into the binary and a new nebula command
never waits on a release of it.

Like atlas's seven migration commands, and for the same reason, this needs no
dependency on `@c9up/ream`: `src/console/contract.ts` declares the shape the
kernel dispatches against rather than importing it.

Copies mirror the package's own layout, so `atoms/Button` finds `../lib/cva.js` for the same reason it does inside nebula. **No import is ever rewritten** — that is where a copy-the-source CLI usually accumulates its edge cases.

**JavaScript by default.** An Aurora app serves `resources/pages` to the browser unbuilt — that zero-build-step promise is the framework's premise — so TypeScript dropped into that tree does not run. `ream nebula:add` copies the compiled output instead: valid ESM, `.js` specifiers already correct, and every doc comment intact, so what you own is still readable source. The language is inferred from what your components directory already holds, then from `language` in `config/nebula.ts`; `--ts` and `--js` override both.

## Zero runtime dependencies

shadcn's radix-nova components stand on Radix, `class-variance-authority`, `lucide-react`, `cmdk`, `sonner`, `vaul`, `embla-carousel-react`, `input-otp`, `react-resizable-panels`, `recharts`, `react-day-picker`, Base UI and `@shadcn/react`. They are React libraries. nebula's components import none of them: a component copied with `ream nebula:add` needs only Aurora.

| shadcn dependency | nebula |
| --- | --- |
| `clsx` + `tailwind-merge` | `cn` from `@c9up/aurora` — already written from scratch there |
| `class-variance-authority` | `lib/cva.ts` — reimplemented, and it runs its result through `cn` |
| Radix UI | `primitives/` — focus trap, dismissable layers, roving focus, type-ahead, presence, portals |
| Radix's positioning (Floating UI) | `primitives/floating.ts` — offset, flip, shift, arrow, available height |
| `@tanstack/react-virtual` | `primitives/virtualList.ts` — fixed or measured sizes, anchoring, `scrollToIndex`, the active item by index |
| `lucide-react` | `lib/icons.ts` — the seventy-four Lucide icons the components and their examples use, inlined and exported |
| `cmdk` | `organisms/Command.ts`, `lib/commandScore.ts` — the fuzzy score; `CommandItems` builds only the options in view |
| `sonner` | `organisms/Sonner.ts` |
| Base UI | `organisms/Combobox.ts`, `organisms/Toast.ts` |
| `@shadcn/react` | `organisms/MessageScroller.ts`, `organisms/Questionnaire.ts` |
| `vaul` | `organisms/Drawer.ts`, `lib/drawerSnap.ts` |
| `embla-carousel-react` | `organisms/Carousel.ts` — CSS scroll-snap |
| `input-otp` | `molecules/InputOTP.ts` |
| `react-resizable-panels` | `molecules/Resizable.ts` — any number of panels, nested groups, collapse, persisted layouts |
| `react-day-picker` + `date-fns` | `organisms/Calendar.ts` — `Date` and `Intl` |
| `@tanstack/react-table` (shadcn's data table example) | `organisms/DataTable.ts` — sort, filter, page, select, hide and pin columns, grouped headers, facets, server mode; virtual without `pageSize` |
| `recharts` | `organisms/Chart.ts`, `ChartParts.ts`, `ChartPolar.ts`, `lib/chart-math.ts` — cartesian, pie, radar and radial charts, as inline SVG |
| `react-hook-form` (shadcn's form examples) | `form()` from `@c9up/aurora`, bound by `organisms/Form.ts` |
| `tw-animate-css` | **not replaced** — an optional peer dependency, imported by the `tailwind` adapter, see below |

The package itself depends on `@c9up/flare`, for the errors the CLI and `configure()` raise. The component layers never import it.

Several of those are narrower than what they replace — see [parity with shadcn](#parity-with-shadcn) for the full list rather than a reassuring summary.

## Parity with shadcn

Checked against the radix-nova registry, not from memory. The components that shadcn builds by wrapping a third-party library are reimplementations, and some are narrower:

| Component | shadcn | nebula |
| --- | --- | --- |
| Chart | Recharts, in full, with `ChartContainer`, `ChartTooltip`, `ChartLegend` and their contents | `ChartContainer`, `ChartTooltip`, `ChartTooltipContent`, `ChartLegend` and `ChartLegendContent` under the same names; line, area and bar (grouped, stacked, 100%, horizontal) over a category, number or time axis, `PieChart` (pie, donut with centre text), `RadarChart`, `RadialChart`, and `PolarScatterChart` (points by angle and distance), which Recharts has not; an SVG drawn on the server with no `style` attribute, a summary, an equivalent table and the keyboard, and series told apart by dash, pattern or shape and not by colour alone; no gradients, no custom labels per point, and `config` is passed to each part rather than read from a context |
| DataTable | TanStack Table (row grouping with aggregates, expandable rows) | sort, filter, page, select and hide columns, grouped headers, pinned columns (up to eight a side), faceted filters, in memory or by the server (manual sorting, filtering and paging, `rowCount`, `loading`); without `pageSize`, only the rows in view are built |
| Carousel | embla (plugins) | scroll-snap; several slides in view through `basis-*` classes, `loop`, autoplay with `CarouselPlayPause`, `setApi` and `useCarousel`; no embla plugins |
| Command | cmdk | a fuzzy match scored like cmdk that moves the best items up (`commandScore`), `shouldFilter`, `shouldSort`, a `filter` that returns a score, `matching: "substring"` and an optional `highlight` of the matched letters; a long list goes to `CommandItems`, as data, which builds only the options in view |
| Combobox | Base UI's Combobox | one value or several (chips), groups, a clear button, the input in the field or in the popup, `ComboboxCollection`, `useComboboxAnchor` and type-ahead on a closed trigger (one value); a long list goes to `ComboboxItems`, as data, which builds only the options in view — `options` does so past 100 |
| Select | Radix Select, which builds every item | every `SelectItem` is built; a long list goes to `SelectItems`, as data, which builds only the options in view, with the keyboard, type-ahead and the item-aligned position over every option |
| MessageScroller | `@shadcn/react`'s message scroller, which builds every turn | every `MessageScrollerItem` is built; a long conversation goes to `MessageScrollerItems`, as data, which builds only the turns in view, with the opening position, the anchored turns, following the end and `scrollToMessage` over every turn |
| Calendar | react-day-picker, every selection mode, several months side by side, `CalendarDayButton` | a single date, several dates or a range, several months side by side (`numberOfMonths`), month and year dropdowns, `CalendarDayButton` and date matchers; clicking the chosen day again keeps it |
| Drawer | vaul, in full (snap points, nested drawers) | the four edges, vaul's drag, timings and thresholds, snap points (fractions or pixels, active point, fade index, sequential snapping, a slider handle that moves by key) and nested drawers; no non-modal mode, no `dismissible`, no custom container |
| Sonner | sonner, in full | sonner's `toast` API and Toaster props, six positions, the stack that fans out on hover, rich colours, `Alt+T`, swipe to dismiss (`swipeDirections`), `getHistory`; `toast.promise` returns `{ id, unwrap }` |
| Toast | Base UI's Toast, in full | the manager and its four methods, the stack that fans out on hover, `limit`, timers held on hover, focus and window blur, swipe to dismiss, F6, priority, anchored toasts (`ToastPositioner`); `data` is `any`, or the type given to `createToastManager<Data>()` |
| Questionnaire | fifteen parts over `@shadcn/react`'s questionnaire | the fifteen parts under shadcn's names, and the `questions` array on top of them: conditional steps (`when`, `next`), number, date, email and scale questions; without script it is a form that posts |

`primitives/virtualList.ts` stands in for `@tanstack/react-virtual`'s core: fixed or measured sizes keyed by item, anchoring when something above the viewport grows or is inserted, `scrollToIndex` with four alignments, a container, an ancestor or `window` as the scroller, either axis, and a first window rendered on the server. A horizontal list works right to left too: the negative `scrollLeft` of a right-to-left page is read as the distance from the start. Sticky items, such as group headings, stay at the top while their group is in view and are pushed out by the next one. `VirtualGrid` lays a gallery of any length out in rows of as many cells as the width holds, its rows one virtual list; a sheet virtualized on both axes, with thousands of columns, is still yours to compose from two instances.

The radix-nova registry keeps a `form` entry with no files: shadcn folded it into `Field`. nebula ships both, with `Form` binding Aurora's own form controller.

`Sidebar` has all of shadcn's parts, `SidebarProvider` and `useSidebar` included. It keeps its open state in a cookie named `nebula:sidebar` for a year, `collapsible` defaults to `"icon"`, the column is a `<nav>` landmark, and the mobile sheet keeps its close button.

There is no `asChild`, a consequence of the runtime: a compiled template has no element to clone. See [the API difference](#the-api-difference).

## Right to left

The direction is read from the page: `<html dir>`, a `dir` attribute, or a stylesheet that sets `direction`, through the computed style. `DirectionProvider` sets it for part of a page by writing `dir` on a wrapper with no box, and `useDirection(element)` reads it. Neither holds a context.

The left and right arrows of `Tabs`, `Toolbar`, `ToggleGroup` and a horizontal `Accordion` follow it, as do the chip arrow of `Combobox` and the item-aligned `Select` popup. Submenus, `Menubar`, `Calendar`, `InputOTP`, `Carousel` and `Chart` still read their arrows physically.

The placement engine mirrors itself. Placements are written physically —
`"right-start"` for a submenu — because that is what reads clearly at the call
site, and `resolvePosition` flips them when the anchor computes to
`direction: rtl`. `autoPosition` reads that off the anchor on every update, so
no component passes a flag and a language switcher flipped mid-session moves
open surfaces with it.

The mirror is not symmetric, which is the part worth knowing: for `left`/`right`
the *side* swaps and the alignment is untouched; for `top`/`bottom` the side
stays and the *alignment* swaps. Mirroring both halves of `bottom-start` would
land it back where it started.

The class strings are radix-nova's, and they mostly write physical sides
(`pl-*`, `pr-*`, `left-*`, `text-left`). The chevrons that point a way turn round
with `rtl:rotate-180`. Where a side is a layout choice — which edge a `Sheet`
enters from, which side a `Sidebar` occupies — it is physical on purpose,
because that is what the caller means.

## Choose your CSS engine

nebula does not depend on a CSS engine. You install the engine you want; `config/nebula.ts` names it; nebula generates the matching stylesheet and build command. The engine stays the application's own dependency: nebula ships the stubs for it, never the engine.

```ts
// config/nebula.ts
import { defineConfig } from '@c9up/nebula'

export default defineConfig({
  adapter: 'tailwind',              // 'tailwind' | 'unocss' | 'css'
  paths: {
    components: 'resources/pages',
    css: 'resources/css/app.css',
    output: 'public/app.css',
  },
})
```

`language` (`'js'` or `'ts'`) is the other option: what `ream nebula:add` copies when the components folder holds neither.

| Adapter | What it does | `configure()` asks you to install |
| --- | --- | --- |
| `tailwind` | Tailwind v4, configured in CSS. What shadcn itself targets. | `tailwindcss @tailwindcss/cli tw-animate-css` |
| `unocss` | `presetWind4` — same class syntax, no PostCSS, faster. | `unocss @unocss/cli unocss-preset-animations` |
| `css` | Nothing. nebula ships a prebuilt stylesheet. | — |

All three consume the same class names, which is what lets one set of components serve all of them. Switching is a one-word change plus `ream configure @c9up/nebula`.

The radix-nova classes rely on a few things beyond Tailwind's own utilities: the `data-open:` family of variants, the radius scale up to `rounded-4xl`, a `font-heading` family (set `--heading-font` to change it), and shadcn's own utilities and keyframes (`no-scrollbar`, `scroll-fade-*`, `shimmer`, the accordion keyframes), vendored as `shadcn.css` under its MIT notice. The `tailwind` and `css` adapters provide all of them. UnoCSS cannot load `shadcn.css`: under `unocss` those utilities do nothing, so a scrollbar shows, an edge does not fade, a placeholder does not shimmer and `Accordion` does not animate its height.

**The `css` adapter's limit, stated plainly.** `nebula.css` is compiled at nebula's release time and covers the components as published. Edit a copied component to add a utility nebula never used and nothing emits it — the class silently does nothing. Use it when you take the components as they are; use `tailwind` or `unocss` when you intend to retune them.

An engine with a different authoring model — Panda's recipes, StyleX — cannot go behind this interface. It would need a second version of every component.

### Animations: `tw-animate-css`

Overlay enter and exit animations are `tw-animate-css`'s registered utilities —
`animate-in` / `animate-out` and the `fade-*` / `zoom-*` / `slide-*` modifiers —
the same ones shadcn uses, and `unocss-preset-animations` under UnoCSS. The
stylesheet the adapter writes imports them, and `configure()` lists the package
among those to install. Without it those classes are never emitted, so overlays
appear and disappear with no animation. Closing still works: a surface that is
not animating is removed at once, and one whose `animationend` never arrives is
removed on a deadline. The `css` adapter needs nothing: `nebula.css` already
carries them.

Earlier versions inlined four bespoke keyframes in `theme.css` to avoid this
dependency, referenced through Tailwind ARBITRARY values. That is the one
arrangement that fails badly rather than cosmetically — Tailwind compiles an
arbitrary value unconditionally, so `animation` was set while the keyframes
behind it might exist nowhere. A registered utility is simply absent instead.

## Atomic design

shadcn is a flat `ui/` directory. nebula sorts the same components into layers, and the layer is a property of the component: `ream nebula:add button` knows Button is an atom.

```
resources/pages/
├── lib/          cn, cva, icons, ids, reactive props
├── primitives/   the headless layer — focus, dismissal, placement, presence, virtualization
├── atoms/        one element, composing nothing from nebula
├── molecules/    assembles atoms, or owns state across several elements
├── organisms/    portals, traps focus, floats, or coordinates molecules
└── templates/    page skeletons
```

The rule is composition, not complexity. Slider is an atom though it is interactive, because it is one input. Card is a molecule though it is trivial, because it assembles parts.

<details>
<summary><strong>All 141 components</strong></summary>

**atoms (25)** — AccessibleIcon, AspectRatio, Avatar, Badge, Button, Checkbox, Direction, Image, Input, Kbd, Label, Marker, NativeSelect, PasswordStrength, Progress, RefBadge, ScrollArea, Separator, Skeleton, Slider, Spinner, Switch, Textarea, Toggle, VisuallyHidden

**molecules (37)** — Accordion, Alert, Attachment, Bento, Breadcrumb, Bubble, ButtonGroup, Card, CodeBlock, CodeEditor, Collapsible, CommitGraphCell, Empty, Field, InputGroup, InputOTP, Item, Markdown, Message, NumberField, Pagination, PasswordInput, Picture, PieceMap, QrCode, RadioGroup, Rating, Resizable, Stepper, Table, Tabs, TimeField, Timeline, ToggleGroup, Toolbar, Trace, Typography

**organisms (44)** — Agenda, AlertDialog, Calendar, Carousel, Chart, ColorPicker, Combobox, Command, CommandDialog, CommitGraph, ContextMenu, DataTable, DatePicker, DateRangePicker, DateTimePicker, Dialog, DiffView, Drawer, DropdownMenu, FileDropzone, Form, HoverCard, ImageView, Kanban, LogView, MapView, Menubar, MessageScroller, NavigationMenu, PdfView, Popover, Questionnaire, QuoteSelection, Select, Sheet, Sidebar, Sonner, Sortable, TabBar, TagsInput, Toast, Tooltip, Tree, VirtualGrid

**templates (3)** — AppShell, AuthLayout, SettingsLayout

**AI Elements (32)** — Artifact, Canvas, ChainOfThought, Chat (template), Checkpoint, Confirmation, Context, Conversation, FileTree, GeneratedImage, InlineCitation, MessageActions, MessageBranch, MessageQueue, ModelSelector, Node, OpenInChat, Plan, PromptInput, PromptInputCommands, Queue, Reasoning, Shimmer (atom), Sources, StackTrace, Subagent, Suggestion, Task, Terminal, TestResults, Tool, WebPreview

</details>

## The API difference

shadcn composes through React context:

```tsx
<Tabs defaultValue="account">
  <TabsList><TabsTrigger value="account">Account</TabsTrigger></TabsList>
  <TabsContent value="account">…</TabsContent>
</Tabs>
```

nebula has the same parts, with the same names and the same markup. Aurora has context — `createContext` / `provide` / `inject` — and these components use it: `Tabs` provides what `TabsTrigger` and `TabsContent` inject. The difference is when the parts are built. Context reaches only what a provider builds during its own **setup**, and Aurora evaluates eagerly, so a provider takes its parts as a function it calls during setup. Its `children` prop is typed `Parts`:

```ts
Tabs({
  defaultValue: 'account',
  children: () => html`
    ${TabsList({ children: () => html`
      ${TabsTrigger({ value: 'account', children: 'Account' })}
      ${TabsTrigger({ value: 'password', children: 'Password' })}
    ` })}
    ${TabsContent({ value: 'account', children: 'Your profile.' })}
    ${TabsContent({ value: 'password', children: 'Change your password.' })}
  `,
})
```

A part that the surface has to know about at setup is passed as a value. `DialogTitle` names the panel, so `DialogHeader` takes it built:

```ts
Dialog({ children: () => html`
  ${DialogTrigger({ children: 'Edit profile' })}
  ${DialogContent({ children: () => html`
    ${DialogHeader({ children: html`
      ${DialogTitle({ children: 'Edit profile' })}
      ${DialogDescription({ children: "Make changes here. Click save when you're done." })}
    ` })}
    ${DialogFooter({ children: Button({ children: 'Save' }) })}
  ` })}
` })
```

A few components take data instead of parts: `NativeSelect` (`options`), `Chart`, `DataTable`, `CommitGraph`, `Tree`, `VirtualGrid`, `DiffView`, `LogView`, `Agenda`, `Kanban`, `Sortable`, `PdfView`, `MapView`, `MessageQueue`, `Questionnaire`, `PieceMap`, and `Combobox` when given `options` and no children, `TagsInput` (`suggestions`), and `Canvas` (`nodes`, `edges`).

There is no `asChild`. React's Slot clones an element and merges props into it; Aurora templates are compiled markup with nothing to clone. Where shadcn writes `<Button asChild><a/></Button>`, nebula exports the variants:

```ts
html`<a href="/docs" class="${buttonVariants({ variant: 'outline' })}">Docs</a>`
```

Where shadcn puts `asChild` around a link inside a part, the part takes an `href` instead: `Item`, `BreadcrumbLink`, `PaginationLink`, `NavigationMenuLink`, `HoverCardTrigger`, `SidebarMenuButton`.

## Reactive props

Aurora never re-renders. Any prop that can change is `Reactive<T>` — pass a constant when it never moves, an accessor when it does:

```ts
Button({ disabled: true })                  // static
Button({ disabled: () => form.submitting() }) // live
```

A value read once at setup is frozen for the lifetime of the node, so `disabled: form.submitting()` is a bug that only shows after the first submit.

## Accessibility

The headless layer is most of this package, and it is where shadcn's behaviour actually lives. What is implemented, rather than approximated:

- **Focus trap** — Tab wraps, focus returns to the trigger, and a `focusin` handler catches focus arriving by any other route.
- **Modal** — the page behind is `aria-hidden`, not merely unreachable by Tab. Trapping keyboard focus does nothing for a reader navigating by landmark.
- **Dismissable layers** — one stack. Escape reaches the topmost layer that accepts it; a pointer outside closes layers above the one it landed in and no further.
- **Roving focus** — a menu, tab list or toolbar is one tab stop.
- **Type-ahead** — accumulating buffer, and a repeated letter cycles.
- **Virtual lists** — roving focus cannot reach an item that is not mounted, so `virtualActive` tracks the active item by index: focus stays on the listbox or the input, `aria-activedescendant` names the item, every move scrolls it into view, and each mounted item carries `aria-setsize` and `aria-posinset` so a reader announces "12 of 50,000" while forty exist.
- **Trees** — `Tree` flattens its open branches into a virtual list, so its rows are siblings in the DOM: each carries `aria-level`, `aria-setsize` and `aria-posinset`, Right and Left open, enter, close and climb (mirrored in a right-to-left page), and a branch whose children load says `aria-busy`.
- **Diffs** — `DiffView` is an ARIA table of four columns with `aria-rowcount` and `aria-rowindex`, so a reader knows its place in a diff of which only a window exists; a change is told by its `+` or `-` and in words ("added", "removed"), never by colour alone.
- **Grids** — `VirtualGrid` follows the WAI-ARIA grid pattern on a grid whose cells are not all built: `aria-rowcount` and `aria-colcount` count them all, each row and cell carries its `aria-rowindex` and `aria-colindex`, and the arrows, Home/End, Ctrl+Home/End and Page Up/Down move an `aria-activedescendant` (left and right mirrored in a right-to-left page).
- **Logs** — `LogView` tells new lines to a screen reader in a polite `log` region, at most once a second (one line is read, a burst is counted), while the scrolling view stays silent; a level is a tag in words (`ERR`, `WRN`), not a colour alone, and its ANSI colours are classes, so a Content-Security-Policy without `'unsafe-inline'` shows them.
- **Number fields** — `NumberField` is an ARIA spinbutton: `aria-valuenow`, `-min` and `-max` hold the number and its bounds, `aria-valuetext` the number as the page's language writes it ("CHF 12.50", not "12.5"); the arrows step, Page Up/Down ten steps, Home/End go to the bounds, and the wheel moves it only while it has the focus.
- **Date and time fields** — `TimeField` is a group of `spinbutton` inputs (hours, minutes, seconds, AM/PM in the locale's order) with `aria-valuenow`/`aria-valuetext`, numeric keypad on phones, and separators hidden from readers so the time reads as one; `DateTimePicker`'s trigger is named by its label then the moment it shows, and its value keeps the chosen wall-clock time across a daylight-saving switch.
- **Tags** — `TagsInput` announces each tag added or removed in a polite live region, names each chip's remove button after its tag ("Remove design"), and reaches its chips by the arrows from the field: the first Backspace in an empty field selects the last chip, the second removes it. A refused tag stays in the field with `aria-invalid`, its message handed to a `FieldError`.
- **File drops** — `FileDropzone` is a real, named `<input type="file">` laid over its zone once hydrated, so Tab, Space and Enter open the dialog as on any file input, and before the script the native input posts the files; each file's remove, cancel and retry buttons are named after it, a polite `status` region tells additions, removals and finished or failed uploads, and a refused file is announced by the `Field`'s `role="alert"` error.
- **Color pickers** — ARIA has no two-dimensional slider: `ColorPicker`'s saturation/brightness square is one `role="slider"` whose `aria-valuetext` says both values ("saturation 80%, brightness 60%"), so a change on either axis is announced; the hue and opacity bars say "hue 210°" and "opacity 50%", and before the script a native `<input type="color">` carries the same `id` and `name`.
- **Boards** — `Kanban` has one tab stop; the arrows walk the cards, Space picks one up, the arrows move it (mirrored in a right-to-left page), and every step is announced ("Write: Doing, 2 of 3"). The focus follows a card to its new column, even when a server decides first; each card also has a menu of columns, for those who cannot drag, and a finger that scrolls never picks one up by accident.
- **Sortable lists** — each handle of a `Sortable` is a button named after its item: the arrows move it by one, Home and End to an end, with no mode to enter; the new rank is announced once the list shows it, so a refused move says nothing, and the focus stays on the handle.
- **Zoomed images** — `ImageView`'s frame is a Tab stop named by the image: `+`, `-` and `0` zoom, the arrows move a zoomed image and scroll the page otherwise, and the scale is said once it rests; one finger still scrolls the page at scale 1.
- **Maps** — `MapView` has two Tab stops: on the map the arrows move it; on its places they go from one to the next, and a place out of view is brought into it. `+`, `-` and `0` work on both, the zoom is said once it rests, and before the script the places are a plain list.
- **Code fields** — Tab indents in `CodeEditor`, so Escape then Tab leaves it, as its description says; that first Escape does not close a dialog around it. It is a real `<textarea>`: it posts before the script, and its line numbers are hidden from readers.
- **Quotes** — `QuoteSelection` announces its button once per selection; Tab goes from the selection to it, and Escape closes it and keeps the selection.
- **Status tones** — the mark a `Badge` takes with `dot` changes shape with its tone, not only colour, and is hidden from readers: the state is in the text.
- **Prompt commands** — while `PromptInputCommands` is open the focus stays in the message, which names the active option by `aria-activedescendant`; the number of results is announced, Enter and Tab choose, and Escape closes the list before any dialog around it.
- **Waiting messages** — when a button of `MessageQueue` goes with its message, the focus goes to the same button of the next one, else of the previous one, else to `returnFocus()`; a busy message's buttons are `aria-disabled`, so they keep the focus.
- **Ratings** — `Rating` is native radios in a `radiogroup`, each named ("3 stars out of 5"), so the arrow keys work and the score posts before the script; read-only it is one `role="img"` named by its score.
- **Steppers** — the current step carries `aria-current="step"`, a completed or failing step says so in words and in its glyph, not by colour alone, moving to a step focuses its title and announces it, and before the script every step is shown in order so the form still submits.
- **Charts** — the same data is emitted as a visually hidden `<table>`. No ARIA makes an SVG readable.
- **Message tools** — `MessageActions` is a named toolbar with one tab stop, and a copy action says "Copied" in a polite live region; `MessageBranch` hides the other branches (server render included), disables its ends with `aria-disabled` so focus stays, and announces "Branch 2 of 3"; `OpenIn` links say "(opens in a new tab)" and carry `rel="noopener noreferrer"`.
- **Waiting** — `Shimmer` is plain text read once, never a live region, and stands still under reduced motion; `GeneratedImage` holds the image's exact size while it generates, says so in a polite status mounted from the start, and reads an error as an alert.
- **Frames** — `WebPreview`'s iframe has a title and an `allow-scripts`-only sandbox with no referrer; its address bar is a named field that loads only http(s) and says why it refused; its console is a `log` region where each line starts with its level in words.
- **Panels** — `Artifact` is a `<section>` named by its title and described by its description; `ArtifactClose` gives the focus back to what had it when the panel appeared.
- **Graphs** — `Canvas` is an ordered list in graph order before its script, and stays one for a screen reader after: each node is a Tab stop named by its label and described by its links ("From Plan. To Write."); the SVG edges are hidden, as they are read through the nodes. Positions are set by script only, so the server's markup carries no `style`.
- **Live regions** — mounted empty before anything arrives. `Sonner` announces a toast politely and an error assertively; a `Toast` with `priority: "high"` is announced at once.

## Development

```bash
pnpm test        # unit tests (vitest, jsdom)
pnpm test:browser # what needs a layout engine, in Chromium (Playwright); NEBULA_CHROMIUM points at a binary
pnpm typecheck
pnpm lint
pnpm registry    # regenerate registry.json from the source tree
pnpm css         # freeze nebula.css for the `css` adapter
pnpm build
```

`registry.json` is derived from the imports rather than maintained by hand, and a test asserts that every file an item ships actually resolves — the failure it guards is otherwise silent, showing up in a user's build rather than here.

Every component is mounted and unmounted by `render-smoke.test.ts`, the shared surfaces and the headless primitives are tested directly, and the overlays are opened rather than only rendered closed.

## Licence

MIT

/**
 * Inline icons.
 *
 * shadcn/ui pulls every glyph from `lucide-react`. nebula cannot: it is a
 * React package, and taking a dependency for fifteen paths would undo the
 * point of writing `cn` and `cva` by hand.
 *
 * So the glyphs the component set actually needs are inlined here, traced from
 * Lucide's own 24×24 grid so they sit correctly next to Lucide icons in an app
 * that also uses the real thing. Nothing else is added — this is not an icon
 * library, and an app wanting a hundred more should install one and pass the
 * markup in as content.
 *
 * `currentColor` throughout and no size of its own beyond Lucide's: an icon
 * inherits the text colour of whatever it sits in, and the `[&_svg]:size-4`
 * rules on Button and friends set the size from the component. That is what
 * lets the same icon work in a button, a menu item and a badge without a
 * variant each.
 *
 * The `width="24" height="24"` attributes are the exception, as on Lucide's
 * own icons: a stylesheet overrides them (CSS beats presentation attributes),
 * but until it applies an svg with no width takes its container's whole
 * width, and a page painted early shows one icon across the screen.
 */

import { html, type TemplateResult } from "@c9up/aurora";

export interface IconProps {
	class?: string;
	/** Icons are decorative by default; give a label to expose one to a reader. */
	label?: string;
	/**
	 * `data-icon`: where the icon sits in a control. shadcn's buttons, badges
	 * and tabs tighten the padding on that side (`has-data-[icon=inline-start]`).
	 */
	placement?: "inline-start" | "inline-end";
	/** `data-slot`, for a part a parent styles through its slot. */
	slot?: string;
}

/**
 * Wrap path data in a Lucide-shaped `<svg>`.
 *
 * `aria-hidden` unless labelled, because an icon beside its own text label is
 * noise to a screen reader — it reads the glyph's name and then the text. The
 * exceptions are icon-only controls, which pass a label.
 */
function svg(body: TemplateResult, props: IconProps = {}): TemplateResult {
	return html`<svg
		xmlns="http://www.w3.org/2000/svg"
		width="24"
		height="24"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
		class="${props.class}"
		data-icon="${props.placement}"
		data-slot="${props.slot}"
		aria-hidden="${props.label === undefined ? "true" : undefined}"
		aria-label="${props.label}"
		role="${props.label === undefined ? undefined : "img"}"
	>${body}</svg>`;
}

export const CheckIcon = (props?: IconProps): TemplateResult =>
	svg(html`<path d="M20 6 9 17l-5-5" />`, props);

export const MinusIcon = (props?: IconProps): TemplateResult =>
	svg(html`<path d="M5 12h14" />`, props);

export const XIcon = (props?: IconProps): TemplateResult =>
	svg(html`<path d="M18 6 6 18" /><path d="m6 6 12 12" />`, props);

export const ChevronDownIcon = (props?: IconProps): TemplateResult =>
	svg(html`<path d="m6 9 6 6 6-6" />`, props);

export const ChevronUpIcon = (props?: IconProps): TemplateResult =>
	svg(html`<path d="m18 15-6-6-6 6" />`, props);

export const ChevronLeftIcon = (props?: IconProps): TemplateResult =>
	svg(html`<path d="m15 18-6-6 6-6" />`, props);

export const ChevronRightIcon = (props?: IconProps): TemplateResult =>
	svg(html`<path d="m9 18 6-6-6-6" />`, props);

export const ChevronsUpDownIcon = (props?: IconProps): TemplateResult =>
	svg(html`<path d="m7 15 5 5 5-5" /><path d="m7 9 5-5 5 5" />`, props);

export const SearchIcon = (props?: IconProps): TemplateResult =>
	svg(html`<circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />`, props);

/** Lucide 1.84's `eye`: the password is hidden, this shows it. */
export const EyeIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" /><circle cx="12" cy="12" r="3" />`,
		props,
	);

/** Lucide 1.84's `eye-off`: the password is shown, this hides it. */
export const EyeOffIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" /><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" /><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" /><path d="m2 2 20 20" />`,
		props,
	);

export const CircleIcon = (props?: IconProps): TemplateResult =>
	svg(html`<circle cx="12" cy="12" r="10" />`, props);

/** Filled dot — the selected marker inside a radio. */
export const DotIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />`,
		props,
	);

export const MoreHorizontalIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /><circle
				cx="5"
				cy="12"
				r="1"
			/>`,
		props,
	);

export const ArrowLeftIcon = (props?: IconProps): TemplateResult =>
	svg(html`<path d="m12 19-7-7 7-7" /><path d="M19 12H5" />`, props);

export const ArrowRightIcon = (props?: IconProps): TemplateResult =>
	svg(html`<path d="M5 12h14" /><path d="m12 5 7 7-7 7" />`, props);

export const CalendarIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M8 2v4" /><path d="M16 2v4" /><rect
				width="18"
				height="18"
				x="3"
				y="4"
				rx="2"
			/><path d="M3 10h18" />`,
		props,
	);

export const PanelLeftIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<rect width="18" height="18" x="3" y="3" rx="2" /><path d="M9 3v18" />`,
		props,
	);

export const GripVerticalIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<circle cx="9" cy="12" r="1" /><circle cx="9" cy="5" r="1" /><circle
				cx="9"
				cy="19"
				r="1"
			/><circle cx="15" cy="12" r="1" /><circle cx="15" cy="5" r="1" /><circle
				cx="15"
				cy="19"
				r="1"
			/>`,
		props,
	);

/** Lucide `circle-check` — shadcn's Sonner success icon. */
export const CircleCheckIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<circle cx="12" cy="12" r="10" /><path d="m16 9-5.5 5.5L8 12" />`,
		props,
	);

/** Lucide `info` — shadcn's Sonner info icon. */
export const InfoIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" />`,
		props,
	);

/** Lucide `triangle-alert` — shadcn's Sonner warning icon. */
export const TriangleAlertIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4" /><path d="M12 17h.01" />`,
		props,
	);

/** Lucide `octagon-x` — shadcn's Sonner error icon. */
export const OctagonXIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="m15 9-6 6" /><path d="M2.586 16.726A2 2 0 0 1 2 15.312V8.688a2 2 0 0 1 .586-1.414l4.688-4.688A2 2 0 0 1 8.688 2h6.624a2 2 0 0 1 1.414.586l4.688 4.688A2 2 0 0 1 22 8.688v6.624a2 2 0 0 1-.586 1.414l-4.688 4.688a2 2 0 0 1-1.414.586H8.688a2 2 0 0 1-1.414-.586z" /><path d="m9 9 6 6" />`,
		props,
	);

/** The arc Lucide uses for `loader-circle`; spun by the Spinner's animation. */
export const LoaderIcon = (props?: IconProps): TemplateResult =>
	svg(html`<path d="M21 12a9 9 0 1 1-6.219-8.56" />`, props);

// Lucide 1.84 (lucide-static, ISC), one export per glyph the components and
// the docs demos use, path data copied as published.

/** Lucide's `arrow-down`. */
export const ArrowDownIcon = (props?: IconProps): TemplateResult =>
	svg(html`<path d="M12 5v14" /> <path d="m19 12-7 7-7-7" />`, props);

/** Lucide's `arrow-up`. */
export const ArrowUpIcon = (props?: IconProps): TemplateResult =>
	svg(html`<path d="m5 12 7-7 7 7" /> <path d="M12 19V5" />`, props);

/** Lucide's `audio-waveform`. */
export const AudioWaveformIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M2 13a2 2 0 0 0 2-2V7a2 2 0 0 1 4 0v13a2 2 0 0 0 4 0V4a2 2 0 0 1 4 0v13a2 2 0 0 0 4 0v-4a2 2 0 0 1 2-2" />`,
		props,
	);

/** Lucide's `badge-check`. */
export const BadgeCheckIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z" /> <path d="m16 9-5.5 5.5L8 12" />`,
		props,
	);

/** Lucide's `bell`. */
export const BellIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M10.268 21a2 2 0 0 0 3.464 0" /> <path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" />`,
		props,
	);

/** Lucide's `book-open`. */
export const BookOpenIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M12 5v16" /> <path d="M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z" />`,
		props,
	);

/** Lucide's `bot`. */
export const BotIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M12 8V4H8" /> <rect width="16" height="12" x="4" y="8" rx="2" /> <path d="M2 14h2" /> <path d="M20 14h2" /> <path d="M15 13v2" /> <path d="M9 13v2" />`,
		props,
	);

/** Lucide's `calculator`. */
export const CalculatorIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<rect width="16" height="20" x="4" y="2" rx="2" /> <line x1="8" x2="16" y1="6" y2="6" /> <line x1="16" x2="16" y1="14" y2="18" /> <path d="M16 10h.01" /> <path d="M12 10h.01" /> <path d="M8 10h.01" /> <path d="M12 14h.01" /> <path d="M8 14h.01" /> <path d="M12 18h.01" /> <path d="M8 18h.01" />`,
		props,
	);

/** Lucide's `command`. */
export const CommandIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3" />`,
		props,
	);

/** Lucide's `copy`. */
export const CopyIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<rect width="14" height="14" x="8" y="8" rx="2" ry="2" /> <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />`,
		props,
	);

/** Lucide's `credit-card`. */
export const CreditCardIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<rect width="20" height="14" x="2" y="5" rx="2" /> <line x1="2" x2="22" y1="10" y2="10" /> <path d="M6 14h2" />`,
		props,
	);

/** Lucide's `download`. */
export const DownloadIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M12 15V3" /> <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /> <path d="m7 10 5 5 5-5" />`,
		props,
	);

/** Lucide's `file-code`. */
export const FileCodeIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" /> <path d="M14 2v5a1 1 0 0 0 1 1h5" /> <path d="M10 12.5 8 15l2 2.5" /> <path d="m14 12.5 2 2.5-2 2.5" />`,
		props,
	);

/** Lucide's `folder`. */
export const FolderIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />`,
		props,
	);

/** Lucide's `forward`. */
export const ForwardIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="m15 17 5-5-5-5" /> <path d="M4 18v-2a4 4 0 0 1 4-4h12" />`,
		props,
	);

/** Lucide's `frame`. */
export const FrameIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<line x1="22" x2="2" y1="6" y2="6" /> <line x1="22" x2="2" y1="18" y2="18" /> <line x1="6" x2="6" y1="2" y2="22" /> <line x1="18" x2="18" y1="2" y2="22" />`,
		props,
	);

/** Lucide's `gallery-vertical-end`. */
export const GalleryVerticalEndIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M7 2h10" /> <path d="M5 6h14" /> <rect width="18" height="12" x="3" y="10" rx="2" />`,
		props,
	);

/** Lucide's `globe`. */
export const GlobeIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<circle cx="12" cy="12" r="10" /> <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" /> <path d="M2 12h20" />`,
		props,
	);

/** Lucide's `image`. */
export const ImageIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<rect width="18" height="18" x="3" y="3" rx="2" ry="2" /> <circle cx="9" cy="9" r="2" /> <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />`,
		props,
	);

/** Lucide's `log-out`. */
export const LogOutIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="m16 17 5-5-5-5" /> <path d="M21 12H9" /> <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />`,
		props,
	);

/** Lucide's `map`. */
export const MapIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z" /> <path d="M15 5.764v15" /> <path d="M9 3.236v15" />`,
		props,
	);

/** Lucide's `maximize`. */
export const MaximizeIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M8 3H5a2 2 0 0 0-2 2v3" /> <path d="M21 8V5a2 2 0 0 0-2-2h-3" /> <path d="M3 16v3a2 2 0 0 0 2 2h3" /> <path d="M16 21h3a2 2 0 0 0 2-2v-3" />`,
		props,
	);

/** Lucide's `message-circle-dashed`. */
export const MessageCircleDashedIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M10.1 2.182a10 10 0 0 1 3.8 0" /> <path d="M13.9 21.818a10 10 0 0 1-3.8 0" /> <path d="M17.609 3.72a10 10 0 0 1 2.69 2.7" /> <path d="M2.182 13.9a10 10 0 0 1 0-3.8" /> <path d="M20.28 17.61a10 10 0 0 1-2.7 2.69" /> <path d="M21.818 10.1a10 10 0 0 1 0 3.8" /> <path d="M3.721 6.391a10 10 0 0 1 2.7-2.69" /> <path d="m6.163 21.117-2.906.85a1 1 0 0 1-1.236-1.169l.965-2.98" />`,
		props,
	);

/** Lucide's `paperclip`. */
export const PaperclipIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="m16 6-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551" />`,
		props,
	);

/** Lucide's `chart-pie`. */
export const PieChartIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M21 12c.552 0 1.005-.449.95-.998a10 10 0 0 0-8.953-8.951c-.55-.055-.998.398-.998.95v8a1 1 0 0 0 1 1z" /> <path d="M21.21 15.89A10 10 0 1 1 8 2.83" />`,
		props,
	);

/** Lucide's `plus`. */
export const PlusIcon = (props?: IconProps): TemplateResult =>
	svg(html`<path d="M5 12h14" /> <path d="M12 5v14" />`, props);

/** Lucide's `rotate-cw`. */
export const RotateCwIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" /> <path d="M21 3v5h-5" />`,
		props,
	);

/** Lucide's `settings-2`. */
export const Settings2Icon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M14 17H5" /> <path d="M19 7h-9" /> <circle cx="17" cy="17" r="3" /> <circle cx="7" cy="7" r="3" />`,
		props,
	);

/** Lucide's `settings`. */
export const SettingsIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" /> <circle cx="12" cy="12" r="3" />`,
		props,
	);

/** Lucide's `smile`. */
export const SmileIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M15 10V9" /> <path d="M16.472 15a6 6 0 01-8.943 0" /> <path d="M9 10V9" /> <circle cx="12" cy="12" r="10" />`,
		props,
	);

/** Lucide's `sparkles`. */
export const SparklesIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z" /> <path d="M20 2v4" /> <path d="M22 4h-4" /> <circle cx="4" cy="20" r="2" />`,
		props,
	);

/** Lucide's `square-terminal`. */
export const SquareTerminalIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="m7 11 2-2-2-2" /> <path d="M11 13h4" /> <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />`,
		props,
	);

/** Lucide's `telescope`. */
export const TelescopeIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="m10.065 12.493-6.18 1.318a.934.934 0 0 1-1.108-.702l-.537-2.15a1.07 1.07 0 0 1 .691-1.265l13.504-4.44" /> <path d="m13.56 11.747 4.332-.924" /> <path d="m16 21-3.105-6.21" /> <path d="M16.485 5.94a2 2 0 0 1 1.455-2.425l1.09-.272a1 1 0 0 1 1.212.727l1.515 6.06a1 1 0 0 1-.727 1.213l-1.09.272a2 2 0 0 1-2.425-1.455z" /> <path d="m6.158 8.633 1.114 4.456" /> <path d="m8 21 3.105-6.21" /> <circle cx="12" cy="13" r="2" />`,
		props,
	);

/** Lucide's `trash-2`. */
export const Trash2Icon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M10 11v6" /> <path d="M14 11v6" /> <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /> <path d="M3 6h18" /> <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />`,
		props,
	);

/** Lucide's `user`. */
export const UserIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /> <circle cx="12" cy="7" r="4" />`,
		props,
	);

/** Lucide's `wrap-text`. */
export const WrapTextIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="m16 16-3 3 3 3" /> <path d="M3 12h14.5a1 1 0 0 1 0 7H13" /> <path d="M3 19h6" /> <path d="M3 5h18" />`,
		props,
	);

/** Lucide's `bookmark`. */
export const BookmarkIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z" />`,
		props,
	);

/** Lucide's `git-branch`. */
export const GitBranchIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M15 6a9 9 0 0 0-9 9V3" /> <circle cx="18" cy="6" r="3" /> <circle cx="6" cy="18" r="3" />`,
		props,
	);

/** Lucide's `archive`. */
export const ArchiveIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<rect width="20" height="5" x="2" y="3" rx="1" /> <path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" /> <path d="M10 12h4" />`,
		props,
	);

/** Lucide's `arrow-up-right`. */
export const ArrowUpRightIcon = (props?: IconProps): TemplateResult =>
	svg(html`<path d="M7 7h10v10" /> <path d="M7 17 17 7" />`, props);

/** Lucide's `bold`. */
export const BoldIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M6 12h9a4 4 0 010 8H7a1 1 0 01-1-1V5a1 1 0 011-1h7a4 4 0 010 8" />`,
		props,
	);

/** Lucide's `calendar-plus`. */
export const CalendarPlusIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M16 18h6" /> <path d="M16 2v3" /> <path d="M19 15v6" /> <path d="M21 11.5V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14a2 2 0 002 2h8.3" /> <path d="M3 9h18" /> <path d="M8 2v3" />`,
		props,
	);

/** Lucide's `clock`. */
export const ClockIcon = (props?: IconProps): TemplateResult =>
	svg(html`<circle cx="12" cy="12" r="10" /> <path d="M12 6v6l4 2" />`, props);

/** Lucide's `folder-code`. */
export const FolderCodeIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M10 10.5 8 13l2 2.5" /> <path d="m14 10.5 2 2.5-2 2.5" /> <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z" />`,
		props,
	);

/** Lucide's `italic`. */
export const ItalicIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<line x1="19" x2="10" y1="4" y2="4" /> <line x1="14" x2="5" y1="20" y2="20" /> <line x1="15" x2="9" y1="4" y2="20" />`,
		props,
	);

/** Lucide's `list-filter`. */
export const ListFilterIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M2 5h20" /> <path d="M6 12h12" /> <path d="M9 19h6" />`,
		props,
	);

/** Lucide's `mail-check`. */
export const MailCheckIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M22 13V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h8" /> <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" /> <path d="m16 19 2 2 4-4" />`,
		props,
	);

/** Lucide's `tag`. */
export const TagIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z" /> <circle cx="7.5" cy="7.5" r=".5" fill="currentColor" />`,
		props,
	);

/** Lucide's `underline`. */
export const UnderlineIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M6 4v6a6 6 0 0 0 12 0V4" /> <line x1="4" x2="20" y1="20" y2="20" />`,
		props,
	);

/** Lucide's `circle-alert`. */
export const CircleAlertIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<circle cx="12" cy="12" r="10" /> <line x1="12" x2="12" y1="8" y2="12" /> <line x1="12" x2="12.01" y1="16" y2="16" />`,
		props,
	);

/** Lucide's `loader-circle`. */
export const LoaderCircleIcon = (props?: IconProps): TemplateResult =>
	svg(html`<path d="M21 12a9 9 0 1 1-6.219-8.56" />`, props);

/** Lucide's `circle-dashed`. */
export const CircleDashedIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M10.1 2.182a10 10 0 0 1 3.8 0" /> <path d="M13.9 21.818a10 10 0 0 1-3.8 0" /> <path d="M17.609 3.721a10 10 0 0 1 2.69 2.7" /> <path d="M2.182 13.9a10 10 0 0 1 0-3.8" /> <path d="M20.279 17.609a10 10 0 0 1-2.7 2.69" /> <path d="M21.818 10.1a10 10 0 0 1 0 3.8" /> <path d="M3.721 6.391a10 10 0 0 1 2.7-2.69" /> <path d="M6.391 20.279a10 10 0 0 1-2.69-2.7" />`,
		props,
	);

/** Lucide's `circle-x`. */
export const CircleXIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<circle cx="12" cy="12" r="10" /> <path d="m15 9-6 6" /> <path d="m9 9 6 6" />`,
		props,
	);

/** Lucide's `file`. */
export const FileIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" /> <path d="M14 2v5a1 1 0 0 0 1 1h5" />`,
		props,
	);

/** Lucide's `flask-conical`. */
export const FlaskConicalIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2" /> <path d="M6.453 15h11.094" /> <path d="M8.5 2h7" />`,
		props,
	);

/** Lucide's `folder-open`. */
export const FolderOpenIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />`,
		props,
	);

/** Lucide's `layers`. */
export const LayersIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z" /> <path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12" /> <path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17" />`,
		props,
	);

/** Lucide's `terminal`. */
export const TerminalIcon = (props?: IconProps): TemplateResult =>
	svg(html`<path d="M12 19h8" /> <path d="m4 17 6-6-6-6" />`, props);

/** Lucide's `wrench`. */
export const WrenchIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z" />`,
		props,
	);

/** Lucide's `file-text`. */
export const FileTextIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" /> <path d="M14 2v5a1 1 0 0 0 1 1h5" /> <path d="M10 9H8" /> <path d="M16 13H8" /> <path d="M16 17H8" />`,
		props,
	);

/** Lucide's `pencil`. */
export const PencilIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /> <path d="m15 5 4 4" />`,
		props,
	);

/** Lucide's `refresh-ccw`. */
export const RefreshCcwIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /> <path d="M3 3v5h5" /> <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" /> <path d="M16 16h5v5" />`,
		props,
	);

/** Lucide's `square`. */
export const SquareIcon = (props?: IconProps): TemplateResult =>
	svg(html`<rect width="18" height="18" x="3" y="3" rx="2" />`, props);

/** Lucide's `thumbs-down`. */
export const ThumbsDownIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z" /> <path d="M17 14V2" />`,
		props,
	);

/** Lucide's `thumbs-up`. */
export const ThumbsUpIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" /> <path d="M7 10v12" />`,
		props,
	);

/** Lucide's `brain`. */
export const BrainIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M12 18V5" /> <path d="M15 13a4.17 4.17 0 01-3-4 4.17 4.17 0 01-3 4" /> <path d="M17.707 6.294A3 3 0 1012 5a3 3 0 10-5.707 1.294" /> <path d="M17.996 5.125a4 4 0 012.526 5.77" /> <path d="M18 18a4 4 0 002-7.465" /> <path d="M19.967 17.482a4 4 0 11-7.967.517 4 4 0 11-7.967-.517" /> <path d="M6 18a4 4 0 01-2-7.465" /> <path d="M6.004 5.125a4 4 0 00-2.526 5.77" />`,
		props,
	);

/** Lucide's `circle-dot`. */
export const CircleDotIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<circle cx="12" cy="12" r="1" /> <circle cx="12" cy="12" r="10" />`,
		props,
	);

/** Lucide's `list-checks`. */
export const ListChecksIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M13 5h8" /> <path d="M13 12h8" /> <path d="M13 19h8" /> <path d="m3 17 2 2 4-4" /> <path d="m3 7 2 2 4-4" />`,
		props,
	);

/** Lucide's `list-todo`. */
export const ListTodoIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M13 5h8" /> <path d="M13 12h8" /> <path d="M13 19h8" /> <path d="m3 17 2 2 4-4" /> <rect x="3" y="4" width="6" height="6" rx="1" />`,
		props,
	);

/** Lucide's `route`. */
export const RouteIcon = (props?: IconProps): TemplateResult =>
	svg(
		html`<path d="M9 5h8.5a1 1 0 010 7h-11a1 1 0 000 7H15" /> <circle cx="18" cy="19" r="3" /> <circle cx="6" cy="5" r="3" />`,
		props,
	);

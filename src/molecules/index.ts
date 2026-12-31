/**
 * Molecules — assemblies of atoms, and small state machines.
 *
 * A component lands here when it composes other nebula components, or owns
 * state that spans more than one element (Accordion's open set, Tabs'
 * selection, InputOTP's characters). What it does *not* do is escape its own
 * DOM position: nothing here portals, traps focus, or floats. Those are
 * organisms.
 *
 * Compound components take their parts in a `() =>` —
 * `Accordion({ children: () => AccordionItem(…) })` for
 * `<Accordion><AccordionItem>`. Aurora's context lives on a stack only during
 * SETUP, so the parent calls that function inside its own setup, where the
 * parts can read it. Parts built beforehand, as a plain value, find no context
 * and throw. The rendered markup is shadcn's, so its CSS and its examples still
 * read across.
 */

export {
	Accordion,
	AccordionContent,
	type AccordionContentProps,
	AccordionItem,
	type AccordionItemProps,
	type AccordionProps,
	AccordionTrigger,
	type AccordionTriggerProps,
} from "./Accordion.js";
export {
	Alert,
	AlertAction,
	AlertDescription,
	type AlertProps,
	AlertTitle,
	type AlertVariants,
	alertVariants,
} from "./Alert.js";
export {
	Attachment,
	AttachmentAction,
	type AttachmentActionProps,
	AttachmentActions,
	AttachmentContent,
	AttachmentDescription,
	type AttachmentFileProps,
	AttachmentGroup,
	AttachmentMedia,
	type AttachmentMediaProps,
	type AttachmentProps,
	type AttachmentRootProps,
	type AttachmentState,
	type AttachmentTextProps,
	AttachmentTitle,
	AttachmentTrigger,
	type AttachmentTriggerProps,
	type AttachmentVariants,
	attachmentMediaVariants,
	attachmentVariants,
	type ByteUnits,
	type FormatBytesOptions,
	formatBytes,
} from "./Attachment.js";
export {
	type BentoColumns,
	type BentoGap,
	BentoGrid,
	type BentoGridProps,
	type BentoGridWide,
	type BentoHeadingLevel,
	BentoItem,
	BentoItemDescription,
	type BentoItemElement,
	BentoItemFooter,
	BentoItemHeader,
	BentoItemIcon,
	BentoItemMedia,
	type BentoItemMediaProps,
	type BentoItemProps,
	BentoItemTitle,
	type BentoItemTitleProps,
	type BentoItemWide,
	type BentoRowHeight,
	type BentoRowSpan,
} from "./Bento.js";
export {
	Breadcrumb,
	BreadcrumbEllipsis,
	type BreadcrumbEllipsisProps,
	BreadcrumbItem,
	BreadcrumbLink,
	type BreadcrumbLinkProps,
	BreadcrumbList,
	type BreadcrumbNavProps,
	BreadcrumbPage,
	type BreadcrumbProps,
	BreadcrumbSeparator,
} from "./Breadcrumb.js";
export {
	Bubble,
	BubbleContent,
	BubbleGroup,
	type BubbleProps,
	type BubbleReaction,
	BubbleReactions,
	type BubbleReactionsProps,
	type BubbleVariants,
	bubbleContentClasses,
	bubbleReactionsVariants,
	bubbleVariants,
} from "./Bubble.js";
export {
	ButtonGroup,
	type ButtonGroupProps,
	ButtonGroupSeparator,
	type ButtonGroupSeparatorProps,
	ButtonGroupText,
	type ButtonGroupVariants,
	buttonGroupVariants,
} from "./ButtonGroup.js";
export {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	type CardProps,
	CardTitle,
} from "./Card.js";
export {
	CodeBlock,
	CodeBlockActions,
	CodeBlockContent,
	type CodeBlockContentProps,
	CodeBlockCopyButton,
	type CodeBlockCopyButtonProps,
	CodeBlockFooter,
	CodeBlockHeader,
	CodeBlockLine,
	type CodeBlockLineProps,
	type CodeBlockLineVariant,
	type CodeBlockProps,
	CodeBlockTitle,
	type CodeBlockVariants,
	codeBlockLineVariants,
	codeBlockVariants,
} from "./CodeBlock.js";
export {
	CodeEditor,
	type CodeEditorProps,
} from "./CodeEditor.js";
export {
	Collapsible,
	CollapsibleContent,
	type CollapsibleContentProps,
	type CollapsibleProps,
	CollapsibleTrigger,
	type CollapsibleTriggerProps,
} from "./Collapsible.js";
export {
	COMMIT_LANE_COLORS,
	CommitGraphCell,
	type CommitGraphCellProps,
	commitLaneColor,
} from "./CommitGraphCell.js";
export {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	type EmptyMediaProps,
	type EmptyMediaVariants,
	type EmptyProps,
	EmptyTitle,
	emptyMediaVariants,
} from "./Empty.js";
export {
	Field,
	FieldContent,
	FieldDescription,
	FieldError,
	type FieldErrorProps,
	FieldGroup,
	type FieldIds,
	FieldLabel,
	type FieldLabelProps,
	FieldLegend,
	type FieldLegendProps,
	type FieldProps,
	type FieldSectionProps,
	FieldSeparator,
	type FieldSeparatorProps,
	FieldSet,
	FieldTitle,
	type FieldVariants,
	fieldIds,
	fieldVariants,
} from "./Field.js";
export {
	InputGroup,
	InputGroupAddon,
	type InputGroupAddonProps,
	type InputGroupAddonVariants,
	InputGroupButton,
	type InputGroupButtonProps,
	InputGroupInput,
	type InputGroupProps,
	InputGroupText,
	InputGroupTextarea,
	type InputGroupTextProps,
	inputGroupAddonVariants,
	inputGroupButtonVariants,
	inputGroupControlClasses,
} from "./InputGroup.js";
export {
	InputOTP,
	InputOTPGroup,
	type InputOTPGroupProps,
	type InputOTPProps,
	InputOTPSeparator,
	type InputOTPSeparatorProps,
	InputOTPSlot,
	type InputOTPSlotProps,
	REGEXP_ONLY_CHARS,
	REGEXP_ONLY_DIGITS,
	REGEXP_ONLY_DIGITS_AND_CHARS,
} from "./InputOTP.js";
export {
	Item,
	ItemActions,
	ItemContent,
	ItemDescription,
	ItemFooter,
	ItemGroup,
	ItemHeader,
	ItemMedia,
	type ItemMediaProps,
	type ItemMediaVariants,
	type ItemProps,
	ItemSeparator,
	type ItemSeparatorProps,
	ItemTitle,
	type ItemVariants,
	itemMediaVariants,
	itemVariants,
} from "./Item.js";
export {
	Markdown,
	type MarkdownAlign,
	type MarkdownBlock,
	type MarkdownInline,
	type MarkdownListItem,
	type MarkdownProps,
	type MarkdownUrlOptions,
	parseMarkdown,
	parseMarkdownInline,
} from "./Markdown.js";
export {
	Message,
	MessageAvatar,
	MessageContent,
	MessageFooter,
	MessageGroup,
	MessageHeader,
	type MessageProps,
} from "./Message.js";
export { NumberField, type NumberFieldProps } from "./NumberField.js";
export {
	type PageSlot,
	Pagination,
	PaginationContent,
	PaginationEllipsis,
	type PaginationEllipsisProps,
	PaginationItem,
	type PaginationLabels,
	PaginationLink,
	type PaginationLinkProps,
	type PaginationNavProps,
	PaginationNext,
	PaginationPrevious,
	type PaginationProps,
	type PaginationStepProps,
	pageWindow,
} from "./Pagination.js";
export { PasswordInput, type PasswordInputProps } from "./PasswordInput.js";
export { Picture, type PictureProps } from "./Picture.js";
export {
	type Piece,
	PieceMap,
	PieceMapLegend,
	type PieceMapLegendItem,
	type PieceMapLegendProps,
	type PieceMapProps,
	type PieceVariants,
	pieceVariants,
} from "./PieceMap.js";
export {
	QrCode,
	type QrCodeProps,
} from "./QrCode.js";
export {
	RadioGroup,
	RadioGroupItem,
	type RadioGroupItemProps,
	type RadioGroupProps,
} from "./RadioGroup.js";
export {
	Rating,
	type RatingFill,
	type RatingProps,
	ratingFill,
} from "./Rating.js";
export {
	type ResizableGroupHandle,
	ResizableHandle,
	type ResizableHandleProps,
	ResizablePanel,
	ResizablePanelGroup,
	type ResizablePanelGroupProps,
	type ResizablePanelHandle,
	type ResizablePanelProps,
	type ResizablePanelSize,
	type ResizableStorage,
} from "./Resizable.js";
export {
	Stepper,
	StepperContent,
	type StepperContentProps,
	StepperDescription,
	StepperIndicator,
	StepperItem,
	type StepperItemProps,
	type StepperNavProps,
	StepperNext,
	type StepperPartProps,
	StepperPrevious,
	type StepperProps,
	StepperSeparator,
	StepperTitle,
	StepperTrigger,
	type StepState,
} from "./Stepper.js";
export {
	Table,
	TableBody,
	TableCaption,
	TableCell,
	type TableCellProps,
	TableFooter,
	TableHead,
	TableHeader,
	type TableProps,
	TableRow,
	type TableRowProps,
} from "./Table.js";
export {
	Tabs,
	TabsContent,
	type TabsContentProps,
	TabsList,
	type TabsListProps,
	type TabsListVariants,
	type TabsProps,
	TabsTrigger,
	type TabsTriggerProps,
	tabsListVariants,
} from "./Tabs.js";
export {
	formatTime,
	localeHourCycle,
	parseTime,
	TimeField,
	type TimeFieldLabels,
	type TimeFieldProps,
	type TimeOfDay,
} from "./TimeField.js";
export {
	Timeline,
	TimelineContent,
	TimelineGroup,
	type TimelineGroupProps,
	TimelineHeader,
	TimelineIndicator,
	TimelineItem,
	type TimelineItemProps,
	type TimelineOrientation,
	type TimelinePartProps,
	type TimelineProps,
	TimelineSeparator,
	type TimelineState,
	TimelineTime,
	type TimelineTimePosition,
	type TimelineTimeProps,
	TimelineTitle,
	type TimelineTitleProps,
} from "./Timeline.js";
export {
	ToggleGroup,
	ToggleGroupItem,
	type ToggleGroupItemProps,
	type ToggleGroupProps,
	type ToggleGroupSpacing,
} from "./ToggleGroup.js";
export {
	Toolbar,
	ToolbarButton,
	type ToolbarButtonProps,
	type ToolbarProps,
	ToolbarSeparator,
	type ToolbarSeparatorProps,
} from "./Toolbar.js";
export {
	Trace,
	TraceCollapsible,
	TraceCollapsibleContent,
	type TraceCollapsibleContentProps,
	type TraceCollapsibleProps,
	TraceCollapsibleTrigger,
	type TraceCollapsibleTriggerProps,
	TraceDescription,
	TraceIcon,
	type TraceIconProps,
	TraceLine,
	type TraceLineProps,
	type TraceProps,
	type TraceStatus,
	TraceTitle,
} from "./Trace.js";
export {
	Blockquote,
	H1,
	H2,
	H3,
	H4,
	InlineCode,
	Large,
	Lead,
	List,
	Muted,
	P,
	Small,
	type TypographyProps,
} from "./Typography.js";

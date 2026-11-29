/**
 * Molecules — assemblies of atoms, and small state machines.
 *
 * A component lands here when it composes other nebula components, or owns
 * state that spans more than one element (Accordion's open set, Tabs'
 * selection, InputOTP's characters). What it does *not* do is escape its own
 * DOM position: nothing here portals, traps focus, or floats. Those are
 * organisms.
 *
 * Compound components are data-driven — `Accordion({ items: [...] })`, not
 * `<Accordion><AccordionItem>`. Not for want of context: Aurora has it and these
 * components use it. It lives on a stack during SETUP, so a part passed as a
 * `Slot` thunk is built after that frame has popped and has nothing to read —
 * which is exactly the shape `<Accordion><AccordionItem>` would need. Data keeps
 * every part built while the context is there. The rendered markup is unchanged,
 * so shadcn's CSS and its examples still read across.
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
	AlertDescription,
	type AlertProps,
	AlertTitle,
	type AlertVariants,
	alertVariants,
} from "./Alert.js";
export {
	Attachment,
	type AttachmentProps,
	formatBytes,
} from "./Attachment.js";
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
	type BubbleProps,
	type BubbleReaction,
	type BubbleVariants,
	bubbleVariants,
} from "./Bubble.js";
export {
	ButtonGroup,
	type ButtonGroupProps,
	ButtonGroupSeparator,
	ButtonGroupText,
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
	Collapsible,
	CollapsibleContent,
	type CollapsibleContentProps,
	type CollapsibleProps,
	CollapsibleTrigger,
	type CollapsibleTriggerProps,
} from "./Collapsible.js";
export {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	type EmptyProps,
	EmptyTitle,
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
	FieldLegend,
	type FieldLegendProps,
	type FieldProps,
	type FieldSectionProps,
	FieldSeparator,
	type FieldSeparatorProps,
	FieldSet,
	FieldTitle,
	fieldIds,
} from "./Field.js";
export {
	InputGroup,
	InputGroupAddon,
	type InputGroupAddonProps,
	InputGroupButton,
	type InputGroupButtonProps,
	InputGroupInput,
	type InputGroupProps,
	InputGroupText,
	InputGroupTextarea,
	type InputGroupTextProps,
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
	ItemGroup,
	ItemMedia,
	type ItemProps,
	ItemSeparator,
	ItemTitle,
	type ItemVariants,
	itemVariants,
} from "./Item.js";
export { Message, type MessageProps } from "./Message.js";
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
	RadioGroup,
	RadioGroupItem,
	type RadioGroupItemProps,
	type RadioGroupProps,
} from "./RadioGroup.js";
export {
	ResizableHandle,
	type ResizableHandleProps,
	ResizablePanel,
	ResizablePanelGroup,
	type ResizablePanelGroupProps,
	type ResizablePanelProps,
} from "./Resizable.js";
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
	ToggleGroup,
	ToggleGroupItem,
	type ToggleGroupItemProps,
	type ToggleGroupProps,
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

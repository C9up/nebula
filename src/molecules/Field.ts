/**
 * Field — a labelled control with its help text and its error.
 *
 *   Field({ ids, children: () => html`
 *     ${FieldLabel({ children: "Email" })}
 *     ${Input({ id: ids.control, describedBy: ids.describedBy })}
 *     ${FieldDescription({ children: "We never share it." })}
 *     ${FieldError({ children: error })}
 *   ` })
 *
 * The ids are the whole point of the component. Upstream leaves them to the
 * caller — `<FieldLabel htmlFor="x">` beside `<Input id="x">` — which works
 * until the two drift. `fieldIds()` mints a matching set and `Field` shares it
 * through context, so the label, the description and the error all point at
 * the right thing without anyone repeating a string. A caller still needs the
 * set for the CONTROL, which is why `fieldIds()` is exported and may be passed
 * in; left out, the field mints its own.
 *
 * `describedBy` names the description AND the error unconditionally. A screen
 * reader skips an id that resolves to nothing, so listing an absent error is
 * harmless — whereas recomputing the attribute when an error appears means the
 * control has to re-render, which Aurora does not do.
 */

import { component, createContext, html, inject, provide } from "@c9up/aurora";
import { Separator } from "../atoms/Separator.js";
import type { Parts, Slot } from "../lib/children.js";
import { slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { cva, type VariantProps } from "../lib/cva.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";
import { styledDiv } from "../lib/styled.js";

export interface FieldIds {
	/** Put on the control. The label's `for` points here. */
	readonly control: string;
	readonly label: string;
	readonly description: string;
	readonly error: string;
	/** Ready-made `aria-describedby` naming both the description and the error. */
	readonly describedBy: string;
}

export function fieldIds(): FieldIds {
	const control = uid("field");
	const description = `${control}-description`;
	const error = `${control}-error`;
	return {
		control,
		label: `${control}-label`,
		description,
		error,
		describedBy: `${description} ${error}`,
	};
}

interface FieldApi {
	readonly ids: FieldIds;
	readonly required: boolean;
}

/**
 * `null` outside a `Field`: shadcn's parts carry no context, and a
 * `FieldDescription` under a `FieldLegend`, or a `FieldLabel` wrapping a whole
 * field as a choice card, sits in no field. There they mint no ids and point
 * at nothing; `FieldLabel` takes its `for` from the caller.
 */
const FieldContext = createContext<FieldApi | null>("Field", null);

export const fieldVariants = cva(
	"group/field flex w-full gap-2 data-[invalid=true]:text-destructive",
	{
		variants: {
			orientation: {
				vertical: "flex-col *:w-full [&>.sr-only]:w-auto",
				horizontal:
					"flex-row items-center has-[>[data-slot=field-content]]:items-start *:data-[slot=field-label]:flex-auto has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px",
				responsive:
					"flex-col *:w-full @md/field-group:flex-row @md/field-group:items-center @md/field-group:*:w-auto @md/field-group:has-[>[data-slot=field-content]]:items-start @md/field-group:*:data-[slot=field-label]:flex-auto [&>.sr-only]:w-auto @md/field-group:has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px",
			},
		},
		defaultVariants: { orientation: "vertical" },
	},
);

export type FieldVariants = VariantProps<typeof fieldVariants>;

export interface FieldProps {
	/** Reuse a set the caller already put on the control. */
	ids?: FieldIds;
	required?: boolean;
	disabled?: Reactive<boolean>;
	/** Colours the field as failing validation, through `data-invalid`. */
	invalid?: Reactive<boolean>;
	/**
	 * `"responsive"` stacks the field and turns it into a row once its
	 * `FieldGroup` is `md` wide.
	 */
	orientation?: "vertical" | "horizontal" | "responsive";
	class?: Reactive<string>;
	children?: Parts;
}

export const Field = component<FieldProps>((props) => {
	const ids = props.ids ?? fieldIds();
	const orientation = props.orientation ?? "vertical";

	provide<FieldApi | null>(FieldContext, {
		ids,
		required: props.required === true,
	});

	return html`<div
		data-slot="field"
		role="group"
		data-orientation="${orientation}"
		data-disabled="${() => (read(props.disabled) === true ? "true" : undefined)}"
		data-invalid="${() => (read(props.invalid) === true ? "true" : undefined)}"
		class="${() => fieldVariants({ orientation, class: read(props.class) })}"
	>${props.children?.()}</div>`;
});

export interface FieldSectionProps {
	children?: Slot;
	class?: Reactive<string>;
}

export interface FieldLabelProps extends FieldSectionProps {
	/**
	 * The control's id. Inside a `Field` it defaults to the field's own; a
	 * label outside one, such as a choice card around a field, names it here.
	 */
	for?: string;
}

/**
 * The label.
 *
 * A `<label>` with `for`, not a `<div>`: clicking it focuses the control, and
 * that is not something `aria-labelledby` gives you.
 */
export const FieldLabel = component<FieldLabelProps>((props) => {
	const field = inject(FieldContext);
	return html`<label
		data-slot="field-label"
		id="${field?.ids.label}"
		for="${props.for ?? field?.ids.control}"
		class="${() =>
			cn(
				"flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
				"group/field-label peer/field-label flex w-fit gap-2 leading-snug group-data-[disabled=true]/field:opacity-50 has-data-checked:border-primary/30 has-data-checked:bg-primary/5 has-[>[data-slot=field]]:rounded-lg has-[>[data-slot=field]]:border has-[>[data-slot=field]]:not-has-[:disabled,[data-disabled]]:hover:bg-muted/50 has-[>[data-slot=field]]:has-[:focus-visible]:border-ring has-[>[data-slot=field]]:has-[:focus-visible]:ring-3 has-[>[data-slot=field]]:has-[:focus-visible]:ring-ring/50 *:data-[slot=field]:p-2.5 dark:has-data-checked:border-primary/20 dark:has-data-checked:bg-primary/10",
				"has-[>[data-slot=field]]:w-full has-[>[data-slot=field]]:flex-col",
				read(props.class),
			)}"
	>${slot(props.children)}${
		field?.required === true
			? html`<span aria-hidden="true" class="text-destructive">*</span>`
			: null
	}</label>`;
});

/** A heading inside a field that is not the control's label. */
export const FieldTitle = component<FieldSectionProps>(
	(props) => html`<div
		data-slot="field-label"
		class="${() =>
			cn(
				"flex w-fit items-center gap-2 text-sm font-medium group-data-[disabled=true]/field:opacity-50",
				read(props.class),
			)}"
	>${slot(props.children)}</div>`,
);

export const FieldDescription = component<FieldSectionProps>((props) => {
	const field = inject(FieldContext);
	return html`<p
		data-slot="field-description"
		id="${field?.ids.description}"
		class="${() =>
			cn(
				"text-left text-sm leading-normal font-normal text-muted-foreground group-has-data-horizontal/field:text-balance [[data-variant=legend]+&]:-mt-1.5",
				"last:mt-0 nth-last-2:-mt-1",
				"[&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary",
				read(props.class),
			)}"
	>${slot(props.children)}</p>`;
});

export interface FieldErrorProps {
	/** Reactive — renders nothing while absent. */
	children?: Reactive<string | undefined>;
	/** Several messages, rendered as a list. */
	errors?: Reactive<readonly string[] | undefined>;
	class?: Reactive<string>;
}

/**
 * The validation message.
 *
 * Always in the DOM, `empty:hidden` rather than conditionally rendered: the id
 * `describedBy` names has to resolve to something the moment an error appears,
 * and a node added later is announced late or not at all. A `<div>`, because
 * several messages render as a list and a `<p>` cannot hold one.
 */
export const FieldError = component<FieldErrorProps>((props) => {
	const field = inject(FieldContext);
	return html`<div
		data-slot="field-error"
		id="${field?.ids.error}"
		role="alert"
		class="${() =>
			cn(
				"text-sm font-normal text-destructive empty:hidden",
				read(props.class),
			)}"
	>${() => {
		const many = read(props.errors);
		if (many !== undefined && many.length > 0) {
			return many.length === 1
				? (many[0] ?? "")
				: html`<ul class="ml-4 flex list-disc flex-col gap-1">${many.map(
						(message) => html`<li>${message}</li>`,
					)}</ul>`;
		}
		return read(props.children) ?? "";
	}}</div>`;
});

/** Several fields stacked, with the spacing upstream gives a form. */
export const FieldGroup = styledDiv(
	"field-group",
	"group/field-group @container/field-group flex w-full flex-col gap-5 data-[slot=checkbox-group]:gap-3 *:data-[slot=field-group]:gap-4",
);

/** The text half of a horizontal field, beside its control. */
export const FieldContent = styledDiv(
	"field-content",
	"group/field-content flex flex-1 flex-col gap-0.5 leading-snug",
);

/** A `<fieldset>`, for a group of fields that answer one question together. */
export const FieldSet = component<FieldSectionProps>(
	(props) => html`<fieldset
		data-slot="field-set"
		class="${() =>
			cn(
				"flex flex-col gap-4 has-[>[data-slot=checkbox-group]]:gap-3 has-[>[data-slot=radio-group]]:gap-3",
				read(props.class),
			)}"
	>${slot(props.children)}</fieldset>`,
);

export interface FieldLegendProps extends FieldSectionProps {
	variant?: "legend" | "label";
}

export const FieldLegend = component<FieldLegendProps>(
	(props) => html`<legend
		data-slot="field-legend"
		data-variant="${props.variant ?? "legend"}"
		class="${() =>
			cn(
				"mb-1.5 font-medium data-[variant=label]:text-sm data-[variant=legend]:text-base",
				read(props.class),
			)}"
	>${slot(props.children)}</legend>`,
);

export interface FieldSeparatorProps {
	/** A word in the middle of the rule — "or". */
	children?: Slot;
	class?: Reactive<string>;
}

export const FieldSeparator = component<FieldSeparatorProps>(
	(props) => html`<div
		data-slot="field-separator"
		data-content="${props.children === undefined ? undefined : ""}"
		class="${() =>
			cn(
				"relative -my-2 h-5 text-sm group-data-[variant=outline]/field-group:-mb-2",
				read(props.class),
			)}"
	>${Separator({ class: "absolute inset-0 top-1/2" })}${
		props.children === undefined
			? null
			: html`<span
					data-slot="field-separator-content"
					class="relative mx-auto block w-fit bg-background px-2 text-muted-foreground"
				>${slot(props.children)}</span>`
	}</div>`,
);

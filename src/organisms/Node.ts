/**
 * Node — one step of a workflow, a card with a header, a body and a footer.
 *
 *   Node({ children: html`
 *     ${NodeHeader({ children: html`
 *       ${NodeTitle({ children: "Search the web" })}
 *       ${NodeDescription({ children: "Tool call" })}
 *     ` })}
 *     ${NodeContent({ children: "Finds three sources on streaming." })}
 *     ${NodeFooter({ children: "1.2 s" })}
 *   ` })
 *
 * A `Canvas` draws its nodes with it: `renderNode` returns one. It works on
 * its own too, as a card a page lays out itself.
 *
 * The part names follow Vercel's AI Elements (`node.tsx`,
 * https://github.com/vercel/ai-elements, Copyright 2023 Vercel, Inc., Apache
 * License 2.0), whose parts wrap shadcn's Card parts. Changed: the parts are
 * nebula's own boxes, with Card's surface and Vercel's padding, and each
 * carries a `node-*` slot of its own.
 *
 * NAMED DEVIATION — no `handles` prop. Vercel's draws React Flow's connection
 * handles, a dot on the left for edges coming in and one on the right for
 * edges going out. Here the canvas draws each edge's end itself, on the side
 * the edge actually leaves by, which a fixed left/right pair could not follow
 * once a graph runs downwards.
 */

import { styledDiv } from "../lib/styled.js";

/** The card, 24rem wide as Vercel's (`w-96`); give another width in `class`. */
export const Node = styledDiv(
	"node",
	"group/node relative flex w-96 max-w-full flex-col overflow-hidden rounded-md bg-card text-sm text-card-foreground ring-1 ring-foreground/10",
);

/**
 * The top band: a `NodeTitle`, a `NodeDescription`, and a `NodeAction`
 * placed opposite them.
 */
export const NodeHeader = styledDiv(
	"node-header",
	"grid auto-rows-min items-start gap-0.5 border-b bg-secondary p-3 has-data-[slot=node-action]:grid-cols-[1fr_auto]",
);

/** The step's name. */
export const NodeTitle = styledDiv(
	"node-title",
	"font-heading leading-snug font-medium",
);

/** A line under the title: the kind of step, a status. */
export const NodeDescription = styledDiv(
	"node-description",
	"text-muted-foreground",
);

/** A button or a badge in the header's corner. */
export const NodeAction = styledDiv(
	"node-action",
	"col-start-2 row-span-2 row-start-1 self-start justify-self-end",
);

/** The body. */
export const NodeContent = styledDiv("node-content", "p-3");

/** The bottom band: a duration, a result, actions. */
export const NodeFooter = styledDiv(
	"node-footer",
	"flex items-center gap-2 border-t bg-secondary p-3 text-muted-foreground",
);

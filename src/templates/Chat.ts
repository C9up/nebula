/**
 * Chat — the screen of a conversation with an agent.
 *
 *   Chat({
 *     title: "New Thread",
 *     description: "Ask the agent to change your code.",
 *     actions: Button({ … }),
 *     children: Conversation({ … }),
 *     composer: PromptInput({ … }),
 *   })
 *
 * Three bands: a header with the thread's title, its description and its
 * actions; the thread, which takes the height left; and the composer, held
 * at the bottom. The thread band has `min-h-0`, so a long conversation
 * scrolls inside it instead of pushing the composer off the screen.
 *
 * Layout only, like every template: the messages, the scroller and the field
 * are the organisms the slots are given — `Conversation`, `PromptInput`,
 * `Suggestions`. The screen fills its parent's height; give the parent one,
 * or a height in `class`.
 */

import { component, html } from "@c9up/aurora";
import type { Child } from "../lib/children.js";
import { type Slot, slot } from "../lib/children.js";
import { cn } from "../lib/cn.js";
import { uid } from "../lib/id.js";
import { type Reactive, read } from "../lib/props.js";

export interface ChatProps {
	/** The thread's name. It names the screen too. */
	title?: Child;
	description?: Child;
	/** At the header's end: reset, share, download. */
	actions?: Slot;
	/** The thread: a `Conversation`, or an empty state before it. */
	children?: Slot;
	/** At the bottom: the suggestions and the prompt input. */
	composer?: Slot;
	class?: Reactive<string>;
}

export const Chat = component<ChatProps>((props) => {
	const titleId = uid("chat-title");
	const hasHeader =
		props.title !== undefined ||
		props.description !== undefined ||
		props.actions !== undefined;
	return html`<section
		data-slot="chat"
		aria-labelledby="${props.title === undefined ? undefined : titleId}"
		class="${() =>
			cn(
				"relative flex h-full w-full min-h-0 flex-col gap-4",
				read(props.class),
			)}"
	>
		${
			hasHeader
				? html`<div
					data-slot="chat-header"
					class="flex items-start justify-between gap-4 p-8 pb-4"
				>
					<div class="flex min-w-0 flex-col gap-1">
						${
							props.title === undefined
								? null
								: html`<h2 id="${titleId}" data-slot="chat-title" class="font-medium">${props.title}</h2>`
						}
						${
							props.description === undefined
								? null
								: html`<p data-slot="chat-description" class="text-sm text-muted-foreground">${props.description}</p>`
						}
					</div>
					${
						props.actions === undefined
							? null
							: html`<div data-slot="chat-actions" class="flex shrink-0 items-center gap-2">${slot(props.actions)}</div>`
					}
				</div>`
				: null
		}
		<div data-slot="chat-thread" class="flex min-h-0 flex-1 flex-col">${slot(props.children)}</div>
		${
			props.composer === undefined
				? null
				: html`<div data-slot="chat-composer" class="flex flex-col gap-2 p-8 pt-0">${slot(props.composer)}</div>`
		}
	</section>`;
});

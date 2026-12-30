/**
 * "Is this the one?", asked by every row of a list.
 *
 * A row that compares a shared signal with its own value re-runs each time the
 * signal changes, though the answer changed for two rows at most. Here each
 * key has a signal of its own, and a change flips only the key left and the
 * key reached.
 */

import { batch, effect, signal, untrack } from "@c9up/aurora";

/** Call it in the setup of the component that owns `source`. */
export function selector<K>(source: () => K): (key: K) => boolean {
	const flags = new Map<K, ReturnType<typeof signal<boolean>>>();
	let current = untrack(source);
	effect(() => {
		const next = source();
		if (Object.is(next, current)) return;
		const left = flags.get(current);
		const reached = flags.get(next);
		current = next;
		batch(() => {
			left?.(false);
			reached?.(true);
		});
	});
	return (key) => {
		let flag = flags.get(key);
		if (flag === undefined) {
			flag = signal(Object.is(key, current));
			flags.set(key, flag);
		}
		return flag();
	};
}

/** The first day of the week where a locale is used. */

/**
 * `Intl.Locale.getWeekInfo` — present at runtime in current engines, absent
 * from the TypeScript DOM lib. Declared here and reached through a guard, so
 * the call is checked rather than asserted.
 */
interface WithWeekInfo {
	getWeekInfo(): { firstDay: number };
}

function hasWeekInfo(value: object): value is WithWeekInfo {
	return "getWeekInfo" in value && typeof value.getWeekInfo === "function";
}

/** The locale's first day of the week, or Monday where it cannot be read. */
function localeWeekStart(locale: string | undefined): number {
	const resolved = new Intl.Locale(locale ?? navigator.language);
	if (!hasWeekInfo(resolved)) return 1;
	// `firstDay` is 1–7 with 7 for Sunday; the Date API uses 0–6 with 0 Sunday.
	return resolved.getWeekInfo().firstDay % 7;
}

/**
 * The day a week starts on, `0` for Sunday.
 *
 * `Intl.Locale.getWeekInfo` is not available everywhere yet, and neither is
 * `navigator` on the server. Monday is the fallback — the ISO week start, and
 * the right answer for most of the world.
 */
export function weekStart(locale: string | undefined): number {
	try {
		if (typeof navigator === "undefined" && locale === undefined) return 1;
		return localeWeekStart(locale);
	} catch {
		return 1;
	}
}

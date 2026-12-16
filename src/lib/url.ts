/**
 * URLs that content written by someone else may turn into a link or an image.
 *
 * A model's answer, a search result or a citation is untrusted text: a
 * `javascript:` link in it runs in the page the moment it is clicked. So the
 * components that build links from such text keep an allow-list of schemes
 * rather than a deny-list, which a new scheme or a browser quirk gets past.
 *
 * Each check parses the URL with the WHATWG parser, the one the browser uses
 * when it follows the link, so `java\tscript:` or a leading control character
 * is read here as the browser would read it.
 */

/** Where a relative URL is resolved for the check. Never shown or fetched. */
const CHECK_BASE = "https://base.invalid/";

/** A C0 control or DEL: the browser strips some of them from a URL. */
function hasControl(value: string): boolean {
	for (let index = 0; index < value.length; index += 1) {
		const code = value.charCodeAt(index);
		if (code < 0x20 || code === 0x7f) return true;
	}
	return false;
}

/** The URL as a link target, or `undefined` when it is not a web page. */
export function webHref(url: string | undefined): string | undefined {
	if (url === undefined) return undefined;
	try {
		const parsed = new URL(url);
		return parsed.protocol === "https:" || parsed.protocol === "http:"
			? parsed.href
			: undefined;
	} catch {
		return undefined;
	}
}

/** The host of a web URL, or `undefined` when it is not one. */
export function webHost(url: string | undefined): string | undefined {
	const href = webHref(url);
	return href === undefined ? undefined : new URL(href).hostname;
}

function allowed(url: string, schemes: readonly string[]): string | undefined {
	const value = url.trim();
	if (value === "" || hasControl(value)) return undefined;
	try {
		const parsed = new URL(value, CHECK_BASE);
		return schemes.includes(parsed.protocol) ? value : undefined;
	} catch {
		return undefined;
	}
}

/**
 * The URL as a link target when it is `http:`, `https:`, `mailto:` or
 * relative, as written. `undefined` for any other scheme.
 */
export function safeLinkHref(url: string | undefined): string | undefined {
	if (url === undefined) return undefined;
	return allowed(url, ["http:", "https:", "mailto:"]);
}

/**
 * The URL as an image source when it is `http:`, `https:` or relative, as
 * written. `undefined` for any other scheme, `data:` included.
 */
export function safeImageSrc(url: string | undefined): string | undefined {
	if (url === undefined) return undefined;
	return allowed(url, ["http:", "https:"]);
}

/** Whether `url` sits under `prefix`, both resolved and of one origin. */
function matchesPrefix(url: URL, prefix: string, base: string): boolean {
	let allowed: URL;
	try {
		allowed = new URL(prefix.trim(), base);
	} catch {
		return false;
	}
	if (allowed.protocol !== "https:" && allowed.protocol !== "http:") {
		return false;
	}
	if (allowed.origin !== url.origin) return false;
	if (
		(url.username !== "" || url.password !== "") &&
		(url.username !== allowed.username || url.password !== allowed.password)
	) {
		return false;
	}
	// Whole path segments: `/img` covers `/img/a.png`, never `/imgevil`.
	const path = allowed.pathname;
	if (
		path.endsWith("/")
			? !url.pathname.startsWith(path)
			: url.pathname !== path && !url.pathname.startsWith(`${path}/`)
	) {
		return false;
	}
	if (allowed.search !== "") {
		if (url.pathname !== path) return false;
		if (
			url.search !== allowed.search &&
			!url.search.startsWith(`${allowed.search}&`)
		) {
			return false;
		}
	}
	if (allowed.hash !== "") {
		return (
			url.pathname === path &&
			url.search === allowed.search &&
			url.hash === allowed.hash
		);
	}
	return true;
}

/**
 * Whether a web URL is under one of `prefixes`, as Streamdown's
 * `allowedImagePrefixes` / `allowedLinkPrefixes` (rehype-harden): `"*"`
 * allows any; otherwise the URL and each prefix are resolved against
 * `origin`, or without one against a stand-in for the page's own origin (so
 * `"/"` covers the site's relative URLs), and must share an origin and a
 * path, by whole segments. Resolved, not compared as written:
 * `//evil.test/x` or `/img/../x` cannot pass for a prefix they only look
 * like. A URL that is not `http(s)`, such as `mailto:`, is left to the
 * scheme allow-list.
 */
export function underPrefix(
	url: string,
	prefixes: readonly string[],
	origin?: string,
): boolean {
	if (prefixes.includes("*")) return true;
	const base = origin ?? CHECK_BASE;
	let target: URL;
	try {
		target = new URL(url.trim(), base);
	} catch {
		return false;
	}
	if (target.protocol !== "https:" && target.protocol !== "http:") return true;
	return prefixes.some((prefix) => matchesPrefix(target, prefix, base));
}

/**
 * Whether a link leaves the site: an absolute web URL, or one that starts
 * with two slashes (the browser reads `\` as `/` there).
 */
export function isExternalHref(href: string): boolean {
	return /^(?:https?:|[\\/]{2})/i.test(href.trim());
}

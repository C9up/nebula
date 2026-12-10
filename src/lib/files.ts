/**
 * Files picked or dropped by the person: what PromptInput and FileDropzone
 * both need to take them in.
 *
 * - `matchesAccept` reads an `accept` list the way the file input does, so a
 *   file dropped is held to the same rule as a file picked in the dialog (the
 *   browser filters the dialog, never a drop).
 * - `dragHasFiles` tells a drag of files from one of text or of a link: only
 *   the first is taken, the others keep the browser's own behaviour.
 * - `previewUrl` and `releasePreview` make and free a `blob:` URL for a
 *   thumbnail. There is none on the server or in a test environment without
 *   `URL.createObjectURL`: the URL is then `""`, and nothing is freed.
 */

/** Whether a file matches an `accept` list: MIME types, `type/*`, `.ext`. */
export function matchesAccept(file: File, accept: string | undefined): boolean {
	if (accept === undefined || accept.trim() === "") return true;
	const name = file.name.toLowerCase();
	return accept
		.split(",")
		.map((pattern) => pattern.trim().toLowerCase())
		.filter((pattern) => pattern !== "")
		.some((pattern) => {
			if (pattern.startsWith(".")) return name.endsWith(pattern);
			if (pattern.endsWith("/*")) {
				return file.type.toLowerCase().startsWith(pattern.slice(0, -1));
			}
			return file.type.toLowerCase() === pattern;
		});
}

/** Whether a drag carries files, rather than text or a link. */
export function dragHasFiles(event: DragEvent): boolean {
	return event.dataTransfer?.types.includes("Files") === true;
}

/** A preview URL, or `""` where there is none (on the server, in tests). */
export function previewUrl(file: File): string {
	if (typeof URL.createObjectURL !== "function") return "";
	try {
		return URL.createObjectURL(file);
	} catch {
		return "";
	}
}

/** Frees a URL made by `previewUrl`. */
export function releasePreview(url: string): void {
	if (url !== "" && typeof URL.revokeObjectURL === "function") {
		URL.revokeObjectURL(url);
	}
}

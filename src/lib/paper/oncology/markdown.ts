// Imported titles, PDF text and model output are data, even when they look
// like image links or HTML. Keep source text unchanged in storage and CSV.
export function inlineText(value: string) {
	return value
		.replace(/[\r\n]+/g, " ")
		.trim()
		.replace(/[\\`*_<>&[\]~|$#]/g, "\\$&")
		.replace(/^([-+=])(?=\s|$)/, "\\$1")
		.replace(/^(\d+)([.)])(?=\s)/, "$1\\$2");
}

export function noteText(value: string) {
	// Retain the headings and lists from the reading outlines.
	return value
		.split(/\r\n?|\n/)
		.map((line) => {
			const prefix = line.match(/^(?:#{1,6}|[-+*]|\d+[.)])\s+/)?.[0] ?? "";
			return prefix + inlineText(line.slice(prefix.length));
		})
		.join("\n");
}

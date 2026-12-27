// Use the original text and UTF-16 offsets. Folding a ligature, for example,
// changes the length. Chinese prose can directly adjoin a Latin identifier.
// Keep these ranges in sync with the excerpt-only check in knowledge/screen.py.
const part = /[\u0300-\u052f0-9A-Za-z_À-ÖØ-öø-ɏ]/;
const dash = /[-‐‑‒–—−]/;
const decimal = /[.,·]/;

function joined(left: string, link: string, right: string) {
	return dash.test(link)
		? part.test(left) && part.test(right)
		: decimal.test(link) && /\d/.test(left) && /\d/.test(right);
}

export function splitsToken(text: string, at: number) {
	if (at <= 0 || at >= text.length) return false;
	const l = text[at - 1];
	const r = text[at];
	return (
		(/[\uD800-\uDBFF]/.test(l) && /[\uDC00-\uDFFF]/.test(r)) ||
		(part.test(l) && part.test(r)) ||
		joined(text[at - 2] ?? "", l, r) ||
		joined(l, r, text[at + 1] ?? "")
	);
}

export function cutsToken(text: string, start: number, length: number) {
	return splitsToken(text, start) || splitsToken(text, start + length);
}

export function completeName(text: string, start: number, length: number) {
	const stop = start + length;
	// Retain the stricter name rule at a stand-alone hyphen (e.g. ER-).
	return (
		!cutsToken(text, start, length) &&
		!(part.test(text[start]) && dash.test(text[start - 1] ?? "")) &&
		!(part.test(text[stop - 1]) && dash.test(text[stop] ?? ""))
	);
}

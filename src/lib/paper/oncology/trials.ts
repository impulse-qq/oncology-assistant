export type TrialMention = {
	id: string;
	page: number | null;
	quote: string;
	context?: string;
};

export type TrialCheck = {
	mentions: TrialMention[];
	pdf: boolean;
	abstract: boolean;
	unreadable: boolean;
	truncated: boolean;
};

// Registration strings are cues for a human check. They can also occur in
// references or descriptions of other trials. They are never paper identifiers.
export function trialNumbers(
	pages: { page: number; text: string; ocr?: boolean }[],
	summary: string,
	expectedPdf: boolean,
): TrialCheck {
	const found = new Map<string, TrialMention>();
	const readable = pages.filter((p) => !p.ocr && p.text.trim());
	let truncated = false;
	function scan(text: string, page: number | null) {
		for (const match of text.matchAll(
			/\bNCT\s{0,8}(?:[-‐‑–:：]\s{0,8})?(\d{8})\b/gi,
		)) {
			const id = `NCT${match[1]}`;
			if (found.has(id)) continue;
			if (found.size === 50) {
				truncated = true;
				return;
			}
			const mention: TrialMention = { id, page, quote: match[0] };
			if (page === null) {
				const start = Math.max(0, match.index - 68);
				const end = match.index + match[0].length + 68;
				mention.context =
					(start ? "…" : "") +
					text.slice(start, end) +
					(end < text.length ? "…" : "");
			}
			found.set(id, mention);
		}
	}
	// Check full pages before segmenting. A segment boundary inside a long
	// number could otherwise turn a partial number into a false match.
	for (const page of readable) {
		scan(page.text, page.page);
		if (truncated) break;
	}
	const abstract = !truncated && Boolean(summary.trim());
	if (abstract) scan(summary, null);
	return {
		mentions: [...found.values()],
		pdf: readable.length > 0,
		abstract,
		unreadable: expectedPdf && !readable.length,
		truncated,
	};
}

export function sharedTrials(checks: ReadonlyMap<string, TrialCheck>) {
	const seen = new Set<string>();
	const shared = new Set<string>();
	for (const check of checks.values()) {
		for (const { id } of check.mentions) {
			if (seen.has(id)) shared.add(id);
			seen.add(id);
		}
	}
	return shared;
}

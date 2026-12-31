import { type DomainId, profile } from "../domains.ts";

// Match Latin phrases as whole words and Chinese phrases inside continuous text.
// Never derive identifiers or a new question from document text.
export function relatedTerms(question: string, domain?: DomainId) {
	const query = question
		.normalize("NFKC")
		.toLowerCase()
		.replace(/[‐‑‒–—−]/g, "-");
	const words = ` ${query.replace(/[^a-z0-9-]+/g, " ")} `;
	const found = new Map<string, string>();
	for (const hint of profile(domain).related) {
		const matches = hint.keys.some((key) =>
			/^[a-z]/.test(key) ? words.includes(` ${key} `) : query.includes(key),
		);
		if (!matches) continue;
		for (const term of hint.terms) {
			const lower = term.toLowerCase();
			if (!words.includes(` ${lower} `)) found.set(lower, term);
			if (found.size === 24) return [...found.values()];
		}
	}
	return [...found.values()];
}

import { type ComparisonField, type DomainId, profile } from "../domains.ts";
import { normalize } from "./evidence.ts";
import { formatEvidence, type Paper, sourceLink } from "./workspace.ts";

// Keep the original sentence, including qualifiers. A match is a reading cue,
// never a normalized effect estimate or a machine judgement about a study.
// A reported value is generally more useful than a section heading.
export type Field = ComparisonField;
export const fields = profile().fields;
export function comparisonKeys(domain?: DomainId) {
	const config = profile(domain);
	return [
		...(config.clinical ? ["PMID" as const] : []),
		"DOI",
		"source",
		"journal",
		"date",
		...config.fields,
	] as const;
}

function sentences(text: string) {
	return normalize(text).split(/(?<=[.?!])\s+(?=[A-Z0-9])|(?<=[。！？])\s*/u);
}

export type PdfCue = { page: number; quote: string };
export type PdfColumn = {
	cues: Partial<Record<Field, PdfCue>>;
	first?: PdfCue;
};

/** Keep complete, locatable sentences. A page with no recognizable study
 * fields can still be opened and checked from the text preview. */
export function pdfColumn(
	pages: readonly { page: number; text: string }[],
	domain?: DomainId,
): PdfColumn {
	const { fields, tests, preferred } = profile(domain);
	const column: PdfColumn = { cues: {} };
	const remaining = new Set(fields);
	for (const { page, text } of pages) {
		for (const quote of sentences(text)) {
			if (quote.length < 4) continue;
			if (!column.first)
				column.first = { page, quote: quote.slice(0, 350).trim() };
			if (quote.length > 850) continue;
			for (const key of remaining) {
				if (!tests.get(key)?.test(quote)) continue;
				if (preferred.get(key)?.test(quote) === false) {
					column.cues[key] ??= { page, quote };
					continue;
				}
				column.cues[key] = { page, quote };
				remaining.delete(key);
			}
			if (!remaining.size) return column;
		}
	}
	return column;
}

export const abstractKeys = comparisonKeys();
export function abstractColumn(
	p: Paper,
	domain?: DomainId,
): Record<string, string> {
	const lines = sentences(p.summary || "");
	const cues: Record<string, string> = {};
	const { tests, preferred } = profile(domain);
	for (const [key, test] of tests) {
		const hits = lines.filter((line) => test.test(line));
		cues[key] =
			hits.find((line) => preferred.get(key)?.test(line)) ?? hits[0] ?? "";
	}
	return {
		PMID: p.pmid || "",
		DOI: p.doi || "",
		source: sourceLink(p),
		journal: p.journal || "",
		date: p.date || "",
		...cues,
	};
}
export function csvCell(value: string) {
	// Prevent source titles, notes or quotations becoming spreadsheet formulas.
	const clean = /^[\s\uFEFF]*[=+@-]/u.test(value) ? `'${value}` : value;
	return `"${clean.replaceAll('"', '""')}"`;
}
export function csv(
	papers: Paper[],
	labels: string[],
	zh = false,
	trials?: { label: string; values: ReadonlyMap<string, string> },
	pdf?: { label: string; values: ReadonlyMap<string, string> },
	domain?: DomainId,
) {
	const keys = comparisonKeys(domain);
	const rows = [
		[...labels, ...(trials ? [trials.label] : []), ...(pdf ? [pdf.label] : [])],
		...papers.map((p) => {
			const column = abstractColumn(p, domain);
			return [
				p.title,
				...keys.map((k) => column[k]),
				p.memo,
				formatEvidence(p, zh),
				...(trials ? [trials.values.get(p.id) ?? ""] : []),
				...(pdf ? [pdf.values.get(p.id) ?? ""] : []),
			];
		}),
	];
	return `\uFEFF${rows.map((r) => r.map(csvCell).join(",")).join("\r\n")}`;
}

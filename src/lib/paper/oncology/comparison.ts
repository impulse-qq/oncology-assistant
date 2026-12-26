import { formatEvidence, type Paper, sourceLink } from "./workspace";

// Keep the original sentence, including qualifiers. A match is a reading cue,
// never a normalized effect estimate or a machine judgement about a study.
const rules = {
	design:
		/\b(randomi[zs]ed|prospective|retrospective|cross-sectional|cohort|case.control|meta.analysis|systematic review|phase [123IV]+)\b/i,
	population:
		/\b(enrolled|inclusion criteria|eligible|participants|patients (?:with|aged|were))\b/i,
	intervention:
		/\b(assigned|allocated|received|intervention group|treatment group|control group|placebo)\b/i,
	endpoint:
		/\b(primary (?:outcome|endpoint|end point|objective)|main outcome|primary measure)\b/i,
	followUp: /\b(follow[ -]?up|followed for|months? after)\b/i,
	estimate:
		/\b(hazard ratio|odds ratio|relative risk|confidence interval|HR[ =:]|95% ?CI|mean difference)\b/i,
	limitation:
		/\b(limitation|limited by|not statistically significant|did not|no significant|failed to|not powered)\b/i,
};
export type Field = keyof typeof rules;
const fields = Object.keys(rules) as Field[];
export const abstractKeys = [
	"PMID",
	"DOI",
	"source",
	"journal",
	"date",
	...fields,
] as const;
export function abstractColumn(p: Paper) {
	const sentences = (p.summary || "").split(/(?<=[.?!])\s+(?=[A-Z0-9])/);
	const cues = {} as Record<Field, string>;
	for (const key of fields)
		cues[key] = sentences.find((s) => rules[key].test(s)) || "";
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
) {
	const rows = [
		trials ? [...labels, trials.label] : labels,
		...papers.map((p) => {
			const column = abstractColumn(p);
			return [
				p.title,
				...abstractKeys.map((k) => column[k]),
				p.memo,
				formatEvidence(p, zh),
				...(trials ? [trials.values.get(p.id) ?? ""] : []),
			];
		}),
	];
	return `\uFEFF${rows.map((r) => r.map(csvCell).join(",")).join("\r\n")}`;
}

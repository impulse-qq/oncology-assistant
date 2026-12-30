import { normalize } from "./evidence";
import { formatEvidence, type Paper, sourceLink } from "./workspace";

// Keep the original sentence, including qualifiers. A match is a reading cue,
// never a normalized effect estimate or a machine judgement about a study.
const rules = {
	design:
		/\b(randomi[zs]ed|prospective|retrospective|cross-sectional|cohort|case.control|meta.analysis|systematic review|phase [123IV]+)\b|随机(?:对照|分组|分配)|前瞻性|回顾性|队列研究|横断面|系统(?:综述|评价)|[一二三四ⅠⅡⅢⅣ1-4]期(?:临床)?(?:研究|试验)/i,
	population:
		/\b(enrolled|inclusion criteria|eligible|participants|patients (?:with|aged|were))\b|入组|纳入(?:标准|患者|研究)|受试者|研究对象/i,
	intervention:
		/\b(assigned|allocated|received|intervention group|treatment group|control group|placebo)\b|干预组|治疗组|对照组|安慰剂|随机分配|接受.{0,15}治疗/i,
	endpoint:
		/\b(primary (?:outcome|endpoint|end point|objective)|main outcome|primary measure)\b|主要(?:结局|终点|研究终点|评价指标)/i,
	followUp: /\b(follow[ -]?up|followed for|months? after)\b|随访/i,
	estimate:
		/\b(hazard ratio|odds ratio|relative risk|confidence interval|HR[ =:]|95% ?CI|mean difference)\b|风险比|比值比|置信区间|相对危险度|平均差/i,
	limitation:
		/\b(limitation|limited by|not statistically significant|did not|no significant|failed to|not powered)\b|局限性|未达(?:到)?|无统计学意义|未见显著|无显著/i,
};
// Prefer a sentence with a time interval over a section heading such as
// “Follow-up plan”. Keep the actual wording and page, including qualifiers.
const duration =
	/(?:\d+(?:\.\d+)?|[一二三四五六七八九十百两半]+)\s*[-–]?\s*(?:年|个月|月|周|天|日|小时|(?:years?|months?|weeks?|days?|hours?)\b)/i;

export type Field = keyof typeof rules;
export const fields = Object.keys(rules) as Field[];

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
): PdfColumn {
	const column: PdfColumn = { cues: {} };
	const remaining = new Set(fields);
	for (const { page, text } of pages) {
		for (const quote of sentences(text)) {
			if (quote.length < 4) continue;
			if (!column.first)
				column.first = { page, quote: quote.slice(0, 350).trim() };
			if (quote.length > 850) continue;
			for (const key of remaining) {
				if (!rules[key].test(quote)) continue;
				if (key === "followUp" && !duration.test(quote)) {
					column.cues.followUp ??= { page, quote };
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

export const abstractKeys = [
	"PMID",
	"DOI",
	"source",
	"journal",
	"date",
	...fields,
] as const;
export function abstractColumn(p: Paper) {
	const lines = sentences(p.summary || "");
	const cues = {} as Record<Field, string>;
	for (const key of fields)
		cues[key] = lines.find((s) => rules[key].test(s)) || "";
	cues.followUp =
		lines.find((s) => rules.followUp.test(s) && duration.test(s)) ||
		cues.followUp;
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
) {
	const rows = [
		[...labels, ...(trials ? [trials.label] : []), ...(pdf ? [pdf.label] : [])],
		...papers.map((p) => {
			const column = abstractColumn(p);
			return [
				p.title,
				...abstractKeys.map((k) => column[k]),
				p.memo,
				formatEvidence(p, zh),
				...(trials ? [trials.values.get(p.id) ?? ""] : []),
				...(pdf ? [pdf.values.get(p.id) ?? ""] : []),
			];
		}),
	];
	return `\uFEFF${rows.map((r) => r.map(csvCell).join(",")).join("\r\n")}`;
}

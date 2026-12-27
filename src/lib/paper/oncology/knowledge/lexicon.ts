import { z } from "zod";
import { type PaperRef, paperRef, refKey } from "../dialogue/notebook.ts";

// Character positions are UTF-16 offsets in the normalized page, never in
// a snippet. The hash covers the entire original whitespace-folded page.
export const anchorSchema = z
	.strictObject({
		ref: paperRef,
		page: z.number().int().positive().nullable(),
		ocr: z.literal(true).optional(),
		pageHash: z.string().regex(/^[a-f0-9]{64}$/),
		start: z.number().int().nonnegative().max(100_000_000),
		short: z.string().regex(/^[A-Z]{2,8}$/),
		before: z.string().max(160),
		after: z.string().max(100),
	})
	.refine((a) => a.page !== null || !a.ocr);

export type Anchor = z.infer<typeof anchorSchema>;

const labels = {
	short: z
		.string()
		.trim()
		.regex(/^[A-Z]{2,8}$/),
	zh: z.string().trim().max(80),
	en: z
		.string()
		.trim()
		.min(3)
		.max(160)
		.regex(/[A-Za-z]/),
};
export const termSchema = z
	.strictObject({
		...labels,
		id: z.uuid(),
		created: z.iso.datetime(),
		withdrawn: z.iso.datetime().optional(),
		origin: anchorSchema.optional(),
	})
	.refine((s) => !s.origin || s.origin.short === s.short);
export type PersonalTerm = z.infer<typeof termSchema>;
export type Sense = Pick<PersonalTerm, "id" | "short" | "zh" | "en">;
export const checkSchema = z
	.strictObject({
		id: z.uuid(),
		at: z.iso.datetime(),
		anchor: anchorSchema,
		// The exact label at time of review survives a vocabulary revision.
		sense: z
			.strictObject({ ...labels, id: z.string().min(1).max(200) })
			.nullable(),
	})
	.refine((c) => !c.sense || c.sense.short === c.anchor.short);
export type TermCheck = z.infer<typeof checkSchema>;

export const edition = "oncology-terms/1";
export const builtins: Sense[] = [
	["receptor", "HR", "激素受体", "hormone receptor"],
	["ratio", "HR", "风险比", "hazard ratio"],
	["progression", "PFS", "无进展生存", "progression-free survival"],
	["piper", "PFS", "Piper 疲乏量表", "Piper Fatigue Scale"],
	["survival", "OS", "总生存", "overall survival"],
	["response", "ORR", "客观缓解率", "objective response rate"],
	["complete", "CR", "完全缓解", "complete response"],
	["partial", "PR", "部分缓解", "partial response"],
	["progesterone", "PR", "孕激素受体", "progesterone receptor"],
	["estrogen", "ER", "雌激素受体", "estrogen receptor"],
	["risk", "RR", "相对风险", "relative risk"],
	["risk-ratio", "RR", "风险比值", "risk ratio"],
	["interval", "CI", "置信区间", "confidence interval"],
	["disease-free", "DFS", "无病生存", "disease-free survival"],
	["event-free", "EFS", "无事件生存", "event-free survival"],
	["quality", "QOL", "生活质量", "quality of life"],
	["patient", "PRO", "患者报告结局", "patient-reported outcome"],
	[
		"receptor-egfr",
		"EGFR",
		"表皮生长因子受体",
		"epidermal growth factor receptor",
	],
	["lung", "NSCLC", "非小细胞肺癌", "non-small cell lung cancer"],
	["study", "RCT", "随机对照试验", "randomized controlled trial"],
].map(([id, short, zh, en]) => ({ id: `${edition}/${id}`, short, zh, en }));

export function vocabulary(personal: PersonalTerm[] = []): Sense[] {
	return [...builtins, ...personal.filter((s) => !s.withdrawn)];
}

export function fold(value: string) {
	return value
		.normalize("NFKC")
		.replace(/[‐‑‒–—−]/g, "-")
		.replace(/\s+/gu, " ");
}

export function spellings(s: Sense) {
	const english = fold(s.en).toLowerCase();
	const forms = new Set([english, english.replaceAll("-", " ")]);
	if (s.id.startsWith(`${edition}/`)) {
		if (english.endsWith(" trial")) forms.add(english.replace("ized", "ised"));
		if (/ (receptor|ratio|interval|outcome|trial|response|rate)$/.test(english))
			for (const f of [...forms]) forms.add(`${f}s`);
		if (["HR", "QOL"].includes(s.short))
			for (const f of [...forms]) forms.add(f.replaceAll(" ", "-"));
	}
	if (s.zh) forms.add(fold(s.zh).toLowerCase());
	return [...forms];
}

export function sameTerm(a: Sense, b: Sense) {
	return a.short === b.short && spellings(a).includes(fold(b.en).toLowerCase());
}

export function anchorKey(a: Anchor) {
	return JSON.stringify([
		refKey(a.ref),
		a.page,
		!!a.ocr,
		a.pageHash,
		a.start,
		a.short,
	]);
}

export function currentChecks(history: TermCheck[] = []) {
	const latest = new Map<string, TermCheck>();
	for (const check of history) latest.set(anchorKey(check.anchor), check);
	return latest;
}

export type Occurrence = {
	anchor: Anchor;
	definition?: string;
	suggestion?: Sense;
};

// Do not turn the end of a longer expression (e.g. "and
// cyclophosphamide") into an expansion just because the initials fit.
export function partialAlias(value: string) {
	return /^(?:and|or|to)(?:[ -]|$)/i.test(value);
}

// This is a narrow candidate generator. It does not learn a library alias
// from a paper or transfer the first definition to its other occurrences.
function proposed(text: string, offset: number, short: string) {
	const left = text.slice(Math.max(0, offset - 170), offset);
	const right = text[offset + short.length];
	if (
		!(
			(left.endsWith("(") && right === ")") ||
			(left.endsWith("[") && right === "]")
		)
	)
		return;
	const phrase = /[A-Za-z -]+$/.exec(left.slice(0, -1).trimEnd())?.[0];
	if (!phrase) return;
	const words = phrase.trim().split(/[- ]+/).filter(Boolean);
	const suffix = words.slice(-short.length);
	const initials = (s: string[]) =>
		s
			.map((w) => w[0])
			.join("")
			.toUpperCase();
	if (initials(suffix) !== short) return;
	const literal = suffix.join(" ");
	if (!partialAlias(literal)) return literal;
	// In "time to treatment failure (TTF)", the T in "to" does
	// not supply an initial. Keep the complete phrase from the source.
	const extended = words.slice(-short.length - 1);
	if (extended.length > short.length && /^time to /i.test(extended.join(" ")))
		return extended.join(" ");
	return null;
}

export function definitionAt(text: string, offset: number, short: string) {
	return proposed(text, offset, short) ?? undefined;
}

export function interpretation(short: string, after: string) {
	if (short !== "HR") return;
	if (/^(?:[- ]?(?:positive|negative)\b|\(\+\)|\+|阳性|阴性)/i.test(after))
		return `${edition}/receptor`;
	if (/^(?:\s*=\s*|,\s*)\d/.test(after)) return `${edition}/ratio`;
}

const code = /\b[A-Z]{2,8}\b/g;

function token(text: string, start: number, short: string) {
	// HR-positive describes HR. PFS-R, PFS-2 and non-PFS need their own lookup.
	const parts = text.slice(start + short.length, start + short.length + 24);
	return !(
		/[A-Za-z0-9]-$/.test(text.slice(Math.max(0, start - 2), start)) ||
		(/^-[a-zA-Z0-9]/.test(parts) && !/^-(?:positive|negative)\b/i.test(parts))
	);
}

export type TermPage = { page: number | null; ocr?: true; text: string };
export type TermScan = { items: Occurrence[]; truncated: boolean };
export async function scanTerms(
	ref: PaperRef,
	pages: TermPage[],
	senses: Sense[],
	hash: (page: TermPage) => Promise<string>,
): Promise<TermScan> {
	const items: Occurrence[] = [];
	const shorts = new Set(senses.map((s) => s.short));
	const material = pages.map((page) => ({ page, text: fold(page.text) }));
	for (const { text } of material) {
		for (const m of text.matchAll(code)) {
			if (proposed(text, m.index, m[0]) !== undefined) shorts.add(m[0]);
		}
	}
	for (const { page, text } of material) {
		let pageHash: string | undefined;
		for (const m of text.matchAll(code)) {
			const short = m[0],
				start = m.index;
			if (!shorts.has(short) || !token(text, start, short)) continue;
			if (items.length === 2000) return { items, truncated: true };
			pageHash ??= await hash(page);
			const end = start + short.length;
			const anchor: Anchor = {
				ref,
				page: page.page,
				ocr: page.ocr,
				pageHash,
				short,
				start,
				before: text.slice(Math.max(0, start - 160), start),
				after: text.slice(end, end + 100),
			};
			const definition = definitionAt(text, start, short);
			const matches = definition
				? senses.filter(
						(s) =>
							s.short === short &&
							spellings(s).includes(definition.toLowerCase()),
					)
				: builtins.filter((s) => s.id === interpretation(short, anchor.after));
			items.push({
				anchor,
				definition,
				suggestion: matches.length === 1 ? matches[0] : undefined,
			});
		}
	}
	return { items, truncated: false };
}

export function matchesAnchor(text: string, a: Anchor) {
	const value = fold(text);
	const end = a.start + a.short.length;
	return (
		value.slice(a.start, end) === a.short &&
		value.slice(0, a.start).endsWith(a.before) &&
		value.slice(end).startsWith(a.after) &&
		token(value, a.start, a.short)
	);
}

export function choices(input: string, senses: Sense[]) {
	const text = fold(input);
	const names = new Set(
		[...text.matchAll(code)]
			.filter((m) => token(text, m.index, m[0]))
			.map((m) => m[0]),
	);
	return senses.filter((s) => names.has(s.short));
}

export function shortForms(text: string) {
	const value = fold(text);
	return [...value.matchAll(code)].filter((m) => token(value, m.index, m[0]));
}
export function cueIn(text: string, id: string) {
	if (!id.startsWith(`${edition}/`) || !text.includes("HR")) return false;
	const value = fold(text);
	return shortForms(value).some(
		(m) =>
			m[0] === "HR" && interpretation(m[0], value.slice(m.index + 2)) === id,
	);
}

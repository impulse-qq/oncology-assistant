import { z } from "zod";
import {
	type DomainId,
	domainIds,
	profile,
	shortLabel,
} from "../../domains.ts";
import { splitsToken } from "../boundaries.ts";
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
		short: shortLabel,
		before: z.string().max(160),
		after: z.string().max(100),
	})
	.refine((a) => a.page !== null || !a.ocr);

export type Anchor = z.infer<typeof anchorSchema>;

const labels = {
	short: shortLabel,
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

// The old exports are kept for the oncology replay tools. A live workspace
// always passes its own domain and personal entries.
export const edition = profile().edition;
export const builtins: Sense[] = profile().senses;
export type LexicalScope = {
	domain?: DomainId;
	sense?: string;
	senses?: Sense[];
};

export function vocabulary(
	personal: PersonalTerm[] = [],
	domain?: DomainId,
): Sense[] {
	return [...profile(domain).senses, ...personal.filter((s) => !s.withdrawn)];
}
export function lexicon(data?: { domain?: DomainId; terms: PersonalTerm[] }) {
	return {
		domain: data?.domain,
		senses: vocabulary(data?.terms, data?.domain),
	};
}
export const sensesOf = (scope: LexicalScope) =>
	scope.senses ?? profile(scope.domain).senses;
const editions = domainIds.map((id) => profile(id));
const cues = editions.flatMap((p) => p.cues);
export const isBuiltin = (sense: Sense) =>
	editions.some((p) => sense.id.startsWith(`${p.edition}/`));

export function fold(value: string) {
	return value
		.normalize("NFKC")
		.replace(/[‐‑‒–—−]/g, "-")
		.replace(/\s+/gu, " ");
}

export function spellings(s: Sense) {
	const english = fold(s.en).toLowerCase();
	const forms = new Set([english, english.replaceAll("-", " ")]);
	if (isBuiltin(s)) {
		if (english.endsWith(" trial")) forms.add(english.replace("ized", "ised"));
		if (/ (receptor|ratio|interval|outcome|trial|response|rate)$/.test(english))
			for (const f of [...forms]) forms.add(`${f}s`);
		if (/ (?:receptor|ratio|life)$/.test(english))
			for (const f of [...forms]) forms.add(f.replaceAll(" ", "-"));
	}
	if (english.endsWith(" model")) forms.add(`${english}s`);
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

export function interpretation(
	short: string,
	after: string,
	domain?: DomainId,
) {
	return profile(domain).cues.find(
		(c) => c.short === short && c.pattern.test(after),
	)?.id;
}

// Keep identifiers intact (GSM8K, GLP-1, QLoRA). Ordinary capitalized words
// are not automatically learned, and partial compound names stay excluded.
const code =
	/\b[A-Za-z][A-Za-z0-9]*(?:-(?!(?:positive|negative)\b)[A-Za-z0-9]+)*\b/gi;
const acronym = /^[A-Z]{2,8}$/;

function token(text: string, start: number, short: string) {
	// HR-positive describes HR. PFS-R, PFS-2 and non-PFS need their own lookup.
	const end = start + short.length;
	return (
		!splitsToken(text, start) &&
		(!splitsToken(text, end) ||
			/^-(?:positive|negative)\b/i.test(text.slice(end, end + 24)))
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
			if (acronym.test(m[0]) && proposed(text, m.index, m[0]) !== undefined)
				shorts.add(m[0]);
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
			const left = text.slice(Math.max(0, start - 170), start - 1).trimEnd();
			const defined =
				/[([]/.test(text[start - 1] ?? "") && /[)\]]/.test(text[end] ?? "")
					? senses
							.filter((s) => s.short === short)
							.flatMap(spellings)
							.find(
								(f) =>
									left.toLowerCase().endsWith(f) &&
									!splitsToken(left, left.length - f.length),
							)
					: undefined;
			const definition = defined
				? left.slice(-defined.length)
				: definitionAt(text, start, short);
			const matches = definition
				? senses.filter(
						(s) =>
							s.short === short &&
							spellings(s).includes(definition.toLowerCase()),
					)
				: senses.filter(
						(s) =>
							s.short === short &&
							cues.some((c) => s.id === c.id && c.pattern.test(anchor.after)),
					);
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
	return [...value.matchAll(code)].filter(
		(m) =>
			m[0].length >= 2 &&
			m[0].length <= 24 &&
			/[A-Z]/.test(m[0]) &&
			token(value, m.index, m[0]),
	);
}
export function cueIn(text: string, id: string) {
	const cue = cues.find((c) => c.id === id);
	if (!cue || !text.includes(cue.short)) return false;
	const value = fold(text);
	return shortForms(value).some(
		(m) =>
			m[0] === cue.short &&
			cue.pattern.test(value.slice(m.index + m[0].length)),
	);
}

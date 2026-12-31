import type { PageText } from "@/generated/bindings";
import {
	focusedExcerpt,
	missingNamedTerms,
	normalize,
	type Passage,
	rank,
	type Segment,
	searchable,
	segment,
} from "../evidence.ts";
import {
	type Anchor,
	fold,
	matchesAnchor,
	scanTerms,
	sensesOf,
	type TermScan,
} from "../knowledge/lexicon.ts";
import { refKey, type Source, sourceKey } from "./notebook.ts";
import { type LexicalScope, phraseMatch } from "./phrases.ts";
import {
	type Match,
	rankingScore,
	requestedArticle,
	type Scope,
	termWeights,
} from "./recall.ts";
import { type Article, abstractOf, type Shelf } from "./shelf.ts";
import { comparisonNames, contains, type Terms, terms } from "./terms.ts";

export type Reader = (path: string, includeOcr: boolean) => Promise<PageText[]>;
export type Context = {
	source: Source;
	context: string;
	offset?: number;
	inReferences?: true;
	saved?: string;
};
export type Checked = Context & {
	status: "current" | "missing" | "changed";
};
// A matching page hash establishes that the text still exists. It does
// not distinguish repeated wording or make a citation a study result.
export function locationIssue(item: Context) {
	if (item.inReferences) return "references" as const;
	if (item.offset === undefined) return "ambiguous" as const;
}

export function evidenceStatus(check: Checked) {
	return check.status === "current"
		? (locationIssue(check) ?? ("current" as const))
		: check.status;
}

export type Reading = {
	article: Article;
	kind: "pdf" | "abstract" | "metadata";
	problem?: "unreadable" | "emptyPdf";
	query: string;
	missing: string[];
	quotes: Context[];
	unverified: number;
	references?: number;
	includeReferences?: boolean;
	terminology?: TermScan;
};
type Page = Omit<Segment, "paper"> & { raw?: string };

export async function fingerprint(text: string) {
	const bytes = new TextEncoder().encode(text);
	const hash = await crypto.subtle.digest("SHA-256", bytes);
	return [...new Uint8Array(hash)]
		.map((byte) => byte.toString(16).padStart(2, "0"))
		.join("");
}

function abstract(item: Article): Page[] {
	const text = normalize(abstractOf(item));
	return text ? [{ page: null, text }] : [];
}

// Always resolve a live row first. Never let a saved path drive a file read.
async function pages(
	item: Article,
	read: Reader,
	ocr: boolean,
): Promise<Page[]> {
	if (!item.row?.has_pdf) return [];
	return normalizePages(await read(item.row.path, ocr), ocr);
}

function normalizePages(values: PageText[], ocr: boolean): Page[] {
	return values.flatMap((page) => {
		if (page.ocr && !ocr) return [];
		const text = normalize(page.text);
		return text
			? [
					{
						page: page.page,
						text,
						raw: page.text,
						...(page.ocr ? { ocr: true as const } : {}),
					},
				]
			: [];
	});
}

function offset(text: string, quote: string) {
	const pos = text.indexOf(quote);
	if (pos >= 0 && text.lastIndexOf(quote) === pos)
		return fold(text.slice(0, pos)).length;
}

function surrounding(text: string, quote: string) {
	const index = text.indexOf(quote);
	if (index < 0) return "";
	// Modeling can keep every qualifier on a short page when its hash
	// matches the full context. The highlighted passage remains unchanged.
	if (text.length <= 850) return text;
	const start = Math.max(0, index - 320);
	return text.slice(start, index + quote.length + 320).trim();
}

// Ranking windows can start inside a word. Repair both ends against this
// same page. PDFium can leave spaces inside decimals, e.g. "6. 4".
function widen(
	text: string,
	start: number,
	length: number,
	query: string,
	names: string[],
) {
	const end = start + length;
	const breaks = [0];
	for (const split of text.matchAll(/(?:[.?!]\s+(?=[A-Z0-9])|[。！？]\s*)/gu)) {
		const pos = split.index + split[0].length;
		const prior = text.slice(Math.max(0, pos - 8), pos);
		if (
			/\b(?:Fig|al|No|Dr|vs|e\.g|i\.e)\.\s*$/i.test(prior) ||
			(/\d\.\s*$/.test(prior) && /\d/.test(text[pos]))
		)
			continue;
		breaks.push(pos);
		if (pos > end + 450) break;
	}
	if (breaks.at(-1) !== text.length) breaks.push(text.length);
	const a = breaks.findIndex((i) => i > start) - 1;
	const b = breaks.findIndex((i) => i >= end);
	const from = start - breaks[a] <= 240 ? breaks[a] : start;
	const to = breaks[b] - end <= 240 ? breaks[b] : end;
	if (to - from > 850) return text.slice(start, end);
	// Keep a small window for a missing antecedent or adjacent qualification.
	let first = from,
		last = to;
	const numbers = query.match(/\b\d+\b/g) ?? [];
	for (let i = a - 1; i >= Math.max(0, a - 2); i--) {
		if (from !== breaks[a] || to - breaks[i] > 500) break;
		const previous = text.slice(breaks[i], from);
		if (
			names.some((word) => contains(searchable(previous), word, true)) ||
			numbers.some((n) => new RegExp(`\\b${n}\\b`).test(previous)) ||
			(i === a - 1 &&
				/^(?:this|these|those|such|they|we also)\b/i.test(
					text.slice(from, from + 12),
				))
		)
			first = breaks[i];
	}
	if (
		b + 1 < breaks.length &&
		to === breaks[b] &&
		breaks[b + 1] - first <= 420 &&
		!/^\s*(?:\d+[. ]|[A-Z]{3,}\s+[A-Z]{3,})/.test(text.slice(to, to + 36))
	)
		last = breaks[b + 1];
	return text.slice(first, last).trim();
}

/** Give the reader a complete short passage when possible, keeping adjacent
 * qualifications visible. A selection is always an exact continuous span. */
function excerpt(hit: Passage, query: string, page: Page, names: string[]) {
	let focus = focusedExcerpt(hit, query, false);
	const pos = page.text.indexOf(hit.text);
	if (pos !== -1 && pos === page.text.lastIndexOf(hit.text))
		focus = widen(
			page.text,
			pos + hit.text.indexOf(focus),
			focus.length,
			query,
			names,
		);
	if (page.raw && page.text.startsWith(focus)) {
		// A block of short headings can precede the first sentence without
		// punctuation. Keep the original page around it for verification.
		const lines = page.raw.split(/\r?\n/).slice(0, 10).map(normalize);
		const body = lines.findIndex((line) => line.length >= 42);
		if (body >= 2 && !/[.?!。！？]/u.test(lines.slice(0, body).join(""))) {
			const start = focus.indexOf(lines[body]);
			if (
				start > 0 &&
				/^[A-Z\p{Script=Han}]/u.test(lines[body]) &&
				rank([{ ...hit, text: focus.slice(start) }], query, false, 1, false)
					.length
			)
				focus = focus.slice(start);
		}
	}
	return focus;
}

export function selectSpan(
	item: Context,
	selected: string,
): Context | undefined {
	const quote = normalize(selected);
	if (quote.length < 4 || quote.length > 850 || !item.context.includes(quote))
		return;
	return {
		source: { ...item.source, quote, review: "pending" },
		context: item.context,
	};
}

function passages(parts: Segment[], search: string, plan: Terms) {
	const filtered = plan.phrases.length || plan.raw.length;
	const matches = filtered
		? parts.filter((p) => phraseMatch(p.text, plan).allowed)
		: parts;
	const candidates = rank(matches, search, false, 16, false);
	// The tokenizer treats HR-positive as a single token. Display the
	// untouched window when the positional match is the only clue.
	if (filtered && !plan.codes.length && candidates.length < 6) {
		for (const p of matches) {
			if (!candidates.some((c) => c.page === p.page && c.text === p.text))
				candidates.push({ ...p, id: "", counter: false, expanded: false });
			if (candidates.length >= 6) break;
		}
	}
	const pages = new Set<number | null>();
	const first: Passage[] = [],
		other: Passage[] = [];
	for (const p of candidates) {
		if (pages.has(p.page) || first.length >= 3) other.push(p);
		else {
			first.push(p);
			pages.add(p.page);
		}
	}
	return [...first, ...other].slice(0, 6);
}

// A cited paper's title can sound like an answer by this paper. Stop at
// an explicit late bibliography heading, never an in-text "References:".
// The user can opt back in, e.g. to find a citation or a trailing appendix.
function mainText(material: Page[], result: Pick<Reading, "references">) {
	for (let i = Math.floor(material.length / 2); i < material.length; i++) {
		const page = material[i];
		if (!page.raw || !page.page) continue;
		const heading =
			/(?:^|[.。]\s+|\n\s*)(?:\d+(?:\.\d+)*\.?\s+)?(references|bibliography|literature cited|参考文献)[ \t]*(?:\r?\n|$)/iu.exec(
				page.raw,
			);
		if (!heading) continue;
		result.references = page.page;
		const end = heading.index + heading[0].indexOf(heading[1]);
		const raw = page.raw.slice(0, end);
		return [...material.slice(0, i), { ...page, raw, text: normalize(raw) }];
	}
	return material;
}

// Restrict selection to the body, but fingerprint the same complete page
// that verifySources will read later, including any trailing bibliography.
export function bodyPages(values: PageText[], ocr: boolean) {
	const material = normalizePages(values, ocr);
	return mainText(material, {}).map(({ page, text, ocr }, index) => ({
		page,
		ocr,
		text,
		full: material[index].text,
	}));
}

export async function readEvidence(
	article: Article,
	query: string,
	scope: Scope & {
		ocr: boolean;
		abstractOnly?: boolean;
		terminology?: boolean;
		includeReferences?: boolean;
	},
	read: Reader,
): Promise<Reading> {
	let problem: Reading["problem"];
	let material: Page[] = [];
	if (!scope.abstractOnly && article.row?.has_pdf) {
		try {
			material = await pages(article, read, scope.ocr);
			if (!material.length) problem = "emptyPdf";
		} catch {
			problem = "unreadable";
		}
	}
	const pdf = material.length > 0;
	if (!pdf) material = abstract(article);
	const byPage = new Map(material.map((p) => [p.page, p]));
	const result: Reading = {
		article,
		query,
		problem,
		kind: pdf ? "pdf" : material.length ? "abstract" : "metadata",
		missing: [],
		quotes: [],
		unverified: 0,
		includeReferences: scope.includeReferences,
	};
	const prose = mainText(material, result);
	const body = scope.includeReferences ? material : prose;
	const mainByPage = new Map(prose.map((p) => [p.page, p.text]));
	const hashes = new Map<number | null, string>();
	const seen = new Set<string>();
	async function add(page: Page, quote: string, saved?: string) {
		if (quote.length < 4 || quote.length > 850 || !page.text.includes(quote))
			return;
		const hash = hashes.get(page.page) ?? (await fingerprint(page.text));
		hashes.set(page.page, hash);
		const source: Source = {
			ref: article.ref,
			page: page.page,
			ocr: page.ocr,
			quote,
			pageHash: hash,
			review: "pending",
		};
		const key = sourceKey(source);
		if (seen.has(key)) return;
		seen.add(key);
		result.quotes.push({
			source,
			context: surrounding(page.text, quote),
			offset: offset(page.text, quote),
			...(page.page !== null && !mainByPage.get(page.page)?.includes(quote)
				? { inReferences: true as const }
				: {}),
			saved,
		});
	}
	if (scope.personal) {
		for (const saved of article.paper?.evidence ?? []) {
			if (pdf !== (saved.page !== null)) continue;
			const page = byPage.get(saved.page);
			const quote = normalize(saved.quote);
			if (
				!page ||
				(saved.libraryId && saved.libraryId !== article.row?.id) ||
				!!saved.ocr !== !!page.ocr ||
				!page.text.includes(quote) ||
				quote.length < 4
			) {
				result.unverified++;
				continue;
			}
			await add(page, quote, saved.saved);
		}
	}
	if (scope.terminology) {
		result.terminology = await scanTerms(
			article.ref,
			body,
			sensesOf(scope),
			async (page) => {
				const hash =
					hashes.get(page.page) ??
					(await fingerprint(byPage.get(page.page)?.text ?? page.text));
				hashes.set(page.page, hash);
				return hash;
			},
		);
	}
	const clipped = new Map(body.map((p) => [p.page, p]));
	const parts = body.flatMap((p) =>
		segment(article.ref.id, p.page, p.text, !!p.ocr),
	);
	if (!parts.length) return result;
	const local = terms(query, scope.expand, scope);
	result.missing = missingNamedTerms(parts, query, scope).filter(
		(name) =>
			!local.phrases.some(
				(p) =>
					p.sense.short === name &&
					parts.some(
						(s) => phraseMatch(s.text, { phrases: [p], raw: [] }).allowed,
					),
			),
	);
	if (result.missing.length) {
		const sides = comparisonNames(query, scope);
		if (
			!sides.length ||
			!parts.some((p) =>
				sides.some((word) => contains(searchable(p.text), word, true)),
			)
		)
			return result;
	}
	const search = [...local.hints, ...local.literal].join(" ");
	const hits = query.trim()
		? passages(parts, search, local)
		: parts
				.slice(0, 6)
				.map((s) => ({ ...s, id: "", expanded: false, counter: false }));
	const start = result.quotes.length;
	for (const hit of hits) {
		const page = byPage.get(hit.page);
		const view = clipped.get(hit.page);
		if (page && view) {
			const quote = query.trim()
				? excerpt(hit, search, view, local.names)
				: hit.text;
			await add(
				page,
				(local.phrases.length || local.raw.length) &&
					!phraseMatch(quote, local).allowed
					? hit.text
					: quote,
			);
		}
	}
	// Keep an explicit identification near the most relevant observation,
	// even when both sentences occur on the same physical page.
	const first = result.quotes[start];
	if (first) {
		const key = searchable(first.source.quote);
		const missing = local.names.filter((w) => !contains(key, w, true));
		const found = missing.length
			? result.quotes.findIndex(
					(q, i) =>
						i > start &&
						missing.some((w) => contains(searchable(q.source.quote), w, true)),
				)
			: -1;
		if (found > start + 1)
			result.quotes.splice(start + 1, 0, ...result.quotes.splice(found, 1));
	}
	return result;
}

/** Re-read each required file at most once, keeping no page cache between
 * operations. An unchanged sentence on a changed page needs fresh review. */
export async function verifySources(
	shelf: Shelf,
	sources: Source[],
	read: Reader,
	signal: AbortSignal,
): Promise<Checked[]> {
	const checked: Checked[] = sources.map((source) => ({
		source,
		status: "missing",
		context: "",
	}));
	const groups = new Map<string, Checked[]>();
	for (const entry of checked) {
		const key = refKey(entry.source.ref);
		const group = groups.get(key) ?? [];
		group.push(entry);
		groups.set(key, group);
	}
	for (const [key, items] of groups) {
		if (signal.aborted) break;
		const article = shelf.byRef.get(key);
		if (!article) continue;
		const material = abstract(article);
		let body: Page[] = [];
		if (items.some(({ source: s }) => s.page !== null)) {
			const includeOcr = items.some(({ source: s }) => s.ocr);
			const current = await pages(article, read, includeOcr).catch(() => []);
			material.push(...current);
			body = mainText(current, {});
		}
		const hashes = new Map<Page, string>();
		for (const entry of items) {
			if (signal.aborted) break;
			const s = entry.source;
			const page = material.find((p) => p.page === s.page);
			if (!page) continue;
			const hash = hashes.get(page) ?? (await fingerprint(page.text));
			hashes.set(page, hash);
			if (
				!!page.ocr !== !!s.ocr ||
				!page.text.includes(s.quote) ||
				s.pageHash !== hash
			) {
				entry.status = "changed";
				continue;
			}
			entry.status = "current";
			entry.context = surrounding(page.text, s.quote);
			entry.offset = offset(page.text, s.quote);
			if (
				s.page !== null &&
				!body.find((p) => p.page === s.page)?.text.includes(s.quote)
			)
				entry.inReferences = true;
		}
	}
	return checked;
}

type PdfMatch = {
	article: Article;
	quotes: [Context];
	words: string[];
	otherWords: string[];
	position: number;
};

export type PdfScan = {
	results: PdfMatch[];
	scanned: number;
	total: number;
	failed: number;
	noText: number;
};

function rankDocuments(scan: PdfScan, request: Terms) {
	const df = new Map<string, number>();
	for (const item of scan.results) {
		for (const word of item.words) df.set(word, (df.get(word) ?? 0) + 1);
	}
	const weights = termWeights(request, df, scan.scanned);
	return scan.results
		.map((item) => ({
			item,
			score: rankingScore(
				item.words.reduce((n, w) => n + (weights.get(w) ?? 0), 0),
			),
		}))
		.sort((a, b) => b.score - a.score || a.item.position - b.item.position)
		.map((r) => r.item);
}

/** One small user-requested batch. Releasing the view or changing the
 * question cancels the remaining reads. Keep just one matching span per PDF. */
export async function scanDocuments(
	articles: Article[],
	query: string,
	expand: boolean,
	ocr: boolean,
	read: Reader,
	signal: AbortSignal,
	previous?: PdfScan,
	preferred: Pick<Match, "article">[] = [],
	lexicon: LexicalScope = {},
) {
	const request = terms(query, expand, lexicon);
	const words = [...request.literal, ...request.hints];
	// The current scope is authoritative, even if a stale hit from
	// another date range has been supplied for ordering.
	const rows = articles.filter(
		(a) => a.row?.has_pdf && requestedArticle(a, request),
	);
	const order = new Map(preferred.map((m, i) => [m.article, i]));
	if (order.size)
		rows.sort(
			(a, b) => (order.get(a) ?? order.size) - (order.get(b) ?? order.size),
		);
	const scan: PdfScan = previous
		? { ...previous, results: previous.results.slice() }
		: { results: [], scanned: 0, total: rows.length, failed: 0, noText: 0 };
	for (const article of rows.slice(scan.scanned, scan.scanned + 10)) {
		if (signal.aborted) return;
		const item = await readEvidence(
			article,
			query,
			{ personal: false, expand, ocr, ...lexicon },
			read,
		);
		if (signal.aborted) return;
		scan.scanned++;
		if (item.problem === "unreadable") scan.failed++;
		else if (item.kind !== "pdf") scan.noText++;
		else if (item.quotes.length) {
			const first = item.quotes[0];
			const text = searchable(first.source.quote);
			const shown = searchable(
				item.quotes
					.slice(0, 3)
					.map((q) => q.source.quote)
					.join("\n"),
			);
			const matched = [
				...new Set([
					...words.filter((w) => contains(shown, w)),
					...phraseMatch(first.source.quote, request).short,
				]),
			];
			scan.results.push({
				article,
				quotes: [first],
				words: matched,
				otherWords: matched.filter((w) => !contains(text, w)),
				position: scan.scanned,
			});
		}
	}
	scan.results = rankDocuments(scan, request);
	return scan;
}

export async function verifyAnchor(shelf: Shelf, anchor: Anchor, read: Reader) {
	const article = shelf.byRef.get(refKey(anchor.ref));
	if (!article) return false;
	const text =
		anchor.page === null
			? abstract(article)
			: await pages(article, read, !!anchor.ocr);
	const page = text.find(
		(p) => p.page === anchor.page && !!p.ocr === !!anchor.ocr,
	);
	return (
		!!page &&
		matchesAnchor(page.text, anchor) &&
		(await fingerprint(page.text)) === anchor.pageHash
	);
}

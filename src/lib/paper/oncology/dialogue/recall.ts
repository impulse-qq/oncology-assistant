import { normalize, searchable } from "../evidence.ts";
import type { Question, Source } from "./notebook";
import { type LexicalScope, phraseMatch } from "./phrases.ts";
import { type Article, abstractOf } from "./shelf.ts";
import { contains, type Terms, terms } from "./terms.ts";

const weights = {
	identifier: 3,
	title: 1.7,
	authors: 1.2,
	abstract: 1,
	memo: 2.1,
	excerpt: 1.2,
	quotation: 1.2,
	question: 2.1,
	reflection: 1.9,
	next: 2.1,
};

type Field = keyof typeof weights;
type Signal = {
	field: Field;
	text: string;
	words: string[];
	question?: Question;
	source?: Source;
};

export type Match = {
	article: Article;
	lead: Signal;
	question?: Question;
	score: number;
	hasRecord: boolean;
	possible?: boolean;
};

export type Search = {
	terms: Terms;
	hits: Match[];
	total: number;
	recordCount: number;
	personalQuery: boolean;
};
export type Scope = LexicalScope & { personal: boolean; expand: boolean };

// The same term weights summed in a different order can differ by a few
// ulps between WebKit and V8. Round once so tie-breaks follow the same
// rule in both. Pairwise epsilon comparisons would not be transitive.
export function rankingScore(value: number) {
	return Math.round(value * 1e9) / 1e9;
}

// A document contributes at most once to the frequency of each word.
// Give literal wording and multi-word names more weight than related terms.
export function termWeights(
	query: Terms,
	df: Map<string, number>,
	total: number,
) {
	const direct = new Set(query.literal);
	const values = new Map<string, number>();
	for (const [word, n] of df) {
		const rarity = Math.log(1 + (total + 1) / (n + 1));
		values.set(
			word,
			rarity * (direct.has(word) ? 1 : 0.55) * (word.includes(" ") ? 1.4 : 1),
		);
	}
	return values;
}

export function requestedArticle(article: Article, query: Terms) {
	const { ref, paper } = article;
	return (
		(!query.pmids.length ||
			query.pmids.some((p) => p === ref.pmid || p === paper?.pmid)) &&
		(!query.dois.length ||
			query.dois.some((d) => d === ref.doi || d === paper?.doi))
	);
}

function matches(article: Article, query: Terms, personal: boolean) {
	const { ref, paper, row } = article;
	const signals: Signal[] = [];
	const found = new Set<string>();
	const all = [...query.literal, ...query.hints];
	let direct = false,
		cue = false,
		raw = false;
	function inspect(
		field: Field,
		text?: string,
		question?: Question,
		source?: Source,
	) {
		if (!text) return;
		const value = searchable(text);
		let words = all.filter(
			(w) =>
				value.includes(w) &&
				contains(value, w, query.names.includes(w) || query.codes.includes(w)),
		);
		if (query.phrases.length || query.raw.length) {
			const match = phraseMatch(text, query);
			if (match.exact.length) direct = true;
			if (match.short.length) cue = true;
			if (match.raw.length) raw = true;
			if (match.short.length) words = [...new Set([...words, ...match.short])];
		}
		if (!words.length) return;
		for (const word of words) found.add(word);
		signals.push({ field, text, words, question, source });
	}
	// An explicit reference cannot be satisfied by a similar ID, nor by
	// an incidental mention of a different paper number in a note.
	if (!requestedArticle(article, query)) return;
	inspect(
		"identifier",
		[ref.pmid, ref.doi, paper?.pmid, paper?.doi].filter(Boolean).join(" "),
	);
	inspect("title", ref.title);
	if (paper && paper.title !== ref.title) inspect("title", paper.title);
	if (row?.authors?.length) inspect("authors", row.authors.join(", "));
	inspect("abstract", abstractOf(article));
	if (personal) {
		inspect("memo", paper?.memo);
		// A saved AI interpretation is not an independent observation.
		for (const entry of paper?.evidence ?? []) inspect("excerpt", entry.quote);
		for (const q of article.questions) {
			inspect("question", q.text, q);
			inspect("question", q.claim, q);
			inspect("reflection", q.reflection, q);
			inspect("next", q.next, q);
			// A quotation may be from a second paper. Attribute it to the
			// saved question, never to the primary paper's contents.
			for (const source of q.sources)
				inspect("quotation", source.quote, q, source);
		}
	}
	if (!found.size || query.codes.some((id) => !found.has(id))) return;
	if (query.names.length && !query.names.some((name) => found.has(name)))
		return;
	if ((query.phrases.length && !direct && !cue) || (query.raw.length && !raw))
		return;
	return { article, signals, found, possible: !direct && cue };
}

/** Search short fields once per submitted question. One term counts at
 * most once per article, even if quoted in multiple saved discussions. */
function* search(
	articles: Article[],
	input: string,
	scope: Scope,
): Generator<void, Search> {
	const query = terms(input, scope.expand, scope);
	const hits: Match[] = [];
	const df = new Map<string, number>();
	const personalQuery =
		scope.personal &&
		/上次|上回|当时|之前我|我(?:的|写|曾|记|觉得|担心)|存疑|笔记|手记|标记|下次|疑问|记得|\b(?:my|i|remember|notes?|handwritten|skeptical|last time|previously)\b/i.test(
			input,
		);
	const result = {
		terms: query,
		hits,
		total: articles.length,
		recordCount: 0,
		personalQuery,
	};
	if (!query.literal.length && !query.hints.length) return result;
	const candidates = [];
	let count = 0;
	for (const article of articles) {
		if (++count % 64 === 0) yield;
		const candidate = matches(article, query, scope.personal);
		if (!candidate) continue;
		for (const term of candidate.found) df.set(term, (df.get(term) ?? 0) + 1);
		candidates.push(candidate);
	}
	const values = termWeights(query, df, articles.length);
	for (const { article, signals, possible } of candidates) {
		if (++count % 128 === 0) yield;
		const best = new Map<string, number>();
		let lead = signals[0],
			max = 0;
		let question: Question | undefined;
		let bestQuestion = 0;
		for (const signal of signals) {
			let contribution = 0;
			for (const term of signal.words) {
				const value = (values.get(term) ?? 0) * weights[signal.field];
				contribution += value;
				if (value > (best.get(term) ?? 0)) best.set(term, value);
			}
			contribution = rankingScore(contribution);
			if (contribution > max) {
				max = contribution;
				lead = signal;
			}
			if (signal.question && contribution > bestQuestion) {
				bestQuestion = contribution;
				question = signal.question;
			}
		}
		let score = 0;
		for (const value of best.values()) score += value;
		const hasRecord =
			scope.personal &&
			!!(article.questions.length || article.paper?.memo.trim());
		if (hasRecord) result.recordCount++;
		hits.push({
			article,
			lead,
			question,
			score: rankingScore(score),
			hasRecord,
			...(possible ? { possible: true } : {}),
		});
	}
	// A matching paper with an attached note is useful for "why did I…".
	// Break ties only. Never turn an unrelated note into a search hit.
	hits.sort(
		(a, b) =>
			Number(!!a.possible) - Number(!!b.possible) ||
			b.score - a.score ||
			(personalQuery ? Number(b.hasRecord) - Number(a.hasRecord) : 0),
	);
	return result;
}

export function recall(articles: Article[], input: string, scope: Scope) {
	const run = search(articles, input, scope);
	let step = run.next();
	while (!step.done) step = run.next();
	return step.value;
}

/** Yield to input while preserving one global set of document frequencies. */
export async function searchLibrary(
	articles: Article[],
	input: string,
	scope: Scope,
	signal: AbortSignal,
) {
	const run = search(articles, input, scope);
	let start = performance.now();
	while (!signal.aborted) {
		const step = run.next();
		if (step.done) return step.value;
		if (performance.now() - start > 10) {
			await new Promise<void>((resume) => setTimeout(resume, 0));
			start = performance.now();
		}
	}
}

export function previewText(text: string, words: string[] = [], length = 160) {
	const value = normalize(text);
	if (value.length <= length) return value;
	const folded = searchable(value);
	const positions = words
		.map((word) => folded.indexOf(word))
		.filter((pos) => pos >= 0);
	const position = positions.length ? Math.min(...positions) : 0;
	const start = Math.max(
		0,
		Math.min(value.length - length, position - Math.floor(length / 3)),
	);
	return (
		(start ? "…" : "") +
		value.slice(start, start + length) +
		(start + length < value.length ? "…" : "")
	);
}

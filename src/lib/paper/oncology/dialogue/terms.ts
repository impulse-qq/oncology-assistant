import { type DomainId, profile } from "../../domains.ts";
import { completeName } from "../boundaries.ts";
import { missingNamedTerms, nameForms, searchable } from "../evidence.ts";
import { relatedTerms } from "../related.ts";
import {
	contains,
	type LexicalScope,
	type PhrasePlan,
	phrasePlan,
} from "./phrases.ts";

export { contains };

const common = new Set(
	(
		"the and for with from about between into what why who how when which where " +
		"these those that this what was were has have before after your they one you its " +
		"last time think did does had will can could would should would like find look tell " +
		"me my we do or in is at an of to it on as be by if am so any all out now please " +
		"study studies results paper papers article articles research journal original author " +
		"note notes handwritten saved question discussion discuss concern concerns remember " +
		"concerned worried doubt doubts skeptical earlier previously again save " +
		"pdf abstract doi pmid pubmed"
	).split(" "),
);
// Adjacent characters survive a change in word boundaries. Discard question
// scaffolding before generating pairs, including very rare personal pronouns.
const filler =
	/为什么|哪些|哪个|怎么|什么|还是|那篇|这篇|文献|论文|文章|上回|上次|这次|当时|以前|之前|笔记|手记|手写|保存|记录|疑问|想起|想到|想要|觉得|自己|记号|标记|担心|怀疑|存疑|质疑|纠结|讨论|说过|原文|后来|记得|作者|提醒|帮忙|帮我|找到|记下|提到|写下|[我你它他的了过着吗呢哪啥那这给有请在么是]|[^\p{Script=Han}]/gu;

export type Terms = PhrasePlan & {
	literal: string[];
	hints: string[];
	codes: string[];
	names: string[];
	dois: string[];
	pmids: string[];
};

function words(value: string): string[] {
	const parts =
		value.match(/[a-z0-9]+(?:-[a-z0-9]+|\.(?=\d)[a-z0-9]+)*/g) ?? [];
	return parts
		.flatMap((word) =>
			/^[a-z]+(?:-[a-z]+)+$/.test(word)
				? [word, word.replaceAll("-", " "), ...word.split("-")]
				: [word],
		)
		.filter((word) => word.length >= 2 && !common.has(word));
}

function chinese(value: string) {
	const result = new Set<string>();
	for (const pattern of value.split(filler)) {
		if (pattern.length < 2) continue;
		if (pattern.length <= 8) result.add(pattern);
		for (let i = 0; i + 1 < pattern.length; i++)
			result.add(pattern.slice(i, i + 2));
		if (result.size >= 48) break;
	}
	return [...result].slice(0, 48);
}

export function domainHints(input: string, domain?: DomainId) {
	const { aliases, glossary } = profile(domain);
	const value = searchable(input);
	const tokens = ` ${value.replace(/[^a-z0-9-]+/g, " ")} `;
	const extra = new Set<string>();
	for (const [keys, suggestions] of aliases) {
		const zh = keys.split("|"),
			en = suggestions.toLowerCase().split("|");
		const chineseMatch = zh.some((v) => value.includes(v));
		if (chineseMatch) {
			for (const term of en) {
				extra.add(term);
				for (const word of words(term)) extra.add(word);
			}
		}
		if (chineseMatch || en.some((v) => tokens.includes(` ${v} `)))
			for (const term of zh) extra.add(term);
	}
	for (const [zh, en] of Object.entries(glossary)) {
		if (value.includes(zh))
			for (const word of words(en.toLowerCase())) extra.add(word);
		if (tokens.includes(` ${en.toLowerCase()} `)) extra.add(zh);
	}
	for (const word of relatedTerms(input, domain)) extra.add(word.toLowerCase());
	return [...extra].slice(0, 40);
}

// Comparisons may name several disjoint samples. Capitalised names inside
// the question are useful here even when they aren't all-caps study codes.
export function comparisonNames(input: string, scope: LexicalScope = {}) {
	if (
		!/比较|对比|各如何|各自|分别|两篇|\b(?:compare|contrast|versus|vs|differ|compared)\b/i.test(
			input,
		)
	)
		return [];
	const names = new Set(missingNamedTerms([], input, scope).map(searchable));
	for (const m of input.matchAll(/\b[A-Z][a-z]{2,}\b/g)) {
		const word = searchable(m[0]);
		if (m.index && !common.has(word)) names.add(word);
	}
	return names.size > 1 ? [...names] : [];
}

// Pasted titles often mention an endpoint or a receptor in passing. If
// enough independent words remain, keep the original broad ranking instead
// of making that one phrase a condition for every paper. Explicit choices
// and translated lookups still require a matching sense.
function searchPlan(input: string, expand: boolean, scope: LexicalScope) {
	const plan = phrasePlan(input, expand, scope);
	if (
		plan.selected ||
		(!plan.phrases.length && !plan.raw.length) ||
		/\p{Script=Han}/u.test(input)
	)
		return plan;
	const other = new Set(
		(plan.rest.match(/[a-z]{3,}/g) ?? []).filter(
			(word) => !common.has(word) && !plan.raw.includes(word.toUpperCase()),
		),
	);
	if (other.size < 4) return plan;
	return { ...plan, direct: [], phrases: [], raw: [] };
}

const doiPattern = /\b10\.\d{4,9}\/[a-z0-9._;()/:+-]+/gi;
const pmidPattern = /\b(?:pmid|pubmed)[\s:#]*(\d{1,12})\b/gi;
const barePmid = /^\d{5,12}$/;

export function studyCodes(text: string): string[] {
	const matches = text.matchAll(
		/\b(?:nct\d{8}|[a-z]{2,}[0-9]*-\d{3,}[a-z]?)\b/gi,
	);
	return [...matches]
		.filter((m) => completeName(text, m.index, m[0].length))
		.map((m) => m[0]);
}

/** Identifiers restrict the catalog. They need not be printed in the paper. */
export function passageQuery(topic: string) {
	const query = topic.normalize("NFKC").trim();
	if (barePmid.test(query)) return "";
	return query
		.replace(pmidPattern, " ")
		.replace(
			/\b(?:https?:\/\/(?:dx\.)?doi\.org\/|doi\s*:?\s*)(?=10\.\d{4,9}\/)/gi,
			" ",
		)
		.replace(doiPattern, " ")
		.trim();
}

export function terms(
	input: string,
	expand = true,
	scope: LexicalScope = {},
): Terms {
	const plan = searchPlan(input, expand, scope);
	const query = searchable(input.trim())
		.replace(/\b(?:(?:last|that|this) time|(?:i|we|you) mean)\b/g, " ")
		.replace(/我(?:当时|上次|上回|以前)?(?:在)?担心/g, " ");
	const dois = [...query.matchAll(doiPattern)].map((m) =>
		m[0].replace(/[.;,:]+$/, ""),
	);
	const pmids = barePmid.test(query)
		? [query]
		: [...query.matchAll(pmidPattern)].map((m) => m[1]);
	const codes = studyCodes(query);
	const named = new Set(missingNamedTerms([], input, scope).map(searchable));
	if (named.size)
		for (const name of comparisonNames(input, scope)) named.add(name);
	for (const id of codes) named.delete(id);
	if (plan.selected) named.delete(plan.selected.short.toLowerCase());
	const rest = plan.phrases.length ? plan.rest : query;
	const literal = new Set([
		...codes,
		...named,
		...plan.direct,
		...words(rest),
		...chinese(rest),
	]);
	const alternatives = expand
		? [...named].flatMap((name) =>
				!plan.raw.some((short) => short.toLowerCase() === name)
					? nameForms(name, scope)
					: [],
			)
		: [];
	const hints =
		expand && literal.size > 0
			? [
					...new Set([
						...plan.phrases.flatMap((p) => p.forms),
						...alternatives,
						...domainHints(rest, scope.domain),
					]),
				].filter((word) => !literal.has(word))
			: [];
	return {
		phrases: plan.phrases,
		raw: plan.raw,
		literal: [...literal].slice(0, 64),
		hints,
		codes,
		names: [...named, ...alternatives],
		dois,
		pmids,
	};
}

// Recheck explicit codes and names across the *selected text*. A term on
// another page of this PDF does not identify the excerpts being sent.
export function absentNames(
	input: string,
	texts: string[],
	scope: LexicalScope = {},
) {
	const query = terms(input, false, scope);
	const labels = new Map(
		missingNamedTerms([], input, scope).map((v) => [searchable(v), v]),
	);
	const content = texts.map(searchable);
	const missing: string[] = [];
	for (const name of new Set([...query.names, ...query.codes])) {
		const spelling = [name, ...nameForms(name, scope)];
		if (
			!content.some((text) =>
				spelling.some((word) => contains(text, word, word === name)),
			)
		)
			missing.push(labels.get(name) ?? name);
	}
	return missing;
}

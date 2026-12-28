import { completeName } from "../boundaries.ts";
import { glossary, missingNamedTerms, searchable } from "../evidence.ts";
import { relatedTerms } from "../related.ts";
import {
	contains,
	type LexicalScope,
	type PhrasePlan,
	phrasePlan,
} from "./phrases.ts";

export { contains };

// Retrieval cues only. The original question is never rewritten for the model.
const aliases: [string, string][] = [
	["表皮生长因子受体", "EGFR|epidermal growth factor receptor"],
	["非小细胞肺癌", "NSCLC|non-small cell lung cancer"],
	["耐药|抗药", "resistance|resistant"],
	["乳癌|乳腺癌", "breast cancer"],
	["免疫检查点", "checkpoint|PD-1|PD-L1"],
	["放射治疗", "radiotherapy|radiation"],
	["肿瘤|癌症", "cancer|oncology|tumor|tumour"],
	["影像|影像学", "imaging|radiology"],
	["中位生存期", "median survival"],
	["队列", "cohort|cohorts"],
	["病例报告", "case report|case reports"],
	["综述", "review|reviews"],
	["系统评价|系统综述", "systematic review|meta-analysis"],
	["检索式|检索策略|文献检索", "search strategy|literature search"],
	["检索|搜文献|搜索", "search|searched"],
	[
		"纳入排除|纳排|入选标准",
		"eligibility|inclusion criteria|exclusion criteria",
	],
	["数据集", "dataset|datasets"],
	["回归", "regression"],
	["变量", "covariates|variables"],
	["调查", "survey|surveys"],
	["失访", "lost to follow-up|attrition"],
	["样本|受试者", "sample|participants"],
	["访视", "visits|visit"],
	["症状负担", "symptom burden"],
	["疲乏|疲劳", "fatigue"],
	["再入院|重新住院", "readmission|rehospitalization"],
	["预康复|术前康复", "prehabilitation"],
	["生活质量|生活品质", "quality of life|QOL|HRQOL"],
	["照护者|照顾者|照料者|照看病人", "caregivers|caregiver"],
	["分数|计分|打分|得分", "score|scoring|scores"],
	["分量表|维度", "subscale|subscales|domains"],
	["恐惧|害怕", "fear"],
	["生存分析", "survival analysis"],
	["患者报告结局", "patient-reported outcomes|PROs"],
	["预测|预测模型", "prediction|predictive"],
	["外部验证", "external validation"],
	["年龄", "age"],
	["优点|优势|长处", "strength|strengths|advantages"],
	["局限性|不足|局限", "limitations|limitation"],
	["复发恐惧", "fear of cancer recurrence|FCR"],
	["时间负担", "time burden|time toxicity"],
];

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

// These are alternative spellings of the name itself. A related term such
// as "resistance" alone must not stand in for the requested EGFR paper.
const names: Record<string, string[]> = {
	egfr: ["表皮生长因子受体", "epidermal growth factor receptor"],
	nsclc: [
		"非小细胞肺癌",
		"non-small cell lung cancer",
		"non small cell lung cancer",
	],
	qol: ["生活质量", "生活品质", "quality of life", "quality-of-life"],
	hrqol: ["健康相关生活质量", "health-related quality of life"],
	orr: ["客观缓解率", "objective response rate"],
	pfs: ["无进展生存", "progression-free survival", "progression free survival"],
	rct: [
		"随机对照试验",
		"randomized controlled trial",
		"randomised controlled trial",
	],
};

function words(value: string): string[] {
	const parts = value.match(/[a-z0-9]+(?:-[a-z0-9]+)*/g) ?? [];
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

export function medicalHints(input: string) {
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
	for (const word of relatedTerms(input)) extra.add(word.toLowerCase());
	return [...extra].slice(0, 40);
}

// Comparisons may name several disjoint samples. Capitalised names inside
// the question are useful here even when they aren't all-caps study codes.
export function comparisonNames(input: string) {
	if (
		!/比较|对比|各如何|各自|分别|两篇|\b(?:compare|contrast|versus|vs|differ|compared)\b/i.test(
			input,
		)
	)
		return [];
	const names = new Set(missingNamedTerms([], input).map(searchable));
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
	const named = new Set(missingNamedTerms([], input).map(searchable));
	if (named.size) for (const name of comparisonNames(input)) named.add(name);
	for (const term of query.match(
		/\b(?:egfr|nsclc|her2|brca[12]?|braf|kras|pd-l1|pd-1)\b/g,
	) ?? [])
		named.add(term);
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
				Object.hasOwn(names, name) && !plan.raw.includes(name.toUpperCase())
					? names[name]
					: [],
			)
		: [];
	const hints =
		expand && literal.size > 0
			? [
					...new Set([
						...plan.phrases.flatMap((p) => p.forms),
						...alternatives,
						...medicalHints(rest),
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
export function absentNames(input: string, texts: string[]) {
	const query = terms(input, false);
	const labels = new Map(
		missingNamedTerms([], input).map((v) => [searchable(v), v]),
	);
	const content = texts.map(searchable);
	const missing: string[] = [];
	for (const name of new Set([...query.names, ...query.codes])) {
		const spelling = Object.hasOwn(names, name)
			? [name, ...names[name]]
			: [name];
		if (!content.some((text) => spelling.some((word) => contains(text, word))))
			missing.push(labels.get(name) ?? name);
	}
	return missing;
}

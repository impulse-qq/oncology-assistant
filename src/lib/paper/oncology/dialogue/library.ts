import { type DomainId, profile } from "../../domains.ts";
import type { PaperLibraryRow } from "../../types";
import {
	type PersonalTerm,
	shortForms,
	vocabulary,
} from "../knowledge/lexicon.ts";
import { catalogDay, type Shelf } from "./shelf.ts";
import { studyCodes } from "./terms.ts";

export type LibraryIntent =
	| { kind: "overview"; input: string }
	| { kind: "model"; topic: string }
	| { kind: "search"; input: string };

function requestedModel(query: string) {
	const zh = query.replace(/^(?:请)?(?:帮我|为我)?(?:开始)?/u, "");
	return (/^(?:语义建模|本体建模|建模|(?:构建|建立|生成|创建)(?:一个)?(?:知识图谱|本体|语义模型))(?:\s*[:：]\s*|\s+|$)(.*)$/u.exec(
		zh,
	) ??
		/^(?:为|给|针对|围绕|对|根据|基于|从)(.{1,240}?)(?:进行|做|的)?(?:语义建模|本体建模|(?:构建|创建|生成|建立)(?:知识图谱|本体|语义模型))$/u.exec(
			zh,
		) ??
		/^(?:构建|创建|生成|建立)\s*(.{1,240}?)\s*的(?:知识图谱|本体|语义模型)$/u.exec(
			zh,
		) ??
		/^(?:please )?(?:build (?:an? |the )?(?:ontology|knowledge graph|semantic model)|semantic model(?:ing)?)(?:\s*:\s*|\s+(?:for |of |from )?|$)(.*)$/i.exec(
			query,
		))?.[1].trim();
}

// Explicit commands only. Questions about a paper on semantic modeling,
// or summaries about a specific topic, must still reach ordinary search.
export function libraryIntent(
	input: string,
	action?: "overview" | "model",
): LibraryIntent {
	const query = input.trim().replace(/[。？！?!.\s]+$/u, "");
	const zh = query.replace(/\s/g, "");
	if (
		action === "overview" ||
		/^(?:请)?(?:帮我|为我)?(?:总结|概括|概览|统计|汇总|盘点|梳理)(?:一下|下)?(?:当前|本地|这个|我的|整个|全部)?的?(?:论文库|文献库|知识库)(?:概况|概览|情况)?$/u.test(
			zh,
		) ||
		/^(?:当前|本地|我的)?(?:论文库|文献库|知识库)(?:总结|概况|概览|统计|有多少篇(?:论文|文献)?)$/u.test(
			zh,
		) ||
		/^(?:please )?(?:summari[sz]e|give me (?:an overview|a summary) of|show an overview of) (?:my |the |this )?(?:current |local |entire )?(?:paper |research )?library$|^(?:paper )?library (?:overview|summary)$/i.test(
			query,
		)
	)
		return action === "model"
			? { kind: "model", topic: "" }
			: { kind: "overview", input: input.trim() };
	const topic =
		requestedModel(query) ?? (action === "model" ? query : undefined);
	if (topic !== undefined)
		return {
			kind: "model",
			topic:
				/^(?:(?:当前|我的)?(?:论文库|文献库)|(?:my |the )?(?:current )?library)$/i.test(
					topic,
				)
					? ""
					: topic,
		};
	return { kind: "search", input: input.trim() };
}

function frequent(values: Map<string, number>) {
	return [...values]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.slice(0, 5);
}

function labels(row: PaperLibraryRow) {
	return new Set(
		row.tags
			.map((tag) => (typeof tag === "string" ? tag : tag.name).trim())
			.filter(Boolean),
	);
}

// Base totals on the live catalog only. Unlinked PubMed hits and detached
// notes are also searchable in the reading desk, but are not library papers.
export function libraryOverview(
	shelf: Shelf,
	personal?: PersonalTerm[],
	domain?: DomainId,
) {
	const abbreviations = new Set(
		vocabulary(personal, domain).map((s) => s.short),
	);
	const topics = new Map<string, number>();
	const tags = new Map<string, number>(),
		venues = new Map<string, number>();
	let count = 0,
		pdf = 0,
		abstracts = 0,
		neither = 0;
	let earliest: number | undefined, latest: number | undefined;
	const recent: { ref: (typeof shelf.articles)[number]["ref"]; day: string }[] =
		[];
	for (const { row, ref } of shelf.articles) {
		if (!row) continue;
		count++;
		if (row.has_pdf) pdf++;
		if (row.abstract?.trim()) abstracts++;
		else if (!row.has_pdf) neither++;
		const year =
			row.year ?? Number(row.date?.match(/^\d{4}(?:-|$)/)?.[0].slice(0, 4));
		if (Number.isInteger(year) && year >= 1000 && year <= 9999) {
			earliest = Math.min(earliest ?? year, year);
			latest = Math.max(latest ?? year, year);
		}
		for (const tag of labels(row)) tags.set(tag, (tags.get(tag) ?? 0) + 1);
		// Report literal title matches per paper, without choosing a meaning
		// for an ambiguous abbreviation or treating a mention as a finding.
		const terms = new Set(
			profile(domain).clinical ? studyCodes(row.title) : [],
		);
		for (const [short] of shortForms(row.title))
			if (abbreviations.has(short)) terms.add(short);
		for (const term of terms) topics.set(term, (topics.get(term) ?? 0) + 1);
		const name = row.publication?.trim();
		if (name) venues.set(name, (venues.get(name) ?? 0) + 1);
		const day = catalogDay(row.added_at);
		if (day && (recent.length < 5 || day > recent[4].day)) {
			recent.push({ ref, day });
			recent.sort((a, b) => b.day.localeCompare(a.day));
			recent.length = Math.min(recent.length, 5);
		}
	}
	return {
		count,
		pdf,
		abstracts,
		neither,
		earliest,
		latest,
		tags: frequent(tags),
		venues: frequent(venues),
		topics: frequent(topics),
		recent,
	};
}

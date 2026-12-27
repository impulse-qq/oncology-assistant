import {
	builtins,
	definitionAt,
	fold,
	shortForms,
	spellings,
} from "../lexicon.ts";
import { hasName } from "./catalog.ts";
import type {
	Category,
	Fact,
	Packet,
	Proposal,
	Reply,
	Unit,
} from "./contract.ts";

// These propose reviewable hypotheses. A mention of a registration number
// is always weaker than an analysis of a study.
export const exclude =
	/未(?:被|实际|正式|直接)?(?:纳入|入组|研究|采用|评价|评估|使用|包含)|(?:未|没有)对[^，。！？；\n]{1,44}(?:进行)?(?:评估|评价|研究|测试)|排除在|没有(?:实际|正式)?(?:评估|纳入|研究|测试|使用)|不(?:包含|包括|纳入)|\b(?:excluded|(?:not|never|(?:did|is|was|were|has|have)n['’]t) (?:(?:actually|formally|directly|been) ){0,2}(?:include[ds]?|studied|evaluate[ds]?|assess(?:ed)?|administer(?:ed)?|given|receive[ds]?|test(?:ed)?|compare[ds]?))\b/i;
export const background =
	/背景|既往(?:文献|研究)|参考文献|\b(?:background|references?|previous(?:ly)?|prior studies|cited)\b/i;
export const planned =
	/计划|拟(?:将|用|对|纳入|进行)|将(?:在|对|于|进行|评估)|预计|方案设计|\b(?:protocol|proposed|planned|will|would|intends?|aims? to|is designed to|ongoing)\b/i;
export const evaluated =
	/(?:实际)?(?:比较了|评估了?|评价了?|使用了|测试了|接受了)|\b(?:evaluated|tested|compared|received|administered|assigned to)\b/i;
export const includes =
	/包括|包含|纳入研究|\b(?:included?|includes|comprises|comprised)\b/i;
export const missed =
	/未(?:能)?(?:达到|达成|满足)(?:预设(?:的)?)?(?:主要|首要|主)(?:研究)?终点|(?:主要|首要|主)终点.{0,10}未(?:达|满足)|\b(?:did not meet|failed to meet|missed) (?:its |the |our )?(?:prespecified )?primary (?:end ?point|objective)|primary end ?point (?:was )?not met\b/i;
export const ended =
	/项目.{0,32}(?:已(?:经)?(?:正式)?终止|宣布终止)|(?:已终止|终止了)项目|\b(?:project|program)\b.{0,30}\b(?:was |has been )terminated\b/i;
export const reporting =
	/(?:本|该)(?:文|研究|试验|分析).{0,32}(?:报告|分析|结果)|(?:亚组分析|二次分析|随访结果|主要结果)|\b(?:we (?:report|analyzed|analysed|present)|(?:primary|secondary|subgroup|interim|final) (?:analysis|results)|results (?:from|of)|follow.up analysis)\b/i;

export function sentences(text: string) {
	const rows: { start: number; span: string }[] = [];
	for (const m of text.matchAll(
		/[^。！？!?\n]+?(?:[。！？!?\n]|\.(?=\s|$)|$)/gu,
	)) {
		const span = m[0].trim();
		if (span.length >= 2)
			rows.push({ start: m.index + m[0].indexOf(span), span });
	}
	return rows;
}

const interventionPrefix =
	/(?:药物|用药|干预|评估了?|评价了?|接受了?|drug|intervention|evaluated|received)\s*$/im;
const identifiers = /\b[A-Z][A-Z0-9]{0,11}-[A-Z0-9]*\d[A-Z0-9]*\b/g;
function contexts(text: string, name: string) {
	return text
		.split(name)
		.slice(0, -1)
		.map((t) => t.slice(-26))
		.join("\n");
}

function draft(text: string, span: string): Proposal[] {
	const rows: Proposal[] = [];
	for (const m of shortForms(span)) {
		const found = definitionAt(fold(span), m.index, m[0]);
		if (
			!found ||
			found.length > 160 ||
			builtins.some(
				(s) => s.short === m[0] && spellings(s).includes(found.toLowerCase()),
			)
		)
			continue;
		// Preserve hyphens in the evidence. The normalized form is for
		// discovery only and may have a different UTF-16 length.
		const alias = span.match(
			new RegExp(
				found.split(" ").join("[ ‐‑‒–—−-]+") +
					"(?=\\s*[\\[(]" +
					m[0] +
					"[\\])])",
			),
		)?.[0];
		if (alias && alias.length <= 160)
			rows.push({ kind: "concept", type: "Term", name: m[0], alias, span });
	}
	for (const m of span.matchAll(identifiers)) {
		const name = m[0];
		if (!hasName(span, name)) continue;
		const left = contexts(text, name);
		let type: Category = "Term";
		if (
			/(?:研究|试验|trial|study)\s*$/im.test(left) ||
			/^(?:ST|TRIAL|STUDY)-/.test(name) ||
			/^(?:\s+|,\s+(?:an? )?(?:phase [iIvV1-4]+ )?(?:\w+ )?)\b(?:trial|study)\b/i.test(
				span.slice(m.index + name.length),
			)
		)
			type = "Study";
		else if (
			/项目\s*$/im.test(left) ||
			(/(?:project|program)\s*$/im.test(left) &&
				(/^\s+(?:includes|contains|consists of|encompasses)\b/i.test(
					span.slice(m.index + name.length),
				) ||
					ended.test(span)))
		)
			type = "Project";
		else if (
			interventionPrefix.test(left) ||
			(exclude.test(span) &&
				[...text.matchAll(identifiers)].some(
					(other) =>
						other[0] !== name &&
						other[0].split("-")[0] === name.split("-")[0] &&
						interventionPrefix.test(contexts(text, other[0])),
				))
		)
			type = "Intervention";
		rows.push({ kind: "concept", type, name, span });
	}
	// Seed additional local relationship vocabulary from a literal cue.
	for (const [pattern, from, to] of [
		[/入组人群|纳入人群|enrolled population/i, "Study", "Population"],
		[/评估终点|主要终点为|primary endpoint was/i, "Study", "Endpoint"],
	] as const) {
		const name = span.match(pattern)?.[0];
		if (name) rows.push({ kind: "predicate", from, to, name, span });
	}
	return rows;
}

function facts(p: Packet, u: Unit, span: string) {
	const nodes = p.nodes.filter((n) =>
		n.type === "Report" ? n.id === u.doc : hasName(span, n.name),
	);
	const studies = nodes.filter((n) => n.type === "Study");
	const proposals: Fact[] = [];
	function add(subject: string, predicate: string, object: string) {
		proposals.push({ kind: "fact", subject, predicate, object, span });
	}
	for (const study of studies) {
		add(u.doc, "MENTIONS", study.id);
		if (reporting.test(span)) {
			const role = /亚组|\bsubgroup\b/i.test(span)
				? "subgroup"
				: /二次分析|\bsecondary analysis\b/i.test(span)
					? "secondary"
					: /随访|follow.up/i.test(span)
						? "followup"
						: /主要结果|\bprimary (?:analysis|results)\b/i.test(span)
							? "primary"
							: "other";
			proposals.push({
				kind: "fact",
				subject: u.doc,
				predicate: "REPORTS",
				object: study.id,
				role,
				span,
			});
		}
		if (missed.test(span)) add(study.id, "PRIMARY_RESULT", "MISSED");
		for (const target of nodes) {
			if (target.type === "Project" && includes.test(span))
				add(target.id, "INCLUDES", study.id);
			if (
				target.type === "Intervention" &&
				(evaluated.test(span) || exclude.test(span))
			)
				add(study.id, "EVALUATED", target.id);
		}
	}
	for (const project of nodes.filter((n) => n.type === "Project")) {
		if (ended.test(span)) add(project.id, "PROJECT_STATUS", "TERMINATED");
	}
	for (const shape of p.shapes.filter(
		(s) => /^R\d+$/.test(s.id) && hasName(span, s.name),
	)) {
		for (const from of nodes.filter((n) => n.type === shape.from))
			for (const to of nodes.filter(
				(n) => n.type === shape.to && n.id !== from.id,
			))
				add(from.id, shape.id, to.id);
	}
	return proposals;
}

export function rules(p: Packet): Reply {
	const { version, task, release } = p;
	return {
		version,
		task,
		release,
		units: p.units.map((u) => {
			const rows = new Map<string, Proposal>();
			for (const { span } of sentences(u.text)) {
				for (const row of task === "catalog"
					? draft(u.text, span)
					: facts(p, u, span)) {
					const key = JSON.stringify(
						row.kind === "fact" && row.predicate !== "MENTIONS"
							? row
							: { ...row, span: "" },
					);
					if (!rows.has(key)) rows.set(key, row);
				}
			}
			return { id: u.id, complete: true, rows: [...rows.values()] };
		}),
	};
}

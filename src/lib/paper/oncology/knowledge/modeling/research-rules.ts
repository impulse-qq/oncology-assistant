import { type DomainId, domainIds, profile } from "../../../domains.ts";
import { completeName } from "../../boundaries.ts";
import type { Category, Definition, Fact, Packet } from "./contract.ts";

// These patterns are shipped with the application. Only the two explicit,
// continuous names in a match are eligible. No sentence-wide cross product.
const identifier = "[A-Z][A-Za-z0-9]{0,48}(?:[-.][A-Za-z0-9]{1,24}){0,3}";
const metric = `(?:${identifier}|accuracy|perplexity|precision|recall|latency|throughput|准确率|召回率|困惑度|精确率)`;
const generic =
	/^(?:We|They|It|This|That|The|Our|An?|Model|Models|Data|Dataset|Metrics?|Methods?|System|Baseline|Task|Study|Experiment|Table|Figure|However|Using|These|Those)$/;
type Cue = { id: string; from: Category; to: Category; pattern: RegExp };
const rules = new Map<DomainId, Cue[]>();
for (const id of domainIds) {
	const domain = profile(id);
	if (domain.clinical) continue;
	const cues: Cue[] = [];
	for (const { id, from, to, patterns } of domain.relations) {
		const source = domain.categories.find((t) => t === from);
		const target = domain.categories.find((t) => t === to);
		if (!source || !target || !patterns?.length)
			throw Error("Missing typed relationship rule");
		for (const pattern of patterns) {
			if (pattern.split("$S").length !== 2 || pattern.split("$O").length !== 2)
				throw Error("Each relation needs one subject and one object");
			const code = pattern
				.replace("$S", `(?<subject>${identifier})`)
				.replace("$O", `(?<object>${to === "Metric" ? metric : identifier})`);
			cues.push({
				id,
				from: source,
				to: target,
				pattern: new RegExp(code, "dgu"),
			});
		}
	}
	rules.set(id, cues);
}

export function* relationsIn(domain: DomainId, span: string) {
	for (const cue of rules.get(domain) ?? []) {
		for (const match of span.matchAll(cue.pattern)) {
			const { subject, object } = match.groups ?? {};
			if (
				!subject ||
				!object ||
				subject === object ||
				generic.test(subject) ||
				generic.test(object)
			)
				continue;
			const positions = match.indices?.groups;
			if (
				!positions ||
				!completeName(span, positions.subject[0], subject.length) ||
				!completeName(span, positions.object[0], object.length)
			)
				continue;
			// “uses Corpus-A dataset” defines a dataset, not a second method.
			if (
				cue.id === "USES_METHOD" &&
				/^\s*(?:dataset\b|数据集)/i.test(
					span.slice(match.index + match[0].length),
				)
			)
				continue;
			yield { ...cue, subject, object };
		}
	}
}

export function researchDraft(domain: DomainId, span: string): Definition[] {
	const rows: Definition[] = [];
	for (const match of relationsIn(domain, span)) {
		rows.push({ kind: "concept", type: match.from, name: match.subject, span });
		rows.push({ kind: "concept", type: match.to, name: match.object, span });
	}
	return rows;
}

export function researchFacts(p: Packet, span: string): Fact[] {
	const rows: Fact[] = [];
	if (!p.domain) return rows;
	for (const match of relationsIn(p.domain, span)) {
		const subject = p.nodes.find(
			(n) => n.name === match.subject && n.type === match.from,
		);
		const object = p.nodes.find(
			(n) => n.name === match.object && n.type === match.to,
		);
		if (subject && object)
			rows.push({
				kind: "fact",
				subject: subject.id,
				predicate: match.id,
				object: object.id,
				span,
			});
	}
	return rows;
}

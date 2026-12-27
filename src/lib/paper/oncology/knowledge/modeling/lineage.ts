import { type Source, sourceKey } from "../../dialogue/notebook.ts";
import type { Relation } from "../relations.ts";
import type { Research } from "../state.ts";
import { definitions } from "./catalog.ts";
import {
	accepted,
	type Candidate,
	instructions,
	parser,
	policy,
	type Run,
	sourceAt,
} from "./contract.ts";

// A fact only relies on symbols it actually uses. A neighboring definition
// in the same model call is not a dependency of every result in that call.
export function uses(run: Run, c: Candidate) {
	const r = c.row;
	if (r.kind !== "fact") return [];
	const used = new Set([r.subject, r.predicate, r.object]);
	return run.plan.bindings.filter((b) => used.has(b.symbol));
}
export function lineage(data: Research) {
	const active = new Map(definitions(data).map((d) => [d.candidate.id, d]));
	const facts = new Map<string, { run: Run; candidate: Candidate }>();
	for (const run of data.extractions ?? []) {
		const { plan } = run;
		if (
			run.status !== "complete" ||
			run.closed ||
			plan.policy !== policy ||
			plan.parser !== parser ||
			plan.prompt !== instructions
		)
			continue;
		for (const candidate of run.candidates)
			if (
				accepted(candidate) &&
				candidate.row.kind === "fact" &&
				(run.engine !== "worker" || candidate.team?.approved)
			)
				facts.set(candidate.id, { run, candidate });
	}
	function supporting(run: Run, c: Candidate) {
		const sources: Source[] = [];
		for (const b of uses(run, c)) {
			const d = active.get(b.candidate);
			if (!d) return;
			const symbol =
				d.row.kind === "concept"
					? run.plan.nodes.find((n) => n.id === b.symbol)
					: run.plan.shapes.find((p) => p.id === b.symbol);
			if (!symbol || d.row.name !== symbol.name) return;
			if (
				d.row.kind === "concept"
					? !("type" in symbol) || symbol.type !== d.row.type
					: !("from" in symbol) ||
						d.row.from !== symbol.from ||
						d.row.to !== symbol.to
			)
				return;
			sources.push(d.source);
		}
		return sources;
	}
	function evidence(link: Relation) {
		if (!link.candidate) return link.evidence;
		const fact = facts.get(link.candidate);
		if (!fact) return;
		const { run, candidate } = fact;
		const r = candidate.row;
		if (
			r.kind !== "fact" ||
			r.predicate !== link.kind ||
			r.role !== link.role ||
			JSON.stringify(link.analysis) !== JSON.stringify(r.analysis) ||
			candidate.reviews[0]?.link !== link.id ||
			link.evidence.length !== 1
		)
			return;
		const source = sourceAt(run.plan, candidate.unit);
		const study = run.plan.nodes.find((n) => n.id === r.object);
		if (
			!source ||
			sourceKey(link.evidence[0]) !== sourceKey(source) ||
			!source.quote.includes(r.span) ||
			study?.type !== "Study" ||
			study.name !== link.study
		)
			return;
		const required = supporting(run, candidate);
		if (
			!required ||
			(!/^NCT\d{8}$/.test(study.name) &&
				!run.plan.bindings.some((b) => b.symbol === study.id))
		)
			return;
		return [source, ...required];
	}
	return { evidence, supporting, facts };
}

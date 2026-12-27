import { refKey } from "../../dialogue/notebook.ts";
import { signature } from "./catalog.ts";
import { type Candidate, type Run, sourceAt } from "./contract.ts";

// Local anonymized symbols (D1, E2, R1) can change with batch order.
// Resolve them back to their actual documents and approved definitions.
function identity(run: Run, c: Candidate) {
	const { plan } = run;
	const s = sourceAt(plan, c.unit),
		r = c.row;
	function resolve(id: string) {
		if (/^D\d+$/.test(id)) return ["Report", refKey(s.ref)];
		const binding = plan.bindings.find((b) => b.symbol === id);
		if (binding) return ["definition", binding.candidate];
		const node = plan.nodes.find((n) => n.id === id);
		return node ? [node.type, node.name] : id;
	}
	return JSON.stringify([
		plan.policy,
		plan.parser,
		refKey(s.ref),
		s.page,
		!!s.ocr,
		s.pageHash,
		c.start ?? s.quote,
		c.end,
		r.span,
		r.kind === "fact"
			? [
					resolve(r.subject),
					resolve(r.predicate),
					resolve(r.object),
					r.role,
					r.analysis,
				]
			: signature(r),
	]);
}

// Rule windows can overlap on a page. Keep one review per located claim.
// External replies must retain the exact order and count of their units.
export function distinctRules(run: Run, candidates: Candidate[]) {
	const seen = new Set<string>();
	return candidates.filter((c) => {
		if (c.start === undefined || c.end === undefined) return true;
		const key = JSON.stringify([identity(run, c), c.gate, c.reason]);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

export function previousDecisions(rows: Run[]) {
	const index = new Map<string, { record: Run; prior: Candidate }>();
	for (const record of rows)
		for (const prior of record.candidates) {
			if (prior.reviews.length) {
				const key = identity(record, prior);
				if (!index.has(key)) index.set(key, { record, prior });
			}
		}
	return (run: Run, c: Candidate) =>
		!c.reviews.length && index.size ? index.get(identity(run, c)) : undefined;
}

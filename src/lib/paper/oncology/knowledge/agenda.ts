import { profile } from "../../domains.ts";
import type { Question } from "../dialogue/notebook.ts";
import { currentPolicy, type Run } from "./modeling/contract.ts";
import { previousDecisions } from "./modeling/repeats.ts";
import type { Research } from "./state.ts";

export function reviewQueue(records: Run[]) {
	const prior = previousDecisions(records);
	const pending = (record: Run) =>
		record.closed || record.status !== "complete" || !currentPolicy(record.plan)
			? 0
			: record.candidates.filter((c) => !c.reviews.length && !prior(record, c))
					.length;
	return { prior, pending };
}

export function workload(data?: Research) {
	const runs = data?.extractions ?? [];
	const { pending } = reviewQueue(runs);
	let unchecked = 0,
		unresolved = 0,
		withdrawals = 0,
		receipts = 0;
	for (const r of runs) {
		if (!r.closed && r.status !== "complete" && r.status !== "empty")
			unresolved++;
		unchecked += pending(r);
	}
	for (const receipt of profile(data?.domain).clinical
		? (data?.shares ?? [])
		: []) {
		if (receipt.phase === "retract") withdrawals++;
		else if (receipt.phase === "checking" || receipt.phase === "waiting")
			receipts++;
	}
	const tracked = new Set(
		data?.tracking?.filter((t) => t.watch).map((t) => t.id),
	);
	return { unchecked, unresolved, withdrawals, receipts, tracked };
}

// Match private question records locally. A DOI or a phrase from a cited
// title can retrieve a question even when its subject has a different title.
export function recalled(questions: Question[], query: string) {
	const text = query.trim().normalize("NFKC").toLowerCase();
	if (!text) return questions;
	const hit = (v?: string | null) =>
		v?.normalize("NFKC").toLowerCase().includes(text);
	return questions.filter(
		(q) =>
			[q.text, q.next, q.claim, q.reflection, q.asked, q.updated].some(hit) ||
			[q.subject, ...q.sources.map((s) => s.ref)].some((ref) =>
				[ref.title, ref.pmid, ref.doi].some(hit),
			),
	);
}

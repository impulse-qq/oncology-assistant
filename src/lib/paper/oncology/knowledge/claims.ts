import { profile } from "../../domains.ts";
import { fold } from "./lexicon.ts";
import { hasName } from "./modeling/catalog.ts";
import { type Entity, matchingSteps, type Step } from "./modeling/query.ts";
import type { LibraryAccess } from "./modeling/workflow.ts";
import type { Research } from "./state.ts";

// Project a claim from the live review, never persist a second approval.
// Keep the original passage and plan release even when a fusion changes labels.
function projectClaim({ record, candidate, row, from, to, source }: Step) {
	return {
		id: candidate.id,
		runId: record.id,
		release: record.plan.release,
		approvedAt: candidate.reviews[0].at,
		subject: from,
		predicate: row.predicate,
		predicateName: record.plan.shapes.find((s) => s.id === row.predicate)?.name,
		object: to,
		role: row.role,
		analysis: row.analysis,
		span: row.span,
		source,
	};
}

export type Claim = ReturnType<typeof projectClaim>;
export type ClaimResult = {
	claims: Claim[];
	partial: boolean;
	unchecked: number;
};

export async function lookupClaims(
	access: LibraryAccess,
	data: Research,
	question: string,
): Promise<ClaimResult | undefined> {
	access.signal.throwIfAborted();
	const query = fold(question).trim().toLowerCase();
	if (!query || !data.extractions?.length) return;
	const cache = new Map<Entity, boolean>();
	function matches(entity: Entity) {
		if (entity.type === "Status" || entity.type === "Result") return false;
		const known = cache.get(entity);
		if (known !== undefined) return known;
		const hit = [entity.name, ...(entity.aliases ?? [])].some((label) => {
			const name = fold(label).trim().toLowerCase();
			return query === name || (name.length >= 2 && hasName(query, name));
		});
		cache.set(entity, hit);
		return hit;
	}
	// Hints only reorder reviewed relations. They cannot create a new one.
	const preferred = profile(data.domain).queryHints.find((h) =>
		h.test.test(query),
	)?.id;
	const result = await matchingSteps(
		access,
		data,
		matches,
		({ row, from, to }) =>
			Number(row.predicate === preferred) * 4 +
			Number(matches(from)) +
			Number(matches(to)),
	);
	if (!result) return;
	return {
		claims: result.steps.map(projectClaim),
		partial: result.partial,
		unchecked: result.unchecked,
	};
}

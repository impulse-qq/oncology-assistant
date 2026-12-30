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

// Hints only reorder existing relations. They cannot create or approve one.
function preferredRelation(query: string) {
	if (/终点|结果|疗效|\b(?:end ?points?|results?|outcomes?)\b/u.test(query))
		return "PRIMARY_RESULT";
	if (
		/评估|干预|药物|治疗|\b(?:evaluated|tested|interventions?|drugs?|treatments?)\b/u.test(
			query,
		)
	)
		return "EVALUATED";
	if (/包含|包括|\b(?:includes?|included|comprises?)\b/u.test(query))
		return "INCLUDES";
	if (/项目状态|终止|\b(?:status|terminated)\b/u.test(query))
		return "PROJECT_STATUS";
	if (/报告|\breports?\b/u.test(query)) return "REPORTS";
	if (/提及|\bmentions?\b/u.test(query)) return "MENTIONS";
}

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
	const preferred = preferredRelation(query);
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

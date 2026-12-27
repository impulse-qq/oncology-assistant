import { type PaperRef, refKey } from "../dialogue/notebook.ts";
import { canDependOn, type Relation } from "./relations.ts";

export const fields = [
	"population",
	"analysisSet",
	"denominator",
	"unit",
	"arm",
	"comparison",
	"timepoint",
	"endpoint",
] as const;

// Keep independent analyses selectable. Never combine a denominator from
// one arm with a population or a follow-up time from another record.
export function reportPairs(
	verified: Relation[],
	subject: PaperRef,
	related: PaperRef,
) {
	const a = refKey(subject),
		b = refKey(related);
	if (a === b) return [];
	const matches = new Map<string, { first: Relation[]; second: Relation[] }>();
	for (const link of verified) {
		if (!canDependOn(link) || link.kind !== "REPORTS" || !link.study) continue;
		const key = refKey(link.from);
		if (key !== a && key !== b) continue;
		const group = matches.get(link.study) ?? { first: [], second: [] };
		(key === a ? group.first : group.second).push(link);
		matches.set(link.study, group);
	}
	return [...matches].flatMap(([study, group]) =>
		group.first.length && group.second.length ? [{ study, ...group }] : [],
	);
}
export function compare(first: Relation, second: Relation) {
	return fields.map((key) => {
		const a = first.analysis?.[key],
			b = second.analysis?.[key];
		const status =
			!a || !b
				? ("partial" as const)
				: a === b
					? ("same" as const)
					: ("different" as const);
		return { key, a, b, status };
	});
}

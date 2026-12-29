import { refKey } from "../../dialogue/notebook.ts";
import type { Research } from "../state.ts";
import { definitions } from "./catalog.ts";
import { sourceAt } from "./contract.ts";
import { type Fusion, fusionSchema } from "./fusion-contract.ts";
import { type Concept, fusionIndex, labels } from "./fusion-index.ts";
import { verifyGraph } from "./query.ts";
import type { LibraryAccess } from "./workflow.ts";

export type { Concept, Fusion };
export type FusionPair = {
	left: Concept;
	right: Concept;
	leftGroup: Concept[];
	rightGroup: Concept[];
	match: "name" | "alias";
};

// A retired definition can still be inspected from the decision log. Keep
// these references completely separate from candidates eligible for joining.
function historical(data: Research, index: ReturnType<typeof fusionIndex>) {
	const archived = new Map<string, Concept>();
	const missing = new Set(
		data.fusions
			?.flatMap((f) => [f.left, f.right])
			.filter((id) => !index.concepts.has(id)),
	);
	for (const record of data.extractions ?? []) {
		if (!missing.size) break;
		if (record.plan.task !== "catalog") continue;
		for (const candidate of record.candidates) {
			const row = candidate.row;
			if (row.kind !== "concept" || !missing.delete(candidate.id)) continue;
			archived.set(candidate.id, {
				candidate,
				record,
				row,
				source: sourceAt(record.plan, candidate.unit),
			});
		}
	}
	return (data.fusions ?? [])
		.map((fusion) => ({
			fusion,
			left: index.concepts.get(fusion.left) ?? archived.get(fusion.left),
			right: index.concepts.get(fusion.right) ?? archived.get(fusion.right),
			active: index.active.has(fusion.id),
		}))
		.reverse();
}

export function fusionReview(data: Research) {
	const index = fusionIndex(definitions(data), data.fusions);
	const history = historical(data, index);
	const suggestions: FusionPair[] = [];
	const seen = new Set<string>();
	const byLabel = new Map<string, Map<string, Concept[]>>();
	// Never compare a large accepted group or a paper with many repeated
	// definitions against itself. One suggestion per pair of identities.
	for (const right of index.concepts.values()) {
		const group = index.groups.get(right.candidate.id)?.members;
		if (!group) continue;
		const partition =
			group.length > 1 ? group[0].candidate.id : refKey(right.source.ref);
		for (const label of labels(right)) {
			const key = JSON.stringify([right.row.type, label]);
			const partitions = byLabel.get(key) ?? new Map<string, Concept[]>();
			for (const [other, earlier] of partitions) {
				if (other === partition) continue;
				for (const left of earlier) {
					const leftGroup = index.groups.get(left.candidate.id)?.members;
					if (!leftGroup) continue;
					const identity = [leftGroup[0].candidate.id, group[0].candidate.id]
						.sort()
						.join(":");
					if (seen.has(identity)) {
						if (leftGroup.length > 1) break;
						continue;
					}
					const match = index.pair(left, right);
					if (!match) continue;
					if (suggestions.length >= 200)
						return { history, suggestions, partial: true };
					seen.add(identity);
					suggestions.push({
						left,
						right,
						leftGroup,
						rightGroup: group,
						match: match.kind,
					});
					// Once two confirmed groups match, their remaining pairs all
					// describe the same suggestion.
					if (leftGroup.length > 1) break;
				}
			}
			const earlier = partitions.get(partition) ?? [];
			earlier.push(right);
			partitions.set(partition, earlier);
			byLabel.set(key, partitions);
		}
	}
	return { history, suggestions, partial: false };
}

async function decidePair(
	access: LibraryAccess,
	data: Research,
	left: string,
	right: string,
	reason: string,
	action: Fusion["action"],
) {
	const index = fusionIndex(definitions(data), data.fusions);
	const a = index.concepts.get(left),
		b = index.concepts.get(right);
	const pair = a && b && index.pair(a, b);
	if (!pair) throw Error("Unavailable entity pair");
	const fusion = fusionSchema.parse({
		id: crypto.randomUUID(),
		action,
		left,
		right,
		at: new Date().toISOString(),
		reason,
	});
	const members = [...pair.a.members, ...pair.b.members];
	const checked = await verifyGraph(access, members, []);
	if (checked.entries.length !== members.length)
		throw Error("Changed entity evidence");
	return { ...data, fusions: [...(data.fusions ?? []), fusion] };
}

export function mergeConcepts(
	access: LibraryAccess,
	data: Research,
	left: string,
	right: string,
	reason: string,
): Promise<Research> {
	return decidePair(access, data, left, right, reason, "merge");
}

export function separateConcepts(
	access: LibraryAccess,
	data: Research,
	left: string,
	right: string,
	reason: string,
): Promise<Research> {
	return decidePair(access, data, left, right, reason, "separate");
}

export function undoFusion(
	data: Research,
	id: string,
	reason: string,
): Research {
	const original = data.fusions?.find((f) => f.id === id);
	if (!original || original.retired) throw Error("Unavailable decision");
	const retired = fusionSchema.parse({
		...original,
		retired: { at: new Date().toISOString(), reason },
	});
	return {
		...data,
		fusions: data.fusions?.map((f) => (f === original ? retired : f)),
	};
}

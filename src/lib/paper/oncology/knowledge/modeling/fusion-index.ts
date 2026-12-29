import { refKey } from "../../dialogue/notebook.ts";
import { fold } from "../lexicon.ts";
import type { definitions } from "./catalog.ts";
import type { Fusion } from "./fusion-contract.ts";

type Entry = ReturnType<typeof definitions>[number];
export type Concept = Entry & {
	row: Extract<Entry["row"], { kind: "concept" }>;
};

function normalize(text: string) {
	return fold(text).trim().toLowerCase();
}

// Neither a registration number nor a bare abbreviation can establish
// equivalence. A short form can still match via its spelled-out meaning.
export function labels({ row }: Concept) {
	const names = row.alias ? [row.name, row.alias] : [row.name];
	if (names.some((s) => /nct[\s-]*\d/.test(normalize(s)))) return [];
	return [
		...new Set(
			names
				.filter((s) => !/^[A-Z]{1,8}$/.test(fold(s)))
				.map(normalize)
				.filter((s) => s.length > 1),
		),
	];
}

function match(left: Concept, right: Concept) {
	if (left.row.type !== right.row.type) return;
	const a = left.source.ref,
		b = right.source.ref;
	if (
		refKey(a) === refKey(b) ||
		(a.pmid && a.pmid === b.pmid) ||
		(a.doi && a.doi.toLowerCase() === b.doi?.toLowerCase())
	)
		return;
	const names = labels(right);
	if (!labels(left).some((name) => names.includes(name))) return;
	return normalize(left.row.name) === normalize(right.row.name)
		? "name"
		: "alias";
}

type Group = {
	members: Concept[];
	meanings: Map<string, string>;
	blocked: Set<string>;
	order: number;
};
function compatible(a: Group, b: Group) {
	if (a === b) return false;
	const [small, large] = a.members.length <= b.members.length ? [a, b] : [b, a];
	for (const member of small.members)
		if (large.blocked.has(member.candidate.id)) return false;
	for (const [name, meaning] of small.meanings) {
		const other = large.meanings.get(name);
		if (other && meaning !== other) return false;
	}
	return true;
}

// Rebuild identities from live definitions. Never rewrite a plan binding.
// Removing a definition also removes any path through it, including bridges.
export function fusionIndex(entries: Entry[], decisions: Fusion[] = []) {
	const concepts = new Map<string, Concept>();
	const groups = new Map<string, Group>();
	const active = new Set<string>();
	for (const d of entries) {
		const { row } = d;
		if (row.kind !== "concept") continue;
		const item = { ...d, row };
		concepts.set(d.candidate.id, item);
		const meanings = new Map<string, string>();
		if (row.alias) meanings.set(normalize(row.name), normalize(row.alias));
		groups.set(d.candidate.id, {
			members: [item],
			meanings,
			blocked: new Set(),
			order: Infinity,
		});
	}
	function pair(left: Concept, right: Concept) {
		const a = groups.get(left.candidate.id);
		const b = groups.get(right.candidate.id);
		if (!a || !b || a === b) return;
		const kind = match(left, right);
		if (kind && compatible(a, b)) return { a, b, kind } as const;
	}
	// Explicit separation always wins, even in an inconsistent backup.
	for (const f of decisions) {
		if (f.retired || f.action !== "separate") continue;
		const a = groups.get(f.left),
			b = groups.get(f.right);
		if (!a || !b) continue;
		a.blocked.add(f.right);
		b.blocked.add(f.left);
		active.add(f.id);
	}
	// Decisions are appended in order. The earliest confirmed group's first
	// label stays canonical, even if subsequent decisions reverse the sides.
	for (const [index, f] of decisions.entries()) {
		if (f.retired || f.action !== "merge") continue;
		const left = concepts.get(f.left),
			right = concepts.get(f.right);
		if (!left || !right) continue;
		const joined = pair(left, right);
		if (!joined) continue;
		const { a, b } = joined;
		const [target, other] =
			a.members.length >= b.members.length ? [a, b] : [b, a];
		const primary = other.order < target.order ? target.members.length : 0;
		target.order = Math.min(index, target.order, other.order);
		for (const item of other.members) {
			groups.set(item.candidate.id, target);
			target.members.push(item);
		}
		if (primary) {
			const first = target.members[primary];
			target.members[primary] = target.members[0];
			target.members[0] = first;
		}
		for (const [key, value] of other.meanings) target.meanings.set(key, value);
		for (const id of other.blocked) target.blocked.add(id);
		active.add(f.id);
	}
	return { concepts, groups, active, pair };
}

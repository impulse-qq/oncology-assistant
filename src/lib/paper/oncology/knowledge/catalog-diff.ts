import type { Question } from "../dialogue/notebook.ts";
import { refKey } from "../dialogue/notebook.ts";
import type { Shelf } from "../dialogue/shelf.ts";
import { pmid } from "./connections.ts";
import type { RegistryRole, Snapshot } from "./directory.ts";

type Entry = {
	study: string;
	pmid: string;
	role: RegistryRole | "index";
	added: boolean;
};
type Directory = Snapshot["directory"];
function rows(data: Directory) {
	const all = new Set<string>();
	for (const [study, id, role] of data.registry)
		all.add(`${study}/${id}/${role}`);
	for (const [id, study] of data.index) all.add(`${study}/${id}/index`);
	return all;
}

// A directory can change the status of a discovery lead. It cannot change
// the evidence or a personal review. Show the likely impact before switching.
export function catalogDiff(
	before: Snapshot,
	after: Snapshot,
	shelf: Shelf,
	all: Question[],
) {
	const a = before.directory,
		b = after.directory;
	const prior = new Map(a.studies),
		next = new Map(b.studies);
	const changed = new Set(
		[...prior.keys(), ...next.keys()].filter(
			(k) => prior.get(k) !== next.get(k),
		),
	);
	const studies = changed.size;
	const left = rows(a),
		right = rows(b);
	const here = new Set(shelf.articles.map(pmid).filter(Boolean)),
		local = new Set<string>();
	const examples: Entry[] = [];
	function delta(items: Set<string>, other: Set<string>, added: boolean) {
		let count = 0;
		for (const row of items) {
			if (other.has(row)) continue;
			count++;
			const [study, id, role] = row.split("/");
			if (!here.has(id)) continue;
			changed.add(study);
			local.add(id);
			if (examples.length < 12)
				examples.push({ study, pmid: id, role: role as Entry["role"], added });
		}
		return count;
	}
	const removed = delta(left, right, false),
		added = delta(right, left, true);
	const associated = new Set<string>();
	for (const d of [a, b]) {
		for (const [study, id] of d.registry)
			if (changed.has(study)) associated.add(id);
		for (const [id, study] of d.index)
			if (changed.has(study)) associated.add(id);
	}
	const questions = all.filter((q) =>
		[q.subject, ...q.sources.map((s) => s.ref)].some((r) => {
			const article = shelf.byRef.get(refKey(r));
			return !!article && associated.has(pmid(article));
		}),
	);
	return { added, removed, studies, local: local.size, questions, examples };
}

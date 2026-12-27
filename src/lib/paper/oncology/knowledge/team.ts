import type { KnowledgeOp_Deserialize } from "@/generated/bindings";
import type { PaperRef } from "../dialogue/notebook.ts";
import type { Match } from "../dialogue/recall.ts";
import type { Article, Shelf } from "../dialogue/shelf.ts";
import type { Reader } from "../dialogue/sources.ts";
import {
	type Connections,
	connected,
	pmid,
	type TeamClue,
	verifyRelations,
} from "./connections.ts";
import { type TeamPage, teamSchema } from "./sharing.ts";
import type { Research } from "./state.ts";

export type TeamResults = Omit<TeamPage, "items"> & {
	connections: Connections;
};
export type TeamQuery = {
	shelf: Shelf;
	origin: PaperRef;
	id: string;
	scope: string;
	eligible: Article[];
	hits: Match[];
	research: Research;
	read: Reader;
	ocr: boolean;
};

// Intersect authorized, current paths with the entire eligible shelf. Keep
// team and local paths separate so a text mention cannot complete a path.
async function match(q: TeamQuery, page: TeamPage, signal: AbortSignal) {
	const own = new Map(
		q.research.shares?.filter((s) => s.scope === q.scope).map((s) => [s.id, s]),
	);
	const ids = new Set<string>();
	const considered = new Set(q.eligible.map(pmid));
	const relevant = page.items.filter((item) => considered.has(item.pmid));
	for (const { paths } of relevant)
		for (const { a_id, b_id } of paths) {
			for (const id of [a_id, b_id]) {
				const s = own.get(id);
				if (s?.phase === "sent" || s?.phase === "waiting") ids.add(s.link);
			}
		}
	const links = q.research.links?.filter((r) => ids.has(r.id)) ?? [];
	const checked = await verifyRelations(
		q.shelf,
		links.slice(0, 100),
		q.read,
		signal,
		q.ocr,
		q.research,
	);
	const allowed = (id: string) => {
		const s = own.get(id);
		return (
			!s ||
			((s.phase === "sent" || s.phase === "waiting") && checked.has(s.link))
		);
	};
	const clues = new Map<string, TeamClue>();
	function add(c: TeamClue) {
		clues.set(JSON.stringify(c), c);
	}
	for (const { pmid: other, paths } of relevant) {
		for (const p of paths) {
			if (!allowed(p.a_id) || !allowed(p.b_id)) continue;
			add({ pmid: q.id, study: p.study, role: p.origin, revision: p.a_rev });
			add({ pmid: other, study: p.study, role: p.target, revision: p.b_rev });
		}
	}
	const returned = new Set(relevant.map((r) => r.pmid));
	const result: Connections = clues.size
		? connected(
				q.shelf,
				{ version: 1, terms: [], checks: [] },
				q.origin,
				q.eligible.filter((a) => returned.has(pmid(a))),
				q.hits,
				[...clues.values()],
			)
		: { items: [], expand: false, ambiguous: 0, outdated: 0, partial: false };
	return {
		...result,
		outdated: ids.size - checked.size,
		partial: links.length > 100,
	};
}

export async function teamResults(
	q: TeamQuery,
	signal: AbortSignal,
	send: (
		op: Extract<KnowledgeOp_Deserialize, { kind: "related" }>,
	) => Promise<unknown>,
	previous?: TeamResults,
): Promise<TeamResults> {
	let result = previous;
	for (let i = 0; i < 5; i++) {
		signal.throwIfAborted();
		const after = result?.next;
		if (result && !after) break;
		const page = teamSchema.parse(
			await send({
				kind: "related",
				pmid: q.id,
				after,
				snapshot: result?.snapshot,
			}),
		);
		if (
			(result && page.snapshot !== result.snapshot) ||
			page.items.some(
				(item, n) =>
					item.pmid === q.id ||
					Number(item.pmid) <=
						Number(n ? page.items[n - 1].pmid : (after ?? 0)),
			) ||
			(page.next && page.next !== page.items.at(-1)?.pmid)
		)
			throw Error("Invalid related page");
		const matches = await match(q, page, signal);
		signal.throwIfAborted();
		const old = result?.connections;
		result = {
			snapshot: page.snapshot,
			backend: page.backend,
			use: page.use,
			next: page.next,
			connections: {
				...matches,
				items: [...(old?.items ?? []), ...matches.items],
				outdated: (old?.outdated ?? 0) + matches.outdated,
				partial: !!old?.partial || matches.partial,
			},
		};
		if (!result.next || matches.items.length) break;
	}
	if (!result) throw Error("Missing page");
	return result;
}

import {
	type PaperRef,
	refKey,
	type Source,
	sourceKey,
} from "../dialogue/notebook.ts";
import type { Match } from "../dialogue/recall.ts";
import { type Article, abstractOf, type Shelf } from "../dialogue/shelf.ts";
import {
	evidenceStatus,
	type Reader,
	verifySources,
} from "../dialogue/sources.ts";
import { trialNumbers } from "../trials.ts";
import { dateKey } from "../workspace.ts";
import type { RegistryRole } from "./directory.ts";
import { lineage } from "./modeling/lineage.ts";
import { acronymContext, type Relation, type ReportRole } from "./relations.ts";
import type { Research } from "./state.ts";

export type Clue = {
	study: string;
	kind:
		| RegistryRole
		| "INDEXED_TO"
		| "MENTIONS"
		| "REPORTS"
		| "ACRONYM"
		| "TEAM";
	origin: "directory" | "pubmed" | "title" | "abstract" | "personal" | "server";
	at?: string;
	label?: string;
	link?: string;
	role?: ReportRole;
};
export type Path = { study: string; primary: Clue[]; other: Clue[] };
export type Connection = {
	article: Article;
	paths: Path[];
	direct: Relation[];
	rank?: number;
};
export type Connections = {
	items: Connection[];
	expand: boolean;
	outdated: number;
	ambiguous: number;
	date?: string;
	partial: boolean;
};
export type TeamClue = {
	pmid: string;
	study: string;
	role: ReportRole;
	revision: number;
};

function push<T>(map: Map<string, T[]>, key: string, value: T) {
	const items = map.get(key);
	if (items) items.push(value);
	else map.set(key, [value]);
}

export function pmid(a: Article) {
	return a.ref.pmid || a.paper?.pmid || "";
}

function indexPapers(shelf: Shelf, research: Research, team: TeamClue[]) {
	const directory = research.catalog?.directory;
	const publicLinks = new Map<string, Clue[]>();
	const identifiers = new Map<string, Article[]>();
	const ambiguous = new Set<Article>();
	for (const a of shelf.articles) {
		if (pmid(a)) push(identifiers, pmid(a), a);
		if (a.ref.doi || a.paper?.doi)
			push(identifiers, a.ref.doi || a.paper?.doi || "", a);
	}
	for (const group of identifiers.values())
		if (group.length > 1) for (const article of group) ambiguous.add(article);
	const observed = new Map(research.indexes?.map((row) => [row.pmid, row]));
	for (const [study, id, kind] of directory?.registry ?? []) {
		push(publicLinks, id, {
			study,
			kind,
			origin: "directory",
			at: directory?.date_utc,
		});
	}
	for (const [id, study] of directory?.index ?? []) {
		if (!observed.has(id))
			push(publicLinks, id, {
				study,
				kind: "INDEXED_TO",
				origin: "directory",
				at: directory?.date_utc,
			});
	}
	for (const [id, row] of observed) {
		for (const study of row.ncts)
			push(publicLinks, id, {
				study,
				kind: "INDEXED_TO",
				origin: "pubmed",
				at: row.day,
			});
	}
	for (const e of team)
		push(publicLinks, e.pmid, {
			study: e.study,
			kind: "TEAM",
			role: e.role,
			origin: "server",
			at: String(e.revision),
		});
	const aliases = new Map(directory?.studies);
	const personal = new Map<string, Clue[]>(),
		direct = new Map<string, Relation[]>();
	for (const r of research.links ?? []) {
		if (r.retired) continue;
		const start = refKey(r.from);
		if (r.to) {
			push(direct, start, r);
			push(direct, refKey(r.to), r);
		} else if (r.study) {
			push(personal, start, {
				study: r.study,
				kind: r.kind === "REPORTS" ? "REPORTS" : "MENTIONS",
				link: r.id,
				role: r.role,
				origin: "personal",
				at: dateKey(new Date(r.created)),
			});
		}
	}
	function clues(a: Article, restrict?: Set<string>) {
		const byStudy = new Map<string, Clue[]>();
		const add = (c: Clue) => {
			if (!restrict || restrict.has(c.study)) push(byStudy, c.study, c);
		};
		if (!ambiguous.has(a))
			for (const c of publicLinks.get(pmid(a)) ?? []) add(c);
		for (const c of personal.get(refKey(a.ref)) ?? []) add(c);
		if (team.length) return byStudy;
		for (const origin of ["title", "abstract"] as const) {
			const text = origin === "title" ? a.ref.title : abstractOf(a);
			if (!text) continue;
			for (const m of trialNumbers([], text, false).mentions)
				add({ study: m.id, kind: "MENTIONS", label: m.context, origin });
			for (const study of restrict ?? aliases.keys()) {
				const name = aliases.get(study);
				if (!name) continue;
				const label = acronymContext(text, name);
				if (label) add({ study, origin, kind: "ACRONYM", label });
			}
		}
		return byStudy;
	}
	return { ambiguous, direct, clues, date: directory?.date_utc };
}
const strengths = {
	REPORTS: 90,
	TEAM: 85,
	RESULT: 75,
	INDEXED_TO: 65,
	DERIVED: 45,
	MENTIONS: 35,
	BACKGROUND: 20,
	ACRONYM: 10,
};
function priority(item: Connection) {
	let best = 0;
	for (const r of item.direct)
		best = Math.max(
			best,
			r.kind === "RELATED" ? 15 : r.kind === "SAME_STUDY" ? 95 : 100,
		);
	for (const path of item.paths) {
		const bestOn = (side: Clue[]) =>
			Math.max(...side.map((m) => strengths[m.kind]));
		best = Math.max(best, Math.min(bestOn(path.primary), bestOn(path.other)));
	}
	return best;
}
export function registeredResult(item: Connection) {
	return item.paths.some((p) => p.other.some((c) => c.kind === "RESULT"));
}
// Both roles must belong to the same registration. A paper can be a
// result for one trial and a background reference for a different trial.
export function registeredPair(item: Connection) {
	return item.paths.some(
		(path) =>
			path.primary.some((c) => c.kind === "RESULT") &&
			path.other.some((c) => c.kind === "RESULT"),
	);
}

export function additionalPapers(data: Connections, visible: number) {
	const extra = data.items.filter((m) => !m.rank || m.rank > visible);
	const pairs = extra.filter(registeredPair);
	const folded = data.expand ? extra.slice(2) : extra;
	return { extra, pairs, shortcut: folded.some(registeredPair) };
}

export function connected(
	shelf: Shelf,
	research: Research,
	primary: PaperRef,
	eligible: Article[],
	hits: Match[],
	team: TeamClue[] = [],
	index = indexPapers(shelf, research, team),
): Connections {
	const key = refKey(primary),
		start = shelf.byRef.get(key);
	const result: Connections = {
		items: [],
		expand: false,
		ambiguous: 0,
		outdated: 0,
		partial: false,
		date: index.date,
	};
	if (!start) return result;
	const seed = index.clues(start);
	const ids = new Set(seed.keys());
	const manual = new Map<string, Relation[]>();
	for (const r of index.direct.get(key) ?? []) {
		if (!r.to) continue;
		push(manual, refKey(r.from) === key ? refKey(r.to) : refKey(r.from), r);
	}
	if (index.ambiguous.has(start)) result.ambiguous++;
	if (!ids.size && !manual.size) return result;
	const ranked = new Map(hits.map((m, i) => [refKey(m.article.ref), i + 1]));
	const seen = new Set<string>();
	// Eligible is the authoritative local set, not just the text-search hits.
	for (const article of eligible) {
		const id = refKey(article.ref);
		if (id === key || seen.has(id) || !shelf.byRef.has(id)) continue;
		seen.add(id);
		const direct = manual.get(id) ?? [];
		if (index.ambiguous.has(article) && !direct.length) {
			result.ambiguous++;
			continue;
		}
		const paths: Path[] = [];
		if (ids.size) {
			for (const [study, other] of index.clues(article, ids)) {
				const origin = seed.get(study);
				if (origin) paths.push({ study, primary: origin, other });
			}
		}
		if (direct.length || paths.length)
			result.items.push({ article, paths, direct, rank: ranked.get(id) });
	}
	return order(result);
}

function order(result: Connections) {
	result.items.sort(
		(a, b) =>
			priority(b) - priority(a) || (a.rank ?? Infinity) - (b.rank ?? Infinity),
	);
	result.expand = !result.items.some((m) => m.rank && m.rank <= 5);
	return result;
}

export function linksOf(item: Connection) {
	const ids = new Set(item.direct.map((r) => r.id));
	for (const path of item.paths)
		for (const c of [...path.primary, ...path.other])
			if (c.link) ids.add(c.link);
	return ids;
}

// A stored link is a historical decision. Recheck its supporting pages
// before using it even for a local follow-up, including in restored backups.
export async function verifyRelations(
	shelf: Shelf,
	links: Relation[],
	read: Reader,
	signal: AbortSignal,
	ocr: boolean,
	data?: Research,
) {
	const current = new Set<string>();
	const sources = new Map<string, Source>();
	const live = links.filter(
		(link) =>
			!link.retired &&
			shelf.byRef.has(refKey(link.from)) &&
			(!link.to || shelf.byRef.has(refKey(link.to))),
	);
	const proof =
		live.some((r) => r.candidate) && data ? lineage(data) : undefined;
	const material = new Map<string, Source[]>();
	for (const r of live) {
		const rows = r.candidate ? proof?.evidence(r) : r.evidence;
		if (!rows || rows.some((s) => s.ocr && !ocr)) continue;
		material.set(r.id, rows);
		for (const s of rows) sources.set(sourceKey(s), s);
	}
	const checked = await verifySources(
		shelf,
		[...sources.values()],
		read,
		signal,
	);
	const valid = new Set(
		checked
			.filter((c) => evidenceStatus(c) === "current")
			.map((c) => sourceKey(c.source)),
	);
	if (!signal.aborted)
		for (const r of live)
			if (material.get(r.id)?.every((s) => valid.has(sourceKey(s))))
				current.add(r.id);
	return current;
}

export async function verifyConnections(
	shelf: Shelf,
	research: Research,
	result: Connections,
	read: Reader,
	signal: AbortSignal,
	ocr: boolean,
) {
	const used = new Set(result.items.flatMap((m) => [...linksOf(m)]));
	if (!used.size) return result;
	const links = research.links?.filter((r) => used.has(r.id)) ?? [];
	const batch = links.slice(0, 100);
	const valid = await verifyRelations(
		shelf,
		batch,
		read,
		signal,
		ocr,
		research,
	);
	const visible = (c: Clue) => !c.link || valid.has(c.link);
	const items = result.items.flatMap((m) => {
		const direct = m.direct.filter((r) => valid.has(r.id));
		const paths = m.paths
			.map((p) => ({
				...p,
				primary: p.primary.filter(visible),
				other: p.other.filter(visible),
			}))
			.filter((p) => p.primary.length && p.other.length);
		return direct.length || paths.length ? [{ ...m, direct, paths }] : [];
	});
	return order({
		...result,
		items,
		outdated: batch.length - valid.size,
		partial: links.length > batch.length,
	});
}

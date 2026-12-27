import {
	type Question,
	refKey,
	type Source,
	sourceKey,
} from "../dialogue/notebook.ts";
import {
	type Article,
	abstractOf,
	catalogDay,
	laterPapers,
	type Shelf,
} from "../dialogue/shelf.ts";
import { type Reader, verifySources } from "../dialogue/sources.ts";
import { pmid, verifyRelations } from "./connections.ts";
import { unavailable } from "./dependencies.ts";
import { digest, digestSchema } from "./directory.ts";
import { lineage } from "./modeling/lineage.ts";
import { canDependOn, type Relation } from "./relations.ts";
import type { Research } from "./state.ts";
import { linkSignature, type Tracking } from "./tracking.ts";

export const pageSize = 20;
export type Watch = { question: Question; record: Tracking };
export function watched(questions: Question[], data: Research): Watch[] {
	const byId = new Map(
		data.tracking?.filter((r) => r.watch).map((r) => [r.id, r]),
	);
	return questions.flatMap((question) => {
		const record = byId.get(question.id);
		return record ? [{ question, record }] : [];
	});
}
export type Issue = {
	key: string;
	read: boolean;
	kind:
		| "orphan"
		| "basis"
		| "changed"
		| "missing"
		| "correction"
		| "supplement"
		| "later"
		| "registry";
	article?: Article;
	day?: string;
	studies: string[];
	links: Relation[];
	sources: Source[];
	release?: number;
};
export type Update = Watch & {
	items: Issue[];
	skipped: boolean;
	incomplete: boolean;
};
type Options = {
	today: string;
	read?: Reader;
	signal: AbortSignal;
	ocr: boolean;
};

function identities(shelf: Shelf) {
	const ambiguous = new Set<Article>(),
		seen = new Map<string, Article>();
	for (const a of shelf.articles) {
		for (const id of [pmid(a), a.ref.doi ?? a.paper?.doi]) {
			if (!id) continue;
			const first = seen.get(id);
			if (first && first !== a) {
				ambiguous.add(a);
				ambiguous.add(first);
			} else seen.set(id, a);
		}
	}
	return ambiguous;
}
function permitted(data: Research) {
	const cat = data.catalog;
	const sig = cat?.signature;
	// Example and restored directories can aid discovery but cannot raise
	// independent registry alerts without fresh publisher verification.
	if (
		!cat ||
		data.restored ||
		!sig ||
		cat.directory.format !== "trial-directory/v1" ||
		!data.releases?.some(
			(r) => r.authority === sig.authority && r.manifest.sha256 === cat.digest,
		) ||
		data.releases.some((r) => r.manifest.revoked.includes(cat.digest))
	)
		return;
	return cat;
}

const noPages: Reader = async () => [];
const allowed = (s: Source, o: Options) =>
	s.page === null || (!!o.read && (!s.ocr || o.ocr));
function add<T>(map: Map<string, T[]>, key: string, value: T) {
	const group = map.get(key);
	if (group) group.push(value);
	else map.set(key, [value]);
}

// The first pass only uses current in-memory abstracts. Reading the actual
// pages and including existing OCR are separate choices by the reader.
export async function scanChanges(
	shelf: Shelf,
	data: Research,
	batch: Watch[],
	options: Options,
) {
	if (batch.length > pageSize)
		throw Error("Check one page of questions at a time");
	const { signal, today, ocr } = options;
	const read = options.read ?? noPages;
	signal.throwIfAborted();
	const ambiguous = identities(shelf);
	const directory = permitted(data);
	const registry = new Map<string, string[]>();
	for (const [study, id, role] of directory?.directory.registry ?? [])
		if (role === "RESULT") add(registry, id, study);
	const records = new Map((data.links ?? []).map((l) => [l.id, l]));
	const relevant = new Set<string>();
	const studies = new Set<string>();
	const needs = new Set<string>();
	const missing = new Set<string>();
	const originals = new Map<string, Source>();
	for (const { question: q, record } of batch) {
		const target = refKey(q.subject);
		relevant.add(target);
		const origin = shelf.byRef.get(target);
		if (origin && !ambiguous.has(origin))
			for (const id of registry.get(pmid(origin)) ?? []) studies.add(id);
		for (const s of q.sources) {
			relevant.add(refKey(s.ref));
			if (allowed(s, options)) originals.set(sourceKey(s), s);
			else missing.add(q.id);
		}
		for (const b of record.bindings)
			for (const ref of b.requirement.links) needs.add(ref.id);
	}
	for (const link of records.values()) {
		if (!canDependOn(link)) continue;
		if (
			relevant.has(refKey(link.from)) ||
			(link.to && relevant.has(refKey(link.to)))
		) {
			needs.add(link.id);
			if (link.study) studies.add(link.study);
		}
	}
	for (const link of records.values())
		if (link.study && studies.has(link.study) && canDependOn(link))
			needs.add(link.id);
	const proof = lineage(data);
	const skipped = new Set<string>(),
		verify: Relation[] = [];
	const related = new Map<string, Relation[]>();
	const cap = 500;
	for (const id of needs) {
		const link = records.get(id);
		if (!link || !canDependOn(link)) continue;
		if (
			proof.evidence(link)?.some((s) => !allowed(s, options)) ||
			verify.length >= cap
		) {
			skipped.add(id);
			continue;
		}
		verify.push(link);
	}
	const live = await verifyRelations(shelf, verify, read, signal, ocr, data);
	signal.throwIfAborted();
	for (const r of verify)
		if (live.has(r.id)) {
			add(related, refKey(r.from), r);
			if (r.to) add(related, refKey(r.to), r);
		}
	const originalsChecked = await verifySources(
		shelf,
		[...originals.values()],
		read,
		signal,
	);
	const status = new Map(
		originalsChecked.map((c) => [sourceKey(c.source), c.status]),
	);
	const stamps = new Map<string, string>();
	for (const r of verify) {
		signal.throwIfAborted();
		stamps.set(r.id, await linkSignature(r));
	}
	const result: Update[] = [];
	for (const { question: q, record } of batch) {
		signal.throwIfAborted();
		const items: Issue[] = [];
		const start = refKey(q.subject);
		const origin = shelf.byRef.get(start);
		const refs = new Set([start, ...q.sources.map((s) => refKey(s.ref))]);
		const specific = new Set(`${q.text} ${q.claim}`.match(/\bNCT\d{8}\b/g));
		async function emit(
			kind: Issue["kind"],
			links: Relation[],
			sources: Source[],
			article?: Article,
			matching: string[] = [],
			published = false,
		) {
			const sorted = [...new Set(links)].sort((a, b) =>
				a.id.localeCompare(b.id),
			);
			const ids = [...new Set(matching)].sort();
			const release = published
				? directory?.signature?.manifest.release
				: undefined;
			const key = await digest(
				JSON.stringify([
					q.id,
					q.claim,
					q.asked,
					kind,
					article && refKey(article.ref),
					article && (await digest(abstractOf(article) ?? "")),
					ids,
					sorted.map((l) => [l.id, stamps.get(l.id), l.retired?.at]),
					sources.map(sourceKey),
					published ? directory?.digest : null,
				]),
			);
			items.push({
				kind,
				key,
				read: record.seen.includes(key),
				links: sorted,
				sources,
				article,
				studies: ids,
				release,
				day: article?.row && catalogDay(article.row.added_at),
			});
		}
		if (!origin) await emit("orphan", [], []);
		const bindings = q.sources.map((source, index) => ({
			source,
			required: record.bindings.find((b) => b.index === index)?.requirement,
		}));
		const blocked = await unavailable(
			shelf,
			data,
			read,
			signal,
			ocr,
			q.subject,
			q.claim,
			bindings,
			live,
		);
		const invalid: Source[] = [],
			broken: Relation[] = [];
		for (const { source, required } of bindings) {
			const key = sourceKey(source);
			if (!blocked.has(key) || !required) continue;
			if (required.links.some((l) => skipped.has(l.id))) {
				missing.add(q.id);
				continue;
			}
			invalid.push(source);
			for (const { id } of required.links) {
				const link = records.get(id);
				if (link) broken.push(link);
			}
		}
		if (invalid.length) await emit("basis", broken, invalid);
		for (const kind of ["changed", "missing"] as const) {
			const changed = q.sources.filter(
				(s) => status.get(sourceKey(s)) === kind,
			);
			if (changed.length) await emit(kind, [], changed);
		}
		// A correction has an explicit direction and no time inference.
		const extra = new Map<string, Relation[]>();
		for (const id of refs)
			for (const r of related.get(id) ?? []) {
				if (
					!r.to ||
					refKey(r.to) !== id ||
					!(r.kind === "CORRECTS" || r.kind === "SUPPLEMENTS")
				)
					continue;
				if (!refs.has(refKey(r.from))) add(extra, refKey(r.from), r);
			}
		for (const [key, links] of extra) {
			const article = shelf.byRef.get(key);
			if (article)
				await emit(
					links.some((r) => r.kind === "CORRECTS")
						? "correction"
						: "supplement",
					links,
					[],
					article,
				);
		}
		const eligible =
			origin && q.asked
				? laterPapers(shelf, q.subject, q.asked, today)?.eligible
				: undefined;
		if (origin && eligible && !ambiguous.has(origin)) {
			const reports = (key: string) =>
				related.get(key)?.filter((r) => r.kind === "REPORTS" && r.study) ?? [];
			const from = reports(start),
				publicFrom = registry.get(pmid(origin)) ?? [];
			const studyIds = new Set([...publicFrom, ...from.map((r) => r.study)]);
			const same =
				related.get(start)?.filter((r) => r.kind === "SAME_STUDY") ?? [];
			if (studyIds.size || same.length)
				for (const article of eligible) {
					const end = refKey(article.ref);
					if (refs.has(end) || extra.has(end) || ambiguous.has(article))
						continue;
					const direct = same.filter(
						(r) => r.to && (refKey(r.from) === end || refKey(r.to) === end),
					);
					const to = reports(end),
						publicTo = registry.get(pmid(article)) ?? [];
					const matching = [
						...new Set([...publicTo, ...to.map((r) => r.study)]),
					].filter(
						(id): id is string =>
							!!id && studyIds.has(id) && (!specific.size || specific.has(id)),
					);
					if (!direct.length && !matching.length) continue;
					const roles = [...from, ...to].filter(
						(r) => r.study && matching.includes(r.study),
					);
					const manual =
						direct.length ||
						matching.some(
							(id) =>
								from.some((a) => a.study === id) &&
								to.some((b) => b.study === id),
						);
					const published = matching.some(
						(id) => publicFrom.includes(id) || publicTo.includes(id),
					);
					if (!manual && !abstractOf(article) && !article.row?.has_pdf)
						continue;
					await emit(
						manual ? "later" : "registry",
						[...direct, ...roles],
						[],
						article,
						matching,
						published,
					);
					signal.throwIfAborted();
				}
		}
		result.push({
			question: q,
			record,
			items,
			skipped: missing.has(q.id) || skipped.size > 0,
			incomplete: verify.length >= cap && skipped.size > 0,
		});
	}
	return result;
}

export function acknowledge(
	data: Research,
	watch: Watch,
	key: string,
	seen: boolean,
) {
	const record = data.tracking?.find((r) => r.id === watch.question.id);
	if (!record || record !== watch.record || !record.watch)
		throw Error("Tracking changed");
	digestSchema.parse(key);
	const kept = record.seen.filter((s) => s !== key);
	// A dropped acknowledgment makes an old notice visible again. It never
	// hides a new one or changes a judgment.
	return {
		...data,
		tracking: data.tracking?.map((r) =>
			r !== record
				? r
				: {
						...r,
						seen: seen ? [key, ...kept].slice(0, 1000) : kept,
					},
		),
	};
}

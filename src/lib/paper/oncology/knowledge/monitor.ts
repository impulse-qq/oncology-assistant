import { profile } from "../../domains.ts";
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
import {
	evidenceStatus,
	type Reader,
	verifySources,
} from "../dialogue/sources.ts";
import { pmid, verifyRelations } from "./connections.ts";
import { unavailable } from "./dependencies.ts";
import { digest, digestSchema, nctSchema } from "./directory.ts";
import { lineage } from "./modeling/lineage.ts";
import { canDependOn, type Relation } from "./relations.ts";
import { type Research, studyLinks } from "./state.ts";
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
		| "ambiguous"
		| "references"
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
type TrialScope = {
	trials: string[];
	invalid: boolean;
	unverified: string[];
};

// A registration in a reader's question limits later reports only. It
// cannot hide corrections to a cited source or invalidated evidence.
function trialScope(q: Question): TrialScope | undefined {
	const trials = new Set<string>();
	let invalid = false;
	for (const field of [q.text, q.claim]) {
		const text = field.normalize("NFKC").replace(/[‐‑‒–—−]/g, "-");
		for (const m of text.matchAll(/\bNCT\s*[-:#]?\s*(\d\w*)/gi)) {
			const id = `NCT${m[1]}`;
			if (nctSchema.safeParse(id).success) trials.add(id);
			else invalid = true;
		}
	}
	if (trials.size || invalid)
		return { trials: [...trials], invalid, unverified: [...trials] };
}

export type Update = Watch & {
	scope?: TrialScope;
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
	const clinical = profile(data.domain).clinical;
	const directory = clinical ? permitted(data) : undefined;
	const registry = new Map<string, string[]>();
	for (const [study, id, role] of directory?.directory.registry ?? [])
		if (role === "RESULT") add(registry, id, study);
	const records = new Map(studyLinks(data).map((l) => [l.id, l]));

	// Index questions by their own evidence. A PDF-only link must not make
	// every other question on its page appear incompletely checked.
	type Index = Map<string, Set<string>>;
	const origins: Index = new Map(),
		cited: Index = new Map(),
		studies: Index = new Map(),
		needs: Index = new Map();
	function index(map: Index, key: string, id: string) {
		const values = map.get(key) ?? new Set<string>();
		values.add(id);
		map.set(key, values);
	}
	const missing = new Set<string>(),
		limited = new Set<string>();
	const originals = new Map<string, Source>();
	const scopes = new Map<string, TrialScope>();
	function needsStudy(study: string, id: string) {
		const scope = scopes.get(id);
		if (!scope || scope.trials.includes(study)) index(studies, study, id);
	}
	for (const { question: q, record } of batch) {
		const target = refKey(q.subject);
		index(cited, target, q.id);
		const origin = shelf.byRef.get(target);
		if (q.asked && q.asked <= today) {
			const scope = clinical ? trialScope(q) : undefined;
			if (scope) scopes.set(q.id, scope);
		}
		if (origin && !ambiguous.has(origin) && q.asked && q.asked <= today) {
			index(origins, target, q.id);
			for (const id of registry.get(pmid(origin)) ?? []) needsStudy(id, q.id);
		}
		for (const s of q.sources) {
			index(cited, refKey(s.ref), q.id);
			if (allowed(s, options)) originals.set(sourceKey(s), s);
			else missing.add(q.id);
		}
		// Explicit dependencies go first if the verification cap is reached.
		for (const b of record.bindings)
			for (const ref of b.requirement.links) index(needs, ref.id, q.id);
	}
	for (const link of records.values()) {
		if (!canDependOn(link)) continue;
		const from = refKey(link.from);
		if (link.kind === "REPORTS" && link.study) {
			for (const id of origins.get(from) ?? []) needsStudy(link.study, id);
		} else if (link.to) {
			const to = refKey(link.to);
			if (link.kind === "SAME_STUDY") {
				for (const endpoint of [from, to])
					for (const id of origins.get(endpoint) ?? [])
						if (!scopes.has(id)) index(needs, link.id, id);
			} else if (link.kind === "CORRECTS" || link.kind === "SUPPLEMENTS") {
				for (const id of cited.get(to) ?? []) index(needs, link.id, id);
			}
		}
	}
	for (const link of records.values()) {
		if (link.kind === "REPORTS" && link.study && canDependOn(link))
			for (const id of studies.get(link.study) ?? []) index(needs, link.id, id);
	}
	const proof = lineage(data);
	const skipped = new Set<string>(),
		verify: Relation[] = [];
	const related = new Map<string, Relation[]>();
	const cap = 500;
	for (const [id, questions] of needs) {
		const link = records.get(id);
		if (!link || !canDependOn(link)) continue;
		if (
			proof.evidence(link)?.some((s) => !allowed(s, options)) ||
			verify.length >= cap
		) {
			skipped.add(id);
			for (const q of questions) {
				missing.add(q);
				if (verify.length >= cap) limited.add(q);
			}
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
		originalsChecked.map((c) => [sourceKey(c.source), evidenceStatus(c)]),
	);
	const stamps = new Map<string, string>();
	for (const r of verify) {
		signal.throwIfAborted();
		stamps.set(r.id, await linkSignature(r));
	}
	// Date and identity still depend on each question. First narrow the
	// search once, in shelf order, to endpoints that can provide a live
	// link or a registry result in one of the watched studies.
	const candidates = {
		articles:
			related.size || studies.size
				? shelf.articles.filter(
						(a) =>
							related.has(refKey(a.ref)) ||
							registry.get(pmid(a))?.some((id) => studies.has(id)),
					)
				: [],
	};
	const result: Update[] = [];
	for (const { question: q, record } of batch) {
		signal.throwIfAborted();
		const items: Issue[] = [];
		const start = refKey(q.subject);
		const origin = shelf.byRef.get(start);
		const refs = new Set([start, ...q.sources.map((s) => refKey(s.ref))]);
		const scope = scopes.get(q.id);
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
					// A new directory release can change an unrelated trial.
					// Only a change to this publisher or path reopens a read notice.
					published && directory && origin && article
						? [
								directory.signature?.authority,
								...[origin, article].map((a) => [
									pmid(a),
									...(registry.get(pmid(a)) ?? [])
										.filter((s) => ids.includes(s))
										.sort(),
								]),
							]
						: null,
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
			// A known failure (e.g. withdrawal) is actionable even if another
			// dependency is waiting for permission to read the source.
			if (
				required.links.some((l) => skipped.has(l.id)) &&
				!required.links.some(
					(l) =>
						!skipped.has(l.id) &&
						(!live.has(l.id) || stamps.get(l.id) !== l.stamp),
				)
			)
				continue;
			invalid.push(source);
			for (const { id } of required.links) {
				const link = records.get(id);
				if (link) broken.push(link);
			}
		}
		if (invalid.length) await emit("basis", broken, invalid);
		for (const kind of [
			"changed",
			"missing",
			"ambiguous",
			"references",
		] as const) {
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
				? laterPapers(candidates, q.subject, q.asked, today)?.eligible
				: undefined;
		if (origin && eligible && !ambiguous.has(origin)) {
			const reports = (key: string) =>
				related.get(key)?.filter((r) => r.kind === "REPORTS" && r.study) ?? [];
			const from = reports(start),
				publicFrom = registry.get(pmid(origin)) ?? [];
			const studyIds = new Set([...publicFrom, ...from.map((r) => r.study)]);
			// A generic paper-to-paper link has no specific registration ID.
			// Require evidence for that identifier at both ends when one was named.
			if (scope)
				scope.unverified = scope.trials.filter((id) => !studyIds.has(id));
			const same = scope
				? []
				: (related.get(start)?.filter((r) => r.kind === "SAME_STUDY") ?? []);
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
							!!id && studyIds.has(id) && (!scope || scope.trials.includes(id)),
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
			...(scope && { scope }),
			skipped: missing.has(q.id),
			incomplete: limited.has(q.id),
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

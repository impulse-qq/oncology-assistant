import { z } from "zod";
import {
	type DomainId,
	domainOf,
	domainSchema,
	profile,
} from "../../domains.ts";
import { indexSchema, releaseSchema, snapshotSchema } from "./directory.ts";
import {
	type Anchor,
	checkSchema,
	type PersonalTerm,
	type Sense,
	sameTerm,
	termSchema,
	vocabulary,
} from "./lexicon.ts";
import { batchSchema, runsSchema } from "./modeling/contract.ts";
import { fusionSchema } from "./modeling/fusion-contract.ts";
import { relationSchema } from "./relations.ts";
import { cursorSchema, reconcile, shareSchema } from "./sharing.ts";
import { trackingSchema } from "./tracking.ts";

export function distinct<T extends { id: string }>(rows: T[]) {
	return new Set(rows.map((row) => row.id)).size === rows.length;
}

// Domain-dependent decisions travel together. Only the active set is read
// by retrieval and modeling. Keep the original top-level layout for old logs.
const records = z.strictObject({
	terms: z.array(termSchema).max(2000).refine(distinct),
	checks: z.array(checkSchema).max(30000).refine(distinct),
	extractions: runsSchema.optional(),
	modelBatch: batchSchema.optional(),
	fusions: z.array(fusionSchema).max(30000).refine(distinct).optional(),
	watches: z.array(z.string().trim().min(1).max(500)).max(100).optional(),
});

function belongsTo(data: z.infer<typeof records>, domain: DomainId) {
	return (
		data.extractions?.every(
			(run) =>
				domainOf(run.plan) === domain &&
				(domain === "oncology" || run.engine !== "worker"),
		) ?? true
	);
}
// Sensitive content belongs to the vault. Network settings and credentials
// must never be restored from this object.
export const researchSchema = z
	.strictObject({
		version: z.literal(1),
		restored: z.literal(true).optional(),
		catalog: snapshotSchema.optional(),
		domain: domainSchema.optional(),
		archives: z.partialRecord(domainSchema, records).optional(),
		...records.shape,
		releases: z
			.array(releaseSchema)
			.max(64)
			.refine(
				(rows) => new Set(rows.map((r) => r.authority)).size === rows.length,
			)
			.optional(),
		shares: z.array(shareSchema).max(30000).refine(distinct).optional(),
		cursors: z
			.array(cursorSchema)
			.max(100)
			.refine((rows) => new Set(rows.map((r) => r.scope)).size === rows.length)
			.optional(),
		indexes: z
			.array(indexSchema)
			.max(20000)
			.refine((rows) => new Set(rows.map((r) => r.pmid)).size === rows.length)
			.optional(),
		tracking: z.array(trackingSchema).max(5000).refine(distinct).optional(),
		links: z.array(relationSchema).max(15000).refine(distinct).optional(),
	})
	.refine(
		(data) =>
			!data.archives?.[domainOf(data)] &&
			belongsTo(data, domainOf(data)) &&
			Object.entries(data.archives ?? {}).every(([id, entries]) =>
				belongsTo(entries, domainSchema.parse(id)),
			),
		"Inconsistent paper domain records",
	);
export type Research = z.infer<typeof researchSchema>;
// Study links are retained for the clinical tools. A shared question
// can still reference a link while another domain is active. In that case
// keep its original judgement pending until the link can be rechecked.
export const studyLinks = (data?: Research) =>
	profile(data?.domain).clinical ? (data?.links ?? []) : [];
type Holder = { research?: Research };
export const researchOf = (state: Holder): Research =>
	state.research ?? { version: 1, terms: [], checks: [] };

export function switchDomain(data: Research, domain: DomainId): Research {
	const previous = domainOf(data);
	if (previous === domain) return data;
	const {
		terms,
		checks,
		extractions,
		modelBatch,
		fusions,
		watches,
		...shared
	} = data;
	const archives = { ...data.archives };
	const next = archives[domain] ?? { terms: [], checks: [] };
	delete archives[domain];
	if (
		terms.length ||
		checks.length ||
		extractions?.length ||
		modelBatch ||
		fusions?.length ||
		watches?.length
	)
		archives[previous] = {
			terms,
			checks,
			extractions,
			modelBatch,
			fusions,
			watches,
		};
	return { ...shared, domain, archives, ...next };
}

export type Revision = (data: Research) => Research;
export function revise<T extends Holder>(state: T, change: Revision) {
	const data = researchOf(state);
	const next = change(data);
	return next === data
		? state
		: {
				...state,
				research: next.links !== data.links ? reconcile(next) : next,
			};
}

export function personalTerm(
	labels: Pick<Sense, "en" | "zh" | "short">,
	origin?: Anchor,
) {
	return termSchema.parse({
		...labels,
		id: crypto.randomUUID(),
		created: new Date().toISOString(),
		origin,
	});
}
export function addTerm(data: Research, term: PersonalTerm): Research {
	if (vocabulary(data.terms, data.domain).some((s) => sameTerm(s, term)))
		return data;
	return { ...data, terms: [...data.terms, term] };
}
export function withdrawTerm(data: Research, id: string): Research {
	return {
		...data,
		terms: data.terms.map((term) =>
			term.id === id && !term.withdrawn
				? { ...term, withdrawn: new Date().toISOString() }
				: term,
		),
	};
}

export function checkTerm(
	data: Research,
	anchor: Anchor,
	meaning: string | null,
): Research {
	const term = meaning
		? vocabulary(data.terms, data.domain).find(
				(s) => s.id === meaning && s.short === anchor.short,
			)
		: null;
	if (term === undefined) throw Error("Term revision no longer available");
	const sense = term
		? { id: term.id, short: term.short, en: term.en, zh: term.zh }
		: null;
	return {
		...data,
		checks: [
			...data.checks,
			{ id: crypto.randomUUID(), at: new Date().toISOString(), anchor, sense },
		],
	};
}

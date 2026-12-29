import { z } from "zod";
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

// Sensitive content belongs to the vault. Network settings and credentials
// must never be restored from this object.
export const researchSchema = z.strictObject({
	version: z.literal(1),
	restored: z.literal(true).optional(),
	catalog: snapshotSchema.optional(),
	extractions: runsSchema.optional(),
	modelBatch: batchSchema.optional(),
	fusions: z.array(fusionSchema).max(30000).refine(distinct).optional(),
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
	terms: z.array(termSchema).max(2000).refine(distinct),
	checks: z.array(checkSchema).max(30000).refine(distinct),
});
export type Research = z.infer<typeof researchSchema>;
type Holder = { research?: Research };
export const researchOf = (state: Holder): Research =>
	state.research ?? { version: 1, terms: [], checks: [] };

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
	if (vocabulary(data.terms).some((s) => sameTerm(s, term))) return data;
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
		? vocabulary(data.terms).find(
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

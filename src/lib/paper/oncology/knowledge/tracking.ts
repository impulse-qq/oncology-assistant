import { z } from "zod";
import {
	MAX_QUESTION,
	MAX_SOURCES,
	type PaperRef,
	type Question,
	refKey,
	type Source,
	sourceKey,
	sourceSchema,
} from "../dialogue/notebook.ts";
import { digest, digestSchema } from "./directory.ts";
import { canDependOn, type Relation, relationSchema } from "./relations.ts";

const linkStamp = z.strictObject({ id: z.uuid(), stamp: digestSchema });
const requirement = z.strictObject({
	claim: digestSchema,
	links: z
		.array(linkStamp)
		.min(1)
		.max(8)
		.refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length),
});
export type Requirement = z.infer<typeof requirement>;
const binding = z.strictObject({
	index: z
		.number()
		.int()
		.min(0)
		.max(MAX_SOURCES - 1),
	requirement,
});
export const trackingSchema = z.strictObject({
	id: z.uuid(),
	watch: z.boolean(),
	bindings: z
		.array(binding)
		.max(MAX_SOURCES)
		.refine((rows) => new Set(rows.map((b) => b.index)).size === rows.length),
	seen: z.array(digestSchema).max(1000),
	history: z
		.array(
			z.strictObject({
				at: z.iso.datetime(),
				claim: z.string().max(MAX_QUESTION),
				source: sourceSchema,
				required: requirement.optional(),
			}),
		)
		.max(1000),
});
export type Tracking = z.infer<typeof trackingSchema>;
export function tracking(id: string, records?: Tracking[]): Tracking {
	return (
		records?.find((r) => r.id === id) ?? {
			id,
			watch: false,
			bindings: [],
			seen: [],
			history: [],
		}
	);
}
export function storeTracking(
	records: Tracking[] | undefined,
	record: Tracking,
) {
	const rest = records?.filter((r) => r.id !== record.id) ?? [];
	return record.watch ||
		record.bindings.length ||
		record.history.length ||
		record.seen.length
		? [trackingSchema.parse(record), ...rest]
		: rest;
}
export function applies(link: Relation, subject: PaperRef, source: Source) {
	if (!canDependOn(link)) return false;
	const left = refKey(subject),
		right = refKey(source.ref),
		from = refKey(link.from);
	if (!link.to) return from === left || from === right;
	const to = refKey(link.to);
	return left === right
		? from === left || to === left
		: (from === left && to === right) || (from === right && to === left);
}

export function linkSignature(link: Relation) {
	// Canonical schema order survives the JSON round trip through SQLite.
	return digest(JSON.stringify(relationSchema.parse(link)));
}
export function passageSignature(
	subject: PaperRef,
	claim: string,
	source: Source,
) {
	return digest(
		JSON.stringify([refKey(subject), claim.trim(), sourceKey(source)]),
	);
}
export async function bind(
	subject: PaperRef,
	claim: string,
	source: Source,
	links: Relation[],
): Promise<Requirement> {
	if (!claim.trim() || links.some((r) => !applies(r, subject, source)))
		throw Error("Inapplicable evidence");
	return requirement.parse({
		claim: await passageSignature(subject, claim, source),
		links: await Promise.all(
			links.map(async (link) => ({
				id: link.id,
				stamp: await linkSignature(link),
			})),
		),
	});
}

export function impacts(
	records: Tracking[] | undefined,
	questions: Question[] | undefined,
	ids: string[],
) {
	const requested = new Set(ids);
	const affected = new Map<string, number>();
	for (const record of records ?? []) {
		const count = record.bindings.filter((b) =>
			b.requirement.links.some((r) => requested.has(r.id)),
		).length;
		if (count) affected.set(record.id, count);
	}
	return (questions ?? [])
		.filter((q) => affected.has(q.id))
		.map((q) => ({ question: q, passages: affected.get(q.id) ?? 0 }));
}

// Archiving is part of the same save as the new judgment. The archive is
// never part of recall, prompts or the current evidence count.
export function savedTracking(
	previous: Tracking,
	before: Question | undefined,
	question: Question,
	bindings: Tracking["bindings"],
	watch: boolean,
) {
	const at = new Date().toISOString();
	const history = [...previous.history];
	const changed =
		!!before &&
		(before.claim !== question.claim ||
			before.text !== question.text ||
			before.asked !== question.asked);
	before?.sources.forEach((s, index) => {
		const next = question.sources.findIndex(
			(row) => sourceKey(row) === sourceKey(s),
		);
		const required = previous.bindings.find(
			(b) => b.index === index,
		)?.requirement;
		const after = bindings.find((b) => b.index === next)?.requirement;
		if (
			(required || s.review !== "pending") &&
			(before.claim !== question.claim ||
				next < 0 ||
				question.sources[next].review !== s.review ||
				JSON.stringify(required) !== JSON.stringify(after))
		)
			history.push({ at, source: s, claim: before.claim, required });
	});
	return {
		...previous,
		watch,
		bindings,
		history,
		seen: changed ? [] : previous.seen,
	};
}

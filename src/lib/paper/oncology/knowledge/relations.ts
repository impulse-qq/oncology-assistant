import { z } from "zod";
import {
	paperRef,
	refKey,
	sourceKey,
	sourceSchema,
} from "../dialogue/notebook.ts";
import { fold } from "./lexicon.ts";

export const studyId = z
	.string()
	.trim()
	.regex(/^(?:NCT\d{8}|(?!NCT)[A-Z][A-Z0-9]{0,15}-[A-Z0-9][A-Z0-9.-]{0,30})$/);
export const reportRoles = [
	"primary",
	"subgroup",
	"followup",
	"secondary",
	"other",
] as const;
export const relationKinds = [
	"REPORTS",
	"MENTIONS",
	"SUPPLEMENTS",
	"CORRECTS",
	"SAME_STUDY",
	"RELATED",
] as const;
export const relationKind = z.enum(relationKinds);
export type RelationKind = (typeof relationKinds)[number];
export const reportRole = z.enum(reportRoles);
export type ReportRole = (typeof reportRoles)[number];
export const changeSchema = z.strictObject({
	at: z.iso.datetime(),
	reason: z.string().trim().min(1).max(1000),
});

export const extractedAnalysis = z.strictObject({
	arm: z.string().trim().max(240),
	comparison: z.string().trim().max(240),
	population: z.string().trim().max(240),
	denominator: z.number().int().positive().max(1000000000).optional(),
	unit: z.string().trim().max(60),
	timepoint: z.string().trim().max(120),
	endpoint: z.string().trim().max(240),
});
export const analysisSchema = extractedAnalysis.extend({
	analysisSet: z.string().trim().max(240).optional(),
});
export type Analysis = z.infer<typeof analysisSchema>;

export function studyRelation(kind: RelationKind) {
	return kind === "REPORTS" || kind === "MENTIONS";
}

export const relationFields = z.strictObject({
	id: z.uuid(),
	created: z.iso.datetime(),
	from: paperRef,
	kind: relationKind,
	study: studyId.optional(),
	to: paperRef.optional(),
	role: reportRole.optional(),
	analysis: analysisSchema.optional(),
	evidence: z.array(sourceSchema).max(8),
	reason: z.string().trim().min(1).max(1000),
	candidate: z.uuid().optional(),
	replaces: z.uuid().optional(),
	retired: changeSchema.optional(),
});
function validAssociation(link: Association) {
	if (
		studyRelation(link.kind) ? !link.study || link.to : !link.to || link.study
	)
		return false;
	if (link.kind === "REPORTS" ? !link.role : !!(link.role || link.analysis))
		return false;
	if (link.kind !== "RELATED" && !link.evidence.length) return false;
	const from = refKey(link.from),
		to = link.to && refKey(link.to);
	if (from === to) return false;
	if (
		link.kind === "SAME_STUDY" &&
		(!link.evidence.some((s) => refKey(s.ref) === from) ||
			!link.evidence.some((s) => refKey(s.ref) === to))
	)
		return false;
	if (
		link.kind !== "RELATED" &&
		!link.evidence.some((s) => refKey(s.ref) === from)
	)
		return false;
	return (
		new Set(link.evidence.map(sourceKey)).size === link.evidence.length &&
		link.evidence.every((s) => refKey(s.ref) === from || refKey(s.ref) === to)
	);
}

export type Relation = z.infer<typeof relationFields>;
export type Association = Omit<Relation, "id" | "created" | "retired">;
export const relationSchema = relationFields.refine(validAssociation);
export const associationSchema = relationFields
	.omit({ id: true, created: true, retired: true })
	.refine(validAssociation);

export function relation(draft: Association): Relation {
	return relationSchema.parse({
		...draft,
		id: crypto.randomUUID(),
		created: new Date().toISOString(),
		evidence: draft.evidence.map((s) => ({ ...s, review: "pending" })),
	});
}
export function canDependOn(r: Relation) {
	return (
		!r.retired &&
		r.kind !== "MENTIONS" &&
		r.kind !== "RELATED" &&
		r.evidence.length > 0
	);
}

export function withdraw(links: Relation[], id: string, reason: string) {
	const retired = changeSchema.parse({ at: new Date().toISOString(), reason });
	const old = links.find((r) => r.id === id && !r.retired);
	if (!old) throw Error("Relation changed before withdrawal");
	return links.map((r) => (r === old ? { ...r, retired } : r));
}

export function addRelation(previous: Relation[] = [], link: Relation) {
	const links = link.replaces
		? withdraw(previous, link.replaces, link.reason)
		: previous;
	if (links.some((r) => r.id === link.id)) throw Error("Duplicate relation");
	return [...links, link];
}

export function acronymContext(text: string, acronym: string) {
	const source = fold(text),
		name = fold(acronym).trim();
	if (name.length < 2) return;
	const part = /[A-Za-z0-9_]/;
	for (
		let pos = source.indexOf(name);
		pos >= 0;
		pos = source.indexOf(name, pos + 1)
	) {
		const end = pos + name.length;
		if (
			part.test(source[pos - 1] ?? "") ||
			part.test(source[end] ?? "") ||
			/[A-Za-z0-9]-$/.test(source.slice(Math.max(0, pos - 2), pos)) ||
			/^-[A-Za-z0-9]/.test(source.slice(end, end + 2))
		)
			continue;
		return source.slice(Math.max(0, pos - 35), end + 35);
	}
}

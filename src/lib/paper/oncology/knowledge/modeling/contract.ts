import {
	category,
	type DomainId,
	domainIds,
	domainOf,
	domainSchema,
	nodeType,
	profile,
} from "../../../domains.ts";

export { categories, category, nodeType } from "../../../domains.ts";

import { z } from "zod";
import {
	MAX_MODEL_SOURCES,
	sourceKey,
	sourceSchema,
} from "../../dialogue/notebook.ts";
import { digestSchema } from "../directory.ts";
import {
	extractedAnalysis as analysisSchema,
	reportRole,
} from "../relations.ts";

// The release is part of each immutable run. Changing a validator, source
// normalizer or demonstration requires a new version, even for local runs.
export const policy = profile().policy;
export const parser = "page-utf16/1";
export const instructions = "extract/1";
export const maxRows = 48;
export const maxRuns = 3000;
export const maxNodes = 64;
export const maxShapes = 16;
export const modes = ["catalog", "facts"] as const;
const mode = z.enum(modes);
export type Mode = z.infer<typeof mode>;
export type Category = z.infer<typeof category>;
export type NodeType = z.infer<typeof nodeType>;
const label = z
	.string()
	.trim()
	.min(1)
	.max(100)
	.regex(/^[^\p{Cc}\p{Cf}]+$/u);
const nodeId = z.string().regex(/^(?:D[1-4]|E[1-9]\d?|MISSED|TERMINATED)$/);
const predicates = new Set(
	domainIds.flatMap((id) => profile(id).relations.map((r) => r.id)),
);
const predicate = z
	.string()
	.refine((id) => predicates.has(id) || /^R[1-9]\d?$/.test(id));
export const node = z.strictObject({ id: nodeId, type: nodeType, name: label });
export type Node = z.infer<typeof node>;
export const shape = z.strictObject({
	id: predicate,
	from: nodeType,
	to: nodeType,
	name: label,
});
export type Shape = z.infer<typeof shape>;
export const unitId = z.string().regex(/^S[1-4]$/);
export type Unit = {
	id: string;
	doc: string;
	kind: "abstract" | "pdf" | "ocr";
	text: string;
};
export type Packet = {
	domain?: DomainId;
	version: 1;
	task: Mode;
	release: string;
	units: Unit[];
	nodes: Node[];
	shapes: Shape[];
};

const span = z
	.string()
	.min(2)
	.max(850)
	.refine((s) => s.trim() === s);
const proposal = z.discriminatedUnion("kind", [
	z.strictObject({
		kind: z.literal("concept"),
		type: category,
		name: label,
		alias: z.string().trim().min(2).max(160).optional(),
		span,
	}),
	z.strictObject({
		kind: z.literal("predicate"),
		name: label,
		from: category,
		to: category,
		span,
	}),
	z.strictObject({
		kind: z.literal("fact"),
		subject: nodeId,
		predicate,
		object: nodeId,
		span,
		role: reportRole.optional(),
		analysis: analysisSchema.optional(),
	}),
]);
export type Proposal = z.infer<typeof proposal>;
export type Fact = Extract<Proposal, { kind: "fact" }>;
export type Definition = Exclude<Proposal, Fact>;

export function allowedDefinition(row: Definition, domain?: DomainId) {
	const allowed = profile(domain).categories;
	return row.kind === "concept"
		? allowed.includes(row.type)
		: allowed.includes(row.from) && allowed.includes(row.to);
}

// All units, including empty ones, have to be acknowledged. No model field
// can address a vault, specify permissions, or set a review status.
export const resultSchema = z.strictObject({
	version: z.literal(1),
	task: mode,
	release: digestSchema,
	units: z
		.array(
			z.strictObject({
				id: unitId,
				complete: z.literal(true),
				rows: z.array(proposal).max(maxRows),
			}),
		)
		.min(1)
		.max(MAX_MODEL_SOURCES),
});
export type Reply = z.infer<typeof resultSchema>;

export const reasons = [
	"unlocated",
	"ambiguous",
	"wrongDocument",
	"missingName",
	"exclusion",
	"conflict",
	"background",
	"planned",
	"indirect",
	"qualifiers",
	"ocr",
	"definition",
	"custom",
	"report",
	"identified",
	"human",
	"historical",
] as const;
export type Reason = (typeof reasons)[number];
const gate = z.enum(["READY", "EXPERT", "HOLD", "REJECT"]);
export type Gate = z.infer<typeof gate>;
export type Decision = {
	gate: Gate;
	reason: Reason;
	start?: number;
	end?: number;
};
const review = z.strictObject({
	at: z.iso.datetime(),
	action: z.enum(["approve", "dismiss", "retire"]),
	reason: z.string().trim().min(1).max(1000),
	scope: z.literal("personal"),
	term: z.uuid().optional(),
	link: z.uuid().optional(),
});
export type Review = z.infer<typeof review>;
const candidate = z
	.strictObject({
		id: z.uuid(),
		unit: unitId,
		row: proposal,
		gate,
		reason: z.enum(reasons),
		start: z.number().int().nonnegative().optional(),
		end: z.number().int().positive().optional(),
		team: z
			.strictObject({
				approved: z.boolean(),
				reason: z.string().min(1).max(1000),
			})
			.optional(),
		reviews: z.array(review).max(2),
	})
	.refine(
		(c) =>
			c.reviews.length < 2 ||
			(c.reviews[0].action === "approve" && c.reviews[1].action === "retire"),
	);
export type Candidate = z.infer<typeof candidate>;
export const planSchema = z.strictObject({
	domain: domainSchema.optional(),
	version: z.literal(1),
	task: mode,
	release: digestSchema,
	policy: z.string().max(80),
	parser: z.string().max(80),
	prompt: z.string().max(80),
	nodes: z.array(node).max(maxNodes),
	shapes: z.array(shape).max(maxShapes),
	// A local key never enters a prompt. It binds a symbol to the exact
	// approved definition that introduced it, even across later revisions.
	bindings: z
		.array(z.strictObject({ symbol: z.string().max(32), candidate: z.uuid() }))
		.max(maxNodes + maxShapes),
	sources: z
		.array(sourceSchema)
		.min(1)
		.max(MAX_MODEL_SOURCES)
		.refine((rows) => new Set(rows.map(sourceKey)).size === rows.length),
});
export type Plan = z.infer<typeof planSchema>;
export function currentPolicy(plan: Plan, domain: DomainId = domainOf(plan)) {
	return (
		domainOf(plan) === domain &&
		plan.policy === profile(domain).policy &&
		plan.parser === parser &&
		plan.prompt === instructions
	);
}
export const runStatus = z.enum([
	"reserved",
	"unknown",
	"quarantined",
	"stale",
	"complete",
	"empty",
]);
const engine = z.enum(["rules", "direct", "worker", "ontocast"]);
export type Engine = z.infer<typeof engine>;
const uuid = z.uuid();
export const runSchema = z
	.strictObject({
		id: uuid,
		created: z.iso.datetime(),
		plan: planSchema,
		key: digestSchema,
		input: digestSchema,
		engine,
		model: z.string().max(200),
		status: runStatus,
		completed: z.iso.datetime().optional(),
		candidates: z.array(candidate).max(maxRows),
		// Only a job ID and a fingerprint of the service/library are persisted.
		remote: z
			.strictObject({ scope: digestSchema, id: uuid, policy: digestSchema })
			.optional(),
		closed: z
			.strictObject({
				at: z.iso.datetime(),
				reason: z.string().trim().min(1).max(1000),
			})
			.optional(),
	})
	.refine(
		(r) =>
			(r.engine === "worker") === !!r.remote &&
			(r.status === "complete") === r.candidates.length > 0 &&
			new Set(r.candidates.map((c) => c.id)).size === r.candidates.length &&
			r.candidates.every(
				(c) =>
					Number(c.unit.slice(1)) <= r.plan.sources.length &&
					(r.plan.task === "facts") === (c.row.kind === "fact"),
			),
	);
export type Run = z.infer<typeof runSchema>;
export const runsSchema = z
	.array(runSchema)
	.max(maxRuns)
	.refine((rows) => {
		const ids = rows.flatMap((row) => [
			row.id,
			...row.candidates.map((c) => c.id),
		]);
		return new Set(ids).size === ids.length;
	});

// Only the most recent pass needs a cursor. Evidence and review decisions
// belong to their immutable runs, never to the replaceable progress record.
const count = z.number().int().nonnegative();
export const batchSchema = z
	.strictObject({
		input: digestSchema,
		ocr: z.boolean(),
		updated: z.iso.datetime(),
		total: count,
		done: count,
		groups: count,
		reused: count,
		definitions: count,
		facts: count,
		skipped: count,
		unreadable: count,
		failed: count,
		issues: z
			.array(
				z.strictObject({
					title: z.string().max(240),
					kind: z.enum(["pdf", "passage", "group", "article"]),
				}),
			)
			.max(12),
		runs: z.array(uuid).max(maxRuns),
	})
	.refine((b) => b.done <= b.total && new Set(b.runs).size === b.runs.length);
export type ModelBatch = z.infer<typeof batchSchema>;

export function accepted(c: Candidate) {
	return (
		c.reviews.at(-1)?.action === "approve" &&
		(c.gate === "READY" || c.gate === "EXPERT")
	);
}
export const sourceAt = (plan: Plan, id: string) =>
	plan.sources[Number(id.slice(1)) - 1];

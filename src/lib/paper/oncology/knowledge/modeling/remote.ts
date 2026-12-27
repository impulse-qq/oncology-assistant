import { z } from "zod";
import type { KnowledgeOp_Deserialize as Operation } from "@/generated/bindings";
import { digest, digestSchema } from "../directory.ts";
import { address, type Service, serviceKey } from "../sharing.ts";
import type { Research } from "../state.ts";
import { packet } from "./catalog.ts";
import {
	maxNodes,
	maxRows,
	maxShapes,
	modes,
	node,
	type Packet,
	policy,
	type Run,
	reasons,
	resultSchema,
	shape,
	unitId,
} from "./contract.ts";
import { validate } from "./decide.ts";
import {
	finish,
	type LibraryAccess,
	type Preview,
	resolve,
} from "./workflow.ts";

export const policySchema = z.strictObject({
	base: z
		.string()
		.max(2048)
		.refine((s) => !!address(s)),
	model: z.string().trim().min(1).max(200),
	system: z.string().min(1).max(2000),
	messages: z.strictObject({
		catalog: z.string().min(1).max(8000),
		facts: z.string().min(1).max(8000),
	}),
	notice: z.string().min(1).max(800),
	scope: z.literal("submitter_and_experts"),
	role: z.enum(["contributor", "expert"]),
	days: z.literal(1),
	calls: z.literal(1),
	daily: z.number().int().positive(),
	max_tokens: z.literal(6144),
	policy: z.literal(policy),
	revision: digestSchema,
});
export type Policy = z.infer<typeof policySchema>;
const packetSchema = z.strictObject({
	version: z.literal(1),
	task: z.enum(modes),
	release: digestSchema,
	nodes: z.array(node).max(maxNodes),
	shapes: z.array(shape).max(maxShapes),
	units: z
		.array(
			z.strictObject({
				id: unitId,
				doc: z.string().regex(/^D[1-4]$/),
				kind: z.enum(["abstract", "pdf", "ocr"]),
				text: z.string().min(4).max(850),
			}),
		)
		.min(1)
		.max(4),
});
const emptyOrDigest = z.union([z.literal(""), digestSchema]);
export const jobSchema = z.strictObject({
	id: z.uuid(),
	input: emptyOrDigest,
	policy: emptyOrDigest,
	revision: z.number().int().positive(),
	mine: z.boolean(),
	expires: z.iso.datetime({ offset: true }),
	calls: z.number().int().min(0).max(1),
	state: z.enum([
		"queued",
		"sending",
		"uncertain",
		"invalid",
		"empty",
		"waiting",
		"closing",
		"reviewed",
		"stopped",
		"expired",
		"stale",
	]),
});
export type Job = z.infer<typeof jobSchema>;
export const inboxSchema = z.strictObject({
	items: z.array(jobSchema).max(50),
	next: z.uuid().nullable(),
});
export type Inbox = z.infer<typeof inboxSchema>;
const gateSchema = z.strictObject({
	id: z.uuid(),
	unit: unitId,
	position: z.number().int().nonnegative(),
	gate: z.enum(["HOLD", "REJECT", "EXPERT"]),
	reason: z.enum(reasons),
});
const voteSchema = z.strictObject({
	candidate: z.uuid(),
	approve: z.boolean(),
	reason: z.string().trim().min(1).max(1000),
});
export type TeamVote = z.infer<typeof voteSchema>;
const detailSchema = jobSchema.extend({
	packet: packetSchema.optional(),
	result: z
		.strictObject({
			reply: resultSchema,
			candidates: z.array(gateSchema).max(maxRows),
		})
		.nullish(),
	votes: z.array(voteSchema).max(maxRows).optional(),
});
export type Detail = z.infer<typeof detailSchema>;

export async function submission(
	service: Service,
	preview: Preview,
	team: boolean,
	model: boolean,
): Promise<Operation> {
	const { run } = preview;
	if (
		!run.remote ||
		preview.destination.engine !== "worker" ||
		!team ||
		!model ||
		run.remote.scope !== (await serviceKey(service)) ||
		run.input !== (await digest(preview.input))
	)
		throw Error("Consent or service changed");
	return {
		kind: "submit",
		id: run.remote.id,
		policy: run.remote.policy,
		input: run.input,
		share_for_review: true,
		allow_model: true,
		packet: packet(run.plan),
	};
}

export async function inspect(raw: unknown, id: string, config: Policy) {
	const item = detailSchema.parse(raw);
	if (item.id !== id) throw Error("Changed job");
	if (["stopped", "stale", "expired"].includes(item.state)) {
		if (item.packet || item.result || item.votes?.length)
			throw Error("Stale job");
		return item;
	}
	const p = item.packet;
	if (
		!p ||
		config.revision !== item.policy ||
		item.input !== (await digest(config.messages[p.task] + JSON.stringify(p)))
	)
		throw Error("Changed content");
	const { result } = item;
	if (!result) {
		if (["empty", "waiting", "closing", "reviewed"].includes(item.state))
			throw Error("Missing result");
		return item;
	}
	validate(p, result.reply);
	const rows = result.reply.units.reduce((n, u) => n + u.rows.length, 0);
	const ids = new Set(result.candidates.map((c) => c.id));
	const positions = new Set(
		result.candidates.map((c) => [c.unit, c.position].join("/")),
	);
	if (
		rows !== ids.size ||
		rows !== positions.size ||
		rows !== result.candidates.length ||
		result.candidates.some(
			(c) => !result.reply.units.find((u) => u.id === c.unit)?.rows[c.position],
		) ||
		(item.state === "empty") !== (rows === 0)
	)
		throw Error("Invalid candidate set");
	if (item.state === "closing" || item.state === "reviewed")
		checkVotes(item, item.votes ?? []);
	else if (item.votes?.length) throw Error("Unexpected reviews");
	return item;
}

export function checkVotes(item: Detail, votes: TeamVote[]) {
	const choices = z.array(voteSchema).min(1).max(maxRows).parse(votes);
	const allowed = new Map(item.result?.candidates.map((c) => [c.id, c.gate]));
	if (
		choices.length !== allowed.size ||
		new Set(choices.map((v) => v.candidate)).size !== allowed.size ||
		choices.some(
			(v) =>
				!allowed.has(v.candidate) ||
				(v.approve && allowed.get(v.candidate) !== "EXPERT"),
		)
	)
		throw Error("Invalid reviews");
	return choices;
}

// Only after a complete expert review can the originator import proposals.
// The desktop always resolves original pages and computes its own gate.
export async function receive(
	access: LibraryAccess,
	data: Research,
	run: Run,
	item: Detail,
	scope: string,
) {
	if (
		!run.remote ||
		!item.mine ||
		run.remote.id !== item.id ||
		run.remote.scope !== scope ||
		run.remote.policy !== item.policy ||
		item.input !== run.input ||
		!item.result ||
		!["empty", "reviewed"].includes(item.state)
	)
		throw Error("Not an eligible result");
	const expected: Packet = packet(run.plan);
	if (JSON.stringify(expected) !== JSON.stringify(item.packet))
		throw Error("Changed input");
	const output = await resolve(access, data, run, item.result.reply);
	if (output.status === "complete") {
		const votes = checkVotes(item, item.votes ?? []);
		const cursor = new Map<string, number>();
		for (const c of output.candidates) {
			const pos = cursor.get(c.unit) ?? 0;
			cursor.set(c.unit, pos + 1);
			const gate = item.result.candidates.find(
				(g) => g.unit === c.unit && g.position === pos,
			);
			if (!gate) throw Error("Missing gate");
			const vote = votes.find((v) => v.candidate === gate.id);
			if (!vote) throw Error("Missing vote");
			c.team = { approved: vote.approve, reason: vote.reason };
			if (gate.gate === "REJECT" || gate.gate === "HOLD") {
				c.gate = gate.gate;
				c.reason = gate.reason;
			} else if (!vote.approve) {
				c.gate = "HOLD";
				c.reason = "human";
			}
		}
	}
	return finish(data, run, output);
}

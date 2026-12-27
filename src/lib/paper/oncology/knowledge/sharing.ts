import { z } from "zod";
import type { KnowledgeOp } from "@/generated/bindings";
import { digest, digestSchema, nctSchema, pmidSchema } from "./directory.ts";
import { type Relation, reportRole } from "./relations.ts";

// No automatic network access. The connection belongs to this window and
// vault only. A different endpoint or library gets a different outbox.
export type Service = {
	base: string;
	library: string;
	token: string;
	publisher: string;
};
export const disconnected = (): Service => ({
	base: "",
	library: "",
	token: "",
	publisher: "",
});

export function address(base: string) {
	try {
		const uri = new URL(base.trim());
		if (
			!uri.host ||
			uri.username ||
			uri.password ||
			uri.search ||
			uri.hash ||
			(uri.protocol !== "https:" &&
				!(
					uri.protocol === "http:" &&
					["localhost", "127.0.0.1", "[::1]"].includes(uri.hostname)
				))
		)
			return;
		return uri.href.replace(/\/$/, "");
	} catch {
		return;
	}
}
export function configured(s: Service) {
	return (
		!!address(s.base) &&
		z.uuid().safeParse(s.library.trim()).success &&
		/^[A-Za-z0-9_-]{32,128}$/.test(s.token.trim())
	);
}

export function serviceKey(s: Service) {
	return digest(
		JSON.stringify([address(s.base), s.library.trim().toLowerCase()]),
	);
}

export const shareSchema = z.strictObject({
	scope: digestSchema,
	id: z.uuid(),
	link: z.uuid(),
	publish: z.uuid(),
	retract: z.uuid(),
	phase: z.enum(["waiting", "sent", "retract", "withdrawn", "checking"]),
	seq: z.number().int().nonnegative(),
});
export type Share = z.infer<typeof shareSchema>;
export const cursorSchema = z.strictObject({
	scope: digestSchema,
	seq: z.number().int().nonnegative(),
});
export const acknowledgment = z.strictObject({
	seq: z.number().int().nonnegative(),
	revision: z.number().int().positive(),
	withdrawn: z.boolean(),
	replay: z.boolean(),
});
const changeSchema = z.strictObject({
	event: z.uuid(),
	id: z.uuid(),
	seq: z.number().int().positive(),
	action: z.enum(["publish", "withdraw"]),
	mine: z.boolean(),
	revision: z.number().int().positive(),
	pmid: pmidSchema.nullable(),
	study: nctSchema.nullable(),
	role: reportRole.nullable(),
});
export const feedSchema = z.strictObject({
	cursor: z.number().int().nonnegative(),
	snapshot: z.number().int().nonnegative(),
	items: z.array(changeSchema).max(200),
});

export type Feed = z.infer<typeof feedSchema>;

export const teamSchema = z.strictObject({
	snapshot: z.number().int().nonnegative(),
	backend: z.enum(["age", "sql", "sql_fallback", "sql_lag"]),
	next: pmidSchema.nullable(),
	use: z.literal("discovery_only"),
	items: z
		.array(
			z.strictObject({
				pmid: pmidSchema,
				paths: z
					.array(
						z.strictObject({
							study: nctSchema,
							origin: reportRole,
							target: reportRole,
							a_id: z.uuid(),
							b_id: z.uuid(),
							a_rev: z.number().int().positive(),
							b_rev: z.number().int().positive(),
						}),
					)
					.min(1)
					.max(500),
			}),
		)
		.max(50),
});

export type TeamPage = z.infer<typeof teamSchema>;

type Ledger = {
	links?: Relation[];
	shares?: Share[];
	cursors?: z.infer<typeof cursorSchema>[];
};
export const publicLink = (r: Relation) =>
	r.kind === "REPORTS" &&
	!r.retired &&
	!!r.role &&
	nctSchema.safeParse(r.study).success &&
	pmidSchema.safeParse(r.from.pmid).success;

export function shareIntent(scope: string, link: Relation): Share {
	if (!publicLink(link))
		throw Error("A public study and publication are required");
	return shareSchema.parse({
		scope,
		id: crypto.randomUUID(),
		link: link.id,
		publish: crypto.randomUUID(),
		retract: crypto.randomUUID(),
		phase: "waiting",
		seq: 0,
	});
}

export function queue<T extends Ledger>(d: T, entry: Share): T {
	const shares = d.shares ?? [];
	if (entry.phase === "waiting") {
		if (
			!d.links?.some((r) => r.id === entry.link && publicLink(r)) ||
			shares.some(
				(s) =>
					s.scope === entry.scope &&
					s.link === entry.link &&
					s.phase !== "withdrawn" &&
					s.id !== entry.id,
			)
		)
			throw Error("Publication has changed");
	}
	const old = shares.find((s) => s.id === entry.id);
	if (
		old &&
		(old.scope !== entry.scope ||
			old.link !== entry.link ||
			old.phase === "withdrawn" ||
			old.publish !== entry.publish ||
			old.retract !== entry.retract ||
			old.seq !== entry.seq ||
			(old.phase !== entry.phase && entry.phase !== "retract"))
	)
		throw Error("Stale link revision");
	return { ...d, shares: [...shares.filter((s) => s.id !== entry.id), entry] };
}

// Local retirement and the pending withdrawal are written in one revision.
export function reconcile<T extends Ledger>(d: T): T {
	if (!d.shares?.length) return d;
	const active = new Set(d.links?.filter((r) => !r.retired).map((r) => r.id));
	return {
		...d,
		shares: d.shares.map((s) =>
			!active.has(s.link) && s.phase !== "withdrawn" && s.phase !== "checking"
				? { ...s, phase: "retract" as const }
				: s,
		),
	};
}

export function shareRequest(
	entry: Share,
	link: Relation | undefined,
): KnowledgeOp {
	if (entry.phase === "retract")
		return {
			kind: "withdraw",
			event: entry.retract,
			id: entry.id,
			expected: 1,
		};
	if (
		entry.phase !== "waiting" ||
		!link ||
		entry.link !== link.id ||
		!publicLink(link) ||
		!link.from.pmid ||
		!link.study ||
		!link.role
	)
		throw Error("No active publication to send");
	return {
		kind: "publish",
		event: entry.publish,
		id: entry.id,
		pmid: link.from.pmid,
		study: link.study,
		role: link.role,
	};
}

export function acknowledge<T extends Ledger>(
	d: T,
	share: Share,
	response: unknown,
): T {
	const ack = acknowledgment.parse(response);
	if (
		(share.phase === "retract" && (!ack.withdrawn || ack.revision !== 2)) ||
		(share.phase === "waiting" && ack.revision !== 1)
	)
		throw Error("Unexpected revision");
	return {
		...d,
		shares: d.shares?.map((s) => {
			if (
				s.id !== share.id ||
				s.scope !== share.scope ||
				s.phase !== share.phase ||
				s.seq > ack.seq
			)
				return s;
			return {
				...s,
				phase: ack.withdrawn ? ("withdrawn" as const) : ("sent" as const),
				seq: ack.seq,
			};
		}),
	};
}

export function cursor(d: Ledger, scope: string) {
	return d.cursors?.find((row) => row.scope === scope)?.seq ?? 0;
}

export function applyFeed<T extends Ledger>(
	d: T,
	scope: string,
	after: number,
	page: Feed,
): T {
	if (
		cursor(d, scope) !== after ||
		page.cursor > page.snapshot ||
		page.cursor !== after + page.items.length ||
		(page.cursor < page.snapshot && !page.items.length) ||
		page.items.some((r, i) => r.seq !== after + i + 1)
	)
		throw Error("Missing change or stale cursor");
	let shares = d.shares;
	for (const row of page.items) {
		shares = shares?.map((s) => {
			if (
				s.scope !== scope ||
				s.id !== row.id ||
				s.seq > row.seq ||
				s.phase === "withdrawn"
			)
				return s;
			if (row.action === "withdraw")
				return { ...s, seq: row.seq, phase: "withdrawn" as const };
			if (s.phase === "retract" || !row.mine || row.event !== s.publish)
				return s;
			return { ...s, seq: row.seq, phase: "sent" as const };
		});
	}
	const cursors = [
		...(d.cursors ?? []).filter((r) => r.scope !== scope),
		{ scope, seq: page.cursor },
	];
	return reconcile({ ...d, shares, cursors });
}

export function freeze<T extends Ledger>(d: T): T {
	return {
		...d,
		cursors: [],
		shares: d.shares?.map((s) =>
			s.phase === "withdrawn"
				? s
				: { ...s, seq: 0, phase: "checking" as const },
		),
	};
}

// A backup replaces local reading material, but cannot cancel an earlier
// publication. Keep opaque receipts and pending withdrawals in this vault.
// In particular, a pre-withdrawal backup can never override a tombstone.
export function restoredShares(local: Share[] = [], backup: Share[] = []) {
	const rows = new Map(backup.map((s) => [s.id, s]));
	for (const s of local) {
		rows.set(
			s.id,
			s.phase === "withdrawn" || s.phase === "retract"
				? s
				: { ...s, phase: "checking", seq: 0 },
		);
	}
	return [...rows.values()];
}

type Delivery = { link?: Relation; s?: Share };
export function deliveries(d: Ledger, scope: string, query: string) {
	const shares = d.shares?.filter((s) => s.scope === scope) ?? [];
	const active = shares.filter((s) => s.phase !== "withdrawn");
	const posted = new Set(active.map((s) => s.link));
	const links = new Map(d.links?.map((r) => [r.id, r]));
	const rows: Delivery[] = active.map((s) => ({ s, link: links.get(s.link) }));
	for (const link of links.values()) {
		if (publicLink(link) && !posted.has(link.id)) rows.push({ link });
	}
	const term = query.toLowerCase().trim();
	const priority = (r: Delivery) =>
		r.s?.phase === "retract" ? 2 : !r.link || r.s?.phase === "checking" ? 1 : 0;
	return {
		pending: active.filter((s) => s.phase !== "sent").length,
		completed: new Set(
			shares.filter((s) => s.phase === "withdrawn").map((s) => s.link),
		),
		rows: rows
			.filter(({ link, s }) =>
				[s?.id, link?.from.title, link?.study, link?.from.pmid]
					.join(" ")
					.toLowerCase()
					.includes(term),
			)
			.sort(
				(a, b) =>
					priority(b) - priority(a) ||
					(b.link?.created ?? "").localeCompare(a.link?.created ?? ""),
			),
	};
}

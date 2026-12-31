import { domainOf } from "../../../domains.ts";
import { refKey, type Source, sourceKey } from "../../dialogue/notebook.ts";
import {
	type Checked,
	evidenceStatus,
	verifySources,
} from "../../dialogue/sources.ts";
import type { Research } from "../state.ts";
import { definitions, packet, releaseFor } from "./catalog.ts";
import {
	type Candidate,
	type Fact,
	type Node,
	type Packet,
	type Run,
	sourceAt,
} from "./contract.ts";
import { decide, validate } from "./decide.ts";
import type { Fusion } from "./fusion-contract.ts";
import { fusionIndex } from "./fusion-index.ts";
import { lineage, uses } from "./lineage.ts";
import { checksAllUnits } from "./scope.ts";
import type { LibraryAccess } from "./workflow.ts";

export type Entity = {
	key: string;
	type: Node["type"];
	name: string;
	origin?: string;
	aliases?: string[];
};
export type Step = {
	record: Run;
	candidate: Candidate;
	row: Fact;
	from: Entity;
	to: Entity;
	source: Source;
};
export type Trace = {
	root: Entity;
	paths: { first: Step; next: Step[] }[];
	unchecked: number;
	partial: boolean;
};

function entity(record: Run, source: Source, id: string): Entity | undefined {
	const node = record.plan.nodes.find((n) => n.id === id);
	if (!node) return;
	if (node.type === "Report")
		return { key: refKey(source.ref), type: node.type, name: source.ref.title };
	const definition = record.plan.bindings.find((b) => b.symbol === id);
	// Exact approved identity is required across documents. A shared label is
	// not a join key, except for a registry identifier with its fixed type.
	const key =
		definition?.candidate ??
		(node.type === "Study" && /^NCT\d{8}$/.test(node.name)
			? node.name
			: id === "MISSED" || id === "TERMINATED"
				? id
				: undefined);
	if (key) return { key, type: node.type, name: node.name };
}

function rawGraph(data: Research) {
	const registry = lineage(data);
	const entries = definitions(data);
	const steps: Step[] = [];
	const links = new Map(data.links?.map((link) => [link.id, link]));
	for (const { run: record, candidate } of registry.facts.values()) {
		const row = candidate.row;
		const source = sourceAt(record.plan, candidate.unit);
		if (row.kind !== "fact" || !source) continue;
		const from = entity(record, source, row.subject),
			to = entity(record, source, row.object);
		if (!from || !to) continue;
		const relation = candidate.reviews[0]?.link;
		const link = relation ? links.get(relation) : undefined;
		if (row.predicate === "MENTIONS" || row.predicate === "REPORTS") {
			if (!link || link.retired || !registry.evidence(link)) continue;
		}
		const supporting = registry.supporting(record, candidate);
		if (
			!supporting ||
			(/^R\d+$/.test(row.predicate) &&
				!record.plan.bindings.some((b) => b.symbol === row.predicate))
		)
			continue;
		steps.push({ record, candidate, row, from, to, source });
	}
	return { entries, steps };
}

// Project the original evidence onto the reviewed identities. The same
// projection is rebuilt *after* rechecking evidence for both paths and export.
function project(graph: ReturnType<typeof rawGraph>, fusions?: Fusion[]) {
	const { entries } = graph;
	const entities = new Map<string, Entity>();
	const groups = fusions?.length
		? fusionIndex(entries, fusions).groups
		: undefined;
	for (const d of entries) {
		const key = d.candidate.id;
		if (d.row.kind !== "concept" || entities.has(key)) continue;
		const group = groups?.get(key)?.members;
		const primary = group?.[0];
		const name = primary?.row.name ?? d.row.name;
		const aliases = new Set<string>();
		for (const { row } of group ?? [d]) {
			if (row.kind !== "concept") continue;
			if (row.name !== name) aliases.add(row.name);
			if (row.alias && row.alias !== name) aliases.add(row.alias);
		}
		const node = {
			key: primary?.candidate.id ?? key,
			type: d.row.type,
			name,
			origin: (primary ?? d).source.ref.title,
			aliases: [...aliases],
		};
		for (const member of group ?? [d]) entities.set(member.candidate.id, node);
	}
	const choices = new Map<string, Entity>();
	function resolve(value: Entity) {
		const node = entities.get(value.key) ?? value;
		if (node.type !== "Result" && node.type !== "Status")
			choices.set(node.key, node);
		return node;
	}
	const steps = graph.steps.map((s) => ({
		...s,
		from: resolve(s.from),
		to: resolve(s.to),
	}));
	return {
		entries,
		steps,
		entities,
		choices: [...choices.values()].sort((a, b) => a.name.localeCompare(b.name)),
	};
}

export function personalGraph(data: Research) {
	return project(rawGraph(data), data.fusions);
}

// Validate a stored response once per run, then repeat the gate and offset
// checks for each individual claim against the current text. Never cache
// evidence or a validation result across separate reads of the library.
async function replay(current: Map<string, Checked>, records: Set<Run>) {
	const packets = new Map<Run, Packet | null>();
	// Check the original policy, vocabulary edition and symbols even for
	// approvals restored from a backup. Compare once per run, not per row.
	await Promise.all(
		[...records].map(async (record) => {
			const { plan } = record;
			if (plan.release !== (await releaseFor(domainOf(plan), plan)))
				packets.set(record, null);
		}),
	);
	function validated(record: Run) {
		if (packets.has(record)) return packets.get(record);
		packets.set(record, null);
		const p = packet(record.plan);
		validate(p, {
			version: 1,
			release: p.release,
			task: p.task,
			units: p.units.map((u) => ({
				id: u.id,
				complete: true,
				rows: record.candidates
					.filter((c) => c.unit === u.id)
					.map((c) => c.row),
			})),
		});
		packets.set(record, p);
		return p;
	}
	return ({
		record,
		candidate: c,
		source,
	}: Pick<Step, "record" | "candidate" | "source">) => {
		const evidence = current.get(sourceKey(source));
		if (!evidence) return false;
		try {
			const p = validated(record);
			const unit = p?.units.find((u) => u.id === c.unit);
			if (!p || !unit) return false;
			const d = decide(p, unit, c.row, evidence);
			return (
				c.gate === d.gate &&
				c.reason === d.reason &&
				d.start !== undefined &&
				d.start === c.start &&
				d.end === c.end
			);
		} catch {
			return false;
		}
	};
}

function requiredSources(step: Step) {
	return checksAllUnits(step.row.predicate)
		? step.record.plan.sources
		: [step.source];
}

// Path queries and exports must agree on both approved dependencies and
// exclusion checks that reached beyond a claim's own passage.
export async function verifyGraph(
	{ signal, shelf, read, ocr }: LibraryAccess,
	entries: ReturnType<typeof definitions>,
	steps: Step[],
) {
	signal.throwIfAborted();
	const sources = new Map<string, Source>();
	function include(s: Source) {
		if (!s.ocr || ocr) sources.set(sourceKey(s), s);
	}
	for (const entry of entries) include(entry.source);
	for (const step of steps)
		for (const source of requiredSources(step)) include(source);
	const rows = await verifySources(shelf, [...sources.values()], read, signal);
	signal.throwIfAborted();
	const current = new Map(
		rows
			.filter((c) => evidenceStatus(c) === "current")
			.map((c) => [sourceKey(c.source), c]),
	);
	const records = new Set([...entries, ...steps].map((row) => row.record));
	const unchanged = await replay(current, records);
	signal.throwIfAborted();
	const live = entries.filter(unchanged);
	const ids = new Set(live.map((d) => d.candidate.id));
	const facts = steps.filter(
		(step) =>
			uses(step.record, step.candidate).every((b) => ids.has(b.candidate)) &&
			requiredSources(step).every((s) => current.has(sourceKey(s))) &&
			unchanged(step),
	);
	return { entries: live, steps: facts };
}

export async function checkedGraph(access: LibraryAccess, data: Research) {
	const { entries, steps } = rawGraph(data);
	const checked = await verifyGraph(access, entries, steps);
	return {
		...project(checked, data.fusions),
		total: entries.length + steps.length,
	};
}

function connected(steps: Step[], id: string) {
	const direct = steps.filter((s) => s.from.key === id || s.to.key === id);
	const studies = new Set(
		direct
			.filter((s) => s.row.predicate === "INCLUDES" && s.from.key === id)
			.map((s) => s.to.key),
	);
	const indirect = steps.filter(
		(s) =>
			studies.has(s.from.key) &&
			["EVALUATED", "PRIMARY_RESULT"].includes(s.row.predicate),
	);
	return { direct, indirect };
}

// Verify just the selected edges and all definitions that could join them.
// Path queries and dialogue must invalidate the same bridges after a change.
async function checkedSubset(
	access: LibraryAccess,
	data: Research,
	raw: ReturnType<typeof rawGraph>,
	entities: Map<string, Entity>,
	subset: Step[],
) {
	const needs = new Set(
		subset.flatMap((s) => uses(s.record, s.candidate)).map((b) => b.candidate),
	);
	// A third document can bridge two papers even if no fact in the path
	// directly uses its definition. Recheck the whole group before joining.
	const selected = new Set(subset.map((s) => s.candidate.id));
	const groups = new Set(
		[...needs].flatMap((key) => entities.get(key)?.key ?? []),
	);
	const checked = await verifyGraph(
		access,
		raw.entries.filter(
			(d) =>
				needs.has(d.candidate.id) ||
				groups.has(entities.get(d.candidate.id)?.key ?? ""),
		),
		raw.steps.filter((s) => selected.has(s.candidate.id)),
	);
	return project(checked, data.fusions);
}

export async function matchingSteps(
	access: LibraryAccess,
	data: Research,
	matches: (entity: Entity) => boolean,
	priority: (step: Step) => number,
) {
	access.signal.throwIfAborted();
	const raw = rawGraph(data);
	const graph = project(raw, data.fusions);
	const relevant = (s: Step) => matches(s.from) || matches(s.to);
	const ranked = (steps: Step[]) =>
		steps.filter(relevant).sort((a, b) => priority(b) - priority(a));
	const possible = ranked(graph.steps);
	if (!possible.length) return;
	// Keep interactive lookups bounded. A stale alias may disappear when a
	// fusion splits, so repeat the name check on the verified projection.
	const subset = possible.slice(0, 20);
	const verified = await checkedSubset(
		access,
		data,
		raw,
		graph.entities,
		subset,
	);
	const steps = ranked(verified.steps);
	return {
		steps,
		partial: possible.length > subset.length,
		unchecked: subset.length - steps.length,
	};
}

export async function trace(
	access: LibraryAccess,
	data: Research,
	id: string,
): Promise<Trace> {
	access.signal.throwIfAborted();
	const raw = rawGraph(data);
	const { entities, choices, steps } = project(raw, data.fusions);
	const root = choices.find((n) => n.key === id);
	if (!root) throw Error("Unavailable entity");
	const found = connected(steps, id);
	const possible = [...found.direct, ...found.indirect];
	const subset = possible.slice(0, 200);
	const verified = await checkedSubset(access, data, raw, entities, subset);
	const { direct, indirect } = connected(verified.steps, id);
	const paths = direct.map((first) => ({
		first,
		next:
			first.from.key === id && first.row.predicate === "INCLUDES"
				? indirect.filter((s) => s.from.key === first.to.key)
				: [],
	}));
	return {
		root: verified.entities.get(id) ?? { ...root, aliases: [] },
		paths,
		partial: possible.length > subset.length,
		unchecked: subset.length - direct.length - indirect.length,
	};
}

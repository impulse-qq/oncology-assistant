import { refKey, type Source, sourceKey } from "../../dialogue/notebook.ts";
import { type Checked, verifySources } from "../../dialogue/sources.ts";
import type { Research } from "../state.ts";
import { definitions, packet } from "./catalog.ts";
import {
	type Candidate,
	type Fact,
	type Node,
	type Run,
	sourceAt,
} from "./contract.ts";
import { decide, validate } from "./decide.ts";
import { lineage } from "./lineage.ts";
import type { LibraryAccess } from "./workflow.ts";

export type Entity = {
	key: string;
	type: Node["type"];
	name: string;
	origin?: string;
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

export function personalGraph(data: Research) {
	const registry = lineage(data);
	const nodes = new Map<string, Entity>();
	const steps: Step[] = [];
	const links = new Map(data.links?.map((link) => [link.id, link]));
	for (const d of definitions(data)) {
		if (d.row.kind !== "concept") continue;
		const key = d.candidate.id;
		nodes.set(key, {
			key,
			type: d.row.type,
			name: d.row.name,
			origin: d.source.ref.title,
		});
	}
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
		for (const n of [from, to])
			if (!nodes.has(n.key) && n.type !== "Result" && n.type !== "Status")
				nodes.set(n.key, n);
		steps.push({ record, candidate, row, from, to, source });
	}
	const used = new Set(steps.flatMap((s) => [s.from.key, s.to.key]));
	const choices = [...nodes.values()]
		.filter((n) => used.has(n.key))
		.sort((a, b) => a.name.localeCompare(b.name));
	return { registry, choices, steps };
}

function unchanged(step: Step, current: Map<string, Checked>) {
	const { record, candidate: c, source } = step;
	const p = packet(record.plan);
	const unit = p.units.find((u) => u.id === c.unit);
	if (!unit) return false;
	try {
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
		const d = decide(p, unit, c.row, current.get(sourceKey(source)));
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
}

export async function trace(
	access: LibraryAccess,
	data: Research,
	id: string,
): Promise<Trace> {
	const { signal, shelf, read, ocr } = access;
	signal.throwIfAborted();
	const { registry, choices, steps } = personalGraph(data);
	const root = choices.find((n) => n.key === id);
	if (!root) throw Error("Unavailable entity");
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
	const possible = [...direct, ...indirect];
	const subset = possible.slice(0, 200);
	const sources = new Map<string, Source>();
	const needs = new Map<string, Source[]>();
	for (const step of subset) {
		const defs = registry.supporting(step.record, step.candidate);
		if (!defs) continue;
		// The exclusion gate also checked other excerpts in that run.
		const checked =
			step.row.predicate === "EVALUATED"
				? step.record.plan.sources
				: [step.source];
		const required = [...defs, ...checked];
		if (required.some((s) => s.ocr && !ocr)) continue;
		needs.set(step.candidate.id, required);
		for (const s of required) sources.set(sourceKey(s), s);
	}
	const rows = await verifySources(shelf, [...sources.values()], read, signal);
	signal.throwIfAborted();
	const current = new Map(
		rows
			.filter(
				(c) =>
					c.status === "current" && !c.inReferences && c.offset !== undefined,
			)
			.map((c) => [sourceKey(c.source), c]),
	);
	const live = new Set(
		subset.filter(
			(step) =>
				needs.get(step.candidate.id)?.every((s) => current.has(sourceKey(s))) &&
				unchanged(step, current),
		),
	);
	const paths = direct
		.filter((s) => live.has(s))
		.map((first) => ({
			first,
			next:
				first.from.key === id && first.row.predicate === "INCLUDES"
					? indirect.filter((s) => live.has(s) && s.from.key === first.to.key)
					: [],
		}));
	return {
		root,
		paths,
		partial: possible.length > subset.length,
		unchecked: subset.length - live.size,
	};
}

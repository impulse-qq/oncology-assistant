import {
	type DomainId,
	domainOf,
	legacyDomain,
	profile,
} from "../../../domains.ts";
import { completeName } from "../../boundaries.ts";
import { refKey, type Source } from "../../dialogue/notebook.ts";
import { digest } from "../directory.ts";
import type { Research } from "../state.ts";
import {
	accepted,
	allowedDefinition,
	type Candidate,
	currentPolicy,
	type Definition,
	instructions,
	type Mode,
	maxNodes,
	maxShapes,
	type Node,
	node,
	type Packet,
	type Plan,
	parser,
	planSchema,
	type Run,
	type Shape,
	shape,
	sourceAt,
} from "./contract.ts";

export function domainShapes(domain?: DomainId): Shape[] {
	return profile(domain).relations.map(({ id, name, from, to }) => ({
		id,
		name,
		from,
		to,
	}));
}
export const shapes: readonly Shape[] = domainShapes();

export function hasName(text: string, word: string) {
	// No expansion, case folding or substring match inside a longer code.
	if (!word) return false;
	for (
		let start = text.indexOf(word);
		start !== -1;
		start = text.indexOf(word, start + 1)
	) {
		if (completeName(text, start, word.length)) return true;
	}
	return false;
}

export function markName(text: string, word: string) {
	if (!word || text.includes("\uE000")) return "";
	return text.replaceAll(word, (_, at) =>
		completeName(text, at, word.length) ? "\uE000" : word,
	);
}

export function definitions(data: Research) {
	const active: {
		record: Run;
		candidate: Candidate;
		row: Definition;
		source: Source;
	}[] = [];
	for (const run of data.extractions ?? []) {
		if (
			run.status !== "complete" ||
			run.closed ||
			run.plan.task !== "catalog" ||
			!currentPolicy(run.plan, domainOf(data))
		)
			continue;
		for (const candidate of run.candidates) {
			const row = candidate.row;
			if (
				row.kind === "fact" ||
				!allowedDefinition(row, data.domain) ||
				!accepted(candidate) ||
				(run.engine === "worker" && !candidate.team?.approved)
			)
				continue;
			const term = candidate.reviews[0]?.term;
			if (term && !data.terms.some((t) => t.id === term && !t.withdrawn))
				continue;
			const source = sourceAt(run.plan, candidate.unit);
			if (!source?.quote.includes(row.span) || !hasName(row.span, row.name))
				continue;
			active.push({ record: run, candidate, row, source });
		}
	}
	return active;
}

export function relevant(data: Research, sources: Source[]) {
	return definitions(data)
		.filter(({ row }) => sources.some((s) => hasName(s.quote, row.name)))
		.sort((a, b) => a.candidate.id.localeCompare(b.candidate.id));
}

export function studyIdentifiers(sources: Source[]) {
	const names = new Set<string>();
	for (const s of sources)
		for (const m of s.quote.matchAll(/\bNCT\d{8}\b/g)) {
			if (hasName(s.quote, m[0])) names.add(m[0]);
		}
	return names;
}

// Exact duplicates may have independent evidence. Use one approved
// definition per symbol, retaining the other approvals as history.
export function symbols(
	sources: Source[],
	active: ReturnType<typeof relevant>,
	domain?: DomainId,
) {
	const documents = [...new Set(sources.map((s) => refKey(s.ref)))];
	const nodes: Node[] = documents.map((_, i) => ({
		id: `D${i + 1}`,
		name: `Document ${i + 1}`,
		type: "Report",
	}));
	const predicates = domainShapes(domain);
	const bindings: Plan["bindings"] = [];
	// Prefer a single paper's own approved definition over a homonym.
	// Preserve the symbol order and all unrelated bindings in older plans.
	const local = new Map<string, string>();
	if (documents.length === 1) {
		for (const { row, source, candidate } of active) {
			if (row.kind !== "concept" || refKey(source.ref) !== documents[0])
				continue;
			const key = signature(row);
			if (!local.has(key)) local.set(key, candidate.id);
		}
	}
	const names = profile(domain).clinical ? studyIdentifiers(sources) : [];
	let n = 0,
		r = 0;
	for (const name of names) nodes.push({ id: `E${++n}`, name, type: "Study" });
	for (const { row, candidate } of active) {
		if (!allowedDefinition(row, domain))
			throw Error("Definition outside domain");
		if (row.kind === "concept") {
			if (nodes.some((a) => a.name === row.name && a.type === row.type))
				continue;
			const id = `E${++n}`;
			nodes.push({ id, name: row.name, type: row.type });
			bindings.push({
				symbol: id,
				candidate: local.get(signature(row)) ?? candidate.id,
			});
		} else {
			if (
				predicates.some(
					(a) => a.name === row.name && a.from === row.from && a.to === row.to,
				)
			)
				continue;
			const id = `R${++r}`;
			predicates.push({ id, from: row.from, to: row.to, name: row.name });
			bindings.push({ symbol: id, candidate: candidate.id });
		}
	}
	if (nodes.some((a) => a.type === "Study"))
		nodes.push({
			id: "MISSED",
			name: "Primary endpoint not met",
			type: "Result",
		});
	if (nodes.some((a) => a.type === "Project"))
		nodes.push({
			id: "TERMINATED",
			name: "Project terminated",
			type: "Status",
		});
	if (nodes.length > maxNodes || predicates.length > maxShapes)
		throw Error("Too many symbols in selection");
	// Use schema order before hashing, after SQLite restoration, and on the wire.
	return {
		nodes: nodes.map((n) => node.parse(n)),
		shapes: predicates.map((s) => shape.parse(s)),
		bindings,
	};
}

export function releaseFor(
	domain: DomainId,
	schema: Pick<Plan, "nodes" | "shapes">,
) {
	const { policy, edition } = profile(domain);
	return digest(
		JSON.stringify([
			policy,
			parser,
			instructions,
			edition,
			schema.nodes,
			schema.shapes,
		]),
	);
}

export async function makePlan(
	task: Mode,
	sources: Source[],
	entries: ReturnType<typeof relevant>,
	domain: DomainId = legacyDomain,
): Promise<Plan> {
	const { policy } = profile(domain);
	const schema =
		task === "catalog"
			? { nodes: [], shapes: [], bindings: [] }
			: symbols(sources, entries, domain);
	const release = await releaseFor(domain, schema);
	// Preserve the exact original plan and wire representation for old approvals
	// and the existing oncology worker. Other releases explicitly identify their domain.
	return planSchema.parse({
		...(domain === legacyDomain ? {} : { domain }),
		version: 1,
		task,
		policy,
		parser,
		prompt: instructions,
		release,
		...schema,
		sources: sources.map((s) => ({ ...s, review: "pending" })),
	});
}

export function packet(plan: Plan): Packet {
	const documents = [...new Set(plan.sources.map((s) => refKey(s.ref)))];
	const { version, task, release, nodes, shapes } = plan;
	return {
		...(plan.domain ? { domain: plan.domain } : {}),
		version,
		task,
		release,
		nodes,
		shapes,
		units: plan.sources.map((s, i) => ({
			id: `S${i + 1}`,
			doc: `D${documents.indexOf(refKey(s.ref)) + 1}`,
			kind: s.page === null ? "abstract" : s.ocr ? "ocr" : "pdf",
			text: s.quote,
		})),
	};
}

export function signature(row: Definition) {
	return JSON.stringify(
		row.kind === "predicate"
			? [row.name, row.from, row.to]
			: [row.type, row.name, row.alias ?? ""],
	);
}

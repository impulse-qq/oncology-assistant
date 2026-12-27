import { refKey, type Source } from "../../dialogue/notebook.ts";
import { digest } from "../directory.ts";
import { edition } from "../lexicon.ts";
import type { Research } from "../state.ts";
import {
	accepted,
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
	policy,
	type Shape,
	shape,
	sourceAt,
} from "./contract.ts";

const shapes: Shape[] = [
	{
		id: "MENTIONS",
		name: "Mentions a study identifier",
		from: "Report",
		to: "Study",
	},
	{
		id: "REPORTS",
		name: "Reports an analysis of the study",
		from: "Report",
		to: "Study",
	},
	{
		id: "INCLUDES",
		name: "Project includes this study",
		from: "Project",
		to: "Study",
	},
	{
		id: "EVALUATED",
		name: "Study actually evaluated the intervention",
		from: "Study",
		to: "Intervention",
	},
	{
		id: "PRIMARY_RESULT",
		name: "Primary endpoint result",
		from: "Study",
		to: "Result",
	},
	{
		id: "PROJECT_STATUS",
		name: "Explicit status of this project",
		from: "Project",
		to: "Status",
	},
];

function boundary(text: string, word: string, start: number) {
	const stop = start + word.length;
	return (
		!(/^[A-Za-z0-9]/.test(word) && /[\w-]/.test(text[start - 1] ?? "")) &&
		!(/[A-Za-z0-9]$/.test(word) && /[\w-]/.test(text[stop] ?? ""))
	);
}

export function hasName(text: string, word: string) {
	// No expansion, case folding or substring match inside a longer code.
	if (!word) return false;
	for (
		let start = text.indexOf(word);
		start !== -1;
		start = text.indexOf(word, start + 1)
	) {
		if (boundary(text, word, start)) return true;
	}
	return false;
}

export function markName(text: string, word: string) {
	if (!word || text.includes("\uE000")) return "";
	return text.replaceAll(word, (_, at) =>
		boundary(text, word, at) ? "\uE000" : word,
	);
}

export function definitions(data: Research) {
	const active: { candidate: Candidate; row: Definition; source: Source }[] =
		[];
	for (const run of data.extractions ?? []) {
		if (
			run.status !== "complete" ||
			run.closed ||
			run.plan.task !== "catalog" ||
			!currentPolicy(run.plan)
		)
			continue;
		for (const candidate of run.candidates) {
			const row = candidate.row;
			if (
				row.kind === "fact" ||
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
			active.push({ candidate, row, source });
		}
	}
	return active;
}

export function relevant(data: Research, sources: Source[]) {
	return definitions(data)
		.filter(({ row }) => sources.some((s) => hasName(s.quote, row.name)))
		.sort((a, b) => a.candidate.id.localeCompare(b.candidate.id));
}

// Exact duplicates may have independent evidence. Use one approved
// definition per symbol, retaining the other approvals as history.
export function symbols(
	sources: Source[],
	active: ReturnType<typeof relevant>,
) {
	const documents = [...new Set(sources.map((s) => refKey(s.ref)))];
	const nodes: Node[] = documents.map((_, i) => ({
		id: `D${i + 1}`,
		name: `Document ${i + 1}`,
		type: "Report",
	}));
	const predicates: Shape[] = [...shapes];
	const bindings: Plan["bindings"] = [];
	const names = new Set<string>();
	for (const s of sources)
		for (const m of s.quote.matchAll(/\bNCT\d{8}\b/g)) {
			if (hasName(s.quote, m[0])) names.add(m[0]);
		}
	let n = 0,
		r = 0;
	for (const name of names) nodes.push({ id: `E${++n}`, name, type: "Study" });
	for (const { row, candidate } of active) {
		if (row.kind === "concept") {
			if (nodes.some((a) => a.name === row.name && a.type === row.type))
				continue;
			const id = `E${++n}`;
			nodes.push({ id, name: row.name, type: row.type });
			bindings.push({ symbol: id, candidate: candidate.id });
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

export async function makePlan(
	task: Mode,
	sources: Source[],
	entries: ReturnType<typeof relevant>,
): Promise<Plan> {
	const schema =
		task === "catalog"
			? { nodes: [], shapes: [], bindings: [] }
			: symbols(sources, entries);
	const release = await digest(
		JSON.stringify([
			policy,
			parser,
			instructions,
			edition,
			schema.nodes,
			schema.shapes,
		]),
	);
	return planSchema.parse({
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

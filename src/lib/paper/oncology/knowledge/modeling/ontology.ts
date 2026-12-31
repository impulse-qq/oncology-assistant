import { type DomainId, domainOf, profile } from "../../../domains.ts";
import { refKey, type Source } from "../../dialogue/notebook.ts";
import { digest } from "../directory.ts";
import type { Research } from "../state.ts";
import type { definitions } from "./catalog.ts";
import type { Candidate, NodeType, Shape } from "./contract.ts";
import { checkedGraph, type Entity, type Step } from "./query.ts";
import type { LibraryAccess } from "./workflow.ts";

const prefixes = (domain: DomainId) => `@prefix oa: <urn:agentero:${domain}:> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix prov: <http://www.w3.org/ns/prov#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .

oa:model a owl:Ontology .`;

// Literal labels can contain quotes, backslashes and arbitrary Unicode.
// No user-entered term, file path or title is interpolated into an IRI.
function literal(value: string) {
	return JSON.stringify(value.replace(/[\uD800-\uDFFF]/gu, "\uFFFD"));
}

function property(id: string, shape: Pick<Shape, "name" | "from" | "to">) {
	return `oa:${id} a owl:ObjectProperty ;
  rdfs:label ${literal(shape.name)} ;
  rdfs:domain oa:${shape.from} ;
  rdfs:range oa:${shape.to} .
oa:shape_${id} a sh:NodeShape ;
  sh:targetSubjectsOf oa:${id} ;
  sh:class oa:${shape.from} ;
  sh:property [ sh:path oa:${id} ; sh:class oa:${shape.to} ; sh:nodeKind sh:IRI ] .`;
}

function provenance(
	subject: string,
	candidate: Candidate,
	source: Source,
	report: string,
) {
	const id = `oa:evidence_${candidate.id}`;
	const page = source.page ? `oa:page ${source.page}` : 'oa:section "abstract"';
	return `${subject} prov:wasDerivedFrom ${id} .
${id} a prov:Entity ;
  prov:wasDerivedFrom ${report} ;
  ${page} ;
  oa:ocr ${!!source.ocr} ;
  oa:pageDigest ${literal(source.pageHash)} ;
  oa:startUTF16 ${candidate.start} ;
  oa:endUTF16 ${candidate.end} .`;
}

function predicate(step: Step) {
	const { record, row, from, to } = step;
	const binding = record.plan.bindings.find((b) => b.symbol === row.predicate);
	if (/^R\d+$/.test(row.predicate))
		return binding ? `property_${binding.candidate}` : undefined;
	const shape = profile(record.plan.domain).relations.find(
		(s) => s.id === row.predicate,
	);
	if (!binding && shape?.from === from.type && shape.to === to.type)
		return shape.id;
}

type Entry = ReturnType<typeof definitions>[number];
async function serialize(
	entries: Entry[],
	steps: Step[],
	entities: Map<string, Entity>,
	domain: DomainId,
) {
	const classes = new Set<NodeType>();
	const blocks = new Set<string>();
	const reports = new Map<string, string>();
	async function document(source: Source) {
		const key = refKey(source.ref);
		let id = reports.get(key);
		if (!id) {
			id = `oa:report_${await digest(key)}`;
			reports.set(key, id);
			classes.add("Report");
			blocks.add(`${id} a oa:Report .`);
		}
		return id;
	}
	function entity(n: Entity, report: string) {
		if (n.type === "Report") return report;
		const id = `oa:entity_${n.key}`;
		classes.add(n.type);
		blocks.add(`${id} a oa:${n.type} ; rdfs:label ${literal(n.name)} .`);
		return id;
	}
	for (const { candidate, row, source } of entries) {
		const report = await document(source);
		if (row.kind === "concept") {
			const node = entities.get(candidate.id);
			if (!node) throw Error("Missing entity");
			const id = entity(node, report);
			for (const name of [row.name, row.alias])
				if (name && name !== node.name)
					blocks.add(`${id} skos:altLabel ${literal(name)} .`);
			blocks.add(provenance(id, candidate, source, report));
		} else {
			const id = `property_${candidate.id}`;
			classes.add(row.from);
			classes.add(row.to);
			blocks.add(property(id, row));
			blocks.add(provenance(`oa:${id}`, candidate, source, report));
		}
	}
	for (const step of steps) {
		const { candidate, source, from, to, row } = step;
		const id = predicate(step);
		if (!id) throw Error("Missing relation");
		const fixed = profile(domain).relations.find((s) => s.id === id);
		if (fixed) blocks.add(property(id, fixed));
		const report = await document(source);
		const subject = entity(from, report),
			object = entity(to, report);
		const claim = `oa:claim_${candidate.id}`;
		blocks.add(`${subject} oa:${id} ${object} .`);
		blocks.add(`${claim} a rdf:Statement ;
  rdf:subject ${subject} ;
  rdf:predicate oa:${id} ;
  rdf:object ${object} .`);
		if (row.role) blocks.add(`${claim} oa:role ${literal(row.role)} .`);
		blocks.add(provenance(claim, candidate, source, report));
	}
	return `${[
		prefixes(domain),
		...[...classes].sort().map((name) => `oa:${name} a owl:Class .`),
		...blocks,
	].join("\n\n")}\n`;
}

// Verify approvals against today's documents, including every supporting
// definition. A missing or withdrawn symbol must not leave a dangling edge.
export async function ontology(access: LibraryAccess, data: Research) {
	const checked = await checkedGraph(access, data);
	const live = checked.entries;
	const facts = checked.steps.filter((s) => predicate(s));
	const text = await serialize(live, facts, checked.entities, domainOf(data));
	access.signal.throwIfAborted();
	return {
		text,
		definitions: live.length,
		facts: facts.length,
		skipped: checked.total - live.length - facts.length,
	};
}

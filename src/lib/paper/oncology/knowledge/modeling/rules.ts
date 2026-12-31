import { type DomainId, profile } from "../../../domains.ts";
import { clinicalDraft, clinicalFacts } from "./clinical-rules.ts";
import { researchDraft, researchFacts } from "./research-rules.ts";

export {
	background,
	ended,
	evaluated,
	exclude,
	includes,
	missed,
	planned,
	reporting,
} from "./clinical-rules.ts";

import { definitionAt, fold, shortForms, spellings } from "../lexicon.ts";
import { hasName } from "./catalog.ts";
import type { Fact, Packet, Proposal, Reply, Unit } from "./contract.ts";

export function sentences(text: string) {
	const rows: { start: number; span: string }[] = [];
	for (const m of text.matchAll(
		/[^。！？!?\n]+?(?:[。！？!?\n]|\.(?=\s|$)|$)/gu,
	)) {
		const span = m[0].trim();
		if (span.length >= 2)
			rows.push({ start: m.index + m[0].indexOf(span), span });
	}
	return rows;
}

function draft(domain: DomainId, text: string, span: string): Proposal[] {
	const { senses, clinical } = profile(domain);
	const rows: Proposal[] = [];
	for (const m of shortForms(span)) {
		const found = definitionAt(fold(span), m.index, m[0]);
		if (
			!found ||
			found.length > 160 ||
			senses.some(
				(s) => s.short === m[0] && spellings(s).includes(found.toLowerCase()),
			)
		)
			continue;
		// Preserve hyphens in the evidence. The normalized form is for
		// discovery only and may have a different UTF-16 length.
		const alias = span.match(
			new RegExp(
				found.split(" ").join("[ ‐‑‒–—−-]+") +
					"(?=\\s*[\\[(]" +
					m[0] +
					"[\\])])",
			),
		)?.[0];
		if (alias && alias.length <= 160)
			rows.push({ kind: "concept", type: "Term", name: m[0], alias, span });
	}
	return [
		...rows,
		...(clinical ? clinicalDraft(text, span) : researchDraft(domain, span)),
	];
}

function facts(p: Packet, u: Unit, span: string) {
	const nodes = p.nodes.filter((n) => hasName(span, n.name));
	const proposals: Fact[] = profile(p.domain).clinical
		? clinicalFacts(p, u, span)
		: researchFacts(p, span);
	for (const shape of p.shapes.filter(
		(s) => /^R\d+$/.test(s.id) && hasName(span, s.name),
	)) {
		for (const from of nodes.filter((n) => n.type === shape.from))
			for (const to of nodes.filter(
				(n) => n.type === shape.to && n.id !== from.id,
			))
				proposals.push({
					kind: "fact",
					subject: from.id,
					predicate: shape.id,
					object: to.id,
					span,
				});
	}
	return proposals;
}

export function rules(p: Packet): Reply {
	const { version, task, release } = p;
	return {
		version,
		task,
		release,
		units: p.units.map((u) => {
			const rows = new Map<string, Proposal>();
			for (const { span } of sentences(u.text)) {
				for (const row of task === "catalog"
					? draft(profile(p.domain).id, u.text, span)
					: facts(p, u, span)) {
					const key = JSON.stringify(
						row.kind === "fact" && row.predicate !== "MENTIONS"
							? row
							: { ...row, span: "" },
					);
					if (!rows.has(key)) rows.set(key, row);
				}
			}
			return { id: u.id, complete: true, rows: [...rows.values()] };
		}),
	};
}

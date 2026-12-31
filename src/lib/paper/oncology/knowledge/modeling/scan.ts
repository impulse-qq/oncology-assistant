import { profile } from "../../../domains.ts";
import { cutsToken } from "../../boundaries.ts";
import {
	MAX_MODEL_SOURCES,
	refKey,
	type Source,
} from "../../dialogue/notebook.ts";
import { type Article, abstractOf } from "../../dialogue/shelf.ts";
import { bodyPages, fingerprint } from "../../dialogue/sources.ts";
import { normalize } from "../../evidence.ts";
import type { Research } from "../state.ts";
import { definitions, hasName, studyIdentifiers, symbols } from "./catalog.ts";
import { maxRows, type Packet } from "./contract.ts";
import { ended, rules, sentences } from "./rules.ts";
import type { LibraryAccess } from "./workflow.ts";

export type ArticleScan = {
	groups: Source[][];
	unreadable: boolean;
	skipped: number;
};

// A cut through a sentence could omit the only negation. Keep nearby
// qualifiers together, even when they contain no recognizable codes.
function* windows(text: string) {
	let start = 0;
	let end = 0;
	for (const sentence of sentences(text)) {
		const stop = sentence.start + sentence.span.length;
		if (stop - start > 850 && end > start) {
			yield text.slice(start, end);
			start = sentence.start;
		}
		end = stop;
	}
	if (end > start) yield text.slice(start, end);
}

// Consult the local rules for every passage. Known studies and relation
// names can yield facts even when there is no new definition to draft.
function candidateBudget(data: Research) {
	const terms = new Set<string>();
	const projects = new Set<string>();
	for (const { row } of definitions(data)) {
		if (row.kind === "predicate" || row.type === "Study") terms.add(row.name);
		else if (row.type === "Project") projects.add(row.name);
	}
	return (s: Source) => {
		const text = s.quote;
		const kind = s.page === null ? "abstract" : s.ocr ? "ocr" : "pdf";
		const packet: Packet = {
			version: 1,
			task: "catalog",
			release: profile(data.domain).policy,
			domain: data.domain,
			nodes: [],
			shapes: [],
			units: [{ id: "S1", doc: "D1", kind, text }],
		};
		const count = rules(packet).units[0].rows.length;
		const registry = profile(data.domain).clinical
			? studyIdentifiers([s]).size
			: 0;
		if (count + registry > maxRows) return count + registry;
		if (registry) {
			// NCT identifiers can produce facts before any definition is
			// approved. Budget for these immediately, including reports.
			const { nodes, shapes } = symbols([s], [], data.domain);
			const facts = rules({ ...packet, task: "facts", nodes, shapes });
			return count + facts.units[0].rows.length;
		}
		if (count) return count;
		for (const name of terms) if (hasName(text, name)) return 1;
		if (ended.test(text))
			for (const name of projects) if (hasName(text, name)) return 1;
		return 0;
	};
}

export async function scanArticle(
	{ shelf, read, ocr, signal }: LibraryAccess,
	item: Article,
	data: Research,
): Promise<ArticleScan> {
	signal.throwIfAborted();
	const result: ArticleScan = { groups: [], unreadable: false, skipped: 0 };
	const article = shelf.byRef.get(refKey(item.ref));
	if (!article?.row) return result;
	let material: ReturnType<typeof bodyPages> = [];
	if (article.row.has_pdf) {
		let values: Awaited<ReturnType<typeof read>> = [];
		try {
			values = await read(article.row.path, ocr);
		} catch {
			// Encrypted or oversized PDFs can still have a usable abstract.
		}
		signal.throwIfAborted();
		material = bodyPages(values, ocr);
		if (!material.length) result.unreadable = true;
	}
	const abstract = normalize(abstractOf(article));
	if (abstract)
		material.push({
			page: null,
			ocr: undefined,
			text: abstract,
			full: abstract,
		});

	if (!material.length) return result;
	const count = candidateBudget(data);
	let group: Source[] = [];
	let rows = 0;
	for (const { page, ocr, text, full } of material) {
		if (!text) continue;
		const pageHash = await fingerprint(full);
		signal.throwIfAborted();
		const queue = [...windows(text)].reverse();
		while (queue.length) {
			const quote = queue.pop();
			if (!quote || quote.length < 4) continue;
			if (quote.length > 850) {
				result.skipped++;
				continue;
			}
			const source: Source = {
				ref: article.ref,
				page,
				ocr,
				quote,
				pageHash,
				review: "pending",
			};
			const n = count(source);
			if (!n) continue;
			const start = full.indexOf(quote);
			if (
				start < 0 ||
				start !== full.lastIndexOf(quote) ||
				cutsToken(full, start, quote.length)
			) {
				result.skipped++;
				continue;
			}
			if (n > maxRows) {
				// Split unusually dense lists at a whole-sentence boundary
				// rather than quarantining the entire group at validation.
				const parts = sentences(quote);
				if (parts.length < 2) result.skipped++;
				else {
					const at = parts[Math.floor(parts.length / 2)].start;
					queue.push(quote.slice(at), quote.slice(0, at).trimEnd());
				}
				continue;
			}
			if (group.length === MAX_MODEL_SOURCES || rows + n > maxRows) {
				group = [];
				rows = 0;
			}
			if (!group.length) result.groups.push(group);
			group.push(source);
			rows += n;
		}
	}
	return result;
}

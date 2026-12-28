import { cutsToken } from "../../boundaries.ts";
import {
	MAX_MODEL_SOURCES,
	type Source,
	sourceKey,
} from "../../dialogue/notebook.ts";
import { requestedArticle, searchLibrary } from "../../dialogue/recall.ts";
import { type Article, abstractOf } from "../../dialogue/shelf.ts";
import {
	fingerprint,
	locationIssue,
	type Reading,
	readEvidence,
} from "../../dialogue/sources.ts";
import { passageQuery, studyCodes } from "../../dialogue/terms.ts";
import { searchable } from "../../evidence.ts";
import { vocabulary } from "../lexicon.ts";
import type { Research } from "../state.ts";
import { hasName } from "./catalog.ts";
import type { LibraryAccess } from "./workflow.ts";

export const batchSize = 10;
export type Discovery = {
	topic: string;
	offset: number;
	total: number;
	scanned: number;
	unreadable: number;
	skipped: number;
	sources: Source[];
};

// Keep qualifiers and exclusions together on short pages. Never expand a
// match into a truncated context window or the document's references.
async function passages(reading: Reading, result: Discovery, codes: string[]) {
	const unique = new Map<string, Source>();
	for (const quote of reading.quotes) {
		const { source, context } = quote;
		const start = context.indexOf(source.quote);
		if (
			locationIssue(quote) ||
			start < 0 ||
			cutsToken(context, start, source.quote.length)
		) {
			result.skipped++;
			continue;
		}
		const whole =
			!reading.references &&
			context.length <= 850 &&
			(await fingerprint(context)) === source.pageHash;
		const selected = whole ? { ...source, quote: context } : source;
		if (
			codes.length &&
			!codes.some((code) => hasName(searchable(selected.quote), code))
		)
			continue;
		unique.set(sourceKey(selected), selected);
		if (unique.size === 3) break;
	}
	return [...unique.values()];
}

// A topic ranks the catalog first. Papers with no useful metadata remain
// searchable by their PDF. Never use a saved question or a note as evidence.
export async function discoverSources(
	access: LibraryAccess,
	data: Research,
	input: string,
	offset = 0,
): Promise<Discovery> {
	const { signal, shelf, read, ocr } = access;
	signal.throwIfAborted();
	const topic = input.trim();
	const scope = {
		personal: false,
		expand: true,
		senses: vocabulary(data.terms),
		ocr,
	};
	const library = shelf.articles.filter(
		(a) => a.row && (a.row.has_pdf || abstractOf(a)),
	);
	const search = topic
		? await searchLibrary(library, topic, scope, signal)
		: undefined;
	signal.throwIfAborted();
	const order = new Set<Article>(search?.hits.map((h) => h.article));
	const filtered =
		search && (search.terms.pmids.length || search.terms.dois.length);
	for (const item of library) {
		if (
			!search ||
			((filtered || item.row?.has_pdf) && requestedArticle(item, search.terms))
		)
			order.add(item);
	}
	const result: Discovery = {
		topic,
		offset,
		total: order.size,
		scanned: 0,
		skipped: 0,
		unreadable: 0,
		sources: [],
	};
	const matches: Source[][] = [];
	const query = filtered ? passageQuery(topic) : topic;
	const codes = studyCodes(searchable(query));
	for (const item of [...order].slice(offset, offset + batchSize)) {
		signal.throwIfAborted();
		const reading = await readEvidence(item, query, scope, read);
		signal.throwIfAborted();
		result.scanned++;
		if (reading.problem) result.unreadable++;
		let quotes = await passages(reading, result, codes);
		if (!quotes.length && reading.kind === "pdf" && abstractOf(item)) {
			const abstract = await readEvidence(
				item,
				query,
				{ ...scope, abstractOnly: true },
				read,
			);
			quotes = await passages(abstract, result, codes);
		}
		if (quotes.length) matches.push(quotes);
	}
	signal.throwIfAborted();
	// One passage per paper before filling spare slots with more from a paper.
	for (let i = 0; i < 3; i++)
		for (const rows of matches) if (rows[i]) result.sources.push(rows[i]);
	return result;
}

export function defaultSelection(result: Discovery) {
	return result.sources.slice(0, MAX_MODEL_SOURCES);
}

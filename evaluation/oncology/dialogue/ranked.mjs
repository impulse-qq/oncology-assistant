/** Simulate a reader accepting two leading documents and two quotes each.
 * This comparator cannot access task labels, target papers or answer pages. */
import assert from "node:assert/strict";
import { recall } from "../../../src/lib/paper/oncology/dialogue/recall.ts";
import { buildShelf } from "../../../src/lib/paper/oncology/dialogue/shelf.ts";
import {
	readEvidence,
	scanDocuments,
	verifySources,
} from "../../../src/lib/paper/oncology/dialogue/sources.ts";
import { empty } from "../../../src/lib/paper/oncology/workspace.ts";

export function selector(documents) {
	const rows = Object.values(documents).map(({ row }) => row);
	const shelf = buildShelf(empty(), rows);
	const catalog = new Map(
		Object.entries(documents).map(([name, item]) => [
			item.row.path,
			{ name, pages: item.pages },
		]),
	);
	assert.equal(shelf.articles.length, 9);
	const scope = { personal: false, expand: true, ocr: false };
	const pages = async (path) => catalog.get(path).pages;
	const signal = new AbortController().signal;
	return async (text) => {
		const { articles } = shelf;
		const { hits } = recall(articles, text, scope);
		const scan = await scanDocuments(
			articles,
			text,
			true,
			false,
			pages,
			signal,
			undefined,
			hits,
		);
		assert.equal(scan.scanned, articles.length);
		assert.equal(scan.noText + scan.failed, 0);
		const selected = [];
		for (const { article, quotes } of scan.results.slice(0, 2)) {
			const name = catalog.get(article.row.path).name;
			const reading = await readEvidence(article, text, scope, pages);
			assert.deepEqual(reading.quotes[0].source, quotes[0].source);
			for (const { source } of reading.quotes.slice(0, 2))
				selected.push({ source, name });
		}
		const verified = await verifySources(
			shelf,
			selected.map((item) => item.source),
			pages,
			signal,
		);
		assert.ok(verified.every((r) => r.status === "current"));
		return selected;
	};
}

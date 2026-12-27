/** Replay the page text captured from the desktop. No model, network or Vault. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { recall } from "../../../src/lib/paper/oncology/dialogue/recall.ts";
import { buildShelf } from "../../../src/lib/paper/oncology/dialogue/shelf.ts";
import {
	readEvidence,
	verifySources,
} from "../../../src/lib/paper/oncology/dialogue/sources.ts";
import { empty } from "../../../src/lib/paper/oncology/workspace.ts";
import { read } from "../catalog.mjs";

const [source, out, privatePath, option] = process.argv.slice(2);
if (!source || !out) throw Error("Expected extracted.json and results path");
if (option && option !== "--include-other-papers")
	throw Error("Unknown option");
const snapshot = read(source);
const cases = read(new URL("../holdout/cases.json", import.meta.url));
const { pdfs, plan } = read(new URL("../holdout/pdf.json", import.meta.url));
const catalog = [],
	byPath = new Map();
for (const [name, description] of Object.entries(pdfs)) {
	const { row, pages } = snapshot[name];
	assert.equal(pages.length, description.pages);
	catalog.push(row);
	byPath.set(row.path, name);
}
const shelf = buildShelf(empty(), catalog);
const pagesFor = async (path) => snapshot[byPath.get(path)].pages;
const signal = new AbortController().signal;
const data = [
	[
		"id",
		"language",
		"paper",
		"target",
		"catalogRank",
		"found",
		"topPage",
		"pageRank",
		"missing",
		"checked",
	],
];
const packets = [];
for (const c of cases)
	for (const language of ["zh", "en"]) {
		const query = c[language];
		const settings = { personal: false, expand: true, ocr: false };
		const { hits } = recall(shelf.articles, query, settings);
		const row = plan[c.id];
		const materials = {};
		for (const article of shelf.articles) {
			const name = byPath.get(article.row.path);
			const item = await readEvidence(article, query, settings, pagesFor);
			const expected = Object.entries(row.target_pages).find(
				([id]) => id.split(":")[0] === name,
			)?.[1];
			const picks = item.quotes.map((q) => q.source);
			const checked = await verifySources(shelf, picks, pagesFor, signal);
			assert.ok(checked.every((r) => r.status === "current"));
			const rank = hits.findIndex((h) => h.article === article) + 1;
			const pageRank = picks.findIndex((p) => p.page === expected) + 1;
			data.push([
				c.id,
				language,
				name,
				expected ?? "",
				rank || "",
				picks.length,
				picks[0]?.page ?? "",
				pageRank || "",
				item.missing.length,
				checked.length,
			]);
			if (row.papers.includes(name) || option === "--include-other-papers")
				materials[name] = item.quotes;
		}
		packets.push({ id: c.id, language, query, materials });
	}
writeFileSync(out, `${data.map((row) => row.join(",")).join("\n")}\n`);
if (privatePath)
	writeFileSync(privatePath, JSON.stringify(packets), {
		mode: 0o600,
		flag: "wx",
	});

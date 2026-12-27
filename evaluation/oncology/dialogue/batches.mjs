/** End-to-end document discovery without preselecting the right paper.
 * The XML condition treats paragraphs as locations, never as PDF pages.
 * Raw text stays in the licensed, private input directory. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { recall } from "../../../src/lib/paper/oncology/dialogue/recall.ts";
import { buildShelf } from "../../../src/lib/paper/oncology/dialogue/shelf.ts";
import { scanDocuments } from "../../../src/lib/paper/oncology/dialogue/sources.ts";
import { empty } from "../../../src/lib/paper/oncology/workspace.ts";
import { read } from "../catalog.mjs";
import { shelf } from "./shelf.mjs";

const [pdf, xml, out, section = "all"] = process.argv.slice(2);
if (!pdf || !xml || !out)
	throw Error("Expected private PDF extraction, XML directory and CSV path");
const data = [
	[
		"sample",
		"task",
		"language",
		"target",
		"catalog",
		"readAt",
		"inFirstBatch",
		"inAll",
		"location",
		"firstLocation",
		"candidates",
		"firstCandidates",
		"leading",
	],
];
const signal = new AbortController().signal;
const scope = { personal: false, expand: true };
async function exercise(sample, records, tasks) {
	const { articles } = buildShelf(
		empty(),
		records.map((r) => r.row),
	);
	const byPath = new Map(records.map((r) => [r.row.path, r]));
	for (const c of tasks)
		for (const lang of ["zh", "en"]) {
			const q = c[lang];
			const visits = [];
			const readPages = async (path) => {
				visits.push(path);
				return byPath.get(path).pages;
			};
			const search = recall(articles, q, scope);
			const scan = (previous) =>
				scanDocuments(
					articles,
					q,
					scope.expand,
					false,
					readPages,
					signal,
					previous,
					search.hits,
				);
			const first = await scan();
			let all = first;
			while (all.scanned < all.total) all = await scan(all);
			assert.equal(all.scanned, records.length);
			assert.equal(new Set(visits).size, visits.length);
			assert.equal(all.failed + all.noText, 0);
			const idOf = (hit) => byPath.get(hit.article.row.path).name;
			for (const target of c.targets.length ? c.targets : [""]) {
				const [id, location] = target.split(":");
				const rank = (hits) =>
					hits.findIndex((hit) => idOf(hit) === id) + 1 || "";
				const chosen = all.results.find((hit) => idOf(hit) === id);
				const nth =
					visits.findIndex((path) => byPath.get(path).name === id) + 1;
				data.push([
					sample,
					c.id,
					lang,
					id,
					rank(search.hits),
					nth || "",
					rank(first.results),
					rank(all.results),
					location || "",
					chosen?.quotes[0].source.page || "",
					all.results.length,
					first.results.length,
					all.results.slice(0, 5).map(idOf).join("|"),
				]);
			}
		}
}
if (section === "all" || section === "pdf") {
	const actual = read(pdf);
	const { pdfs, plan } = read(new URL("../holdout/pdf.json", import.meta.url));
	const records = Object.entries(pdfs).map(([name, expected]) => {
		assert.equal(actual[name].pages.length, expected.pages);
		return { name, ...actual[name] };
	});
	const tasks = read(new URL("../holdout/cases.json", import.meta.url)).map(
		(c) => ({
			...c,
			targets: Object.entries(plan[c.id].target_pages).map(
				([uid, n]) => `${uid.split(":")[0]}:${n}`,
			),
		}),
	);
	await exercise("pdf", records, tasks);
}
if (section === "all" || section === "xml") {
	const { papers, cases } = shelf(xml);
	const docs = new Map(
		["development", "holdout"]
			.flatMap((name) => read(join(xml, `${name}.json`)))
			.map((d) => [d.id, d]),
	);
	const records = papers.map(({ id, title, abstract, pmid }) => ({
		name: id,
		row: {
			id,
			title,
			abstract,
			pmid,
			has_pdf: true,
			added_at: "2025-01-01",
			path: `papers/${id}`,
		},
		pages: docs
			.get(id)
			.sections.map(({ text }, i) => ({ page: i + 1, text, ocr: false })),
	}));
	const tasks = [
		...cases.map((c) => ({ ...c, targets: [c.target] })),
		...read(new URL("../cases.json", import.meta.url)),
		...read(new URL("../transfer.json", import.meta.url)),
	];
	await exercise("xml", records, tasks);
}
writeFileSync(out, `${data.map((r) => r.join(",")).join("\n")}\n`, {
	flag: "wx",
});
console.log("recorded", data.length - 1);

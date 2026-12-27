/** Ordering controls, on the H and F experiments only. No answer enters a ranker. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { recall } from "../../../src/lib/paper/oncology/dialogue/recall.ts";
import { buildShelf } from "../../../src/lib/paper/oncology/dialogue/shelf.ts";
import { readEvidence } from "../../../src/lib/paper/oncology/dialogue/sources.ts";
import { contains } from "../../../src/lib/paper/oncology/dialogue/terms.ts";
import { searchable } from "../../../src/lib/paper/oncology/evidence.ts";
import { empty } from "../../../src/lib/paper/oncology/workspace.ts";
import { read } from "../catalog.mjs";
import { shelf } from "./shelf.mjs";

const [pdf, xml, out] = process.argv.slice(2);
if (!out)
	throw Error("Expected paths for the PDF text, XML corpus and a local CSV");
const data = [
	["task", "language", "target", "method", "readAt", "inFirstBatch", "inAll"],
];
const scope = { personal: false, expand: true, ocr: false };

function rank(records, terms, count, field) {
	const raw = new Set(terms.literal);
	const df = new Map();
	for (const r of records)
		for (const w of r[field]) df.set(w, 1 + (df.get(w) ?? 0));
	const score = (record) =>
		record[field].reduce(
			(s, w) =>
				s +
				Math.log(1 + (count + 1) / (df.get(w) + 1)) *
					(raw.has(w) ? 1 : 0.55) *
					(w.includes(" ") ? 1.4 : 1),
			0,
		);
	return records
		.map((r) => ({ ...r, score: score(r) }))
		.sort((a, b) => b.score - a.score);
}

function ranked(records, terms, count) {
	const shown = rank(records, terms, count, "first");
	const visible = rank(records, terms, count, "visible");
	const combined = rank(records, terms, count, "all");
	const fuse = (list) =>
		list
			.map((r, i) => ({
				...r,
				score: 3 / (11 + i) + (r.catalog ? 1 / (10 + r.catalog) : 0),
			}))
			.sort((a, b) => b.score - a.score);
	return {
		catalog: records,
		shown,
		combined,
		fused: fuse(shown),
		visible,
		blend: fuse(combined),
	};
}

async function measure(records, tasks) {
	const { articles } = buildShelf(
		empty(),
		records.map((r) => r.row),
	);
	const byPath = new Map(records.map((r) => [r.row.path, r]));
	const readPages = async (path) => byPath.get(path).pages;
	for (const c of tasks)
		for (const lang of ["zh", "en"]) {
			if (!c.targets.length) continue;
			const q = c[lang];
			const { hits, terms } = recall(articles, q, scope);
			const ordered = [
				...new Set([...hits.map((h) => h.article), ...articles]),
			];
			const words = [...terms.literal, ...terms.hints];
			const rows = [];
			const signals = (text) => {
				const value = searchable(text);
				return words.filter((w) => contains(value, w));
			};
			for (const [i, article] of ordered.entries()) {
				const view = await readEvidence(article, q, scope, readPages);
				if (view.kind !== "pdf" || !view.quotes.length) continue;
				rows.push({
					name: byPath.get(article.row.path).name,
					read: i + 1,
					catalog: i < hits.length ? i + 1 : 0,
					first: signals(view.quotes[0].source.quote),
					visible: signals(
						view.quotes
							.slice(0, 3)
							.map((p) => p.source.quote)
							.join("\n"),
					),
					all: signals(view.quotes.map((p) => p.source.quote).join("\n")),
				});
			}
			const all = ranked(rows, terms, records.length);
			const first = ranked(
				rows.filter((r) => r.read <= 10),
				terms,
				Math.min(10, records.length),
			);
			for (const target of c.targets) {
				const name = target.split(":")[0];
				const order =
					ordered.findIndex((a) => byPath.get(a.row.path).name === name) + 1;
				const index = (list) =>
					list.findIndex((r) => r.name === name) + 1 || "";
				for (const method of Object.keys(all))
					data.push([
						c.id,
						lang,
						name,
						method,
						order,
						index(first[method]),
						index(all[method]),
					]);
			}
		}
}
const actual = read(pdf);
const { pdfs } = read(new URL("../holdout/pdf.json", import.meta.url));
await measure(
	Object.keys(pdfs).map((name) => ({ name, ...actual[name] })),
	read(new URL("../holdout/cases.json", import.meta.url)),
);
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
await measure(
	records,
	cases.map((c) => ({ ...c, targets: [c.target] })),
);
writeFileSync(out, `${data.map((r) => r.join(",")).join("\n")}\n`, {
	flag: "wx",
});
console.log("recorded", data.length - 1);

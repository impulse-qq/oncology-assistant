/** B vs C on previously unseen prompts derived only from simulated notes. */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { recall } from "../../../src/lib/paper/oncology/dialogue/recall.ts";
import { buildShelf } from "../../../src/lib/paper/oncology/dialogue/shelf.ts";
import { contains } from "../../../src/lib/paper/oncology/dialogue/terms.ts";
import { searchable } from "../../../src/lib/paper/oncology/evidence.ts";
import {
	empty,
	fromLibrary,
} from "../../../src/lib/paper/oncology/workspace.ts";
import { read } from "../catalog.mjs";

const [materials, prompts, output] = process.argv.slice(2);
if (!materials || !prompts || !output)
	throw Error("Expected the local narrow.mjs data, query file and output path");
const { papers, cases } = read(materials);
const input = read(prompts);
const original = read(new URL("./narrow.json", import.meta.url));
assert.equal(papers.length, 31);
assert.equal(input.length, 31);
const rows = papers.map(({ memo, ...p }) => p);
const records = rows.map((r, i) => ({
	...fromLibrary(r, "2025-01-02"),
	memo: papers[i].memo,
}));
const { articles } = buildShelf({ ...empty(), papers: records }, rows);
const csv = [
	[
		"id",
		"lang",
		"scope",
		"expand",
		"target",
		"rank",
		"field",
		"matchedNote",
		"candidates",
		"first",
		"firstField",
		"firstNote",
		"top5",
	],
];
for (const [i, q] of input.entries()) {
	const target = cases[i].target;
	const memo = papers.find((p) => p.id === target).memo;
	assert.equal(original[i][0], target);
	assert.equal(original[i][3], memo);
	assert.equal(q.id, `N${String(i + 1).padStart(2, "0")}`);
	for (const lang of ["zh", "en"]) {
		for (const expand of [false, true]) {
			for (const personal of [false, true]) {
				const { hits, terms } = recall(articles, q[lang], { personal, expand });
				const pos = hits.findIndex((r) => r.article.ref.id === target);
				const known = (note) =>
					[...terms.literal, ...terms.hints].some((w) =>
						contains(searchable(note), w),
					);
				csv.push([
					q.id,
					lang,
					personal ? "C" : "B",
					Number(expand),
					target,
					pos >= 0 ? pos + 1 : "",
					hits[pos]?.lead.field ?? "",
					Number(known(memo)),
					hits.length,
					hits[0]?.article.ref.id ?? "",
					hits[0]?.lead.field ?? "",
					hits[0] ? Number(known(hits[0].article.paper.memo)) : "",
					hits
						.slice(0, 5)
						.map((r) => r.article.ref.id)
						.join("|"),
				]);
			}
		}
	}
}
assert.equal(csv.length, 249);
writeFileSync(output, `${csv.map((row) => row.join(",")).join("\n")}\n`, {
	flag: "wx",
});

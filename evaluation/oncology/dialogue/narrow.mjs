/** Matched-topic test on 31 papers not previously used as passage targets. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { recall } from "../../../src/lib/paper/oncology/dialogue/recall.ts";
import { buildShelf } from "../../../src/lib/paper/oncology/dialogue/shelf.ts";
import {
	empty,
	fromLibrary,
} from "../../../src/lib/paper/oncology/workspace.ts";
import { loadCatalog, read } from "../catalog.mjs";

const [work, out, privateCopy] = process.argv.slice(2);
if (!work || !out)
	throw new Error("Expected directory with licensed data and output path");
const cases = read(new URL("./narrow.json", import.meta.url));
const used = new Set(
	read(new URL("./transfer.json", import.meta.url)).map(
		(q) => q.target.split(":")[0],
	),
);
for (const split of ["development", "holdout"]) {
	const pack = loadCatalog(join(work, `${split}.json`), split);
	const prompts =
		split === "development"
			? [...pack.cases, ...read(new URL("transfer.json", pack.root))]
			: pack.cases;
	for (const q of prompts)
		for (const key of q.targets) used.add(key.split(":")[0]);
}
const rows = read(join(work, "shelf.json"))
	.filter((r) => !used.has(r.id))
	.map((r) => ({
		...r,
		path: `papers/${r.id}`,
		added_at: "2025-01-01T12:00:00Z",
	}));
const lookup = new Map(cases.map((entry) => [entry[0], entry]));
if (
	rows.length !== 31 ||
	lookup.size !== 31 ||
	!rows.every((r) => lookup.get(r.id)?.length === 5)
)
	throw new Error("Check target pool");
const records = rows.map((r) => ({
	...fromLibrary(r, "2025-01-02"),
	memo: lookup.get(r.id)[3],
}));
const { articles } = buildShelf({ ...empty(), papers: records }, rows);
const table = [
	[
		"id",
		"form",
		"includeNotes",
		"expand",
		"rank",
		"candidates",
		"targetField",
		"bestRank",
		"worstRank",
	],
];
for (const [i, [target, zh, en, , cue]] of cases.entries()) {
	for (const [form, input] of [
		["zh", zh],
		["en", en],
		["cue", cue],
	]) {
		for (const expand of [false, true])
			for (const personal of [false, true]) {
				const { hits } = recall(articles, input, { personal, expand });
				const rank = hits.findIndex((h) => h.article.ref.id === target);
				table.push([
					i + 1,
					form,
					personal,
					expand,
					rank === -1 ? null : rank + 1,
					hits.length,
					hits[rank]?.lead.field ?? null,
					rank < 0
						? null
						: hits.findIndex((r) => r.score === hits[rank].score) + 1,
					rank < 0
						? null
						: hits.findLastIndex((r) => r.score === hits[rank].score) + 1,
				]);
			}
	}
}
writeFileSync(out, `${table.map((r) => r.join(",")).join("\n")}\n`);
if (privateCopy)
	writeFileSync(
		privateCopy,
		JSON.stringify({
			papers: rows.map((r, i) => ({ ...r, memo: records[i].memo })),
			cases: cases.map(([target, zh, en, , personal]) => ({
				target,
				zh,
				en,
				personal,
			})),
		}),
		{ mode: 0o600, flag: "wx" },
	);

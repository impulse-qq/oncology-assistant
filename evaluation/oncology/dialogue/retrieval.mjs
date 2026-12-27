/** Compare article recall and paragraph recall. Store only ranks, never article text. */
import { writeFileSync } from "node:fs";
import {
	missingNamedTerms,
	rank,
} from "../../../src/lib/paper/oncology/evidence.ts";
import { relatedTerms } from "../../../src/lib/paper/oncology/related.ts";
import { shelf } from "./shelf.mjs";

const [work, out] = process.argv.slice(2);
if (!work || !out)
	throw new Error("Expected directory of licensed files and output path");
const { papers, catalog, cases } = shelf(work);
const pools = {
	passage: catalog,
	metadata: papers.map((item) => ({
		paper: item.id,
		page: null,
		text: `${item.title} ${item.abstract}`,
	})),
	personal: papers.map((item) => ({
		paper: item.id,
		page: null,
		text: `${item.title} ${item.abstract} ${item.memo} ${item.next}`,
	})),
};

function combine(left, right) {
	const joined = [];
	for (let i = 0; i < Math.max(left.length, right.length); i++) {
		if (left[i]) joined.push(left[i]);
		if (right[i]) joined.push(right[i]);
	}
	const scores = new Map();
	for (const list of [left, right])
		for (const id of new Set(list)) {
			const incremental = 1 / (10 + list.indexOf(id) + 1);
			scores.set(id, (scores.get(id) ?? 0) + incremental);
		}
	return {
		original: left,
		related: right,
		alternate: [...new Set(joined)],
		rrf: [...scores.keys()].sort((a, b) => scores.get(b) - scores.get(a)),
	};
}

const observations = [];
for (const item of cases) {
	for (const wording of ["zh", "en", "personal"]) {
		for (const [scope, pool] of Object.entries(pools)) {
			if (scope === "passage" && wording === "personal") continue;
			const text = item[wording];
			const missing = missingNamedTerms(pool, text);
			const expanded = [text, ...relatedTerms(text)].join(" ");
			const query = (q) =>
				missing.length ? [] : rank(pool, q, false).map((s) => s.paper);
			const target =
				scope === "passage" ? item.target : item.target.split(":")[0];
			const result = combine(query(text), query(expanded));
			const ranks = {};
			for (const [method, list] of Object.entries(result)) {
				const first = list.slice(0, 10).indexOf(target);
				ranks[method] = first < 0 ? null : first + 1;
			}
			observations.push({ id: item.id, wording, scope, missing, ranks });
		}
	}
}
writeFileSync(out, `${JSON.stringify(observations, null, 2)}\n`);

for (const scope of Object.keys(pools)) {
	for (const wording of ["zh", "en", "personal"]) {
		const rows = observations.filter(
			(r) => r.wording === wording && r.scope === scope,
		);
		if (!rows.length) continue;
		const summary = Object.keys(rows[0].ranks).map((key) => {
			const values = rows.map((r) => r.ranks[key] ?? 11);
			return [key, [1, 5, 10].map((n) => values.filter((r) => r <= n).length)];
		});
		console.log(
			scope,
			wording,
			rows.length,
			JSON.stringify(Object.fromEntries(summary)),
		);
	}
}

/** Re-run the same questions with optional related terms, without any model call. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	missingNamedTerms,
	rank,
} from "../../src/lib/paper/oncology/evidence.ts";
import { relatedTerms } from "../../src/lib/paper/oncology/related.ts";
import { loadCatalog, read, selectFour } from "./catalog.mjs";

const [work, output, modelInput] = process.argv.slice(2);
if (!work || !output)
	throw new Error(
		"Expected work directory, rankings file and optional private embedding input",
	);

const rows = [];
const privateInputs = [];
const article = (key) => key.split(":")[0];
for (const [name, split] of [
	["dev", "development"],
	["test", "holdout"],
]) {
	const { catalog, cases, labels, manifest, root } = loadCatalog(
		join(work, `${name}.json`),
		split,
	);
	const groups = [[split, cases]];
	if (split === "development") {
		const extra = read(new URL("transfer.json", root));
		const used = new Set(cases.flatMap((item) => item.targets.map(article)));
		const fresh = extra.flatMap((item) => item.targets.map(article));
		if (
			fresh.length !== 12 ||
			new Set(fresh).size !== 12 ||
			fresh.some((id) => used.has(id))
		)
			throw new Error(
				"The transfer test requires twelve previously unmarked papers",
			);
		groups.push(["transfer", extra]);
	} else {
		const variants = read(new URL("rephrased.json", root));
		groups.push([
			"rephrased",
			cases
				.filter((item) => item.targets.length)
				.map((item) => {
					const { zh, en } = variants[item.id];
					return { ...item, zh, en };
				}),
		]);
	}
	const queries = [];
	for (const [group, questions] of groups) {
		for (const q of questions) {
			if (!q.en || !q.zh || q.targets.some((key) => !labels.has(key)))
				throw new Error(`Incomplete case ${q.id}`);
			const four = selectFour(manifest, q);
			const subset = catalog.filter((s) => four.has(article(s.paper)));
			for (const language of ["zh", "en"]) {
				const question = q[language];
				const hints = relatedTerms(question);
				const extended = [question, ...hints].join(" ");
				const key = { group, id: q.id, language };
				if (modelInput && q.targets.length)
					queries.push({ ...key, question, selected: [...four] });
				for (const scope of ["all", "selected"]) {
					const pool = scope === "all" ? catalog : subset;
					// The name check always sees the original question.
					const missing = missingNamedTerms(pool, question);
					const lookup = (query) =>
						missing.length ? [] : rank(pool, query, false).map((s) => s.paper);
					const base = lookup(question);
					rows.push({
						...key,
						scope,
						...(scope === "selected" ? { selected: [...four] } : {}),
						missing,
						hints,
						base,
						related: hints.length ? lookup(extended) : base,
					});
				}
			}
		}
	}
	if (modelInput) privateInputs.push({ catalog, queries });
}
if (rows.length !== 180) throw new Error("Incomplete comparison");
writeFileSync(output, `${JSON.stringify(rows, null, 2)}\n`);
// Contains licensed full-text passages. Keep this file outside the repository.
if (modelInput)
	writeFileSync(modelInput, JSON.stringify(privateInputs), {
		mode: 0o600,
		flag: "wx",
	});

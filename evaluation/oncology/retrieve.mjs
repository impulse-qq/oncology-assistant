/** Offline development evaluation against the exact same ranker as the desktop UI. */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import {
	missingNamedTerms,
	rank,
	segment,
} from "../../src/lib/paper/oncology/evidence.ts";

const read = (f) => JSON.parse(readFileSync(f, "utf8"));
const [input, output, split = "development", mode = "guarded"] =
	process.argv.slice(2);
if (!["guarded", "rank-only"].includes(mode))
	throw new Error("Expected guarded or rank-only");
if (!input || !output || !["development", "holdout"].includes(split))
	throw new Error(
		"Expected corpus, output and optional split (development or holdout)",
	);
const root = new URL(
	split === "development" ? "./" : "./holdout/",
	import.meta.url,
);
const manifest = read(new URL("corpus.json", root));
const cases = read(new URL("cases.json", root));
const data = read(input);
const catalog = [];
for (const entry of manifest) {
	const doc = data.find((d) => d.id === entry.id);
	if (
		!doc?.license.includes(entry.license) ||
		doc.sections.length !== entry.paragraphs
	)
		throw new Error(`Missing article or changed license ${entry.id}`);
	const body = doc.sections.map((p) => p.text).join("\n");
	if (createHash("sha256").update(body).digest("hex") !== entry.sha256)
		throw new Error(`Article changed ${entry.id}`);
	// Each paragraph is a stable source identifier. These XML files contain no PDF page numbers.
	for (const [i, p] of doc.sections.entries()) {
		catalog.push(...segment(`${doc.id}:${i + 1}`, null, p.text));
	}
}
const labels = new Set(catalog.map((s) => s.paper));
const results = [];
for (const c of cases) {
	if (c.targets.some((target) => !labels.has(target)))
		throw new Error(`Missing target in ${c.id}`);
	for (const language of ["zh", "en"]) {
		for (const expand of [false, true]) {
			const start = performance.now();
			const missing =
				mode === "guarded" ? missingNamedTerms(catalog, c[language]) : [];
			const hits = missing.length ? [] : rank(catalog, c[language], expand);
			const elapsed = Math.round(performance.now() - start);
			const expected = c.targets;
			const ids = hits.map((h) => h.paper);
			results.push({
				id: c.id,
				kind: c.kind,
				language,
				expand,
				elapsed,
				expected,
				missing,
				found: expected.filter((s) => ids.includes(s)),
				ids,
				hops: hits.filter((h) => h.expanded).length,
				passages: hits.map(({ paper, text }) => ({ paragraph: paper, text })),
			});
		}
	}
}
writeFileSync(output, JSON.stringify(results));
for (const language of ["zh", "en"]) {
	for (const expand of [false, true]) {
		const lines = results.filter(
			(r) => r.language === language && r.expand === expand,
		);
		const counts = ["single", "comparison", "counter", "insufficient"].map(
			(kind) => {
				const items = lines.filter((r) => r.kind === kind);
				if (kind === "insufficient")
					return (
						"empty " +
						items.filter((r) => !r.ids.length).length +
						"/" +
						items.length
					);
				return (
					kind +
					" " +
					items.flatMap((r) => r.found).length +
					"/" +
					items.flatMap((r) => r.expected).length
				);
			},
		);
		console.log(
			language,
			Number(expand),
			counts.join(", "),
			"expanded hits",
			lines.reduce((n, r) => n + r.hops, 0),
		);
	}
}

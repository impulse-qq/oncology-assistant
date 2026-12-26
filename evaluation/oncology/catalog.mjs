import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { segment } from "../../src/lib/paper/oncology/evidence.ts";

export const read = (f) => JSON.parse(readFileSync(f, "utf8"));

export function loadCatalog(input, split) {
	const root = new URL(
		split === "development" ? "./" : "./holdout/",
		import.meta.url,
	);
	const manifest = read(new URL("corpus.json", root));
	const cases = read(new URL("cases.json", root));
	const data = read(input);
	if (
		new Set(data.map((d) => d.id)).size !== manifest.length ||
		data.length !== manifest.length
	)
		throw new Error("Unexpected article list");
	const catalog = [];
	for (const entry of manifest) {
		const doc = data.find((d) => d.id === entry.id);
		if (
			!doc?.license.includes(entry.license) ||
			entry.license !== "https://creativecommons.org/licenses/by/4.0/" ||
			entry.pmid !== doc.pmid ||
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
	return { catalog, labels, manifest, cases, root };
}

export function selectFour(manifest, c) {
	const relevant = new Set(c.targets.map((key) => key.split(":")[0]));
	// Conditional on the reader already knowing the relevant publication(s).
	// Add other articles deterministically, without consulting the ranker.
	const others = manifest
		.map(({ id }) => id)
		.filter((id) => !relevant.has(id))
		.sort();
	return new Set([...relevant, ...others].slice(0, 4));
}

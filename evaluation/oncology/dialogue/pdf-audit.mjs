/** Check only source-backed outputs. Never publish the private review packet. */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { normalize, verify } from "../../../src/lib/paper/oncology/evidence.ts";
import { read } from "../catalog.mjs";

const [directory, responses, review, labels, output] = process.argv.slice(2);
if (!directory || !responses || !review)
	throw new Error(
		"Expected desktop directory, replay, private review, optional labels and output",
	);
const sha = (text) => createHash("sha256").update(text).digest("hex");
const tasks = read(join(directory, "baseline.json"));
const pdf = read(join(directory, "extracted.json"));
const verdicts = labels ? read(labels) : {};
const questions = read(new URL("../holdout/cases.json", import.meta.url));
const cases = [];
const audit = {};
for (const task of tasks) {
	const id = `${task.id}-${task.language}`;
	const row = {
		id,
		passages: task.selected.map((p) => [p.id, p.paper, p.page]),
		status: "not_sent",
	};
	cases.push(row);
	if (!task.which) continue;
	const raw = read(join(responses, `${row.id}.json`));
	const file = readFileSync(join(directory, `call-${task.which}.json`));
	if (raw.id !== id || raw.request !== sha(file))
		throw new Error(`Different replay request ${id}`);
	Object.assign(row, {
		request: raw.request,
		elapsed_ms: raw.elapsed_ms,
		status: raw.status,
	});
	if (raw.response !== undefined)
		Object.assign(row, {
			prompt: raw.prompt,
			output: raw.output,
			response: sha(raw.response),
		});
	if (raw.status !== "stop") continue;
	let analysis;
	try {
		analysis = verify(raw.response, task.selected);
	} catch {
		row.status = "format";
		continue;
	}
	row.status = "ok";
	row.gaps = analysis.gaps.length;
	row.rejected = analysis.rejected;
	row.findings = analysis.accepted.map(({ claim, quote, passage }) => {
		const { page, paper, text } = passage;
		const card = {
			question: questions.find((q) => q.id === task.id)[task.language],
			claim,
			quote,
			text,
			page,
			paper,
		};
		const key = sha(JSON.stringify(card)).slice(0, 16);
		audit[key] = card;
		const rawPage = pdf[paper].pages.find((p) => p.page === page);
		const pageMatch = !!rawPage && normalize(rawPage.text).includes(quote);
		if (labels && !verdicts[key]) throw new Error(`Missing review ${key}`);
		return {
			source: passage.id,
			page_match: pageMatch,
			label: verdicts[key]?.[0],
			responsive: verdicts[key]?.[1],
		};
	});
}
writeFileSync(review, JSON.stringify(audit, null, 2), { mode: 0o600 });
if (labels && output) {
	if (Object.keys(verdicts).length !== Object.keys(audit).length)
		throw new Error("Unexpected labels");
	writeFileSync(output, `${JSON.stringify(cases, null, 2)}\n`);
}
console.log(
	cases.length,
	"questions",
	Object.keys(audit).length,
	"unique cards",
);

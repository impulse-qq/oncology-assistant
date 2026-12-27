/** Apply the application's exact preview & reply parser to public fixtures.
 * Output includes excerpts. Use only a private directory, outside the repo. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	decodeReply,
	prepareRequest,
	SYSTEM,
} from "../../../src/lib/paper/oncology/dialogue/model.ts";
import { read } from "../catalog.mjs";
import { selector } from "./ranked.mjs";

const single = process.argv.includes("--single");
const ranked = process.argv.includes("--ranked");
assert.ok(!single || !ranked);
const [material, destination, results] = process.argv
	.slice(2)
	.filter((arg) => arg !== "--single" && arg !== "--ranked");
if (!material || !destination)
	throw Error(
		"Use extracted.json for --ranked, otherwise private document.mjs output. Include an output path.",
	);
const expected = read(new URL("../holdout/cases.json", import.meta.url));
const study = read(new URL("../holdout/pdf.json", import.meta.url));
const packets = [];
const check = [];
function add(id, subject, task, sources, lang, roles) {
	const request = prepareRequest(subject, task, sources, lang === "zh");
	if (!request || (request.missing.length && !single)) {
		packets.push({ id, skip: !request ? "no selection" : "unmatched name" });
		return;
	}
	const body = {
		model: "oa-eval",
		stream: false,
		messages: [
			{ role: "system", content: SYSTEM },
			{ role: "user", content: request.input },
		],
	};
	// The single-excerpt ablation keeps the full comparison question
	// constant, including names absent on this side. Mark those packets
	// as simulation only. The actual app would block them before sending.
	const simulated = request.missing.length > 0;
	packets.push({ id, body, ...(simulated ? { simulated } : {}) });
	if (results) {
		const reply = read(join(results, `${id}.json`));
		assert.equal(id, reply.id);
		let parsed;
		if (reply.status === "stop" && reply.elapsed_ms < 120000) {
			try {
				parsed = decodeReply(request, reply.response);
			} catch {}
		}
		check.push({
			id,
			simulated,
			status: reply.status,
			ms: reply.elapsed_ms,
			prompt: reply.usage.prompt_tokens,
			output: reply.usage.completion_tokens,
			valid: !!parsed,
			rejected: parsed?.rejected,
			sha256: reply.sha256,
			items: sources.map((s, i) => ({
				...roles[i],
				page: s.page,
				text: s.quote,
				suggestion: parsed?.items[i].suggestion,
			})),
		});
	}
}
const notebook = read(material);
const choose = ranked
	? selector(
			Object.fromEntries(
				Object.keys(study.pdfs).map((name) => [name, notebook[name]]),
			),
		)
	: undefined;
const all = ranked
	? expected.flatMap((row) =>
			["zh", "en"].map((language) => ({
				id: row.id,
				language,
				query: row[language],
			})),
		)
	: notebook;
assert.equal(all.length, 24);
for (const item of all) {
	const row = expected.find((t) => t.id === item.id);
	assert.equal(item.query, row[item.language]);
	const selection = choose
		? await choose(item.query)
		: study.plan[item.id].papers.flatMap((name) =>
				item.materials[name]
					.slice(0, 2)
					.map((q) => ({ source: q.source, name })),
			);
	const sources = selection.map((s) => s.source);
	if (single) {
		for (const [i, s] of selection.entries()) {
			add(
				[item.id, item.language, i + 1].join("-"),
				sources[0].ref,
				{ mode: "ask", text: item.query },
				[s.source],
				item.language,
				[{ paper: s.name }],
			);
		}
		continue;
	}
	add(
		`${item.id}-${item.language}`,
		sources[0]?.ref,
		{ mode: "ask", text: item.query },
		sources,
		item.language,
		selection.map((s) => ({ paper: s.name })),
	);
}
for (const c of single || ranked
	? []
	: read(new URL("./cases.json", import.meta.url))) {
	const subject = {
		kind: "tracked",
		id: c.id,
		title: c.title,
		doi: null,
		pmid: null,
	};
	const named = [
		{ ref: subject, quote: c.original, page: c.page },
		{
			ref: { ...subject, title: `${c.title} | supplement` },
			quote: c.later,
			page: c.laterPage,
		},
		{
			ref: { ...subject, title: `${c.title} | a different sample` },
			quote: c.other,
			page: 1,
		},
	];
	const offset = Number(c.id.slice(1)) % 3;
	const order = [0, 1, 2].map((i) => (i + offset) % 3);
	for (const [size, picks] of [
		["single", [1]],
		["mixed", order],
	])
		for (const lang of ["zh", "en"]) {
			const sources = picks.map((i) => named[i]);
			const task = {
				mode: "check",
				text: lang === "zh" ? c.claimZh : c.claimEn,
			};
			add(
				[c.id, size, lang].join("-"),
				subject,
				task,
				sources,
				lang,
				picks.map((i) => ({ paper: `P${i + 1}` })),
			);
		}
}
assert.equal(
	new Set(packets.map((p) => p.id)).size,
	ranked ? 24 : single ? 48 : 56,
);
const flags = { mode: 0o600, flag: "wx" };
if (results) {
	assert.deepEqual(JSON.parse(readFileSync(destination, "utf8")), packets);
	writeFileSync(`${destination}.checked`, JSON.stringify(check), flags);
} else writeFileSync(destination, JSON.stringify(packets), flags);
console.log(
	"scheduled",
	packets.length,
	"skipped",
	packets.filter((p) => p.skip).map((p) => p.id),
	"parsed",
	check.filter((c) => c.valid).length,
);

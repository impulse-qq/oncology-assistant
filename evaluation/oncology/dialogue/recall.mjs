/** Only IDs, ranks and field labels leave the evaluation directory. */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { recall } from "../../../src/lib/paper/oncology/dialogue/recall.ts";
import {
	buildShelf,
	laterPapers,
} from "../../../src/lib/paper/oncology/dialogue/shelf.ts";
import {
	empty,
	fromLibrary,
} from "../../../src/lib/paper/oncology/workspace.ts";
import { read } from "../catalog.mjs";
import { shelf } from "./shelf.mjs";

const [work, out] = process.argv.slice(2);
if (!work || !out)
	throw new Error("Expected directory of licensed files and output path");
const prototypes = read(new URL("./cases.json", import.meta.url));
const extra = read(new URL("./challenges.json", import.meta.url));
const { papers: catalog, cases: questions } = shelf(work);
const hash = (value) => createHash("sha256").update(value).digest("hex");
const day = "2025-03-14",
	early = "2025-02-01",
	late = "2025-05-01",
	today = "2025-09-01";
const examples = prototypes
	.flatMap((q) => [
		{
			id: `${q.id}-1`,
			title: q.title,
			date: early,
			abstract: q.page ? "" : q.original,
			memo: q.note,
			next: q.plan,
			quote: q.note ? `${q.original.split(". ")[0]}.` : null,
			page: q.page,
		},
		{
			id: `${q.id}-2`,
			title: `${q.title} | supplement`,
			date: q.sameDay ? day : late,
			abstract: q.laterPage ? "" : q.later,
			page: q.laterPage,
		},
		{
			id: `${q.id}-3`,
			title: `${q.title} | a different sample`,
			date: "2025-01-15",
			page: 1,
		},
	])
	.sort((a, b) => hash(a.id).localeCompare(hash(b.id)));
function prepare(data, group) {
	const rows = data.map((item) => ({
		id: item.id,
		path: `papers/${item.id}`,
		added_at: `${item.date || early}T12:00:00Z`,
		title: item.title,
		abstract: item.abstract,
		pmid: item.pmid,
		has_pdf: !!item.page,
	}));
	const base = empty();
	const all = buildShelf(base, rows);
	if (group !== "B") {
		base.papers = rows.map((row, i) => {
			const { memo, quote, page } = data[i];
			const p = fromLibrary(row, early);
			p.memo = memo || "";
			if (quote)
				p.evidence = [
					{ libraryId: row.id, page, quote, saved: day, reviewed: false },
				];
			return p;
		});
		if (group === "D")
			base.notebook = {
				memoEdits: [],
				questions: all.articles.flatMap(({ ref }, i) => {
					const next = data[i].next;
					if (!next) return [];
					return [
						{
							id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
							subject: ref,
							text: "复核任务",
							claim: "",
							reflection: "",
							next,
							updated: "2025-04-06",
							sources: [],
						},
					];
				}),
			};
	}
	return buildShelf(base, rows);
}
const runs = [];
for (const group of ["B", "C", "D"]) {
	const k = prepare(examples, group);
	const f = prepare(catalog, group);
	for (const expand of [false, true]) {
		const scope = { expand, personal: true };
		function evaluate(articles, id, form, input, target) {
			const { hits } = recall(articles, input, scope);
			const index = hits.findIndex((h) => h.article.ref.id === target);
			const hit = hits[index];
			runs.push([
				id,
				form,
				group,
				expand,
				index >= 0 ? index + 1 : null,
				hits.length,
				hit?.lead.field ?? null,
				hits[0]?.lead.field ?? null,
			]);
		}
		for (const q of prototypes) {
			const target = `${q.id}-1`;
			const article = k.articles.find((a) => a.ref.id === target);
			for (const form of ["zh", "en", "alt"])
				evaluate(k.articles, q.id, form, q[form], target);
			if (q.clue) evaluate(k.articles, q.id, "note", q.clue, target);
			if (q.task) evaluate(k.articles, q.id, "action", q.task, target);
			const later = laterPapers(k, article.ref, day, today);
			evaluate(
				later.eligible,
				q.id,
				"later",
				`${q.zh} ${q.title}`,
				q.sameDay ? null : `${q.id}-2`,
			);
		}
		for (const [i, q] of questions.entries()) {
			const target = q.target.split(":")[0];
			for (const form of ["zh", "en", "personal"])
				evaluate(f.articles, q.id, form, q[form], target);
			for (const form of ["paraphrases", "discussion"])
				evaluate(f.articles, q.id, form, extra[form][i], target);
		}
		for (const form of ["missing", "strict"]) {
			for (const [i, q] of extra[form].entries())
				evaluate(f.articles, `N${i + 1}`, form, q, null);
		}
	}
}
const fields = [
	"id",
	"form",
	"group",
	"expand",
	"rank",
	"candidates",
	"targetField",
	"firstField",
];
writeFileSync(out, `${[fields, ...runs].map((r) => r.join(",")).join("\n")}\n`);

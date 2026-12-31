import { z } from "zod";
import type { PaperLibraryRow } from "@/lib/paper/types";
import { profile } from "../domains.ts";
import {
	type Notebook,
	notebookSchema,
	noteEdited,
} from "./dialogue/notebook.ts";
import { type TrialIndex, updateIndexes } from "./knowledge/directory.ts";
import { type Research, researchSchema, revise } from "./knowledge/state.ts";
import { inlineText, noteText } from "./markdown.ts";

const day = z.iso.date();
const id = z.string().min(1).max(512);
const topicSchema = z
	.object({
		id,
		query: z.string().trim().min(1).max(500),
		days: z.number().int().min(1).max(90),
		enabled: z.boolean(),
		last: day.optional(),
	})
	.strict();
const evidenceSchema = z
	.object({
		page: z.number().int().positive().nullable(),
		libraryId: id.optional(),
		quote: z.string().min(1).max(850),
		ocr: z.literal(true).optional(),
		claim: z.string().min(1).max(2000).optional(),
		saved: day,
		reviewed: z.boolean(),
	})
	.strict();
export type Evidence = z.infer<typeof evidenceSchema>;
const paperSchema = z
	.object({
		id,
		pmid: z
			.string()
			.regex(/^\d{1,12}$/)
			.nullable(),
		doi: z.string().max(1024).nullable(),
		libraryId: id.optional(),
		title: z.string().min(1),
		journal: z.string().nullable(),
		date: z.string().nullable(),
		summary: z.string().nullable(),
		found: day,
		topics: z.array(id),
		stage: z.enum(["new", "queue", "read"]),
		due: day.optional(),
		memo: z.string().max(100000),
		evidence: z.array(evidenceSchema).optional(),
	})
	.strict();
const runSchema = z
	.object({
		topic: id,
		query: z.string(),
		start: day,
		end: day,
		total: z.number().int().nonnegative(),
		returned: z.number().int().nonnegative(),
		added: z.number().int().nonnegative(),
		translated: z.string().nullable(),
		warnings: z.array(z.string()),
		ids: z.array(id).max(100),
		sort: z.literal("relevance").optional(),
	})
	.strict();
export const workspaceSchema = z
	.object({
		version: z.literal(1),
		topics: z.array(topicSchema).max(50),
		papers: z.array(paperSchema).max(10000),
		runs: z.array(runSchema).max(120),
	})
	.strict()
	.refine(
		(s) =>
			new Set(s.papers.map((p) => p.id)).size === s.papers.length &&
			new Set(s.topics.map((t) => t.id)).size === s.topics.length,
		"Duplicate identifiers",
	);
export type Workspace = z.infer<typeof workspaceSchema> & {
	notebook?: Notebook;
	research?: Research;
};
const backupSchema = z
	.object({
		version: z.literal(2),
		workspace: workspaceSchema,
		notebook: notebookSchema,
	})
	.strict();

const researchBackup = z.strictObject({
	version: z.literal(3),
	base: z.union([workspaceSchema, backupSchema]),
	research: researchSchema,
});

export function decodeWorkspace(content: string): Workspace {
	const value = JSON.parse(content);
	if (value?.version === 3) {
		const { base, research } = researchBackup.parse(value);
		return base.version === 1
			? { ...base, research }
			: { ...base.workspace, notebook: base.notebook, research };
	}
	if (value?.version !== 2) return workspaceSchema.parse(value);
	const { workspace, notebook } = backupSchema.parse(value);
	return { ...workspace, notebook };
}

export function encodeWorkspace(state: Workspace, legacy = false): string {
	const { notebook, research, ...workspace } = state;
	const base =
		!legacy &&
		notebook &&
		(notebook.questions.length || notebook.memoEdits.length)
			? backupSchema.parse({ version: 2, workspace, notebook })
			: workspaceSchema.parse(workspace);
	return JSON.stringify(
		research && !legacy
			? { version: 3, base, research: researchSchema.parse(research) }
			: base,
	);
}
export type Paper = z.infer<typeof paperSchema>;
export type Topic = z.infer<typeof topicSchema>;
export type Article = Pick<
	Paper,
	"pmid" | "doi" | "title" | "journal" | "date" | "summary"
>;
export type DiscoveryResult = {
	articles: Article[];
	indexes?: TrialIndex[];
	total: number;
	translated: string | null;
	warnings: string[];
};
export const empty = (): Workspace => ({
	version: 1,
	topics: [],
	papers: [],
	runs: [],
});

// Only a genuinely new vault starts in general research. Previously saved
// v1, v2 and untagged v3 workspaces keep the original oncology behavior.
export const newWorkspace = (): Workspace => ({
	...empty(),
	research: { version: 1, domain: "common", terms: [], checks: [] },
});

export function dateKey(date = new Date()) {
	return [
		date.getFullYear(),
		String(date.getMonth() + 1).padStart(2, "0"),
		String(date.getDate()).padStart(2, "0"),
	].join("-");
}
// Research events are instants. Render the same local day as a reading
// cutoff and show the offset at that instant, including across DST changes.
// Publication dates and dated catalog snapshots remain calendar strings.
export function researchTime(iso: string) {
	const when = new Date(iso);
	if (!Number.isFinite(when.getTime())) return iso;
	const two = (n: number) => String(n).padStart(2, "0");
	const hms = [when.getHours(), when.getMinutes(), when.getSeconds()]
		.map(two)
		.join(":");
	const offset = -when.getTimezoneOffset();
	const minutes = Math.abs(offset);
	const zone =
		offset === 0
			? "UTC"
			: `UTC${offset < 0 ? "-" : "+"}${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
	return `${dateKey(when)} ${hms} ${zone}`;
}

export function shift(day: string, n: number) {
	const date = new Date(`${day}T12:00:00Z`);
	date.setUTCDate(date.getUTCDate() + n);
	return date.toISOString().slice(0, 10);
}

export function normalizeDoi(doi?: string | null) {
	return (
		doi
			?.trim()
			.replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "")
			.toLowerCase() || null
	);
}
type Identity = { pmid?: string | null; doi?: string | null };
function compareIds(a: Identity, b: Identity) {
	if (a.pmid && b.pmid && a.pmid !== b.pmid) return "conflict";
	const left = normalizeDoi(a.doi),
		right = normalizeDoi(b.doi);
	if (left && right && left !== right) return "conflict";
	return (a.pmid && a.pmid === b.pmid) || (left && left === right)
		? "match"
		: "unknown";
}
export function matches(a: Identity, b: Identity) {
	return compareIds(a, b) === "match";
}
export function linked(paper: Paper, rows: PaperLibraryRow[]) {
	if (paper.libraryId) {
		const exact = rows.find((row) => row.id === paper.libraryId);
		return exact && compareIds(paper, exact) !== "conflict" ? exact : undefined;
	}
	return (
		rows.find((row) => row.has_pdf && matches(paper, row)) ??
		rows.find((row) => matches(paper, row))
	);
}
export function canAttach(paper: Paper, row: PaperLibraryRow, papers: Paper[]) {
	return (
		paper.id.startsWith("pmid:") &&
		!!row.has_pdf &&
		compareIds(paper, row) !== "conflict" &&
		!papers.some(
			(other) =>
				other.id !== paper.id &&
				(other.libraryId === row.id || matches(other, row)),
		)
	);
}
export function fromLibrary(row: PaperLibraryRow, now: string): Paper {
	return {
		id: `local:${row.id}`,
		libraryId: row.id,
		pmid: row.pmid || null,
		doi: normalizeDoi(row.doi),
		title: row.title || row.path,
		journal: row.publication || null,
		date: row.date || row.year?.toString() || null,
		summary: row.abstract || null,
		found: now,
		topics: [],
		memo: "",
		stage: "queue",
	};
}

/** Resolve a selection against the exact visible library entry. An identifier
 * match must not redirect an excerpt to a different PDF with the same DOI. */
export function paperForSelection(
	papers: Paper[],
	library: PaperLibraryRow[],
	selection: string | PaperLibraryRow,
	now: string,
) {
	const row =
		typeof selection === "string"
			? library.find((r) => r.path === selection && r.has_pdf)
			: selection;
	if (!row) return;
	const tracked =
		papers.find((p) => p.libraryId === row.id) ??
		papers.find((p) => matches(p, row));
	if (!tracked) {
		const paper = fromLibrary(row, now);
		return papers.some((p) => p.id === paper.id) ? undefined : paper;
	}
	return linked(tracked, library)?.id === row.id ? tracked : undefined;
}

export function patchPaper(s: Workspace, paper: Paper) {
	const exists = s.papers.find((p) => p.id === paper.id);
	const next: Workspace = {
		...s,
		papers: exists
			? s.papers.map((p) => (p.id === paper.id ? paper : p))
			: [paper, ...s.papers],
	};
	if ((exists?.memo ?? "") !== paper.memo) {
		next.notebook = noteEdited(
			s.notebook,
			paper.id,
			paper.memo.trim() ? dateKey() : undefined,
		);
	}
	return next;
}

export function addEvidence(paper: Paper, entries: Evidence[]) {
	const evidence = [...(paper.evidence || [])];
	for (const entry of entries) {
		if (
			!evidence.some(
				(e) =>
					e.page === entry.page &&
					e.libraryId === entry.libraryId &&
					e.quote === entry.quote &&
					e.claim === entry.claim,
			)
		)
			evidence.push(entry);
	}
	return entries.length ? { ...paper, evidence } : paper;
}

export function formatEvidence(paper: Paper, zh: boolean, markdown = false) {
	const text = markdown ? inlineText : (value: string) => value;
	return (paper.evidence || [])
		.map((e) => {
			const location = e.page ? `PDF p.${e.page}` : zh ? "摘要" : "Abstract";
			const status = e.reviewed
				? zh
					? "已人工核查"
					: "Manually reviewed"
				: zh
					? "待核查"
					: "Needs review";
			return [
				`- ${location}${e.ocr ? " · OCR" : ""} · ${status} · ${e.saved}`,
				e.claim ? `  AI · ${text(e.claim)}` : "",
				`  > ${text(e.quote)}`,
			]
				.filter(Boolean)
				.join("\n");
		})
		.join("\n\n");
}

export function collect(
	s: Workspace,
	topic: Topic,
	start: string,
	end: string,
	result: DiscoveryResult,
): Workspace {
	const papers = [...s.papers],
		added: Paper[] = [],
		ids = new Set<string>();
	for (const article of result.articles) {
		if (!article.pmid) continue;
		const index = papers.findIndex((p) => matches(p, article));
		const existing = papers[index];
		const id = existing?.id || `pmid:${article.pmid}`;
		if (!existing && papers.some((p) => p.id === id))
			throw new Error(
				"Conflicting PMID and DOI. Verify the source before retrying.",
			);
		const paper: Paper = {
			...article,
			id,
			doi: normalizeDoi(article.doi) || existing?.doi || null,
			summary: article.summary || existing?.summary || null,
			libraryId: existing?.libraryId,
			topics: [...new Set([...(existing?.topics || []), topic.id])],
			found: existing?.found || end,
			stage: existing?.stage || "new",
			due: existing?.due,
			memo: existing?.memo || "",
			evidence: existing?.evidence,
		};
		ids.add(id);
		if (existing) papers[index] = paper;
		else {
			papers.push(paper);
			added.push(paper);
		}
	}
	const run: Workspace["runs"][number] = {
		topic: topic.id,
		sort: "relevance",
		query: topic.query,
		start,
		end,
		total: result.total,
		translated: result.translated,
		warnings: result.warnings,
		returned: ids.size,
		added: added.length,
		ids: [...ids],
	};
	const observed = new Set(result.articles.map((a) => a.pmid));
	const indexes = result.indexes?.filter((row) => observed.has(row.pmid)) ?? [];
	const next = indexes.length
		? revise(s, (d) => ({
				...d,
				indexes: updateIndexes(d.indexes, indexes, end),
			}))
		: s;
	return {
		...next,
		topics: s.topics.map((t) =>
			t.id === topic.id && ids.size === result.total ? { ...t, last: end } : t,
		),
		papers: papers
			.slice(s.papers.length)
			.concat(papers.slice(0, s.papers.length)),
		runs: [run, ...s.runs].slice(0, 120),
	};
}

// Replay the IDs and order that were actually returned. Reading state and
// metadata come from the current records so later annotations stay editable.
export function replayBatch(papers: Paper[], ids: string[]) {
	const index = new Map(papers.map((p) => [p.id, p]));
	return [...new Set(ids)].flatMap((id) => {
		const paper = index.get(id);
		return paper ? [paper] : [];
	});
}

export function windowStart(topic: Topic, today: string) {
	// Catch up missed days but keep the query within the host's one-year bound.
	const normal = shift(today, 1 - topic.days);
	if (!topic.last || topic.last >= normal) return normal;
	const oldest = shift(today, -365);
	return [topic.last, oldest].sort()[1];
}

export function weekly(s: Workspace, today: string) {
	const from = shift(today, -6);
	return s.papers.filter((p) => p.found >= from && p.found <= today);
}
export function sourceLink(p: Paper) {
	if (p.pmid) return `https://pubmed.ncbi.nlm.nih.gov/${p.pmid}/`;
	return p.doi
		? `https://doi.org/${p.doi.split("/").map(encodeURIComponent).join("/")}`
		: "";
}
export function digest(s: Workspace, today: string, zh: boolean) {
	const list = weekly(s, today);
	const domain = profile(s.research?.domain);
	const title = zh ? domain.digest.zh : domain.digest.en;
	const lines = [
		`# ${title} · ${shift(today, -6)} – ${today}`,
		"",
		zh
			? "按首次收录日期汇总，题录和摘要需回到原文核查。"
			: "By date added. Verify abstracts against the original papers.",
		"",
	];
	for (const r of (domain.clinical ? s.runs : []).filter(
		(r) => r.end >= shift(today, -6) && r.end <= today,
	)) {
		lines.push(
			"- " +
				inlineText(r.query) +
				" · EDAT " +
				r.start +
				" – " +
				r.end +
				" · " +
				r.returned +
				"/" +
				r.total +
				(r.returned < r.total ? (zh ? "（未完整取回）" : " (partial)") : ""),
		);
	}
	for (const p of list) {
		const url = sourceLink(p);
		lines.push(
			"",
			`## ${inlineText(p.title)}`,
			[
				inlineText(p.journal ?? ""),
				inlineText(p.date ?? ""),
				p.pmid ? `PMID ${p.pmid}` : "",
				url,
			]
				.filter(Boolean)
				.join(" · "),
			"",
			p.summary
				? inlineText(p.summary)
				: zh
					? "未取得摘要"
					: "No abstract available",
			"",
			noteText(p.memo),
			"",
			formatEvidence(p, zh, true),
		);
	}
	return lines.join("\n");
}

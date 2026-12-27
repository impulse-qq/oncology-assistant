import { z } from "zod";
import { normalizeRelPaperPath } from "../../../core/path.ts";
import type { PaperLibraryRow } from "../../types";
import {
	dateKey,
	matches,
	normalizeDoi,
	type Paper,
	type Workspace,
} from "../workspace.ts";
import { type PaperRef, type Question, refKey } from "./notebook.ts";

export type Article = {
	ref: PaperRef;
	row?: PaperLibraryRow;
	paper?: Paper;
	lastEdit?: string;
	questions: Question[];
};
export type Shelf = {
	articles: Article[];
	byRef: Map<string, Article>;
	detached: Question[];
};

/** A manual reading list, independent of any relevance score. Keep undated
 * notes at the end without guessing when a paper was read. */
export function papersWithMemos(articles: Article[]) {
	return articles
		.filter((a) => a.paper?.memo.trim())
		.sort((a, b) => (b.lastEdit ?? "").localeCompare(a.lastEdit ?? ""));
}

function reference(row: PaperLibraryRow): PaperRef {
	return {
		kind: "local",
		path: normalizeRelPaperPath(row.path),
		added: row.added_at,
		id: row.id,
		pmid: row.pmid || null,
		doi: normalizeDoi(row.doi),
		title: row.title || row.path,
	};
}

function tracked(paper: Paper): PaperRef {
	const { title, pmid, id } = paper;
	return { kind: "tracked", id, title, pmid, doi: normalizeDoi(paper.doi) };
}

function index(
	rows: PaperLibraryRow[],
	key: (row: PaperLibraryRow) => string | null | undefined,
) {
	// Never guess which of several copies received a legacy note.
	const lookup = new Map<string, PaperLibraryRow | null>();
	for (const row of rows) {
		const id = key(row);
		if (id) lookup.set(id, lookup.has(id) ? null : row);
	}
	return lookup;
}

function joiner(rows: PaperLibraryRow[]) {
	const id = index(rows, (row) => row.id);
	const pmid = index(rows, (row) => row.pmid);
	const doi = index(rows, (row) => normalizeDoi(row.doi));
	return (p: Paper) => {
		if (p.libraryId) {
			const row = id.get(p.libraryId);
			if (!row) return;
			if (matches(p, row)) return row;
			if (
				(p.pmid && row.pmid) ||
				(normalizeDoi(p.doi) && normalizeDoi(row.doi))
			)
				return;
			if (p.title === (row.title || row.path)) return row;
			return;
		}
		const byPmid = p.pmid ? pmid.get(p.pmid) : undefined;
		const handle = normalizeDoi(p.doi);
		const byDoi = handle ? doi.get(handle) : undefined;
		if (
			byPmid === null ||
			byDoi === null ||
			(byPmid && byDoi && byPmid !== byDoi)
		)
			return;
		const row = byPmid || byDoi;
		return row && matches(p, row) ? row : undefined;
	};
}

/** Build only the active library's view. No cross-vault cache or saved index. */
export function buildShelf(state: Workspace, rows: PaperLibraryRow[]): Shelf {
	const match = joiner(rows);
	const dates = new Map(state.notebook?.memoEdits.map((m) => [m.paper, m.day]));
	const articles: Article[] = [];
	const linked = new Map<PaperLibraryRow, Paper | null>();
	const separate = (paper: Paper) =>
		articles.push({
			ref: tracked(paper),
			paper,
			lastEdit: dates.get(paper.id),
			questions: [],
		});
	for (const paper of state.papers) {
		const row = match(paper);
		if (!row) {
			separate(paper);
			continue;
		}
		if (linked.has(row)) {
			const previous = linked.get(row);
			if (previous) separate(previous);
			separate(paper);
			linked.set(row, null);
		} else linked.set(row, paper);
	}
	for (const row of rows) {
		const paper = linked.get(row) || undefined;
		articles.push({
			ref: reference(row),
			row,
			paper,
			lastEdit: paper && dates.get(paper.id),
			questions: [],
		});
	}
	const byRef = new Map(articles.map((a) => [refKey(a.ref), a]));
	const detached: Question[] = [];
	for (const q of state.notebook?.questions ?? []) {
		const article = byRef.get(refKey(q.subject));
		if (article) article.questions.push(q);
		else detached.push(q);
	}
	return { articles, byRef, detached };
}

export function abstractOf(item: Article) {
	return item.row?.abstract?.trim() || item.paper?.summary?.trim() || "";
}

const timestamp = z.iso.datetime({ offset: true });
const day = z.iso.date();

export function catalogDay(value: string) {
	if (typeof value !== "string") return;
	if (value.length === 10)
		return day.safeParse(value).success ? value : undefined;
	if (!timestamp.safeParse(value).success) return;
	const instant = new Date(value);
	if (Number.isFinite(instant.getTime())) return dateKey(instant);
}

export function otherPapers(
	shelf: Pick<Shelf, "articles">,
	subject: PaperRef,
	registeredOnly = false,
) {
	const primary = refKey(subject);
	const eligible: Article[] = [];
	let duplicate = 0,
		unregistered = 0;
	for (const item of shelf.articles) {
		if (refKey(item.ref) === primary) continue;
		if (registeredOnly && !item.row) {
			unregistered++;
			continue;
		}
		if (matches(subject, item.ref)) duplicate++;
		else eligible.push(item);
	}
	return { eligible, duplicate, unregistered };
}

/** Only the local registration calendar day counts. A title or publication
 * date cannot establish when the user first had access to this paper. */
export function laterPapers(
	shelf: Pick<Shelf, "articles">,
	subject: PaperRef,
	cutoff: string,
	today: string,
) {
	if (!day.safeParse(cutoff).success || cutoff > today) return;
	const eligible: Article[] = [];
	let sameDay = 0,
		unknown = 0,
		earlier = 0;
	const other = otherPapers(shelf, subject, true);
	for (const item of other.eligible) {
		if (!item.row) continue;
		const added = catalogDay(item.row.added_at);
		if (!added || added > today) unknown++;
		else if (added === cutoff) sameDay++;
		else if (added < cutoff) earlier++;
		else eligible.push(item);
	}
	return {
		eligible,
		sameDay,
		earlier,
		unknown,
		unregistered: other.unregistered,
		duplicate: other.duplicate,
	};
}

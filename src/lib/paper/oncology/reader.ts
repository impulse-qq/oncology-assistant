import type { PaperLibraryRow } from "@/lib/paper/types";
import type { EvidenceEntry } from "./evidence";
import {
	addEvidence,
	linked,
	type Paper,
	paperForSelection,
	patchPaper,
	type Workspace,
} from "./workspace";

export const READING_LIMIT = 4;
export type ReadingAction =
	| "comparison"
	| "analysis"
	| "evidence"
	| "question"
	| "enqueue"
	| "dialogue";
export type ResearchPage =
	| "discover"
	| "queue"
	| "research"
	| "library"
	| "review"
	| "digest"
	| "settings"
	| "guide";
export type ReadingQuery = { input: string; action?: "overview" | "model" };
export type Excerpt = {
	libraryId: string;
	path: string;
	page: number;
	text: string;
	ocr?: boolean;
};

/** A catalog selection must always resolve to that exact document, even if
 * another copy with the same DOI appears in a later catalog snapshot. */
export type ReadingRef =
	| { libraryId: string; path: string }
	| { paperId: string };
export type ReadingIntent = { vault: string } & (
	| { kind: "desk"; page: ResearchPage }
	| { kind: "dialogue"; query?: ReadingQuery }
	| { kind: "excerpt"; selection: Excerpt; action: "excerpt" | "evidence" }
	| {
			kind: "papers";
			action: Exclude<ReadingAction, "dialogue">;
			refs: ReadingRef[];
			query?: string;
	  }
);

export function libraryRef(
	row: Pick<PaperLibraryRow, "id" | "path">,
): ReadingRef {
	return { libraryId: row.id, path: row.path };
}

export function resolveReadingScope(
	refs: readonly ReadingRef[],
	papers: Paper[],
	library: PaperLibraryRow[],
	today: string,
): Paper[] | null {
	if (!refs.length || refs.length > READING_LIMIT) return null;
	const result: Paper[] = [];
	for (const ref of refs) {
		let paper: Paper | undefined;
		if ("paperId" in ref) {
			paper = papers.find((p) => p.id === ref.paperId);
		} else {
			const row = library.find((r) => r.id === ref.libraryId);
			if (!row?.id || row.path !== ref.path) return null;
			// Reading alone creates no record. Only save or enqueue persists it.
			paper = paperForSelection(papers, library, row, today);
		}
		if (!paper) return null;
		const { id } = paper;
		if (result.some((p) => p.id === id)) return null;
		result.push(paper);
	}
	return result;
}

/** Also invalidate cached results if the catalog has replaced a source. */
export function readingScopeKey(papers: Paper[], library: PaperLibraryRow[]) {
	return JSON.stringify(
		papers.map((paper) => {
			const row = linked(paper, library);
			return [
				paper.id,
				row?.id,
				row?.path,
				row?.has_pdf,
				row?.updated_at,
				paper.title,
				paper.summary || row?.abstract,
			];
		}),
	);
}

/** Resolve the sources again inside the revision-checked writer. Never
 * overwrite an existing memo, progress or evidence with a temporary row. */
export function commitReading(
	state: Workspace,
	refs: ReadingRef[],
	expected: string,
	library: PaperLibraryRow[],
	today: string,
	missing: string,
	entries?: EvidenceEntry[],
): Workspace {
	const scope = resolveReadingScope(refs, state.papers, library, today);
	if (
		!scope ||
		readingScopeKey(scope, library) !== expected ||
		entries?.some((e) => !scope.some((p) => p.id === e.paper))
	)
		throw new Error(missing);
	let next = state;
	for (const p of scope) {
		const own = entries?.filter((entry) => entry.paper === p.id);
		if (own && !own.length) continue;
		const row = linked(p, library);
		const additions = (own ?? []).map(({ page, quote, claim, ocr }) => {
			if (page !== null && !row?.has_pdf) throw new Error(missing);
			return {
				page,
				quote,
				claim,
				ocr,
				libraryId: page === null ? undefined : row?.id,
				saved: today,
				reviewed: false,
			};
		});
		const stage = entries && p.stage !== "new" ? p.stage : "queue";
		next = patchPaper(next, addEvidence({ ...p, stage }, additions));
	}
	return next;
}

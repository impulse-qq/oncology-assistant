import { profile } from "../../../domains.ts";
import { refKey } from "../../dialogue/notebook.ts";
import { type Article, abstractOf, type Shelf } from "../../dialogue/shelf.ts";
import { digest } from "../directory.ts";
import type { Research } from "../state.ts";
import { checkpoint, localStep } from "./assistant.ts";
import { definitions } from "./catalog.ts";
import { type ModelBatch, maxRuns, parser, type Run } from "./contract.ts";
import { previousDecisions } from "./repeats.ts";
import { scanArticle } from "./scan.ts";
import type { LibraryAccess } from "./workflow.ts";

export function batchArticles(shelf: Shelf) {
	return shelf.articles.filter(
		(a) => a.row && (a.row.has_pdf || abstractOf(a)),
	);
}

// A cursor is meaningful only for this ordering and these inputs. Never
// persist a directory of paths or a second copy of the source text.
async function manifest(
	access: LibraryAccess,
	articles: Article[],
	data: Research,
) {
	const catalog: string[] = [];
	for (let i = 0; i < articles.length; i += 100) {
		access.signal.throwIfAborted();
		catalog.push(
			await digest(
				JSON.stringify(
					articles
						.slice(i, i + 100)
						.map((a) => [
							refKey(a.ref),
							a.row?.updated_at,
							!!a.row?.has_pdf,
							abstractOf(a),
						]),
				),
			),
		);
	}
	return digest(
		JSON.stringify([
			"library/1",
			profile(data.domain).policy,
			parser,
			access.ocr,
			catalog,
			definitions(data).map((d) => d.candidate.id),
		]),
	);
}

// One snapshot of the current paper per scan. Review and export use their
// own fresh readers. Never retain PDFs between papers or across passes.
function articleAccess(access: LibraryAccess, article: Article): LibraryAccess {
	let pages: ReturnType<LibraryAccess["read"]> | undefined;
	return {
		...access,
		read(path, ocr) {
			access.signal.throwIfAborted();
			if (path !== article.row?.path || ocr !== access.ocr)
				return access.read(path, ocr);
			pages ??= access.read(path, ocr);
			return pages;
		},
	};
}

export type BatchProgress = {
	done: number;
	total: number;
	title: string;
	restarted: boolean;
};

type Options = {
	resume: boolean;
	save: (next: Research) => Promise<boolean>;
	progress: (value: BatchProgress) => void;
};

// A vote on a batch definition can unlock its group's second pass. Reuse
// the local engine and re-read evidence. Never discard a vote if a PDF
// disappeared, or if the next run would exceed the record limit.
export async function continueBatch(
	access: LibraryAccess,
	data: Research,
	id: string,
) {
	const batch = data.modelBatch;
	if (!batch?.runs.includes(id)) return { data };
	const run = data.extractions?.find((r) => r.id === id);
	if (
		run?.plan.task !== "catalog" ||
		run.engine !== "rules" ||
		checkpoint(data, run).next !== "extract"
	)
		return { data };
	try {
		const facts = await localStep(access, data, run.plan.sources, "facts");
		if (facts.run.status === "empty" || batch.runs.includes(facts.run.id))
			return { data };
		if (
			facts.run.status !== "complete" ||
			(facts.data.extractions?.length ?? 0) > maxRuns
		)
			return { data, failed: true };
		return {
			data: {
				...facts.data,
				modelBatch: {
					...batch,
					runs: [...batch.runs, facts.run.id],
					reused: batch.reused + Number(facts.reused),
					facts: batch.facts + (facts.reused ? 0 : facts.run.candidates.length),
					updated: new Date().toISOString(),
				},
			},
			run: facts.run,
		};
	} catch {
		access.signal.throwIfAborted();
		return { data, failed: true };
	}
}

function issue(
	batch: ModelBatch,
	article: Article,
	kind: ModelBatch["issues"][number]["kind"],
) {
	if (
		batch.issues.length < 12 &&
		!batch.issues.some(
			(i) => i.kind === kind && i.title === article.ref.title.slice(0, 240),
		)
	)
		batch.issues.push({ title: article.ref.title.slice(0, 240), kind });
}

function emptyBatch(input: string, total: number, ocr: boolean): ModelBatch {
	return {
		input,
		total,
		ocr,
		updated: new Date().toISOString(),
		done: 0,
		groups: 0,
		reused: 0,
		definitions: 0,
		facts: 0,
		failed: 0,
		unreadable: 0,
		skipped: 0,
		issues: [],
		runs: [],
	};
}

// An interactive pass belongs to the open modeling view. Deny remote
// engines by construction. Only committed paper boundaries can be resumed.
export async function modelLibrary(
	access: LibraryAccess,
	initial: Research,
	options: Options,
) {
	const { signal } = access;
	const articles = batchArticles(access.shelf);
	const input = await manifest(access, articles, initial);
	signal.throwIfAborted();
	const last = options.resume ? initial.modelBatch : undefined;
	const resume =
		last &&
		last.input === input &&
		last.total === articles.length &&
		last.done < last.total;
	const restarted = !!last && !resume;
	const batch = resume
		? structuredClone(last)
		: emptyBatch(input, articles.length, access.ocr);
	const ids = new Set(batch.runs);
	// No approvals change during a pass, so prior decisions are stable.
	const prior = previousDecisions(initial.extractions ?? []);
	let data = initial;
	let saved = batch.done;
	let lastSave = performance.now();

	async function flush() {
		signal.throwIfAborted();
		batch.updated = new Date().toISOString();
		const next = { ...data, modelBatch: structuredClone(batch) };
		if (!(await options.save(next)))
			throw Error("Workspace changed during scan");
		data = next;
		saved = batch.done;
		lastSave = performance.now();
	}
	function record(run: Run, reused: boolean) {
		if (ids.has(run.id)) return;
		ids.add(run.id);
		batch.runs.push(run.id);
		if (reused) batch.reused++;
		else if (run.plan.task === "catalog")
			batch.definitions += run.candidates.length;
		else batch.facts += run.candidates.length;
	}

	papers: for (const item of articles.slice(batch.done)) {
		signal.throwIfAborted();
		options.progress({
			done: batch.done,
			total: batch.total,
			title: item.ref.title,
			restarted,
		});
		const scope = articleAccess(access, item);
		const scan = await scanArticle(scope, item, data).catch(() => undefined);
		signal.throwIfAborted();
		if (!scan) {
			batch.failed++;
			issue(batch, item, "article");
		} else {
			if (scan.unreadable) {
				batch.unreadable++;
				issue(batch, item, "pdf");
			}
			if (scan.skipped) {
				batch.skipped += scan.skipped;
				issue(batch, item, "passage");
			}
			for (const sources of scan.groups) {
				signal.throwIfAborted();
				batch.groups++;
				try {
					const draft = await localStep(scope, data, sources, "catalog");
					if (draft.run.status === "complete") {
						if (!draft.reused && (data.extractions?.length ?? 0) >= maxRuns) {
							break papers;
						}
						data = draft.data;
						record(draft.run, draft.reused);
					} else if (draft.run.status !== "empty") {
						throw Error("Catalog extraction incomplete");
					}
					if (checkpoint(data, draft.run, prior, true).next !== "extract")
						continue;
					const facts = await localStep(scope, data, sources, "facts");
					if (facts.run.status === "empty") continue;
					if (facts.run.status !== "complete")
						throw Error("Fact extraction incomplete");
					if (!facts.reused && (data.extractions?.length ?? 0) >= maxRuns) {
						break papers;
					}
					data = facts.data;
					record(facts.run, facts.reused);
				} catch {
					signal.throwIfAborted();
					batch.failed++;
					issue(batch, item, "group");
				}
			}
		}
		signal.throwIfAborted();
		batch.done++;
		if (
			batch.done === batch.total ||
			batch.done === 1 ||
			batch.done - saved >= 10 ||
			performance.now() - lastSave >= 1500 ||
			(data.extractions?.length ?? 0) >= maxRuns
		)
			await flush();
		// Let the renderer process stop, navigation and vault changes.
		await new Promise<void>((resolve) => setTimeout(resolve, 0));
	}
	if (batch.done < batch.total) {
		await flush();
		return "limit";
	}
	return restarted ? "restarted" : "complete";
}

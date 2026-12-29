import { LibraryBig, ScanText } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { reviewQueue } from "@/lib/paper/oncology/knowledge/agenda";
import {
	type BatchProgress,
	batchArticles,
	modelLibrary,
} from "@/lib/paper/oncology/knowledge/modeling/batch";
import { maxRuns } from "@/lib/paper/oncology/knowledge/modeling/contract";
import { researchOf } from "@/lib/paper/oncology/knowledge/state";
import { researchTime } from "@/lib/paper/oncology/workspace";
import { access, type Panel, useModel } from "./shared";

export function LibraryBatch({
	panel,
	review,
	compare,
}: {
	panel: Panel;
	review: () => void;
	compare: () => void;
}) {
	const t = useModel();
	const { desk, ocr, perform } = panel;
	const { shelf, state } = desk;
	const [progress, report] = useState<BatchProgress>();
	const [outcome, finish] = useState<
		Awaited<ReturnType<typeof modelLibrary>> | "stopped" | "error"
	>();
	const batch = state.research?.modelBatch;
	const size = useMemo(() => batchArticles(shelf).length, [shelf]);
	const pending = useMemo(() => {
		if (!batch?.runs.length) return 0;
		const selected = new Set(batch.runs);
		const all = state.research?.extractions ?? [];
		const queue = reviewQueue(all);
		return all.reduce(
			(n, r) => (selected.has(r.id) ? n + queue.pending(r) : n),
			0,
		);
	}, [state.research, batch]);
	function start(resume: boolean) {
		void perform(async (signal) => {
			if (!desk.current()) return;
			let expected = state.research;
			finish(undefined);
			try {
				const result = await modelLibrary(
					access(desk, ocr, signal),
					researchOf(state),
					{
						resume,
						progress: report,
						async save(next) {
							if (signal.aborted || !desk.current()) return false;
							const ok = await desk.run((current) => {
								if (
									signal.aborted ||
									current.research !== expected ||
									current.papers !== state.papers ||
									!desk.current()
								)
									throw Error(t("batch.changed"));
								return { ...current, research: next };
							});
							if (ok) expected = next;
							return ok;
						},
					},
				);
				finish(result);
			} catch (e) {
				finish(signal.aborted ? "stopped" : "error");
				throw e;
			} finally {
				report(undefined);
			}
		}, t("batch.error"));
	}
	const resume = !!batch && batch.done < batch.total;
	return (
		<section className="oa-card">
			<h3>
				<LibraryBig size={16} />
				{t("libraryBatch")}
			</h3>
			<p>
				{t("batch.scope", { n: size, missing: desk.library.length - size })}
			</p>
			<div className="oa-line">
				{resume && (
					<Button size="sm" disabled={!size} onClick={() => start(true)}>
						{t("batch.resume", { n: batch.done })}
					</Button>
				)}
				<Button
					size="sm"
					variant={resume ? "outline" : "default"}
					disabled={!size}
					onClick={() => start(false)}
				>
					<ScanText />
					{t(batch ? "batch.again" : "batch.start")}
				</Button>
			</div>
			{!size && <p>{t("batch.empty")}</p>}
			{progress && (
				<div className="oa-stack">
					<progress
						className="h-2 w-full accent-primary"
						aria-label={t("libraryBatch")}
						max={progress.total}
						value={progress.done}
					/>
					<small className="tabular-nums">
						{progress.done + 1} / {progress.total} · {progress.title}
					</small>
					{progress.restarted && <p>{t("batch.restarted")}</p>}
				</div>
			)}
			{outcome && (
				<p role="status">{t(`batch.${outcome}`, { max: maxRuns })}</p>
			)}
			{batch && (
				<section className="oa-connection oa-stack">
					<div className="oa-line">
						<b>{t("batch.saved", { done: batch.done, total: batch.total })}</b>
						<time dateTime={batch.updated}>{researchTime(batch.updated)}</time>
						{batch.ocr && <span className="oa-badge">OCR</span>}
					</div>
					<div>
						{t("batch.counts", {
							groups: batch.groups,
							definitions: batch.definitions,
							facts: batch.facts,
							reused: batch.reused,
						})}
					</div>
					{batch.issues.length > 0 && (
						<details>
							<summary>
								{t("batch.issues", {
									pdf: batch.unreadable,
									skipped: batch.skipped,
									failed: batch.failed,
								})}
							</summary>
							<p>{t("batch.retry")}</p>
							{batch.issues.map((i) => (
								<div key={i.kind + i.title}>
									{t(`batch.issue.${i.kind}`)} · {i.title}
								</div>
							))}
						</details>
					)}
					{batch.runs.length > 0 && (
						<div className="oa-line">
							<Button variant="outline" size="sm" onClick={review}>
								{t("batch.review", { n: pending })}
							</Button>
							<Button variant="ghost" size="sm" onClick={compare}>
								{t("fusion")}
							</Button>
						</div>
					)}
					{batch.done === batch.total && batch.runs.length === 0 && (
						<p>{t("batch.none")}</p>
					)}
				</section>
			)}
			<p>{t("batch.follow")}</p>
		</section>
	);
}

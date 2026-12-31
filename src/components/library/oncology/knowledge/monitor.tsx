import { BellRing, CheckCheck, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { readPages } from "@/lib/paper/oncology/api";
import {
	type PaperRef,
	sourceKey,
} from "@/lib/paper/oncology/dialogue/notebook";
import { buildShelf } from "@/lib/paper/oncology/dialogue/shelf";
import {
	type Issue,
	pageSize,
	scanChanges,
	type Update,
	type Watch,
	watched,
} from "@/lib/paper/oncology/knowledge/monitor";
import { researchOf } from "@/lib/paper/oncology/knowledge/state";
import { researchTime } from "@/lib/paper/oncology/workspace";
import { notifyError } from "@/lib/platform/notify";
import { usePaperDomain } from "../domain-context";
import { type DeskProps, useLinks } from "./common";
import { Comparisons } from "./comparison";
import { useMonitor } from "./impact";

type Props = Pick<
	DeskProps,
	"vault" | "library" | "today" | "state" | "busy"
> & {
	compact?: boolean;
	resume?: (id: string, paper?: PaperRef) => void;
	mark: (watch: Watch, item: Issue) => void;
};

function Notice({
	item,
	watch,
	mark,
	resume,
}: { item: Issue; watch: Watch } & Pick<Props, "mark" | "resume">) {
	const t = useMonitor(),
		l = useLinks();
	const { article } = item;
	return (
		<article className="oa-notice" data-read={item.read}>
			<div className="oa-line">
				<span className="oa-badge">{t(`kind.${item.kind}`)}</span>
				{item.day && <small>{t("added", { date: item.day })}</small>}
				{!!item.studies.length && <small>{item.studies.join(" · ")}</small>}
				{item.read && <small>{t("marked")}</small>}
			</div>
			{article && <strong>{article.ref.title}</strong>}
			{article && (
				<Comparisons
					links={item.links}
					subject={watch.question.subject}
					related={article.ref}
				/>
			)}
			{item.release && <p>{t("directory", { n: item.release })}</p>}
			{(!!item.links.length || !!item.sources.length) && (
				<details>
					<summary>{t("explanation")}</summary>
					{item.links.map((r) => (
						<div className="oa-connection" key={r.id}>
							<b>
								{l(`kind.${r.kind}`)} · {r.study}{" "}
								{r.role && l(`roles.${r.role}`)}
							</b>
							<div>
								{r.from.title}
								{r.to && ` → ${r.to.title}`}
							</div>
							<p>{r.reason}</p>
							{r.retired && (
								<strong>
									{l("retired")} ·{" "}
									<time dateTime={r.retired.at}>
										{researchTime(r.retired.at)}
									</time>{" "}
									· {r.retired.reason}
								</strong>
							)}
							{r.evidence.map((s) => (
								<blockquote key={sourceKey(s)}>{s.quote}</blockquote>
							))}
						</div>
					))}
					{item.sources.map((s) => (
						<blockquote key={sourceKey(s)}>
							{s.ref.title} · {s.quote}
						</blockquote>
					))}
				</details>
			)}
			<div className="oa-line">
				{article && resume && (
					<Button
						variant="outline"
						size="sm"
						onClick={() => resume(watch.question.id, article.ref)}
					>
						{t("target")}
					</Button>
				)}
				<Button size="sm" variant="ghost" onClick={() => mark(watch, item)}>
					<CheckCheck size={15} />
					{t(item.read ? "reopen" : "mark")}
				</Button>
			</div>
		</article>
	);
}

function requiresTrialCheck({ scope }: Update) {
	return !!scope && (scope.invalid || scope.unverified.length > 0);
}

function Entry({
	update,
	show,
	manage,
	mark,
	resume,
	today,
}: { update: Update; show: boolean; manage: boolean } & Pick<
	Props,
	"mark" | "resume" | "today"
>) {
	const t = useMonitor(),
		l = useLinks();
	const q = update.question;
	const items = update.items.filter((i) => show || !i.read);
	const [limit, more] = useState(5);
	if (!items.length && !manage && !requiresTrialCheck(update)) return null;
	return (
		<section className="oa-term">
			<div className="oa-line">
				{q.asked && <time dateTime={q.asked}>{q.asked}</time>}
				{update.skipped && (
					<span className="oa-badge">
						{t(update.incomplete ? "limitHint" : "pageHint")}
					</span>
				)}
				{resume && (
					<Button variant="outline" size="sm" onClick={() => resume(q.id)}>
						{t("open")}
					</Button>
				)}
			</div>
			<b>{q.text}</b>
			<small>{q.subject.title}</small>
			{q.claim && <p>{q.claim}</p>}
			{!!update.scope?.trials.length && (
				<small>
					{t("trialScope", { ids: update.scope.trials.join(" · ") })}
				</small>
			)}
			{update.scope?.invalid && (
				<small className="oa-restricted">{t("invalidTrial")}</small>
			)}
			{!!update.scope?.unverified.length && (
				<small className="oa-restricted">
					{t("missingTrial", { ids: update.scope.unverified.join(" · ") })}
				</small>
			)}
			{(!q.asked || q.asked > today) && <small>{t("missingDay")}</small>}
			{items.slice(0, limit).map((item) => (
				<Notice
					key={item.key}
					item={item}
					watch={update}
					mark={mark}
					resume={resume}
				/>
			))}
			{items.length > limit && (
				<Button variant="outline" size="sm" onClick={() => more(limit + 10)}>
					{l("browse")}
				</Button>
			)}
		</section>
	);
}

export function Monitor({
	vault,
	state,
	library,
	today,
	busy,
	compact,
	resume,
	mark,
}: Props) {
	const t = useMonitor();
	const { domain } = usePaperDomain();
	const watches = useMemo(
		() => watched(state.notebook?.questions ?? [], researchOf(state)),
		[state],
	);
	const [index, page] = useState(0);
	const [show, include] = useState(false);
	const [manage, all] = useState(!compact);
	const [ocr, allow] = useState(false);
	const pages = Math.ceil(watches.length / pageSize);
	const at = Math.max(0, Math.min(index, pages - 1));
	const snapshot = useMemo(
		() => ({ library, state, vault, today, at, watches }),
		[library, state, vault, today, at, watches],
	);
	const [intent, refresh] = useState<{
		snapshot: typeof snapshot;
		pages: boolean;
		ocr: boolean;
	}>();
	const task = useMemo(
		() => ({
			snapshot,
			open: intent?.snapshot === snapshot && intent.pages,
			ocr: intent?.snapshot === snapshot && intent.ocr,
			attempt: intent,
		}),
		[snapshot, intent],
	);
	const [result, change] = useState<{
		task: typeof task;
		updates?: Update[];
		status?: "failed" | "canceled";
	}>();
	const job = useRef<AbortController | null>(null);
	const message = t("failed");
	useEffect(() => {
		const { state, at, watches, library, today, vault } = task.snapshot;
		if (!watches.length) return;
		const ctrl = new AbortController();
		job.current = ctrl;
		const offset = at * pageSize;
		void scanChanges(
			buildShelf(state, library),
			researchOf(state),
			watches.slice(offset, offset + pageSize),
			{
				today,
				signal: ctrl.signal,
				ocr: task.ocr,
				read: task.open
					? (path, ocr) => readPages(vault, path, ocr)
					: undefined,
			},
		)
			.then((updates) => {
				if (!ctrl.signal.aborted) change({ task, updates });
			})
			.catch(() => {
				if (!ctrl.signal.aborted) {
					change({ task, status: "failed" });
					notifyError(message);
				}
			});
		return () => {
			ctrl.abort();
			job.current = null;
		};
	}, [task, message]);
	const pending = result?.task !== task;
	const rows = pending ? undefined : result.updates;
	const count =
		rows?.reduce((n, r) => n + r.items.filter((i) => !i.read).length, 0) ?? 0;
	const [expanded, expand] = useState(!compact);
	const skipped =
		rows?.filter((r) => r.skipped || requiresTrialCheck(r)).length ?? 0;
	if (!watches.length)
		return compact ? null : (
			<section className="oa-card">
				<h3>{t("tab")}</h3>
				<p>{t("help")}</p>
			</section>
		);
	return (
		<section className="oa-card oa-monitor">
			<div className="oa-line">
				<h3>
					<BellRing size={16} />
					{t("title", { n: watches.length })}
				</h3>
				{rows && <span className="oa-badge">{t("count", { n: count })}</span>}
				{skipped > 0 && (
					<small role="status">{t("partial", { n: skipped })}</small>
				)}
				{pending && <small role="status">{t("loading")}</small>}
				{!pending && result.status && (
					<small role="status">{t(result.status)}</small>
				)}
				{compact && (
					<Button
						variant="outline"
						size="sm"
						aria-expanded={expanded}
						onClick={() => expand(!expanded)}
					>
						{t(expanded ? "collapse" : "expand")}
					</Button>
				)}
			</div>
			{expanded && (
				<>
					<p>{t(domain.clinical ? "range" : "sourceRange")}</p>
					<div className="oa-line">
						<small>
							{t(
								task.open
									? "fullDone"
									: domain.clinical
										? "quick"
										: "sourceQuick",
							)}
						</small>
						{pending ? (
							<Button
								size="sm"
								variant="outline"
								onClick={() => {
									job.current?.abort();
									change({ task, status: "canceled" });
								}}
							>
								{t("cancel")}
							</Button>
						) : (
							<>
								<Button
									variant="ghost"
									size="sm"
									onClick={() =>
										refresh({ snapshot, pages: false, ocr: false })
									}
								>
									<RefreshCw size={14} />
									{t("scan")}
								</Button>
								<Button
									variant="outline"
									size="sm"
									onClick={() => refresh({ snapshot, pages: true, ocr })}
								>
									{t("full")}
								</Button>
								<label className="oa-line">
									<input
										type="checkbox"
										checked={ocr}
										onChange={(e) => {
											allow(e.target.checked);
											refresh({ snapshot, pages: false, ocr: false });
										}}
									/>
									{t("ocr")}
								</label>
							</>
						)}
					</div>
					<div className="oa-line">
						<label className="oa-line">
							<input
								type="checkbox"
								checked={show}
								onChange={(e) => include(e.target.checked)}
							/>
							{t("show")}
						</label>
						<label className="oa-line">
							<input
								type="checkbox"
								checked={manage}
								onChange={(e) => all(e.target.checked)}
							/>
							{t("manage")}
						</label>
					</div>
					{rows?.some((r) => r.skipped) && (
						<p>{t(rows.some((r) => r.incomplete) ? "cap" : "skipped")}</p>
					)}
					{rows && !count && !show && !skipped && <p>{t("noNew")}</p>}
					{pages > 1 && (
						<div className="oa-line">
							<Button
								size="sm"
								variant="outline"
								disabled={!at}
								onClick={() => {
									allow(false);
									page(at - 1);
								}}
							>
								{t("first")}
							</Button>
							<small>{t("page", { page: at + 1, total: pages })}</small>
							<Button
								size="sm"
								variant="outline"
								disabled={at + 1 >= pages}
								onClick={() => {
									allow(false);
									page(at + 1);
								}}
							>
								{t("next")}
							</Button>
						</div>
					)}
					<fieldset className="oa-stack" disabled={busy}>
						{rows?.map((row) => (
							<Entry
								key={row.question.id}
								update={row}
								show={show}
								manage={manage}
								mark={mark}
								resume={resume}
								today={today}
							/>
						))}
					</fieldset>
				</>
			)}
		</section>
	);
}

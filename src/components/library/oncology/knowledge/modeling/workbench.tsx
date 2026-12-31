import { ClipboardCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { sourceKey } from "@/lib/paper/oncology/dialogue/notebook";
import { reviewQueue } from "@/lib/paper/oncology/knowledge/agenda";
import { request } from "@/lib/paper/oncology/knowledge/client";
import {
	accepted,
	currentPolicy,
	type Run,
} from "@/lib/paper/oncology/knowledge/modeling/contract";
import { policySchema } from "@/lib/paper/oncology/knowledge/modeling/remote";
import { summary } from "@/lib/paper/oncology/knowledge/modeling/review";
import { closeAttempt } from "@/lib/paper/oncology/knowledge/modeling/workflow";
import { configured, serviceKey } from "@/lib/paper/oncology/knowledge/sharing";
import { revise } from "@/lib/paper/oncology/knowledge/state";
import { researchTime } from "@/lib/paper/oncology/workspace";
import { usePaperDomain } from "../../domain-context";
import { useLinks, type ViewProps } from "../common";
import { useRequest } from "../request";
import { Assistant, Guidance } from "./assistant";
import { LibraryBatch } from "./batch";
import { Fusion } from "./fusion";
import { Jobs } from "./jobs";
import { OntologyExport } from "./ontology";
import { Paths } from "./paths";
import { CandidateCard } from "./review";
import { type Panel, useModel } from "./shared";
import { type ManualTask, Start } from "./start";

function Attempt({ record, panel }: { record: Run; panel: Panel }) {
	const t = useModel();
	const [reason, explain] = useState("");
	if (record.closed)
		return (
			<p>
				{t("closed")} · {record.closed.reason}
			</p>
		);
	if (record.status === "empty" || record.status === "complete") return null;
	return (
		<div className="oa-stack">
			{record.remote && (
				<>
					<p>{t("recovery")}</p>
					<div className="oa-line">
						<code>{record.remote.id}</code>
						<Button
							variant="outline"
							size="sm"
							onClick={() => record.remote && panel.findJob(record.remote.id)}
						>
							{t("toReview")}
						</Button>
					</div>
				</>
			)}
			<p>{t("alert")}</p>
			<label>
				{t("reason")}
				<input
					maxLength={1000}
					value={reason}
					onChange={(e) => explain(e.target.value)}
				/>
			</label>
			<div className="oa-line">
				<Button
					variant="outline"
					size="sm"
					disabled={!reason.trim()}
					onClick={() =>
						void panel.desk.run((s) =>
							revise(s, (d) => closeAttempt(d, record.id, reason)),
						)
					}
				>
					{t("close")}
				</Button>
			</div>
		</div>
	);
}

type ReviewTarget = { id: string; candidate?: string };

function History({
	initial,
	panel,
	picked,
	duplicate,
	select,
	start,
	show,
	openTab,
}: {
	panel: Panel;
	initial?: "unchecked" | "unresolved" | "batch";
	picked?: ReviewTarget;
	duplicate: boolean;
	select: (id?: string, candidate?: string) => void;
	start: (task: ManualTask) => void;
	show: (id: string, reused?: boolean) => void;
	openTab: (tab: "assistant" | "graph" | "catalog") => void;
}) {
	const t = useModel(),
		l = useLinks();
	const [only, filter] = useState(initial === "unchecked");
	const [latest, batchOnly] = useState(initial === "batch");
	const [issues, unresolved] = useState(initial === "unresolved");
	const [query, search] = useState("");
	const [limit, more] = useState(10);
	const rows = panel.desk.state.research?.extractions ?? [];
	const recent = new Set(panel.desk.state.research?.modelBatch?.runs);
	const { prior, pending } = useMemo(() => reviewQueue(rows), [rows]);
	const text = query.trim().toLowerCase();
	const filtered = rows.filter(
		(run) =>
			(!latest || recent.has(run.id)) &&
			(!only || pending(run)) &&
			(!issues ||
				(!run.closed && run.status !== "complete" && run.status !== "empty")) &&
			(!text ||
				run.plan.sources.some((s) =>
					s.ref.title.toLowerCase().includes(text),
				) ||
				run.candidates.some((c) =>
					summary(run, c).toLowerCase().includes(text),
				)),
	);
	const active = filtered.find((r) => r.id === picked?.id);
	const visible = active
		? [active, ...filtered.filter((r) => r !== active)]
		: filtered;
	return (
		<section className="oa-card">
			<div className="oa-line">
				<h3>
					<ClipboardCheck size={16} />
					{t("inbox")} · {rows.length}
				</h3>
				{!!recent.size && (
					<label className="oa-line">
						<input
							type="checkbox"
							checked={latest}
							onChange={(e) => {
								batchOnly(e.target.checked);
								unresolved(false);
							}}
						/>
						{t("batch.only")}
					</label>
				)}
				<label className="oa-line">
					<input
						type="checkbox"
						checked={only}
						onChange={(e) => {
							filter(e.target.checked);
							unresolved(false);
						}}
					/>
					{t("pending")}
				</label>
				<label className="oa-line">
					<input
						type="checkbox"
						checked={issues}
						onChange={(e) => {
							unresolved(e.target.checked);
							filter(false);
							batchOnly(false);
						}}
					/>
					{t("onlyIssues")}
				</label>
			</div>
			{rows.length > 0 && (
				<input
					type="search"
					value={query}
					onChange={(e) => {
						search(e.target.value);
						more(10);
					}}
					placeholder={t("filter")}
					aria-label={t("filter")}
				/>
			)}
			{duplicate && <p role="status">{t("duplicate")}</p>}
			{!filtered.length && <p>{t(rows.length ? "unknown" : "empty")}</p>}
			{visible.slice(0, limit).map((run) => {
				const open = run.id === picked?.id;
				return (
					<section key={run.id} className="oa-term">
						<div className="oa-line">
							<span className="oa-badge">
								{t(run.plan.task === "catalog" ? "build" : "extract")}
							</span>
							<time dateTime={run.created}>{researchTime(run.created)}</time>
							<small>
								{t(run.engine)} {run.model}
							</small>
							<b>{t(`status.${run.status}`)}</b>
						</div>
						<b>{run.plan.sources[0].ref.title}</b>
						{!currentPolicy(run.plan) && (
							<p className="oa-coverage" data-partial>
								{t("historicalRun", { version: run.plan.policy })}
							</p>
						)}
						<div className="oa-line">
							<Button
								size="sm"
								variant="outline"
								aria-expanded={open}
								onClick={() => select(open ? undefined : run.id)}
							>
								{open ? l("less") : t("details")}
							</Button>
							<small>
								{t("count", {
									n: run.candidates.length,
									pending: pending(run),
								})}
							</small>
						</div>
						{open && (
							<>
								<details>
									<summary>{t("release")}</summary>
									<div>
										{run.plan.policy} · {run.plan.parser} · {run.plan.prompt}
									</div>
									<code>{run.plan.release}</code>
									<div>
										SHA-256 · <code>{run.input}</code>
									</div>
									{run.plan.sources.map((s, i) => (
										<p key={sourceKey(s)}>
											S{i + 1} · {s.ref.title} ·{" "}
											{s.page ? t("page", { n: s.page }) : t("abstract")} ·{" "}
											{s.quote}
										</p>
									))}
								</details>
								<Attempt record={run} panel={panel} />
								<Guidance
									record={run}
									panel={panel}
									manual={start}
									show={(id, reused) => {
										filter(false);
										unresolved(false);
										batchOnly(false);
										search("");
										show(id, reused);
									}}
									open={openTab}
								/>
								<div className="oa-line">
									<Button
										variant="outline"
										size="sm"
										onClick={() =>
											start({ sources: run.plan.sources, task: "facts" })
										}
									>
										{t("previous")}
									</Button>
								</div>
								{run.candidates.length > 0 && <p>{t("evidenceNote")}</p>}
								{run.candidates
									.filter((c) => !only || !c.reviews.length)
									.map((c) => {
										const match = prior(run, c);
										if (match) {
											const { record, prior: other } = match;
											const last = other.reviews.at(-1);
											return only || !last ? null : (
												<details className="oa-term" key={c.id}>
													<summary>
														{t("repeat")} · {t(`status.${last.action}`)}
													</summary>
													<b>{summary(record, other)}</b>
													<p>{last.reason}</p>
													<Button
														variant="outline"
														size="sm"
														onClick={() => {
															search("");
															batchOnly(false);
															select(record.id, other.id);
														}}
													>
														{t("original")}
													</Button>
												</details>
											);
										}
										return (
											<CandidateCard
												key={c.id}
												panel={panel}
												record={run}
												c={c}
												jump={picked?.candidate === c.id}
											/>
										);
									})}
							</>
						)}
					</section>
				);
			})}
			{filtered.length > limit && (
				<Button variant="outline" size="sm" onClick={() => more(limit + 10)}>
					{l("browse")}
				</Button>
			)}
		</section>
	);
}

function Vocabulary({ panel }: { panel: Panel }) {
	const t = useModel(),
		l = useLinks();
	const [query, filter] = useState("");
	const [limit, more] = useState(25);
	const entries = (panel.desk.state.research?.extractions ?? [])
		.filter((r) => r.plan.task === "catalog")
		.flatMap((r) => r.candidates.filter(accepted).map((c) => ({ r, c })))
		.filter(({ r, c }) =>
			summary(r, c).toLowerCase().includes(query.toLowerCase().trim()),
		);
	return (
		<section className="oa-card">
			<h3>
				{t("catalog")} · {entries.length}
			</h3>
			<input
				type="search"
				value={query}
				onChange={(e) => filter(e.target.value)}
				placeholder={t("filter")}
				aria-label={t("filter")}
			/>
			{!entries.length && <p>{t("noCatalog")}</p>}
			{entries.slice(0, limit).map(({ r, c }) => (
				<CandidateCard key={c.id} record={r} c={c} panel={panel} />
			))}
			{entries.length > limit && (
				<Button variant="outline" size="sm" onClick={() => more(limit + 25)}>
					{l("browse")}
				</Button>
			)}
		</section>
	);
}

export function Modeling(
	desk: ViewProps & { inbox?: "unchecked" | "unresolved" },
) {
	const t = useModel();
	const { domain } = usePaperDomain();
	const owner = useMemo(
		() => [desk.library, desk.service, desk.profile],
		[desk.library, desk.service, desk.profile],
	);
	const { loading, perform, cancel } = useRequest(owner);
	const [ocr, permit] = useState(false);
	const [picked, setPicked] = useState<ReviewTarget>();
	function select(id?: string, candidate?: string) {
		setPicked(id ? { id, candidate } : undefined);
	}
	const [duplicate, repeat] = useState(false);
	const [latest, setLatest] = useState(false);
	const [previous, setPrevious] = useState<ManualTask>();
	const tabs = [
		"assistant",
		"libraryBatch",
		"new",
		"inbox",
		"catalog",
		"fusion",
		"graph",
		"jobs",
	] as const;
	const [focus, focusJob] = useState<string>();
	const [policy, setPolicy] = useState<{
		owner: typeof owner;
		data: Panel["team"];
	}>();
	const team = policy?.owner === owner ? policy.data : undefined;
	const [tab, go] = useState<(typeof tabs)[number]>(
		desk.inbox ? "inbox" : desk.modelSources?.length ? "new" : "assistant",
	);
	function show(id: string, prior?: boolean) {
		setLatest(false);
		select(id);
		repeat(!!prior);
		go("inbox");
	}
	function original(id: string, candidate: string) {
		select(id, candidate);
		setLatest(false);
		repeat(false);
		go("inbox");
	}
	function manual(task: ManualTask) {
		setPrevious(task);
		repeat(false);
		go("new");
	}
	function loadPolicy() {
		if (domain.id !== "oncology" || !configured(desk.service)) return;
		setPolicy(undefined);
		void perform(async (signal) => {
			const scope = await serviceKey(desk.service);
			const config = policySchema.parse(
				await request(desk.vault, desk.service, { kind: "policy" }, signal),
			);
			if (!signal.aborted && desk.current())
				setPolicy({ owner, data: { config, scope } });
		}, t("disable"));
	}
	function findJob(id: string) {
		focusJob(id);
		go("jobs");
	}
	const panel: Panel = { desk, ocr, perform, team, loadPolicy, findJob };
	return (
		<div className="oa-stack oa-modeling">
			{loading && (
				<Button
					size="sm"
					variant="outline"
					className="self-start"
					onClick={cancel}
				>
					{t("stop")}
				</Button>
			)}
			<fieldset className="oa-stack" disabled={desk.busy || loading}>
				<div className="oa-line">
					{tabs
						.filter((key) => key !== "jobs" || domain.id === "oncology")
						.map((key) => (
							<Button
								variant={tab === key ? "secondary" : "ghost"}
								key={key}
								aria-pressed={tab === key}
								size="sm"
								onClick={() => {
									go(key);
									setLatest(false);
									if (picked?.candidate) select(picked.id);
									focusJob(undefined);
									repeat(false);
								}}
							>
								{t(key)}
							</Button>
						))}
				</div>
				<label className="oa-line">
					<input
						type="checkbox"
						checked={ocr}
						onChange={(e) => permit(e.target.checked)}
					/>
					{t("allowOcr")}
				</label>
				<div hidden={tab !== "assistant"}>
					<Assistant panel={panel} show={show} manual={manual} />
				</div>
				{tab === "libraryBatch" && (
					<LibraryBatch
						panel={panel}
						review={() => {
							select();
							setLatest(true);
							repeat(false);
							go("inbox");
						}}
						compare={() => go("fusion")}
					/>
				)}
				{tab === "new" && <Start {...panel} previous={previous} show={show} />}
				{tab === "inbox" && (
					<History
						initial={latest ? "batch" : picked ? undefined : desk.inbox}
						panel={panel}
						picked={picked}
						duplicate={duplicate}
						select={(id, candidate) => {
							select(id, candidate);
							repeat(false);
						}}
						show={show}
						openTab={go}
						start={manual}
					/>
				)}
				{(tab === "catalog" || tab === "graph") && (
					<OntologyExport panel={panel} />
				)}
				{tab === "catalog" && <Vocabulary panel={panel} />}
				{tab === "fusion" && <Fusion panel={panel} show={original} />}
				{tab === "graph" && <Paths panel={panel} show={original} />}
				{tab === "jobs" && (
					<Jobs
						panel={panel}
						focus={focus}
						show={(id) => {
							select(id);
							repeat(false);
							go("inbox");
						}}
					/>
				)}
			</fieldset>
		</div>
	);
}

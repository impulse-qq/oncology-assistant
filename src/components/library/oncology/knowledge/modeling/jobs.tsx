import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { request } from "@/lib/paper/oncology/knowledge/client";
import {
	checkVotes,
	type Detail,
	type Inbox,
	inboxSchema,
	inspect,
	type Job,
	jobSchema,
	receive,
	type TeamVote,
} from "@/lib/paper/oncology/knowledge/modeling/remote";
import { configured } from "@/lib/paper/oncology/knowledge/sharing";
import { researchOf, revise } from "@/lib/paper/oncology/knowledge/state";
import { researchTime } from "@/lib/paper/oncology/workspace";
import { useLinks } from "../common";
import { AnalysisFields, Highlight } from "./review";
import { access, type Panel, RowLabel, useModel } from "./shared";

type Input = { panel: Panel; focus?: string; show: (id: string) => void };
type Ready = Panel & { team: NonNullable<Panel["team"]> };

function Summary({ job }: { job: Job }) {
	const t = useModel();
	return (
		<>
			<div className="oa-line">
				<strong>{t(`jobState.${job.state}`)}</strong>
				<span className="oa-badge">{t(job.mine ? "mine" : "others")}</span>
				<small>
					{t("expiry", {
						date: researchTime(job.expires),
						n: job.calls,
					})}
				</small>
			</div>
			<code>{job.id}</code>
		</>
	);
}

function Decisions({
	item,
	approve,
}: {
	item: Detail;
	approve?: (event: string, values: TeamVote[]) => void;
}) {
	const t = useModel(),
		l = useLinks();
	const [event] = useState(() => crypto.randomUUID());
	const [draft, change] = useState<
		Record<string, { approve?: boolean; reason?: string }>
	>({});
	const [ready, confirm] = useState(false);
	const { packet, result } = item;
	if (!packet || !result?.candidates.length) return null;
	const votes = result.candidates.flatMap(({ id }) => {
		const v = draft[id];
		return v?.approve === undefined || !v.reason?.trim()
			? []
			: [{ candidate: id, approve: v.approve, reason: v.reason.trim() }];
	});
	return (
		<>
			{approve && <p>{t("reviewAll")}</p>}
			{result.candidates.map((c) => {
				const u = packet.units.find((u) => u.id === c.unit);
				const r = result.reply.units.find((u) => u.id === c.unit)?.rows[
					c.position
				];
				if (!u || !r) return null;
				const v = draft[c.id] ?? {};
				const opinion = item.votes?.find((q) => q.candidate === c.id);
				return (
					<section className="oa-term" key={c.id}>
						<div className="oa-line">
							<span className="oa-badge">{t(`status.${c.gate}`)}</span>
							<small>
								{u.doc} · {c.unit} · {u.kind} · {t(`reasons.${c.reason}`)}
							</small>
						</div>
						<strong>
							<RowLabel model={packet} row={r} doc={u.doc} />
						</strong>
						{r.kind === "fact" && r.role && <b>{l(`roles.${r.role}`)}</b>}
						{r.kind === "fact" && r.analysis && (
							<AnalysisFields analysis={r.analysis} />
						)}
						<blockquote>
							<Highlight text={u.text} span={r.span} />
						</blockquote>
						{!u.text.includes(r.span) && <p>{r.span}</p>}
						{opinion && (
							<p>
								{t(opinion.approve ? "teamAccept" : "teamNo")} ·{" "}
								{opinion.reason}
							</p>
						)}
						{approve && (
							<>
								<label>
									{t("teamNote")}
									<select
										value={
											v.approve === undefined
												? ""
												: v.approve
													? "approve"
													: "dismiss"
										}
										onChange={(e) => {
											const s = e.target.value;
											change({
												...draft,
												[c.id]: {
													...v,
													approve: s ? s === "approve" : undefined,
												},
											});
											confirm(false);
										}}
									>
										<option value="">{t("pickVote")}</option>
										{c.gate === "EXPERT" && (
											<option value="approve">{t("teamAccept")}</option>
										)}
										<option value="dismiss">{t("teamNo")}</option>
									</select>
								</label>
								<label>
									{t("reason")}
									<input
										maxLength={1000}
										value={v.reason ?? ""}
										onChange={(e) => {
											change({
												...draft,
												[c.id]: { ...v, reason: e.target.value },
											});
											confirm(false);
										}}
									/>
								</label>
							</>
						)}
					</section>
				);
			})}
			{approve && (
				<>
					<label className="oa-pick">
						<input
							type="checkbox"
							checked={ready}
							onChange={(e) => confirm(e.target.checked)}
						/>
						{t("authorizeVote")}
					</label>
					<div className="oa-line">
						<Button
							size="sm"
							disabled={!ready || votes.length !== result.candidates.length}
							onClick={() => approve(event, votes)}
						>
							{t("returnVote")}
						</Button>
					</div>
				</>
			)}
		</>
	);
}

function Queue({
	panel,
	focus,
	show,
}: Omit<Input, "panel"> & { panel: Ready }) {
	const t = useModel(),
		l = useLinks();
	const { desk, perform, team, ocr } = panel;
	const { service, vault, state, current } = desk;
	const [inbox, list] = useState<Inbox>();
	const [waiting, filter] = useState(false);
	const [active, pick] = useState<Detail>();
	const [stopping, ask] = useState<string>();
	const [removed, mark] = useState<Job>();
	const { config, scope } = team;
	const data = researchOf(state);
	const mine = data.extractions?.filter((r) => r.remote?.scope === scope) ?? [];
	const selected = mine.find((r) => r.remote?.id === focus)?.remote?.id;
	const run = mine.find(
		(r) => r.remote?.id === active?.id && !r.closed && r.status === "reserved",
	);
	useEffect(() => {
		if (!active) return;
		const expiry = Date.parse(active.expires);
		const discard = () => {
			if (Date.now() >= expiry) pick(undefined);
		};
		const timer = setTimeout(discard, Math.max(0, expiry - Date.now() + 1));
		document.addEventListener("visibilitychange", discard);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", discard);
		};
	}, [active]);
	async function read(job: string, signal: AbortSignal) {
		const row = await inspect(
			await request(vault, service, { kind: "inspect", job }, signal),
			job,
			config,
		);
		if (signal.aborted || !current()) return;
		pick(row);
		list(
			(previous) =>
				previous && {
					...previous,
					items: previous.items.map((i) => (i.id === job ? row : i)),
				},
		);
	}
	function open(job: string) {
		pick(undefined);
		ask(undefined);
		mark(undefined);
		void perform((signal) => read(job, signal), t("notFound"));
	}
	function refresh(after?: string) {
		pick(undefined);
		ask(undefined);
		mark(undefined);
		list(undefined);
		void perform(async (signal) => {
			const next = inboxSchema.parse(
				await request(
					vault,
					service,
					{ kind: "inbox", waiting, after },
					signal,
				),
			);
			if (current() && !signal.aborted) list(next);
		}, t("notFound"));
	}
	function stop(job: string) {
		void perform(async (signal) => {
			const result = jobSchema.parse(
				await request(vault, service, { kind: "erase", job }, signal),
			);
			if (
				result.id !== job ||
				!["stopped", "expired", "stale"].includes(result.state)
			)
				throw Error("Unknown cancellation");
			if (!current() || signal.aborted) return;
			pick(undefined);
			ask(undefined);
			list(undefined);
			mark(result);
		}, t("notFound"));
	}
	function decide(event: string, values: TeamVote[]) {
		if (active?.state !== "waiting" || config.role !== "expert") return;
		const { id: job, revision, policy, input } = active;
		void perform(async (signal) => {
			const votes = checkVotes(active, values);
			const result = jobSchema.parse(
				await request(
					vault,
					service,
					{ kind: "decide", job, event, revision, policy, input, votes },
					signal,
				),
			);
			if (result.id !== job || result.revision <= revision)
				throw Error("Invalid decision");
			if (!current() || signal.aborted) return;
			pick(undefined);
			await read(job, signal);
		}, t("advanced"));
	}
	function bringBack() {
		if (!active || !run) return;
		void perform(async (signal) => {
			// Check authorization again at import, even if a previous view is open.
			const item = await inspect(
				await request(
					vault,
					service,
					{ kind: "inspect", job: active.id },
					signal,
				),
				active.id,
				config,
			);
			if (
				item.revision !== active.revision ||
				JSON.stringify(active) !== JSON.stringify(item)
			)
				throw Error("Review changed");
			const updated = await receive(
				access(desk, ocr, signal),
				data,
				run,
				item,
				scope,
			);
			if (!current() || signal.aborted) return;
			if (
				await desk.run((s) => {
					if (s.research !== state.research) throw Error("Workspace changed");
					return revise(s, () => updated);
				})
			)
				show(run.id);
		}, t("advanced"));
	}
	const target = active?.id ?? selected;
	return (
		<>
			<div className="oa-line">
				<b>{t(config.role === "expert" ? "expertRole" : "memberRole")}</b>
				<span>
					{config.base} · {config.model}
				</span>
			</div>
			<p>{t("quota", { n: config.daily })}</p>
			<p>{t("queueHint")}</p>
			<div className="oa-line">
				<Button size="sm" variant="outline" onClick={() => refresh()}>
					{t(inbox ? "refresh" : "readResults")}
				</Button>
				<label className="oa-line">
					<input
						type="checkbox"
						checked={waiting}
						onChange={(e) => {
							filter(e.target.checked);
							list(undefined);
							pick(undefined);
							ask(undefined);
						}}
					/>
					{t("waitingOnly")}
				</label>
			</div>
			{removed && <Summary job={removed} />}
			{selected && !active && !removed && (
				<div className="oa-line">
					<b>{t("nearby")}</b>
					<code>{selected}</code>
					<Button size="sm" onClick={() => open(selected)}>
						{t("details")}
					</Button>
				</div>
			)}
			{active && (
				<>
					<Summary job={active} />
					<div className="oa-line">
						<Button size="sm" variant="outline" onClick={() => open(active.id)}>
							{t("fresh")}
						</Button>
						<Button
							size="sm"
							variant="ghost"
							onClick={() => {
								pick(undefined);
								ask(undefined);
							}}
						>
							{l("less")}
						</Button>
					</div>
					{active.packet && (
						<details>
							<summary>
								{t(active.packet.task === "catalog" ? "build" : "extract")} ·{" "}
								{t("release")}
							</summary>
							<code>{active.packet.release}</code>
							<pre>{JSON.stringify(active.packet, null, 2)}</pre>
						</details>
					)}
					<Decisions
						key={active.id + active.revision}
						item={active}
						approve={
							config.role === "expert" && active.state === "waiting"
								? decide
								: undefined
						}
					/>
					{active.mine &&
						["reviewed", "empty"].includes(active.state) &&
						(run ? (
							<>
								<p>{t("importHint")}</p>
								<div className="oa-line">
									<Button size="sm" onClick={bringBack}>
										{t("import")}
									</Button>
								</div>
							</>
						) : (
							<p>{t("noImport")}</p>
						))}
				</>
			)}
			{target &&
				!removed &&
				(!active || !["stopped", "expired"].includes(active.state)) &&
				(stopping === target ? (
					<>
						<p>{t("eraseWhat")}</p>
						<div className="oa-line">
							<Button
								size="sm"
								variant="destructive"
								onClick={() => stop(target)}
							>
								{t("erase")}
							</Button>
							<Button
								size="sm"
								variant="outline"
								onClick={() => ask(undefined)}
							>
								{t("cancel")}
							</Button>
						</div>
					</>
				) : (
					<div className="oa-line">
						<Button size="sm" variant="outline" onClick={() => ask(target)}>
							{t("cancelJob")}
						</Button>
					</div>
				))}
			{inbox && !inbox.items.length && <p>{t("noneJobs")}</p>}
			{inbox?.items
				.filter((job) => active?.id !== job.id)
				.map((job) => (
					<section className="oa-term" key={job.id}>
						<Summary job={job} />
						<div className="oa-line">
							<Button size="sm" variant="outline" onClick={() => open(job.id)}>
								{t("details")}
							</Button>
						</div>
					</section>
				))}
			{inbox?.next && (
				<Button
					size="sm"
					variant="outline"
					onClick={() => refresh(inbox.next ?? undefined)}
				>
					{l("browse")}
				</Button>
			)}
		</>
	);
}

export function Jobs({ panel, focus, show }: Input) {
	const t = useModel();
	const { desk, team, loadPolicy } = panel;
	return (
		<section className="oa-card">
			<h3>{t("jobs")}</h3>
			{!configured(desk.service) ? (
				<p>{t("missing")}</p>
			) : (
				<>
					<strong>
						{t("recipientTeam", {
							base: desk.service.base,
							id: desk.service.library,
						})}
					</strong>
					<p>{t("retention")}</p>
					<div className="oa-line">
						<Button size="sm" variant="outline" onClick={loadPolicy}>
							{t("fetch")}
						</Button>
					</div>
					{team ? (
						<Queue
							key={team.scope + team.config.revision}
							panel={{ ...panel, team }}
							show={show}
							focus={focus}
						/>
					) : (
						<p>{t("purposeTeam")}</p>
					)}
				</>
			)}
		</section>
	);
}

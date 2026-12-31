import { ListChecks, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { SYSTEM } from "@/lib/paper/oncology/dialogue/model";
import {
	MAX_MODEL_SOURCES,
	type Source,
	sourceKey,
} from "@/lib/paper/oncology/dialogue/notebook";
import { extract, request } from "@/lib/paper/oncology/knowledge/client";
import type { Mode } from "@/lib/paper/oncology/knowledge/modeling/contract";
import {
	jobSchema,
	submission,
} from "@/lib/paper/oncology/knowledge/modeling/remote";
import {
	type Destination,
	execute,
	existing,
	finish,
	type Preview,
	prepare,
	reserve,
	SourceLocationError,
} from "@/lib/paper/oncology/knowledge/modeling/workflow";
import {
	address,
	configured as connected,
} from "@/lib/paper/oncology/knowledge/sharing";
import { researchOf, revise } from "@/lib/paper/oncology/knowledge/state";
import { notifyError } from "@/lib/platform/notify";
import { usePaperDomain } from "../../domain-context";
import { access, type Panel, useModel } from "./shared";

export type ManualTask = { sources: Source[]; task: Mode; engine?: "direct" };
type Input = Panel & {
	previous?: ManualTask;
	show: (id: string, duplicate?: boolean) => void;
};

export function Start({
	desk,
	ocr,
	perform,
	previous,
	show,
	team,
	loadPolicy,
}: Input) {
	const t = useModel();
	const { modelSources, state, profile, run, current } = desk;
	const { domain } = usePaperDomain();
	const saved = state.notebook?.questions.filter((q) => q.sources.length) ?? [];
	const [origin, chooseOrigin] = useState(
		previous
			? "previous"
			: modelSources?.length
				? "here"
				: (saved[0]?.id ?? ""),
	);
	const sources =
		(origin === "previous"
			? previous?.sources
			: origin === "here"
				? modelSources
				: saved.find((q) => q.id === origin)?.sources) ?? [];
	const [selected, select] = useState<number[]>(() =>
		sources.length <= MAX_MODEL_SOURCES ? sources.map((_, n) => n) : [],
	);
	const [task, mode] = useState<Mode>(previous?.task ?? "catalog");
	const [engine, setEngine] = useState<"rules" | "direct" | "worker">(
		previous?.engine ?? "rules",
	);
	const [forTeam, share] = useState(false);
	const [consent, allow] = useState(false);
	const [limited, setLimited] = useState<Source[]>([]);
	const [preview, view] = useState<{
		record: Preview;
		base: typeof state;
		ocr: boolean;
	}>();
	const data = researchOf(state);
	const selection = sources.filter((_, i) => selected.includes(i));
	const enabled =
		selection.length > 0 &&
		selection.length <= MAX_MODEL_SOURCES &&
		!selection.some((s) => s.ocr && !ocr);
	const configured = !!address(profile.base) && !!profile.model.trim();
	const config = engine === "worker" ? team?.config : undefined;
	const target: Destination | undefined =
		engine === "rules"
			? { engine }
			: engine === "worker"
				? team && {
						engine,
						base: team.config.base,
						model: team.config.model,
						scope: team.scope,
						revision: team.config.revision,
						instruction: team.config.messages[task],
					}
				: { engine, base: profile.base, model: profile.model };
	const visible =
		preview?.base === state &&
		ocr === preview.ocr &&
		JSON.stringify(preview.record.destination) === JSON.stringify(target)
			? preview.record
			: undefined;
	function clear() {
		setLimited([]);
		view(undefined);
		allow(false);
		share(false);
	}
	async function process(signal: AbortSignal) {
		if (!enabled || !target || !current()) return;
		const ctx = access(desk, ocr, signal);
		let prepared: Preview;
		try {
			prepared = await prepare(ctx, data, task, selection, target);
		} catch (error) {
			if (!current() || signal.aborted) return;
			clear();
			if (!(error instanceof SourceLocationError)) throw error;
			setLimited(error.positions.map((i) => selection[i]));
			notifyError(t("locationRule"));
			return;
		}
		if (!current() || signal.aborted) return;
		setLimited([]);
		const old = existing(data, prepared.run.key);
		if (old) return show(old.id, true);
		if (
			engine !== "rules" &&
			(!visible ||
				visible.run.key !== prepared.run.key ||
				!consent ||
				(engine === "worker" && !forTeam))
		) {
			allow(false);
			share(false);
			view({ record: prepared, base: state, ocr });
			return;
		}
		const reserved = reserve(data, prepared.run);
		const ok = await run((s) => {
			if (s.research !== state.research) throw Error("Workspace changed");
			return { ...s, research: reserved };
		});
		clear();
		if (!ok || signal.aborted || !current()) return;
		if (engine === "worker") {
			const ref = prepared.run.remote;
			if (!ref) throw Error("Missing team task");
			try {
				const fresh = await prepare(ctx, reserved, task, selection, target);
				if (
					prepared.run.key !== fresh.run.key ||
					fresh.input !== prepared.input
				)
					throw Error("Input changed");
				const op = await submission(desk.service, prepared, forTeam, consent);
				if (!current() || signal.aborted) return;
				const receipt = jobSchema.parse(
					await request(desk.vault, desk.service, op, signal),
				);
				if (
					!receipt.mine ||
					receipt.id !== ref.id ||
					receipt.input !== prepared.run.input ||
					receipt.policy !== ref.policy
				)
					throw Error("Unexpected task");
			} finally {
				if (current() && !signal.aborted) show(prepared.run.id);
			}
			return;
		}
		const output = await execute(ctx, reserved, prepared, (input, stop) =>
			extract(desk.vault, profile, input, stop),
		);
		if (!current() || signal.aborted) return;
		if (await run((s) => revise(s, (d) => finish(d, prepared.run, output))))
			show(prepared.run.id);
	}
	const action = () => void perform(process, t("incomplete"));
	return (
		<section className="oa-card oa-model-start">
			<div className="oa-line">
				<h3>
					<ListChecks size={16} />
					{t("select")}
				</h3>
				{desk.back && (
					<Button size="sm" variant="ghost" onClick={desk.back}>
						{t("back")}
					</Button>
				)}
			</div>
			{!previous && !modelSources?.length && !saved.length ? (
				<p>{t("discover")}</p>
			) : (
				<>
					<label>
						{t("origin")}
						<select
							value={origin}
							onChange={(e) => {
								clear();
								chooseOrigin(e.target.value);
								select([]);
							}}
						>
							{previous && <option value="previous">{t("recent")}</option>}
							{!!modelSources?.length && (
								<option value="here">{t("here")}</option>
							)}
							{saved.map((q) => (
								<option value={q.id} key={q.id}>
									{q.updated} · {q.text.slice(0, 110)}
								</option>
							))}
						</select>
					</label>
					<div>
						<strong>{t("limit", { n: selection.length })}</strong>
						{sources.map((s, i) => (
							<label className="oa-pick" key={sourceKey(s)}>
								<input
									type="checkbox"
									checked={selected.includes(i)}
									disabled={
										!selected.includes(i) &&
										selection.length >= MAX_MODEL_SOURCES
									}
									onChange={(e) => {
										clear();
										select(
											e.target.checked
												? [...selected, i]
												: selected.filter((row) => row !== i),
										);
									}}
								/>
								<span>
									<small>
										{s.ref.title} ·{" "}
										{s.page === null ? t("abstract") : t("page", { n: s.page })}{" "}
										{s.ocr && "· OCR"}
									</small>
									{s.quote}
									{limited.includes(s) && (
										<small className="oa-restricted">{t("locationRule")}</small>
									)}
								</span>
							</label>
						))}
					</div>
					<div className="oa-pair">
						<label>
							{t("purpose")}
							<select
								value={task}
								onChange={(e) => {
									clear();
									mode(e.target.value === "facts" ? "facts" : "catalog");
								}}
							>
								<option value="catalog">{t("build")}</option>
								<option value="facts">{t("extract")}</option>
							</select>
						</label>
						<label>
							{t("method")}
							<select
								value={engine}
								onChange={(e) => {
									clear();
									setEngine(
										e.target.value === "worker"
											? "worker"
											: e.target.value === "direct"
												? "direct"
												: "rules",
									);
								}}
							>
								<option value="rules">{t("rules")}</option>
								<option value="direct">{t("direct")}</option>
								{domain.id === "oncology" && (
									<option value="worker">{t("worker")}</option>
								)}
							</select>
						</label>
					</div>
					<p>
						{t(
							task === "facts"
								? domain.clinical
									? "factsInfo"
									: "researchFacts"
								: "draftInfo",
						)}{" "}
						{engine === "rules" && t("local")}
					</p>
					{engine === "worker" && !team ? (
						<div className="oa-line">
							{connected(desk.service) ? (
								<>
									<p>{t("purposeTeam")}</p>
									<Button size="sm" variant="outline" onClick={loadPolicy}>
										{t("fetch")}
									</Button>
								</>
							) : (
								<p>{t("missing")}</p>
							)}
						</div>
					) : engine === "direct" && !configured ? (
						<div className="oa-line">
							<p>{t("configure")}</p>
							{desk.settings && (
								<Button variant="outline" size="sm" onClick={desk.settings}>
									{t("settings")}
								</Button>
							)}
						</div>
					) : visible ? (
						<section className="oa-connection oa-stack">
							<h3>
								<ShieldCheck size={16} />
								{t("recipient")} · {config?.base ?? profile.base} ·{" "}
								{config?.model ?? profile.model}
							</h3>
							{config && (
								<>
									<strong>
										{t("recipientTeam", {
											base: desk.service.base,
											id: desk.service.library,
										})}
									</strong>
									<p>{t("retention")}</p>
									<p>{t("providerNote", { note: config.notice })}</p>
								</>
							)}
							<p>{t("budget")}</p>
							<pre>
								{config?.system ?? SYSTEM}
								{"\n\n"}
								{visible.input}
							</pre>
							{config && (
								<label className="oa-pick">
									<input
										type="checkbox"
										checked={forTeam}
										onChange={(e) => share(e.target.checked)}
									/>
									{t("okTeam")}
								</label>
							)}
							<label className="oa-pick">
								<input
									type="checkbox"
									checked={consent}
									onChange={(e) => allow(e.target.checked)}
								/>
								{t("consent")}
							</label>
							<div className="oa-line">
								<Button
									size="sm"
									disabled={
										!consent || !enabled || (engine === "worker" && !forTeam)
									}
									onClick={action}
								>
									{t("confirm")}
								</Button>
								<Button variant="outline" size="sm" onClick={clear}>
									{t("cancel")}
								</Button>
							</div>
						</section>
					) : (
						<div className="oa-line">
							<Button size="sm" disabled={!enabled} onClick={action}>
								{t(engine === "rules" ? "localRun" : "preview")}
							</Button>
						</div>
					)}
				</>
			)}
		</section>
	);
}

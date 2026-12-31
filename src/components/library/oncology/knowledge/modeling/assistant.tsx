import { Network, Search, ShieldCheck } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
	MAX_MODEL_SOURCES,
	type Source,
	sourceKey,
} from "@/lib/paper/oncology/dialogue/notebook";
import {
	advanceModel,
	checkpoint,
	termHints,
} from "@/lib/paper/oncology/knowledge/modeling/assistant";
import type { Run } from "@/lib/paper/oncology/knowledge/modeling/contract";
import {
	batchSize,
	type Discovery,
	defaultSelection,
	discoverSources,
} from "@/lib/paper/oncology/knowledge/modeling/discover";
import {
	type Research,
	researchOf,
} from "@/lib/paper/oncology/knowledge/state";
import { useSubmit } from "../../dialogue/shared";
import { usePaperDomain } from "../../domain-context";
import { access, type Panel, useModel } from "./shared";
import type { ManualTask } from "./start";

type Show = (id: string, reused?: boolean) => void;
type Action = { panel: Panel; show: Show; manual: (task: ManualTask) => void };

function Advance({
	panel,
	selection,
	show,
}: Omit<Action, "manual"> & { selection: Source[] | Run }) {
	const t = useModel();
	const { desk, perform, ocr } = panel;
	const sources = Array.isArray(selection) ? selection : selection.plan.sources;
	async function run(signal: AbortSignal) {
		if (!desk.current()) return;
		const data = researchOf(desk.state);
		const outcome = await advanceModel(
			access(desk, ocr, signal),
			data,
			selection,
		);
		if (signal.aborted || !desk.current()) return;
		if (outcome.data !== data) {
			const ok = await desk.run((state) => {
				if (
					state.research !== desk.state.research ||
					state.papers !== desk.state.papers
				)
					throw Error("Workspace changed");
				return { ...state, research: outcome.data };
			});
			if (!ok || signal.aborted || !desk.current()) return;
		}
		show(outcome.run.id, outcome.reused);
	}
	return (
		<Button
			size="sm"
			type="button"
			disabled={!sources.length || (!ocr && sources.some((s) => s.ocr))}
			onClick={() => void perform(run, t("unavailable"))}
		>
			<Network />
			{t(Array.isArray(selection) ? "guide.start" : "guide.continue")}
		</Button>
	);
}

export function Guidance({
	panel,
	show,
	record,
	open,
	manual,
}: Action & {
	record: Run;
	open: (tab: "assistant" | "graph" | "catalog") => void;
}) {
	const t = useModel();
	const { state } = panel.desk;
	const stage = useMemo(
		() => checkpoint(researchOf(state), record),
		[state, record],
	);
	if (stage.next === "inspect") return null;
	return (
		<div className="oa-connection oa-stack">
			<div className="oa-line">
				<ShieldCheck size={15} />
				<b>{t("assistant")}</b>
				<span>
					{t("guide.progress", { pending: stage.pending, held: stage.held })}
				</span>
			</div>
			{!!stage.aligned.length && (
				<div>{t("guide.aligned", { names: stage.aligned.join(" · ") })}</div>
			)}
			<p role="status">
				{t(`guide.next.${stage.next}`, { names: stage.conflicts.join(" · ") })}
			</p>
			<div className="oa-line">
				{stage.next === "extract" && (
					<Advance panel={panel} selection={record} show={show} />
				)}
				{stage.next === "graph" && (
					<Button size="sm" onClick={() => open("graph")}>
						{t("graph")}
					</Button>
				)}
				{stage.next === "resolve" && (
					<Button size="sm" variant="outline" onClick={() => open("catalog")}>
						{t("catalog")}
					</Button>
				)}
				{stage.next === "empty" && (
					<Button size="sm" variant="outline" onClick={() => open("assistant")}>
						{t("guide.change")}
					</Button>
				)}
				{stage.next === "empty" && record.engine === "rules" && (
					<Button
						size="sm"
						variant="outline"
						onClick={() =>
							manual({
								sources: record.plan.sources,
								task: record.plan.task,
								engine: "direct",
							})
						}
					>
						{t("guide.direct")}
					</Button>
				)}
			</div>
		</div>
	);
}

export function Assistant({ panel, show, manual }: Action) {
	const { desk, perform, ocr } = panel;
	const { state, library } = desk;
	const { domain } = usePaperDomain();
	const t = useModel();
	const [goal, setGoal] = useState(desk.modelTopic ?? "");
	const [batch, setBatch] = useState<{
		result: Discovery;
		ocr: boolean;
		library: typeof library;
		papers: typeof state.papers;
		terms?: Research["terms"];
	}>();
	const [chosen, choose] = useState<Source[]>([]);
	const result =
		batch?.library === library &&
		batch.papers === state.papers &&
		batch.terms === state.research?.terms &&
		batch.ocr === ocr &&
		batch.result.topic === goal.trim()
			? batch.result
			: undefined;
	const hints = useMemo(
		() => (result ? termHints(researchOf(state), chosen) : []),
		[state, chosen, result],
	);
	function scan(offset: number) {
		void perform(async (signal) => {
			if (!desk.current()) return;
			const found = await discoverSources(
				access(desk, ocr, signal),
				researchOf(state),
				goal,
				offset,
			);
			if (!signal.aborted && desk.current()) {
				choose(defaultSelection(found));
				setBatch({
					result: found,
					library,
					ocr,
					papers: state.papers,
					terms: state.research?.terms,
				});
			}
		}, t("unavailable"));
	}
	const start = useEffectEvent(() => scan(0));
	useEffect(() => {
		if (desk.modelTopic?.trim()) start();
	}, [desk.modelTopic]);
	const form = useSubmit(() => scan(0));
	return (
		<section className="oa-card">
			<div className="oa-line">
				<h3>
					<Network size={16} />
					{t("guide.name")}
				</h3>
				{desk.back && (
					<Button variant="ghost" size="sm" onClick={desk.back}>
						{t("back")}
					</Button>
				)}
			</div>
			<p>{t("guide.about")}</p>
			<form className="oa-stack" {...form}>
				<label>
					{t("guide.goal")}
					<input
						type="search"
						value={goal}
						placeholder={t(
							domain.clinical
								? "guide.example"
								: domain.id === "ai-llm"
									? "guide.aiExample"
									: "guide.generalExample",
						)}
						maxLength={500}
						onChange={(e) => setGoal(e.currentTarget.value)}
					/>
				</label>
				<div className="oa-line">
					<Button
						size="sm"
						type="submit"
						variant={result ? "outline" : "default"}
					>
						<Search />
						{t(goal.trim() ? "guide.find" : "guide.sample", { n: batchSize })}
					</Button>
					{result && result.offset > 0 && (
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={() => scan(result.offset - batchSize)}
						>
							{t("guide.previous")}
						</Button>
					)}
					{result && result.offset + result.scanned < result.total && (
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={() => scan(result.offset + batchSize)}
						>
							{t("guide.more")}
						</Button>
					)}
				</div>
			</form>
			{result && (
				<>
					<div role="status">
						{result.scanned > 0 && (
							<p>
								{t("guide.coverage", {
									batch: result.offset / batchSize + 1,
									scanned: result.scanned,
									total: result.total,
									n: result.sources.length,
								})}
							</p>
						)}
						{!!(result.unreadable || result.skipped) && (
							<p>
								{t("guide.skipped", {
									unreadable: result.unreadable,
									skipped: result.skipped,
								})}
							</p>
						)}
						{!result.sources.length && <p>{t("guide.none")}</p>}
					</div>
					{!!result.sources.length && (
						<>
							<strong>{t("limit", { n: chosen.length })}</strong>
							<div>
								{result.sources.map((s) => (
									<label className="oa-pick" key={sourceKey(s)}>
										<input
											type="checkbox"
											checked={chosen.includes(s)}
											disabled={
												!chosen.includes(s) &&
												chosen.length >= MAX_MODEL_SOURCES
											}
											onChange={(e) =>
												choose(
													e.target.checked
														? result.sources.filter(
																(v) => v === s || chosen.includes(v),
															)
														: chosen.filter((v) => v !== s),
												)
											}
										/>
										<span>
											<small>
												{s.ref.title} ·{" "}
												{s.page ? t("page", { n: s.page }) : t("abstract")}{" "}
												{s.ocr && "· OCR"}
											</small>
											{s.quote}
										</span>
									</label>
								))}
							</div>
							{!!hints.length && (
								<details className="oa-connection">
									<summary>{t("guide.terms", { n: hints.length })}</summary>
									<p>{t("guide.senses")}</p>
									{hints.map(([name, terms]) => (
										<div key={name}>
											<b>{name}</b> ·{" "}
											{terms
												.map((s) => [s.en, s.zh].filter(Boolean).join(" / "))
												.join(" · ")}
										</div>
									))}
								</details>
							)}
							<p>{t(domain.clinical ? "guide.rule" : "guide.researchRule")}</p>
							{!domain.clinical && (
								<p>
									<code>{domain.example}</code>
								</p>
							)}
							<div className="oa-line">
								<Advance panel={panel} selection={chosen} show={show} />
								<Button
									size="sm"
									variant="outline"
									disabled={!chosen.length}
									onClick={() => manual({ sources: chosen, task: "catalog" })}
								>
									{t("guide.manual")}
								</Button>
							</div>
						</>
					)}
				</>
			)}
		</section>
	);
}

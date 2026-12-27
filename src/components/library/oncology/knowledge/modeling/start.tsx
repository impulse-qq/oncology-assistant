import { ListChecks, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { SYSTEM } from "@/lib/paper/oncology/dialogue/model";
import {
	MAX_MODEL_SOURCES,
	type Source,
	sourceKey,
} from "@/lib/paper/oncology/dialogue/notebook";
import { extract } from "@/lib/paper/oncology/knowledge/client";
import type { Mode } from "@/lib/paper/oncology/knowledge/modeling/contract";
import {
	type Destination,
	execute,
	existing,
	finish,
	type Preview,
	prepare,
	reserve,
} from "@/lib/paper/oncology/knowledge/modeling/workflow";
import { address } from "@/lib/paper/oncology/knowledge/sharing";
import { researchOf, revise } from "@/lib/paper/oncology/knowledge/state";
import { access, type Panel, useModel } from "./shared";

type Input = Panel & {
	previous?: Source[];
	show: (id: string, duplicate?: boolean) => void;
};

export function Start({ desk, ocr, perform, previous, show }: Input) {
	const t = useModel();
	const { modelSources, state, profile, run, current } = desk;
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
			? previous
			: origin === "here"
				? modelSources
				: saved.find((q) => q.id === origin)?.sources) ?? [];
	const [selected, select] = useState<number[]>(() =>
		sources.length <= MAX_MODEL_SOURCES ? sources.map((_, n) => n) : [],
	);
	const [task, mode] = useState<Mode>(previous ? "facts" : "catalog");
	const [engine, setEngine] = useState<"rules" | "direct">("rules");
	const [consent, allow] = useState(false);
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
	const visible =
		preview?.base === state && ocr === preview.ocr ? preview.record : undefined;
	const target: Destination =
		engine === "rules"
			? { engine }
			: { engine, base: profile.base, model: profile.model };
	function clear() {
		view(undefined);
		allow(false);
	}
	async function process(signal: AbortSignal) {
		if (!enabled || !current()) return;
		const ctx = access(desk, ocr, signal);
		const prepared = await prepare(ctx, data, task, selection, target);
		if (!current() || signal.aborted) return;
		const old = existing(data, prepared.run.key);
		if (old) return show(old.id, true);
		if (
			engine === "direct" &&
			(!visible || visible.run.key !== prepared.run.key || !consent)
		) {
			allow(false);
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
									setEngine(e.target.value === "direct" ? "direct" : "rules");
								}}
							>
								<option value="rules">{t("rules")}</option>
								<option value="direct">{t("direct")}</option>
							</select>
						</label>
					</div>
					<p>
						{t(task === "facts" ? "factsInfo" : "draftInfo")}{" "}
						{engine === "rules" && t("local")}
					</p>
					{engine === "direct" && !configured ? (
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
								{t("recipient")} · {profile.base} · {profile.model}
							</h3>
							<p>{t("budget")}</p>
							<pre>
								{SYSTEM}
								{"\n\n"}
								{visible.input}
							</pre>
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
									disabled={!consent || !enabled}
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

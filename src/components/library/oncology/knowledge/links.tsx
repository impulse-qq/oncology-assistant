import { GitFork } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { readPages } from "@/lib/paper/oncology/api";
import { sourceKey } from "@/lib/paper/oncology/dialogue/notebook";
import { verifyRelations } from "@/lib/paper/oncology/knowledge/connections";
import {
	type Analysis,
	addRelation,
	analysisSchema,
	type Relation,
	relation,
	reportRoles,
	studyId,
	withdraw,
} from "@/lib/paper/oncology/knowledge/relations";
import { revise } from "@/lib/paper/oncology/knowledge/state";
import { researchTime } from "@/lib/paper/oncology/workspace";
import { notifyError } from "@/lib/platform/notify";
import { AnalysisFields } from "../dialogue/association";
import { useLinks, type ViewProps } from "./common";

import { Impact } from "./impact";
import { useRequest } from "./request";

function Edit({ link, desk }: { link: Relation; desk: ViewProps }) {
	const t = useLinks();
	const [mode, setMode] = useState<"revision" | "revoke">();
	const [reason, setReason] = useState("");
	const [study, setStudy] = useState(link.study ?? "");
	const [role, setRole] = useState(link.role);
	const [analysis, setAnalysis] = useState<Analysis>(
		link.analysis ?? {
			population: "",
			timepoint: "",
			endpoint: "",
			arm: "",
			unit: "",
			comparison: "",
		},
	);
	const [ocr, allow] = useState(false);
	const needsOcr = mode === "revision" && link.evidence.some((s) => s.ocr);
	const { loading: pending, perform, cancel } = useRequest(link);
	const { state, shelf, current, run, vault } = desk;
	async function commit(signal: AbortSignal) {
		if (!mode || !current() || pending || (needsOcr && !ocr)) return;
		const id = link.id;
		let replacement: Relation | undefined;
		if (mode === "revision") {
			replacement = relation({
				from: link.from,
				kind: link.kind,
				role,
				reason: reason.trim(),
				study: study.trim().toUpperCase(),
				replaces: id,
				analysis: link.kind === "REPORTS" ? analysis : undefined,
				evidence: link.evidence,
			});
			const valid = await verifyRelations(
				shelf,
				[replacement],
				(path, ocr) => readPages(vault, path, ocr),
				signal,
				ocr,
			);
			if (signal.aborted || !current()) return;
			if (!valid.size) {
				notifyError(t("outdated", { n: 1 }));
				return;
			}
		}
		const ok = await run((s) => {
			if (s.research !== state.research) throw Error("Reopen the changed link");
			return revise(s, (d) => ({
				...d,
				links: replacement
					? addRelation(d.links, replacement)
					: withdraw(d.links ?? [], id, reason),
			}));
		});
		if (ok) setMode(undefined);
	}
	if (pending)
		return (
			<Button variant="ghost" size="sm" onClick={cancel}>
				{t("cancel")}
			</Button>
		);
	if (!mode)
		return (
			<div className="oa-line">
				{link.study && (
					<Button
						variant="outline"
						size="sm"
						onClick={() => {
							allow(false);
							setMode("revision");
						}}
					>
						{t("revision")}
					</Button>
				)}
				<Button variant="ghost" size="sm" onClick={() => setMode("revoke")}>
					{t("revoke")}
				</Button>
			</div>
		);
	return (
		<fieldset disabled={pending || desk.busy} className="oa-stack">
			<Impact state={state} ids={[link.id]} />
			{needsOcr && (
				<label className="oa-line">
					<input
						type="checkbox"
						checked={ocr}
						onChange={(e) => allow(e.target.checked)}
					/>
					{t("allowOcr")}
				</label>
			)}
			{mode === "revision" && (
				<>
					<label>
						{t("study")}{" "}
						<input
							maxLength={48}
							value={study}
							onChange={(e) => setStudy(e.target.value)}
						/>
					</label>
					{role && (
						<>
							<label>
								{t("role")}{" "}
								<select
									value={role}
									onChange={(e) => setRole(e.target.value as typeof role)}
								>
									{reportRoles.map((k) => (
										<option key={k} value={k}>
											{t(`roles.${k}`)}
										</option>
									))}
								</select>
							</label>
							<AnalysisFields value={analysis} onChange={setAnalysis} />
						</>
					)}
				</>
			)}
			<label>
				{t("reason")}{" "}
				<textarea
					value={reason}
					rows={2}
					maxLength={1000}
					onChange={(e) => setReason(e.target.value)}
				/>
			</label>
			<div className="oa-line">
				<Button
					size="sm"
					variant={mode === "revision" ? "default" : "destructive"}
					disabled={
						!reason.trim() ||
						(needsOcr && !ocr) ||
						(mode === "revision" &&
							!!role &&
							!analysisSchema.safeParse(analysis).success) ||
						(mode === "revision" &&
							!studyId.safeParse(study.trim().toUpperCase()).success)
					}
					onClick={() => void perform(commit, t("failedChange"))}
				>
					{t(mode === "revision" ? "save" : "confirm")}
				</Button>
				<Button size="sm" variant="outline" onClick={() => setMode(undefined)}>
					{t("cancel")}
				</Button>
			</div>
		</fieldset>
	);
}

export function PersonalLinks(props: ViewProps) {
	const t = useLinks();
	const [show, setShow] = useState(false);
	const [filter, setFilter] = useState("");
	const [limit, setLimit] = useState(15);
	const links = props.state.research?.links ?? [];
	const rows = links
		.filter(
			(r) =>
				(show || !r.retired) &&
				[
					r.from.title,
					r.from.pmid,
					r.to?.title,
					r.to?.pmid,
					r.study,
					r.reason,
				].some((s) => s?.toLowerCase().includes(filter.trim().toLowerCase())),
		)
		.reverse();
	return (
		<section className="oa-card">
			<h3>
				<GitFork size={16} />
				{t("myLinks")}
			</h3>
			<p>{t("how")}</p>
			{!!links.length && (
				<div className="oa-line">
					<input
						className="flex-1"
						type="search"
						placeholder={t("filter")}
						aria-label={t("filter")}
						value={filter}
						onChange={(e) => setFilter(e.target.value)}
					/>
					<label className="oa-line">
						<input
							type="checkbox"
							checked={show}
							onChange={(e) => setShow(e.target.checked)}
						/>
						{t("history")}
					</label>
				</div>
			)}
			{!rows.length && <p>{t("noLinks")}</p>}
			{rows.slice(0, limit).map((r) => (
				<article key={r.id} className="oa-term">
					<div className="oa-line">
						<span className="oa-badge">{t(`kind.${r.kind}`)}</span>
						{r.role && <b>{t(`roles.${r.role}`)}</b>}
						{r.study && <strong>{r.study}</strong>}
						{r.retired && <b>{t("retired")}</b>}
						<time dateTime={r.created}>{researchTime(r.created)}</time>
					</div>
					<b>{r.from.title}</b>
					{r.to && <div>→ {r.to.title}</div>}
					{r.analysis && (
						<div className="oa-line">
							{Object.entries(r.analysis)
								.filter(([, v]) => v)
								.map(([k, v]) => (
									<span key={k} className="oa-badge">
										{t(`analysisField.${k as keyof Analysis}`)} · {v}
									</span>
								))}
						</div>
					)}
					<p>{r.reason}</p>
					{!!r.evidence.length && (
						<details>
							<summary>
								{t("why")} · {r.evidence.length}
							</summary>
							{r.evidence.map((s) => (
								<blockquote key={sourceKey(s)}>
									<b>
										{s.ref.title} ·{" "}
										{s.page ? `PDF · ${s.page}` : t("origin.abstract")}
									</b>
									<p>{s.quote}</p>
								</blockquote>
							))}
						</details>
					)}
					{r.retired ? (
						<p>
							<time dateTime={r.retired.at}>{researchTime(r.retired.at)}</time>{" "}
							· {r.retired.reason}
						</p>
					) : (
						<Edit link={r} desk={props} />
					)}
				</article>
			))}
			{rows.length > limit && (
				<Button
					size="sm"
					variant="outline"
					onClick={() => setLimit(limit + 15)}
				>
					{t("browse")}
				</Button>
			)}
		</section>
	);
}

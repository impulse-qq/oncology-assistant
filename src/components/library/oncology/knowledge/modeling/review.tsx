import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { refKey, type Source } from "@/lib/paper/oncology/dialogue/notebook";
import {
	evidenceStatus,
	locationIssue,
} from "@/lib/paper/oncology/dialogue/sources";
import { continueBatch } from "@/lib/paper/oncology/knowledge/modeling/batch";
import { definitions } from "@/lib/paper/oncology/knowledge/modeling/catalog";
import {
	accepted,
	type Candidate,
	currentPolicy,
	type Run,
	sourceAt,
} from "@/lib/paper/oncology/knowledge/modeling/contract";
import {
	canApprove,
	canIndex,
	effects,
	type ReviewSource,
	reviewCandidate,
	type Vote,
	verifyReviewSource,
} from "@/lib/paper/oncology/knowledge/modeling/review";
import type { Analysis } from "@/lib/paper/oncology/knowledge/relations";
import { researchOf, revise } from "@/lib/paper/oncology/knowledge/state";
import { researchTime } from "@/lib/paper/oncology/workspace";
import { notifyError } from "@/lib/platform/notify";
import { useLinks } from "../common";
import { Impact } from "../impact";
import { access, Label, type Panel, useModel } from "./shared";

export function Highlight({
	text,
	span,
	quote = text,
}: {
	text: string;
	span: string;
	quote?: string;
}) {
	if (!span) return <>{text}</>;
	const base = text.indexOf(quote);
	const inside = quote.indexOf(span);
	if (
		base < 0 ||
		base !== text.lastIndexOf(quote) ||
		inside < 0 ||
		inside !== quote.lastIndexOf(span)
	)
		return <>{text}</>;
	const pos = base + inside;
	return (
		<>
			{text.slice(0, pos)}
			<mark>{span}</mark>
			{text.slice(pos + span.length)}
		</>
	);
}

export function SourceCheck({
	panel,
	source,
	span,
	check,
	set,
}: {
	panel: Panel;
	source: Source;
	span: string;
	check?: ReviewSource;
	set: (c: ReviewSource) => void;
}) {
	const { desk, ocr, perform } = panel;
	const t = useModel();
	async function load(signal: AbortSignal) {
		const ctx = access(desk, ocr, signal);
		const row = await verifyReviewSource(ctx, source, span);
		if (!signal.aborted && desk.current()) set(row);
	}
	const live = check?.status === "current";
	const { t: kb } = useTranslation("oncology", { keyPrefix: "kb" });
	const issue = live ? locationIssue(check) : undefined;
	const row = desk.shelf.byRef.get(refKey(source.ref))?.row;
	return (
		<div className="oa-connection oa-stack">
			<b>{source.ref.title}</b>
			<div className="oa-line">
				<small>
					{source.page ? t("page", { n: source.page }) : t("abstract")}{" "}
					{source.ocr && "· OCR"}
				</small>
				<Button
					size="sm"
					variant="outline"
					disabled={!!source.ocr && !ocr}
					onClick={() => void perform(load, t("changed"))}
				>
					{t("evidence")}
				</Button>
				{live && source.page && row?.has_pdf && desk.openSource && (
					<Button
						variant="outline"
						size="sm"
						onClick={() => {
							if (desk.current() && source.page)
								desk.openSource?.(row, source.page, check.pageTarget);
						}}
					>
						{t("openPage")}
					</Button>
				)}
			</div>
			{live && check.pageTarget === source.quote && span !== source.quote && (
				<small>{t("fullQuote")}</small>
			)}
			<blockquote>
				<Highlight
					text={live ? check.context : source.quote}
					quote={source.quote}
					span={live && check.offset === undefined ? "" : span}
				/>
			</blockquote>
			<small>
				{issue
					? kb(`status.${issue}`)
					: t(live ? "checked" : check ? "changed" : "unverified")}
			</small>
		</div>
	);
}

export function CandidateCard({
	panel,
	record,
	c,
	jump = false,
}: {
	panel: Panel;
	record: Run;
	c: Candidate;
	jump?: boolean;
}) {
	const { desk, perform, ocr } = panel;
	const t = useModel(),
		l = useLinks();
	const [reason, explain] = useState("");
	const [translation, translate] = useState("");
	const [index, enable] = useState(false);
	const [manual, confirm] = useState(false);
	const [added, setAdded] = useState(0);
	const [expanded, expand] = useState(jump);
	const toggle = useRef<HTMLButtonElement>(null);
	useLayoutEffect(() => {
		if (!jump || !toggle.current) return;
		toggle.current.focus({ preventScroll: true });
		toggle.current.scrollIntoView({ block: "center" });
	}, [jump]);
	const [checked, recordCheck] = useState<{
		row: ReviewSource;
		source: Source;
		library: typeof desk.library;
	}>();
	const data = researchOf(desk.state);
	const source = sourceAt(record.plan, c.unit);
	const check =
		checked?.source === source &&
		checked.library === desk.library &&
		(!source.ocr || ocr)
			? checked.row
			: undefined;
	const r = c.row,
		decision = c.reviews.at(-1);
	const linked = c.reviews[0]?.link;
	const term = c.reviews[0]?.term;
	const duplicate =
		r.kind !== "fact" &&
		definitions(data).some(
			(d) => d.row.name === r.name && d.candidate.id !== c.id,
		);
	const impact = accepted(c) ? effects(data, c) : undefined;
	const analysis = r.kind === "fact" ? r.analysis : undefined;
	const historical = !currentPolicy(record.plan);
	const blocked = !!(source.ocr && !ocr);
	const current = !!check && evidenceStatus(check) === "current";
	function save(action: Vote["action"]) {
		void perform(async (signal) => {
			const scope = access(desk, ocr, signal);
			const reviewed = await reviewCandidate(scope, data, record.id, c.id, {
				action,
				reviewed: manual && current,
				reason,
				translation: index ? translation : undefined,
			});
			if (signal.aborted || !desk.current()) return;
			const next =
				action !== "retire" && record.plan.task === "catalog"
					? await continueBatch(scope, reviewed, record.id)
					: { data: reviewed };
			if (signal.aborted || !desk.current()) return;
			const ok = await desk.run((s) => {
				if (
					s.research !== desk.state.research ||
					s.papers !== desk.state.papers
				)
					throw Error("Review changed");
				return revise(s, () => next.data);
			});
			if (ok) {
				if (next.failed) notifyError(t("batch.followFailed"));
				setAdded(next.run?.candidates.length ?? 0);
				confirm(false);
				explain("");
				expand(false);
			}
		}, t("unavailable"));
	}
	return (
		<article className="oa-term oa-review" data-gate={c.gate}>
			<div className="oa-line">
				<span className="oa-badge">
					{t(`status.${decision?.action ?? c.gate}`)}
				</span>
				<small>
					{c.unit} · {t(`reasons.${c.reason}`)}
				</small>
				{r.kind === "fact" && r.role && <b>{l(`roles.${r.role}`)}</b>}
				{linked &&
					desk.state.research?.links?.find((row) => row.id === linked)
						?.retired && <small>{l("retired")}</small>}
				{term && data.terms.find((row) => row.id === term)?.withdrawn && (
					<small>{t("status.retire")}</small>
				)}
			</div>
			<strong>
				<Label record={record} c={c} />
			</strong>
			{analysis && <AnalysisFields analysis={analysis} />}
			<blockquote>{r.span}</blockquote>
			{added > 0 && <p role="status">{t("batch.added", { n: added })}</p>}
			{c.team && (
				<p>
					{t("teamNote")} · {t(c.team.approved ? "teamAccept" : "teamNo")} ·{" "}
					{c.team.reason}
				</p>
			)}
			{c.reviews.map((v) => (
				<p key={v.at}>
					<time dateTime={v.at}>{researchTime(v.at)}</time> ·{" "}
					{t(`status.${v.action}`)} · {v.reason}
				</p>
			))}
			<div className="oa-line">
				<Button
					variant="outline"
					size="sm"
					ref={toggle}
					aria-expanded={expanded}
					onClick={() => expand(!expanded)}
				>
					{expanded
						? l("less")
						: t(decision || historical ? "details" : "review")}
				</Button>
				{c.start !== undefined && (
					<small>{t("range", { start: c.start, end: c.end })}</small>
				)}
			</div>
			{expanded && (
				<>
					<SourceCheck
						panel={panel}
						source={source}
						span={r.span}
						check={check}
						set={(row) => {
							confirm(false);
							recordCheck({ row, source, library: desk.library });
						}}
					/>
					{!historical && canApprove(c) && (
						<>
							{c.gate === "EXPERT" && (
								<p className="oa-coverage" data-partial>
									{t("expert")}
								</p>
							)}
							{duplicate && <p>{t("equality")}</p>}
							{canIndex(c) && (
								<label className="oa-pick">
									<input
										type="checkbox"
										checked={index}
										onChange={(e) => enable(e.target.checked)}
									/>
									{t("addTerm")}
								</label>
							)}
							{index && (
								<label>
									{t("translation")}
									<input
										maxLength={80}
										value={translation}
										onChange={(e) => translate(e.target.value)}
									/>
								</label>
							)}
							<label className="oa-pick">
								<input
									type="checkbox"
									disabled={!current}
									checked={manual && current}
									onChange={(e) => confirm(e.target.checked)}
								/>
								{t("checkedInput")}
							</label>
						</>
					)}
					{!decision && !canApprove(c) && <p>{t("locked")}</p>}
					{impact && (
						<>
							<p>{t("impacts", { n: impact.runs, m: impact.decisions })}</p>
							<Impact state={desk.state} ids={impact.links} />
						</>
					)}
					{((!decision && !historical) || impact) && (
						<>
							<label>
								{t("reason")}
								<textarea
									rows={2}
									maxLength={1000}
									value={reason}
									onChange={(e) => explain(e.target.value)}
								/>
							</label>
							<div className="oa-line">
								{!historical && canApprove(c) && (
									<Button
										size="sm"
										disabled={!reason.trim() || !current || !manual || blocked}
										onClick={() => save("approve")}
									>
										{t("takePersonal")}
									</Button>
								)}
								<Button
									size="sm"
									variant={impact ? "destructive" : "outline"}
									disabled={!reason.trim()}
									onClick={() => save(impact ? "retire" : "dismiss")}
								>
									{t(impact ? "retire" : "reject")}
								</Button>
							</div>
						</>
					)}
				</>
			)}
		</article>
	);
}

export function AnalysisFields({ analysis }: { analysis: Analysis }) {
	const l = useLinks();
	return (
		<div className="oa-line">
			{(
				[
					"arm",
					"comparison",
					"population",
					"denominator",
					"unit",
					"timepoint",
					"endpoint",
				] as const
			).map((k) =>
				analysis[k] ? (
					<span key={k}>
						{l(`analysisField.${k}`)} · {analysis[k]}
					</span>
				) : null,
			)}
		</div>
	);
}

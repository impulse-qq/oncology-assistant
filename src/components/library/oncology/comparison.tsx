import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/core/error";
import { checkTrials, exportText } from "@/lib/paper/oncology/api";
import {
	abstractColumn,
	abstractKeys,
	csv,
} from "@/lib/paper/oncology/comparison";
import { sharedTrials, type TrialCheck } from "@/lib/paper/oncology/trials";
import { linked, type Paper } from "@/lib/paper/oncology/workspace";
import type { PaperLibraryRow } from "@/lib/paper/types";
import { openExternalUrl } from "@/lib/platform/open-external";
import { EvidenceLocation } from "./evidence-location";

type OpenExcerpt = (p: Paper, page: number, quote: string) => void;
export type TrialSession = {
	contextKey: string;
	checks: ReadonlyMap<string, TrialCheck>;
};

function SavedExcerpts({
	paper,
	library,
	open,
}: {
	paper: Paper;
	library: PaperLibraryRow[];
	open: OpenExcerpt;
}) {
	const { t } = useTranslation("oncology");
	if (!paper.evidence?.length) return "—";
	const row = linked(paper, library);
	return paper.evidence.map((entry) => (
		<div
			className="oa-stack mb-4"
			key={JSON.stringify([
				entry.libraryId,
				entry.page,
				entry.quote,
				entry.claim,
			])}
		>
			<div className="oa-line">
				<EvidenceLocation
					entry={entry}
					row={row}
					open={(page, quote) => open(paper, page, quote)}
				/>
				<small>{entry.reviewed ? t("verified") : t("pending")}</small>
			</div>
			{entry.claim && <strong>AI · {entry.claim}</strong>}
			<blockquote className="border-l-2 pl-2">{entry.quote}</blockquote>
		</div>
	));
}

export function Comparison({
	vault,
	contextKey,
	checks,
	cache,
	papers,
	library,
	open,
	report,
}: {
	vault: string;
	contextKey: string;
	checks?: TrialSession["checks"];
	cache: (session?: TrialSession) => void;
	papers: Paper[];
	library: PaperLibraryRow[];
	open: OpenExcerpt;
	report: (error: string) => void;
}) {
	const { t, i18n } = useTranslation("oncology");
	const zh = i18n.language.startsWith("zh");
	const [preferNotes, setPreferNotes] = useState(true);
	const [checking, setChecking] = useState(false);
	const generation = useRef(0);
	useEffect(
		() => () => {
			generation.current++;
		},
		[],
	);
	async function check() {
		const version = ++generation.current;
		setChecking(true);
		try {
			const found = new Map<string, TrialCheck>();
			for (const paper of papers) {
				const result = await checkTrials(vault, paper, library);
				if (version !== generation.current) return;
				found.set(paper.id, result);
			}
			cache({ contextKey, checks: found });
		} catch (error) {
			if (version === generation.current) report(errorText(error));
		} finally {
			if (version === generation.current) setChecking(false);
		}
	}
	const hasNotes = papers.some((p) => p.memo || p.evidence?.length);
	const notes = hasNotes && preferNotes;
	if (papers.length < 2)
		return (
			<p className="oa-empty">
				{t("needTwo")} {t("pick")}
			</p>
		);
	const labelFor = (key: (typeof abstractKeys)[number]) =>
		key === "PMID" || key === "DOI" ? key : t(key);
	const labels = [t("paperTitle"), ...abstractKeys.map(labelFor)];
	const columns = papers.map(abstractColumn);
	const shared = checks && sharedTrials(checks);
	const trialLabel = t("trialClues");
	const values = new Map<string, string>();
	const trialCells =
		checks &&
		papers.map((paper) => {
			const result = checks.get(paper.id);
			if (!result) return null;
			const scope = [
				result.pdf && "PDF",
				result.abstract && t("abstract"),
				result.unreadable && t("trialPdfUnavailable"),
				!result.pdf && !result.abstract && t("trialNoText"),
				(result.pdf || result.abstract) &&
					!result.mentions.length &&
					t("trialNoHit"),
				result.truncated && t("trialLimit"),
			]
				.filter(Boolean)
				.join(" · ");
			const lines = [scope];
			const items = result.mentions.map(({ id, page, quote, context }) => {
				const common = shared?.has(id);
				const source = page === null ? t("abstract") : `PDF · ${page}`;
				lines.push(
					[id, source, common && t("trialShared")].filter(Boolean).join("  "),
				);
				return (
					<div key={id}>
						<div className="oa-line">
							<strong>{id}</strong>
							{common && <span className="oa-badge">{t("trialShared")}</span>}
							{page === null ? (
								<small>{source}</small>
							) : (
								<Button
									size="sm"
									variant="outline"
									onClick={() => open(paper, page, quote)}
								>
									{source}
								</Button>
							)}
						</div>
						{context && (
							<blockquote className="border-l-2 pl-2">{context}</blockquote>
						)}
					</div>
				);
			});
			values.set(paper.id, lines.join("\n"));
			return (
				<td key={paper.id}>
					<div className="oa-stack">
						<small className="text-muted-foreground">{scope}</small>
						{items}
					</div>
				</td>
			);
		});
	const rows = notes
		? [
				{ label: t("myNotes"), cells: papers.map((p) => p.memo) },
				{
					label: t("savedRefs"),
					cells: papers.map((p) => (
						<SavedExcerpts key={p.id} paper={p} library={library} open={open} />
					)),
				},
			]
		: abstractKeys.map((key) => ({
				label: labelFor(key),
				cells: columns.map((column, index) => {
					const value = column[key];
					if (!value || key !== "source") return value;
					return (
						<Button
							key={papers[index].id}
							size="sm"
							variant="outline"
							onClick={() => openExternalUrl(value)}
						>
							{t("source")}
						</Button>
					);
				}),
			}));
	return (
		<div className="oa-stack">
			<div className="oa-line">
				{hasNotes && (
					<>
						<Button
							size="sm"
							variant="outline"
							aria-pressed={notes}
							onClick={() => setPreferNotes(true)}
						>
							{t("compareNotes")}
						</Button>
						<Button
							size="sm"
							variant="outline"
							aria-pressed={!notes}
							onClick={() => setPreferNotes(false)}
						>
							{t("compareAbstracts")}
						</Button>
					</>
				)}
				<p className="flex-1 text-muted-foreground">
					{notes ? t("compareNotesHint") : t("comparisonHint")}
				</p>
				<Button
					variant="outline"
					disabled={checking}
					aria-pressed={!!checks}
					onClick={() => (checks ? cache(undefined) : void check())}
				>
					{t(
						checking ? "checkingTrials" : checks ? "hideTrials" : "checkTrials",
					)}
				</Button>
				<Button
					variant="outline"
					disabled={checking}
					onClick={() =>
						void exportText(
							"oncology-comparison",
							"csv",
							csv(
								papers,
								[...labels, t("myNotes"), t("savedRefs")],
								zh,
								checks ? { label: trialLabel, values } : undefined,
							),
						).catch((e) => report(errorText(e)))
					}
				>
					{hasNotes ? t("exportWithNotes") : t("exportTable")}
				</Button>
			</div>
			{shared && (
				<p role="status">
					<strong>{t("trialMatches", { total: shared.size })}</strong>{" "}
					{t("trialHint")}
				</p>
			)}
			<div
				className="oa-table agentero-scroll"
				key={notes ? "notes" : "abstracts"}
			>
				<table>
					<tbody>
						<tr>
							<th scope="row">{labels[0]}</th>
							{papers.map((p) => (
								<th key={p.id} scope="col">
									<div className="oa-title" title={p.title}>
										{p.title}
									</div>
								</th>
							))}
						</tr>
						{trialCells && (
							<tr>
								<th scope="row">{trialLabel}</th>
								{trialCells}
							</tr>
						)}
						{rows.map(({ label, cells }) => (
							<tr key={label}>
								<th scope="row">{label}</th>
								{papers.map((p, i) => (
									<td key={p.id}>
										{cells[i] || (
											<span className="text-muted-foreground">—</span>
										)}
									</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</div>
	);
}

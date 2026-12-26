import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/core/error";
import { exportText } from "@/lib/paper/oncology/api";
import {
	abstractColumn,
	abstractKeys,
	csv,
} from "@/lib/paper/oncology/comparison";
import { linked, type Paper } from "@/lib/paper/oncology/workspace";
import type { PaperLibraryRow } from "@/lib/paper/types";
import { openExternalUrl } from "@/lib/platform/open-external";
import { EvidenceLocation } from "./evidence-location";

type OpenExcerpt = (p: Paper, page: number, quote: string) => void;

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
	papers,
	library,
	open,
	report,
}: {
	papers: Paper[];
	library: PaperLibraryRow[];
	open: OpenExcerpt;
	report: (error: string) => void;
}) {
	const { t, i18n } = useTranslation("oncology");
	const zh = i18n.language.startsWith("zh");
	const [preferNotes, setPreferNotes] = useState(true);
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
					onClick={() =>
						void exportText(
							"oncology-comparison",
							"csv",
							csv(papers, [...labels, t("myNotes"), t("savedRefs")], zh),
						).catch((e) => report(errorText(e)))
					}
				>
					{hasNotes ? t("exportWithNotes") : t("exportTable")}
				</Button>
			</div>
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

import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/core/error";
import { exportText } from "@/lib/paper/oncology/api";
import { csv, cues, fields } from "@/lib/paper/oncology/comparison";
import {
	formatEvidence,
	type Paper,
	sourceLink,
} from "@/lib/paper/oncology/workspace";
import { openExternalUrl } from "@/lib/platform/open-external";

export function Comparison({
	papers,
	report,
}: {
	papers: Paper[];
	report: (error: string) => void;
}) {
	const { t, i18n } = useTranslation("oncology");
	const zh = i18n.language.startsWith("zh");
	if (papers.length < 2)
		return (
			<p className="oa-empty">
				{t("needTwo")} {t("pick")}
			</p>
		);
	const labels = [
		t("paperTitle"),
		"PMID",
		"DOI",
		t("source"),
		t("journal"),
		t("date"),
		...fields.map((f) => t(f)),
		t("myNotes"),
		t("savedRefs"),
	];
	const columns = papers.map((p) => [
		p.title,
		p.pmid,
		p.doi,
		sourceLink(p),
		p.journal,
		p.date,
		...cues(p),
		p.memo,
		formatEvidence(p, zh),
	]);
	return (
		<div className="oa-stack">
			<div className="oa-line">
				<p className="flex-1 text-muted-foreground">{t("comparisonHint")}</p>
				<Button
					variant="outline"
					onClick={() =>
						void exportText(
							"oncology-comparison",
							"csv",
							csv(papers, labels, zh),
						).catch((e) => report(errorText(e)))
					}
				>
					{t("exportTable")}
				</Button>
			</div>
			<div className="oa-table agentero-scroll">
				<table>
					<tbody>
						{labels.map((label, i) => (
							<tr key={label}>
								<th scope="row">{label}</th>
								{papers.map((p, j) => {
									const cell = columns[j][i];
									return (
										<td key={p.id}>
											{!cell ? (
												<span className="text-muted-foreground">—</span>
											) : i === 3 ? (
												<Button
													size="sm"
													variant="outline"
													onClick={() => openExternalUrl(cell)}
												>
													{t("source")}
												</Button>
											) : (
												cell
											)}
										</td>
									);
								})}
							</tr>
						))}
					</tbody>
				</table>
			</div>
		</div>
	);
}

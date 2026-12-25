import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/core/error";
import { exportText } from "@/lib/paper/oncology/api";
import { csv, cues, fields } from "@/lib/paper/oncology/comparison";
import { type Paper, sourceLink } from "@/lib/paper/oncology/workspace";
import { openExternalUrl } from "@/lib/platform/open-external";

export function Comparison({
	papers,
	report,
}: {
	papers: Paper[];
	report: (error: string) => void;
}) {
	const { t } = useTranslation("oncology");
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
							csv(papers, labels),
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

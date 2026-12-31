import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/core/error";
import { checkTrials, exportText, readPages } from "@/lib/paper/oncology/api";
import {
	abstractColumn,
	comparisonKeys,
	csv,
	type PdfColumn,
	type PdfCue,
	pdfColumn,
} from "@/lib/paper/oncology/comparison";
import { sharedTrials, type TrialCheck } from "@/lib/paper/oncology/trials";
import { linked, type Paper } from "@/lib/paper/oncology/workspace";
import type { PaperLibraryRow } from "@/lib/paper/types";
import { openExternalUrl } from "@/lib/platform/open-external";
import { usePaperDomain } from "./domain-context";
import { EvidenceLocation } from "./evidence-location";
import { feedback } from "./feedback";

type LoadedColumn = PdfColumn & { error?: string };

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
	const { domain } = usePaperDomain();
	const { fields } = domain;
	const abstractKeys = comparisonKeys(domain.id);
	const [mode, setMode] = useState<"notes" | "pdf" | "abstracts">();
	const [pdfs, setPdfs] = useState(new Map<string, LoadedColumn>());
	const rowsByPaper = papers.map((p) => linked(p, library));
	const hasPdfs = rowsByPaper.some((row) => row?.has_pdf);
	const pending = rowsByPaper.some(
		(row, i) => row?.has_pdf && !pdfs.has(papers[i].id),
	);
	// The parent keys this view by the exact source versions. Read only their
	// text layers, serially. Opening a table never requests OCR or a model.
	const loadText = useEffectEvent(async (cancelled: () => boolean) => {
		for (const [i, paper] of papers.entries()) {
			const row = rowsByPaper[i];
			if (!row?.has_pdf) continue;
			if (cancelled()) return;
			let column: LoadedColumn;
			try {
				const pages = await readPages(vault, row.path, false);
				if (cancelled()) return;
				column = pdfColumn(pages, domain.id);
			} catch (error) {
				if (cancelled()) return;
				column = { cues: {}, error: errorText(error) };
			}
			setPdfs((current) => new Map(current).set(paper.id, column));
		}
	});
	useEffect(() => {
		let stale = false;
		void loadText(() => stale);
		return () => {
			stale = true;
		};
	}, []);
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
	const view = mode ?? (hasPdfs ? "pdf" : hasNotes ? "notes" : "abstracts");
	const notes = view === "notes";
	const full = view === "pdf";
	if (papers.length < 2)
		return (
			<p className="oa-empty">
				{t("needTwo")} {t("pick")}
			</p>
		);
	const labelFor = (key: (typeof abstractKeys)[number]) =>
		key === "PMID" || key === "DOI" ? key : t(key);
	const labels = [t("paperTitle"), ...abstractKeys.map(labelFor)];
	const withAbstracts = papers.map((p, i) =>
		p.summary ? p : { ...p, summary: rowsByPaper[i]?.abstract || null },
	);
	const columns = withAbstracts.map((p) => abstractColumn(p, domain.id));
	const pdfValues = new Map<string, string>();
	for (const [id, { cues }] of pdfs) {
		pdfValues.set(
			id,
			fields
				.flatMap((key) => {
					const cue = cues[key];
					return cue ? [`${t(key)} · PDF ${cue.page}\n${cue.quote}`] : [];
				})
				.join("\n\n"),
		);
	}
	function quote(p: Paper, cue: PdfCue) {
		return (
			<div className="oa-stack" key={p.id}>
				<blockquote>{cue.quote}</blockquote>
				<Button
					size="sm"
					variant="outline"
					className="self-start"
					onClick={() => open(p, cue.page, cue.quote)}
				>
					PDF · {cue.page}
				</Button>
			</div>
		);
	}
	const showFirst =
		full &&
		papers.some((p) => {
			const column = pdfs.get(p.id);
			return column && !Object.keys(column.cues).length;
		});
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
	const rows = full
		? [
				...(showFirst
					? [
							{
								label: t("reader.first"),
								cells: papers.map((p, i) => {
									const column = pdfs.get(p.id);
									if (!column)
										return rowsByPaper[i]?.has_pdf
											? t("loading")
											: withAbstracts[i].summary
												? t("abstract")
												: t("missing");
									if (!column.first)
										return (
											<small key={p.id}>
												{column.error
													? feedback(column.error, t)
													: t("reader.noText")}
											</small>
										);
									return (
										<div className="oa-stack" key={p.id}>
											{!Object.keys(column.cues).length && (
												<small>{t("reader.noCue")}</small>
											)}
											{quote(p, column.first)}
										</div>
									);
								}),
							},
						]
					: []),
				...fields.map((key) => ({
					label: t(key),
					cells: papers.map((p, i) => {
						const cue = pdfs.get(p.id)?.cues[key];
						if (cue) return quote(p, cue);
						if (rowsByPaper[i]?.has_pdf && !pdfs.has(p.id)) return null;
						const line = columns[i][key];
						return line ? (
							<div key={p.id}>
								<span className="oa-badge">{t("abstract")}</span> {line}
							</div>
						) : null;
					}),
				})),
			]
		: notes
			? [
					{ label: t("myNotes"), cells: papers.map((p) => p.memo) },
					{
						label: t("savedRefs"),
						cells: papers.map((p) => (
							<SavedExcerpts
								key={p.id}
								paper={p}
								library={library}
								open={open}
							/>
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
				{hasPdfs && (
					<Button
						size="sm"
						variant="outline"
						aria-pressed={full}
						onClick={() => setMode("pdf")}
					>
						{t("reader.pdf")}
					</Button>
				)}
				{(hasPdfs || hasNotes) && (
					<Button
						size="sm"
						variant="outline"
						aria-pressed={view === "abstracts"}
						onClick={() => setMode("abstracts")}
					>
						{t("compareAbstracts")}
					</Button>
				)}
				{hasNotes && (
					<Button
						size="sm"
						variant="outline"
						aria-pressed={notes}
						onClick={() => setMode("notes")}
					>
						{t("compareNotes")}
					</Button>
				)}
				{domain.clinical && (
					<Button
						variant="outline"
						className="ml-auto"
						size="sm"
						disabled={checking || pending}
						aria-pressed={!!checks}
						onClick={() => (checks ? cache(undefined) : void check())}
					>
						{t(
							checking
								? "checkingTrials"
								: checks
									? "hideTrials"
									: "checkTrials",
						)}
					</Button>
				)}
				<Button
					variant="outline"
					size="sm"
					disabled={checking || pending}
					onClick={() =>
						void exportText(
							`${domain.id}-comparison`,
							"csv",
							csv(
								withAbstracts,
								[...labels, t("myNotes"), t("savedRefs")],
								zh,
								checks ? { label: trialLabel, values } : undefined,
								hasPdfs
									? { label: t("reader.pdf"), values: pdfValues }
									: undefined,
								domain.id,
							),
						).catch((e) => report(errorText(e)))
					}
				>
					{hasNotes ? t("exportWithNotes") : t("exportTable")}
				</Button>
			</div>
			<p className="text-xs text-muted-foreground">
				{pending && <span role="status">{t("reader.pdfLoading")} </span>}
				{t(
					notes
						? "compareNotesHint"
						: full
							? "reader.pdfHint"
							: "comparisonHint",
				)}
			</p>
			{shared && (
				<p role="status">
					<strong>{t("trialMatches", { total: shared.size })}</strong>{" "}
					{t("trialHint")}
				</p>
			)}
			<div className="oa-table agentero-scroll" key={view}>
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

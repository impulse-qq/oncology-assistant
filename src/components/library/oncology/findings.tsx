import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/core/error";
import { exportText } from "@/lib/paper/oncology/api";
import {
	type Analysis,
	type EvidenceEntry,
	notes,
	type Passage,
} from "@/lib/paper/oncology/evidence";
import { inlineText } from "@/lib/paper/oncology/markdown";
import { linked, type Paper, sourceLink } from "@/lib/paper/oncology/workspace";
import type { PaperLibraryRow } from "@/lib/paper/types";

import { usePaperDomain } from "./domain-context";

type Finding = Analysis["accepted"][number];

function QuotedContext({ finding }: { finding: Finding }) {
	const { t } = useTranslation("oncology");
	const {
		passage: { text },
		quote,
	} = finding;
	const index = text.indexOf(quote);
	if (text === quote) return null;
	return (
		<details>
			<summary>{t("quoteContext")}</summary>
			<div className="mt-2 select-text leading-relaxed">
				{index < 0 || text.lastIndexOf(quote) !== index ? (
					text
				) : (
					<>
						{text.slice(0, index)}
						<mark className="rounded-sm bg-amber-200 text-stone-950">
							{quote}
						</mark>
						{text.slice(index + quote.length)}
					</>
				)}
			</div>
		</details>
	);
}

export function Findings({
	result,
	papers,
	library,
	selected,
	onSelect,
	reference,
	busy,
	append,
	report,
}: {
	result: Analysis;
	papers: Paper[];
	library: PaperLibraryRow[];
	selected: string[];
	onSelect: (keys: string[]) => void;
	reference: (passage: Passage, quote: string) => ReactNode;
	busy: boolean;
	append: (entries: EvidenceEntry[]) => Promise<boolean>;
	report: (message: string) => void;
}) {
	const { t, i18n } = useTranslation("oncology");
	const { domain } = usePaperDomain();
	const zh = i18n.language.startsWith("zh");
	const unique = new Map(
		result.accepted.map((f) => [
			JSON.stringify([f.source, f.claim, f.quote]),
			f,
		]),
	);
	const entries = Array.from(unique);
	const picked = entries
		.filter(([key]) => selected.includes(key))
		.map(([, f]) => f);
	const cited = new Set(entries.map(([, f]) => f.passage.paper));
	const uncited = papers.filter((paper) => !cited.has(paper.id));
	const pickedPapers = new Set(picked.map((f) => f.passage.paper)).size;
	const pickedSummary =
		papers.length > 1 && picked.length > 0
			? t("pickedPapers", { picked: pickedPapers, total: papers.length })
			: "";
	function alreadySaved(f: Finding) {
		const p = papers.find((p) => p.id === f.passage.paper);
		if (!p) return false;
		const id = f.passage.page === null ? undefined : linked(p, library)?.id;
		return p.evidence?.some(
			(e) =>
				e.page === f.passage.page &&
				e.libraryId === id &&
				e.quote === f.quote &&
				e.claim === f.claim,
		);
	}
	const pending = picked.filter((f) => !alreadySaved(f));
	function save() {
		if (busy || !pending.length) return;
		void append(
			pending.map(({ passage, claim, quote }) => ({
				paper: passage.paper,
				page: passage.page,
				ocr: passage.ocr,
				claim,
				quote,
			})),
		);
	}
	function exportPicked() {
		if (!picked.length) return;
		// The gaps field has no source. Keep it out of saved notes and exports.
		const chosen = { accepted: picked, rejected: 0, gaps: [] };
		const body = [t("findings"), t("warning")];
		if (pickedSummary) body.push(pickedSummary);
		for (const p of papers) {
			const text = notes(chosen, p, zh);
			if (text)
				body.push(
					[`## ${inlineText(p.title)}`, sourceLink(p), text]
						.filter(Boolean)
						.join("\n\n"),
				);
		}
		void exportText("oncology-review", "md", body.join("\n\n")).catch((e) =>
			report(errorText(e)),
		);
	}
	return (
		<section className="oa-card">
			<h3>{t("findings")}</h3>
			<p>{t("warning")}</p>
			{papers.length > 1 && (
				<div className="oa-coverage" data-partial={uncited.length > 0}>
					<strong>
						{t("citedPapers", { cited: cited.size, total: papers.length })}
					</strong>
					{uncited.length > 0 && entries.length > 0 && (
						<>
							<p>{t("uncitedPapers")}</p>
							<ul className="list-disc ps-5">
								{uncited.map((paper) => (
									<li key={paper.id}>{paper.title}</li>
								))}
							</ul>
						</>
					)}
				</div>
			)}
			{entries.length ? (
				<p>
					{t(
						domain.clinical
							? "reviewChoice"
							: domain.id === "ai-llm"
								? "domains.reviewModels"
								: "domains.reviewResults",
					)}
				</p>
			) : (
				<p>{t("noFinding")}</p>
			)}
			{result.rejected > 0 && (
				<strong role="alert">
					{t("rejected")} · {result.rejected}
				</strong>
			)}
			{entries.map(([key, f]) => (
				<div key={key} className="grid gap-2 border-t pt-3">
					<strong className="select-text">{f.claim}</strong>
					<blockquote className="select-text border-l-2 pl-3">
						{f.quote}
					</blockquote>
					{reference(f.passage, f.quote)}
					<QuotedContext finding={f} />
					<label className="oa-line">
						<input
							type="checkbox"
							checked={selected.includes(key)}
							disabled={busy}
							onChange={(event) =>
								onSelect(
									event.target.checked
										? [...selected, key]
										: selected.filter((k) => k !== key),
								)
							}
						/>
						{t("keepFinding")}
						{alreadySaved(f) && <span className="oa-badge">{t("saved")}</span>}
					</label>
				</div>
			))}
			{entries.length > 0 && (
				<div className="oa-line border-t pt-3">
					<span role="status">
						{t("keptCount", { kept: picked.length, total: entries.length })}
						{pickedSummary && ` · ${pickedSummary}`}
					</span>
					<Button disabled={busy || !pending.length} onClick={save}>
						{t(picked.length && !pending.length ? "saved" : "append")}
					</Button>
					<Button
						variant="outline"
						disabled={!picked.length}
						onClick={exportPicked}
					>
						{t("exportSelected")}
					</Button>
				</div>
			)}
			{result.gaps.length > 0 && (
				<div className="grid gap-2 border-t pt-3">
					<strong>{t("gaps")}</strong>
					{Array.from(new Set(result.gaps)).map((g) => (
						<p className="select-text" key={g}>
							{g}
						</p>
					))}
				</div>
			)}
		</section>
	);
}

import {
	BookOpen,
	ExternalLink,
	LibraryBig,
	NotebookPen,
	Paperclip,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/core/error";
import { exportText } from "@/lib/paper/oncology/api";
import { inlineText, noteText } from "@/lib/paper/oncology/markdown";
import {
	canAttach,
	dateKey,
	formatEvidence,
	linked,
	type Paper,
	shift,
	sourceLink,
} from "@/lib/paper/oncology/workspace";
import type { PaperLibraryRow } from "@/lib/paper/types";
import { notifyError } from "@/lib/platform/notify";
import { openExternalUrl } from "@/lib/platform/open-external";
import { joinVaultPath } from "@/lib/vault";
import { usePaperDomain } from "./domain-context";
import { EvidenceLocation } from "./evidence-location";
import { type MarkLocation, ReaderMarks } from "./reader-marks";

export type Draft = {
	memo: string;
	due: string;
	original: string;
	originalDue: string;
};

function NoteOutline({
	draft,
	setDraft,
	disabled,
}: {
	draft: Draft;
	setDraft: (draft: Draft) => void;
	disabled: boolean;
}) {
	const { t } = useTranslation("oncology");
	const existing = new Set(draft.memo.split("\n"));
	const { domain } = usePaperDomain();
	const outlines = domain.modes
		.filter((m) => m !== "compare" && m !== "question")
		.map((m) => [t(m === "review" ? "reviewMode" : m), t(`${m}Outline`)]);
	return (
		<div className="oa-line">
			<small>{t("appendOutline")}</small>
			{outlines.map(([label, fields]) => {
				const heading = `### ${label}`;
				const next = [draft.memo, `${heading}\n${fields}`]
					.filter(Boolean)
					.join("\n\n");
				return (
					<Button
						key={label}
						size="sm"
						variant="outline"
						disabled={disabled || next.length > 100000 || existing.has(heading)}
						onClick={() => setDraft({ ...draft, memo: next })}
					>
						{label}
					</Button>
				);
			})}
		</div>
	);
}

type LinkProps = {
	paper: Paper;
	library: PaperLibraryRow[];
	papers: Paper[];
	busy: boolean;
	onPatch: (p: Paper) => Promise<boolean>;
};

function PdfLink({ paper, library, papers, busy, onPatch }: LinkProps) {
	const { t } = useTranslation("oncology");
	const [open, setOpen] = useState(false);
	const [search, setSearch] = useState("");
	const [selected, setSelected] = useState("");
	if (paper.libraryId) {
		const row = linked(paper, library);
		return (
			<div className="oa-line mt-2 text-xs text-muted-foreground">
				<Paperclip size={14} />
				<span className="min-w-0 break-words">
					{row?.has_pdf ? row.title || row.path : t("missingPdf")}
				</span>
				<Button
					size="sm"
					variant="ghost"
					disabled={busy}
					onClick={() => void onPatch({ ...paper, libraryId: undefined })}
				>
					{t("detachPdf")}
				</Button>
			</div>
		);
	}
	const term = search.trim().toLowerCase();
	const candidates = [];
	if (open)
		for (const row of library) {
			if (
				row.has_pdf &&
				(!term ||
					[row.title, row.path, row.pmid, row.doi].some((v) =>
						v?.toLowerCase().includes(term),
					)) &&
				canAttach(paper, row, papers)
			)
				candidates.push(row);
			if (candidates.length > 40) break;
		}
	const choice = candidates.slice(0, 40).find((row) => row.id === selected);
	return (
		<div className="mt-1">
			<Button
				size="sm"
				variant="ghost"
				aria-expanded={open}
				disabled={busy}
				onClick={() => setOpen(!open)}
			>
				<Paperclip />
				{t(open ? "cancel" : "attachPdf")}
			</Button>
			{open && (
				<div className="mt-1 grid gap-2 rounded-md border p-3 text-sm">
					<small className="text-muted-foreground">{t("attachHint")}</small>
					<input
						type="search"
						aria-label={t("filterPdf")}
						placeholder={t("filterPdf")}
						value={search}
						onChange={(e) => {
							setSearch(e.currentTarget.value);
							setSelected("");
						}}
					/>
					{candidates.length ? (
						<>
							<div className="grid max-h-44 gap-1 overflow-y-auto">
								{candidates.slice(0, 40).map((row) => (
									<label
										key={row.id}
										className="flex cursor-pointer items-start gap-2 p-1"
									>
										<input
											type="radio"
											name={paper.id}
											checked={selected === row.id}
											onChange={() => setSelected(row.id)}
											className="mt-1 shrink-0"
										/>
										<span className="min-w-0 break-words">
											{row.title || row.path}
											<small className="block text-muted-foreground">
												{[row.path, row.pmid && `PMID ${row.pmid}`, row.doi]
													.filter(Boolean)
													.join(" · ")}
											</small>
										</span>
									</label>
								))}
							</div>
							{candidates.length > 40 && <small>{t("limitPdf")}</small>}
							<Button
								className="justify-self-start"
								size="sm"
								disabled={!choice || busy}
								onClick={async () => {
									if (
										choice &&
										(await onPatch({ ...paper, libraryId: choice.id }))
									) {
										setOpen(false);
										setSelected("");
										setSearch("");
									}
								}}
							>
								{t("confirmPdf")}
							</Button>
						</>
					) : (
						<small>{t("noMatch")}</small>
					)}
				</div>
			)}
		</div>
	);
}

export function PaperCard({
	paper: p,
	vault,
	library,
	papers,
	selected,
	busy,
	onSelect,
	onPatch,
	onOpen,
	onImport,
	draft,
	setDraft,
}: LinkProps & {
	vault: string;
	selected: boolean;
	onSelect: () => void;
	onOpen: (page?: number, location?: MarkLocation) => void;
	onImport: () => void;
	draft: Draft | undefined;
	setDraft: (draft?: Draft) => void;
}) {
	const { t, i18n } = useTranslation("oncology");
	const [removing, remove] = useState<number | null>(null);
	const row = linked(p, library);
	const local = !!row,
		hasPdf = !!row?.has_pdf;
	const conflict =
		draft && (draft.original !== p.memo || draft.originalDue !== (p.due || ""));
	const url = sourceLink(p);
	return (
		<article className="oa-paper" data-picked={selected}>
			<div className="flex items-start gap-3">
				<input
					type="checkbox"
					aria-label={`${t("select")} · ${p.title}`}
					checked={selected}
					onChange={onSelect}
					className="mt-1 shrink-0"
				/>
				<div className="min-w-0 flex-1">
					<div className="oa-eyebrow">
						{[p.journal, p.date, p.pmid ? `PMID ${p.pmid}` : p.doi]
							.filter(Boolean)
							.join("  ·  ")}
					</div>
					<h3 className="my-1 select-text font-semibold text-[15px] leading-snug">
						{p.title}
					</h3>
					<div className="oa-line text-xs text-muted-foreground">
						<span className="oa-badge">
							{t(p.stage === "new" ? "unread" : p.stage)}
						</span>
						{p.due && (
							<span>
								{t("schedule")} · {p.due}
							</span>
						)}
						{p.summary ? (
							<details className="w-full">
								<summary>{t("abstract")}</summary>
								<p className="mt-2 select-text text-foreground text-sm leading-relaxed">
									{p.summary}
								</p>
							</details>
						) : (
							!local && <span>{t("metadata")}</span>
						)}
					</div>
					{p.memo && (!draft || conflict) && (
						<p className="mt-2 whitespace-pre-wrap select-text border-l-2 pl-3 text-sm">
							{p.memo}
						</p>
					)}
					{p.evidence?.length ? (
						<details className="mt-2 text-sm">
							<summary>
								{t("savedRefs")} · {p.evidence.length}
							</summary>
							{p.evidence.map((e, i) => (
								<div
									key={[e.libraryId, e.page, e.quote, e.claim].join("|")}
									className="mt-3 grid gap-2 border-l-2 pl-3"
								>
									{e.claim && (
										<strong className="select-text">AI · {e.claim}</strong>
									)}
									<blockquote className="select-text">{e.quote}</blockquote>
									<div className="oa-line">
										<EvidenceLocation entry={e} row={row} open={onOpen} />
										<small>{e.saved}</small>
										<label className="oa-line">
											<input
												type="checkbox"
												disabled={busy}
												checked={e.reviewed}
												onChange={() =>
													void onPatch({
														...p,
														evidence: p.evidence?.map((v, j) =>
															j === i ? { ...v, reviewed: !v.reviewed } : v,
														),
													})
												}
											/>
											{t("verified")}
										</label>
										<Button
											size="sm"
											disabled={busy}
											variant={removing === i ? "destructive" : "ghost"}
											onClick={async () => {
												if (removing !== i) remove(i);
												else if (
													await onPatch({
														...p,
														evidence: p.evidence?.filter((_, j) => j !== i),
													})
												)
													remove(null);
											}}
										>
											{t("removeRef")}
											{removing === i && "?"}
										</Button>
										{removing === i && (
											<Button
												size="sm"
												variant="ghost"
												onClick={() => remove(null)}
											>
												{t("cancel")}
											</Button>
										)}
									</div>
								</div>
							))}
						</details>
					) : null}
					{row?.has_pdf && (
						<ReaderMarks
							key={JSON.stringify([vault, row.id, row.path])}
							paperPath={joinVaultPath(vault, row.path)}
							open={onOpen}
						/>
					)}
					<div className="oa-line mt-3">
						{local ? (
							<Button size="sm" variant="outline" onClick={() => onOpen()}>
								<BookOpen />
								{t("open")}
							</Button>
						) : (
							(p.pmid || p.doi) && (
								<Button
									size="sm"
									variant="outline"
									disabled={busy}
									onClick={onImport}
								>
									<LibraryBig />
									{t("import")}
								</Button>
							)
						)}
						{p.stage !== "queue" && (
							<Button
								size="sm"
								variant="outline"
								disabled={busy}
								onClick={() => void onPatch({ ...p, stage: "queue" })}
							>
								{t("enqueue")}
							</Button>
						)}
						{p.stage !== "read" && (
							<Button
								size="sm"
								variant="ghost"
								disabled={busy}
								onClick={() => void onPatch({ ...p, stage: "read" })}
							>
								{t("mark")}
							</Button>
						)}
						<Button
							size="sm"
							variant="ghost"
							disabled={busy}
							onClick={() =>
								setDraft(
									draft
										? undefined
										: {
												memo: p.memo,
												due: p.due || "",
												original: p.memo,
												originalDue: p.due || "",
											},
								)
							}
						>
							<NotebookPen />
							{t(draft ? "discardDraft" : "myNotes")}
						</Button>
						{p.due && !draft && (
							<Button
								variant="ghost"
								size="sm"
								disabled={busy}
								onClick={() =>
									void onPatch({ ...p, due: undefined, stage: "read" })
								}
							>
								{t("done")}
							</Button>
						)}
						{(p.memo || p.evidence?.length) && !draft ? (
							<Button
								variant="ghost"
								size="sm"
								onClick={() => {
									void exportText(
										"reading-note",
										"md",
										[
											`# ${inlineText(p.title)}`,
											[
												inlineText(p.journal ?? ""),
												inlineText(p.date ?? ""),
												url,
											]
												.filter(Boolean)
												.join(" · "),
											t("warning"),
											noteText(p.memo),
											formatEvidence(p, i18n.language.startsWith("zh"), true),
										]
											.filter(Boolean)
											.join("\n\n"),
									).catch((e) => notifyError(errorText(e)));
								}}
							>
								{t("export")}
							</Button>
						) : null}
						{url && (
							<Button
								size="sm"
								variant="ghost"
								onClick={() => openExternalUrl(url)}
							>
								<ExternalLink />
								{t("source")}
							</Button>
						)}
					</div>
					{p.id.startsWith("pmid:") && (!hasPdf || p.libraryId) && (
						<PdfLink
							paper={p}
							library={library}
							papers={papers}
							busy={busy}
							onPatch={onPatch}
						/>
					)}
					{draft && (
						<div className="mt-3 grid gap-2">
							<small>{t(conflict ? "draftChanged" : "draft")}</small>
							<NoteOutline
								draft={draft}
								setDraft={setDraft}
								disabled={!!(busy || conflict)}
							/>
							<textarea
								aria-label={t("myNotes")}
								placeholder={t("memo")}
								rows={Math.max(5, Math.min(12, draft.memo.split("\n").length))}
								disabled={busy}
								value={draft.memo}
								maxLength={100000}
								onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
							/>
							<div className="oa-line">
								<label>
									{t("schedule")}{" "}
									<input
										type="date"
										disabled={busy}
										value={draft.due}
										onChange={(e) =>
											setDraft({ ...draft, due: e.target.value })
										}
									/>
								</label>
								<Button
									size="sm"
									variant="ghost"
									disabled={busy}
									onClick={() =>
										setDraft({ ...draft, due: shift(dateKey(), 7) })
									}
								>
									{t("nextWeek")}
								</Button>
								<Button
									size="sm"
									disabled={busy || conflict}
									onClick={async () => {
										if (
											await onPatch({
												...p,
												memo: draft.memo,
												due: draft.due || undefined,
											})
										)
											setDraft();
									}}
								>
									{t("save")}
								</Button>
							</div>
						</div>
					)}
				</div>
			</div>
		</article>
	);
}

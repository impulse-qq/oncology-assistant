import { BookOpen, ExternalLink, LibraryBig, NotebookPen } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/core/error";
import { exportText } from "@/lib/paper/oncology/api";
import {
	dateKey,
	formatEvidence,
	type Paper,
	shift,
	sourceLink,
} from "@/lib/paper/oncology/workspace";
import { notifyError } from "@/lib/platform/notify";
import { openExternalUrl } from "@/lib/platform/open-external";

export type Draft = {
	memo: string;
	due: string;
	original: string;
	originalDue: string;
};

export function PaperCard({
	paper: p,
	local,
	hasPdf,
	selected,
	busy,
	onSelect,
	onPatch,
	onOpen,
	onImport,
	draft,
	setDraft,
}: {
	paper: Paper;
	local: boolean;
	hasPdf: boolean;
	selected: boolean;
	busy: boolean;
	onSelect: () => void;
	onPatch: (p: Paper) => Promise<boolean>;
	onOpen: (page?: number, quote?: string) => void;
	onImport: () => void;
	draft: Draft | undefined;
	setDraft: (draft?: Draft) => void;
}) {
	const { t, i18n } = useTranslation("oncology");
	const [removing, remove] = useState<number | null>(null);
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
									key={[e.page, e.quote, e.claim].join("|")}
									className="mt-3 grid gap-2 border-l-2 pl-3"
								>
									{e.claim && (
										<strong className="select-text">AI · {e.claim}</strong>
									)}
									<blockquote className="select-text">{e.quote}</blockquote>
									<div className="oa-line">
										{e.page ? (
											<Button
												size="sm"
												variant="outline"
												disabled={!hasPdf}
												onClick={() => onOpen(e.page ?? undefined, e.quote)}
											>
												PDF · {e.page}
											</Button>
										) : (
											<span className="oa-badge">{t("abstract")}</span>
										)}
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
											`# ${p.title}`,
											[p.journal, p.date, url].filter(Boolean).join(" · "),
											t("warning"),
											p.memo,
											formatEvidence(p, i18n.language.startsWith("zh")),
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
					{draft && (
						<div className="mt-3 grid gap-2">
							<small>{t(conflict ? "draftChanged" : "draft")}</small>
							<textarea
								aria-label={t("myNotes")}
								placeholder={t("memo")}
								rows={5}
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

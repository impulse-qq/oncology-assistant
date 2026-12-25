import { BookOpen, ExternalLink, LibraryBig, NotebookPen } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
	dateKey,
	type Paper,
	shift,
	sourceLink,
} from "@/lib/paper/oncology/workspace";
import { openExternalUrl } from "@/lib/platform/open-external";

export function PaperCard({
	paper: p,
	local,
	selected,
	busy,
	onSelect,
	onPatch,
	onOpen,
	onImport,
}: {
	paper: Paper;
	local: boolean;
	selected: boolean;
	busy: boolean;
	onSelect: () => void;
	onPatch: (p: Paper) => Promise<boolean>;
	onOpen: () => void;
	onImport: () => void;
}) {
	const { t } = useTranslation("oncology");
	const [edit, setEdit] = useState(false);
	const [memo, setMemo] = useState(p.memo);
	const [due, setDue] = useState(p.due || "");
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
					{p.memo && !edit && (
						<p className="mt-2 whitespace-pre-wrap select-text border-l-2 pl-3 text-sm">
							{p.memo}
						</p>
					)}
					<div className="oa-line mt-3">
						{local ? (
							<Button size="sm" variant="outline" onClick={onOpen}>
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
							onClick={() => {
								if (!edit) {
									setMemo(p.memo);
									setDue(p.due || "");
								}
								setEdit(!edit);
							}}
						>
							<NotebookPen />
							{t("myNotes")}
						</Button>
						{p.due && (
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
					{edit && (
						<div className="mt-3 grid gap-2">
							<textarea
								aria-label={t("myNotes")}
								placeholder={t("memo")}
								rows={5}
								value={memo}
								maxLength={100000}
								onChange={(e) => setMemo(e.target.value)}
							/>
							<div className="oa-line">
								<label>
									{t("schedule")}{" "}
									<input
										type="date"
										value={due}
										onChange={(e) => setDue(e.target.value)}
									/>
								</label>
								<Button
									size="sm"
									variant="ghost"
									onClick={() => setDue(shift(dateKey(), 7))}
								>
									{t("nextWeek")}
								</Button>
								<Button
									size="sm"
									disabled={busy}
									onClick={async () => {
										if (await onPatch({ ...p, memo, due: due || undefined }))
											setEdit(false);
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

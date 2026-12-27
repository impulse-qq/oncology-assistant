import { ArrowRight, FileText } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type {
	ClueScope,
	FileClue_Serialize as FileClue,
} from "@/generated/bindings";
import { More, QueryLine, useDialogue, useLabels } from "./shared";

const scopes = ["notes", "paperNotes", "comments"] as const;

export function FileResult({
	item,
	active = false,
}: {
	item: FileClue;
	active?: boolean;
}) {
	const { controller, openNote, open } = useDialogue();
	const t = useLabels();
	const paper = item.paperPath
		? controller.shelf.articles.find((a) => a.row?.path === item.paperPath)
		: undefined;
	const available =
		(!item.paperPath || paper) && (!item.page || paper?.row?.has_pdf);
	const visit = () =>
		void controller.followClue(item, (ref) => {
			if (item.page && ref) open(ref, item.page, null);
			else if (!item.page) openNote(item.path);
		});
	return (
		<div className="kb-box">
			<div className="kb-row">
				<div className="kb-meta min-w-0">
					<b>{t("files.clue")}</b>
					<span>
						{item.page
							? t("files.page", { page: item.page })
							: t("files.line", { n: item.line })}
					</span>
				</div>
				{active && available && (
					<Button variant="outline" size="sm" onClick={visit}>
						<FileText />
						{t(item.page ? "files.viewPage" : "files.viewNote")}
					</Button>
				)}
			</div>
			{paper && <b>{paper.ref.title}</b>}
			<div className="kb-meta">
				{item.paperPath && item.page ? item.paperPath : item.path}
			</div>
			<div className="kb-preserve">{item.snippet}</div>
			{!available && <p className="kb-warning">{t("notice.clueChanged")}</p>}
			{active && available && paper && (
				<div className="oa-line">
					<Button
						variant="outline"
						size="sm"
						onClick={() => void controller.followClue(item)}
					>
						{t("choose")}
						<ArrowRight />
					</Button>
				</div>
			)}
		</div>
	);
}

export function FileClues() {
	const { session, controller } = useDialogue();
	const t = useLabels();
	const { files } = session;
	const [scope, setScope] = useState<ClueScope>(files?.scope ?? "notes");
	const [phrase, setPhrase] = useState(files?.phrase ?? "");
	const [limit, setLimit] = useState(4);
	const result = files?.result;
	const example = session.input.trim();
	return (
		<details className="kb-file-search">
			<summary>{t("files.title")}</summary>
			<div className="kb-box mt-2">
				<p>{t("files.rule")}</p>
				<div className="oa-line">
					{scopes.map((key) => (
						<Button
							size="sm"
							variant="outline"
							aria-pressed={scope === key}
							key={key}
							onClick={() => {
								controller.dismissFiles();
								setScope(key);
							}}
						>
							{t(`files.scope.${key}`)}
						</Button>
					))}
				</div>
				<p>{t(`files.hint.${scope}`)}</p>
				<QueryLine
					maxLength={100}
					value={phrase}
					onChange={(next) => {
						controller.dismissFiles();
						setPhrase(next);
					}}
					submit={() => {
						setLimit(4);
						void controller.findFiles(scope, phrase);
					}}
					placeholder={t("files.placeholder")}
					action={t("files.search")}
				/>
				{!phrase && !!example && example.length <= 100 && (
					<button
						className="kb-link self-start"
						type="button"
						onClick={() => setPhrase(example)}
					>
						{t("files.copy")}
					</button>
				)}
				{result && (
					<>
						<div className="kb-meta" role="status">
							<b>
								{t("files.total", {
									n: result.scanned,
									hits: result.hits.length,
									skipped: result.skipped,
								})}
							</b>
							{result.limited && (
								<span className="kb-warning">{t("files.limited")}</span>
							)}
						</div>
						{!result.hits.length && <p>{t("files.none")}</p>}
						{result.hits.slice(0, limit).map((item) => (
							<FileResult key={item.path} item={item} active />
						))}
						<More
							total={result.hits.length}
							limit={limit}
							grow={() => setLimit(limit + 6)}
						/>
					</>
				)}
			</div>
		</details>
	);
}

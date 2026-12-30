import { BookOpenText, Check, FileText } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
	refKey,
	type Source,
	sourceKey,
} from "@/lib/paper/oncology/dialogue/notebook";
import {
	sameArticle,
	sourceRole,
	type Thread,
} from "@/lib/paper/oncology/dialogue/session";
import { abstractOf, catalogDay } from "@/lib/paper/oncology/dialogue/shelf";
import {
	type Context,
	locationIssue,
	selectSpan,
} from "@/lib/paper/oncology/dialogue/sources";
import { joinVaultPath } from "@/lib/vault";
import { ReaderMarks } from "../reader-marks";
import { Identity, More, QueryLine, useDialogue, useLabels } from "./shared";
import { CheckedTerms, SensePicker, Terminology } from "./terminology";

export function Location({
	source,
	span,
	active = true,
}: {
	source: Source;
	span?: string;
	active?: boolean;
}) {
	const { controller, open } = useDialogue();
	const t = useLabels();
	const { ref, page, quote } = source;
	const article = controller.shelf.byRef.get(refKey(ref));
	if (!page) {
		if (!active || !article)
			return <span className="kb-meta">{t("abstract")}</span>;
		const text = abstractOf(article).replace(/\s+/gu, " ");
		const start = text.indexOf(quote);
		if (start < 0)
			return <span className="kb-warning">{t("status.changed")}</span>;
		const target =
			span &&
			quote.includes(span) &&
			quote.indexOf(span) === quote.lastIndexOf(span)
				? span
				: quote;
		const pos = start + quote.indexOf(target);
		return (
			<details className="kb-abstract">
				<summary>{t("openAbstract")}</summary>
				<div className="kb-preserve">
					{text.slice(0, pos)}
					<mark>{target}</mark>
					{text.slice(pos + target.length)}
				</div>
			</details>
		);
	}
	const label = t("openPage", { page }) + (source.ocr ? " · OCR" : "");
	return active && article?.row?.has_pdf ? (
		<Button
			type="button"
			variant="outline"
			size="sm"
			onClick={() =>
				void controller.open(source, (ref, text, n) => open(ref, n, text), span)
			}
		>
			<BookOpenText />
			{label}
		</Button>
	) : (
		<span className="kb-meta">{label}</span>
	);
}

export function Tag({ source, thread }: { source: Source; thread: Thread }) {
	const { controller, today } = useDialogue();
	const t = useLabels();
	const row = controller.shelf.byRef.get(refKey(source.ref))?.row;
	const added = row && catalogDay(row.added_at);
	return (
		<div className="kb-meta">
			<b>{t(`role.${sourceRole(thread, source.ref, added, today)}`)}</b>
			{added && t("added", { day: added })}
		</div>
	);
}

export function ContextText({
	item,
	selectable = false,
}: {
	item: Context;
	selectable?: boolean;
}) {
	const { controller, session } = useDialogue();
	const t = useLabels();
	const field = useRef<HTMLTextAreaElement>(null);
	const [invalid, setInvalid] = useState(false);
	if (!item.context) return null;
	function addSelection() {
		const area = field.current;
		if (!area) return;
		const selected = selectSpan(
			item,
			area.value.slice(area.selectionStart, area.selectionEnd),
		);
		if (
			!selected ||
			session.thread?.picked.some(
				(p) => sourceKey(p.source) === sourceKey(selected.source),
			)
		) {
			setInvalid(true);
			return;
		}
		setInvalid(false);
		controller.select(selected);
	}
	return (
		<details className="kb-context">
			<summary>{t(selectable ? "chooseContext" : "context")}</summary>
			{selectable ? (
				<div className="oa-stack mt-2">
					<textarea
						readOnly
						rows={6}
						ref={field}
						value={item.context}
						aria-label={t("context")}
					/>
					<div className="oa-line">
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={addSelection}
						>
							{t("useSelection")}
						</Button>
						<span className={invalid ? "kb-warning" : ""}>
							{t(invalid ? "invalidSelection" : "selectionHint")}
						</span>
					</div>
				</div>
			) : (
				<div className="kb-preserve">{item.context}</div>
			)}
		</details>
	);
}

function Passage({ item, thread }: { item: Context; thread: Thread }) {
	const { controller } = useDialogue();
	const t = useLabels();
	const { source, saved } = item;
	const issue = locationIssue(item);
	const selected = thread.picked.some(
		(p) => sourceKey(p.source) === sourceKey(source),
	);
	return (
		<article
			className="oa-card kb-passage"
			data-selected={selected || undefined}
		>
			<div className="kb-row">
				<div className="oa-line">
					<b>{t(source.page ? "paperText" : "abstractText")}</b>
					<Location source={source} />
					{saved && (
						<span className="kb-meta">{t("savedOn", { day: saved })}</span>
					)}
				</div>
				<Button
					type="button"
					variant="outline"
					size="sm"
					aria-pressed={selected}
					onClick={() => controller.select(item)}
				>
					{selected && <Check />}
					{t(selected ? "selected" : "useQuote")}
				</Button>
			</div>
			{source.ocr && <span className="kb-warning">{t("ocrHint")}</span>}
			<blockquote>{source.quote}</blockquote>
			{issue ? (
				<p className="kb-warning">{t(`status.${issue}`)}</p>
			) : (
				<CheckedTerms item={item} />
			)}
			<ContextText item={item} selectable />
		</article>
	);
}

export function Reading({ thread }: { thread: Thread }) {
	const t = useLabels();
	const { controller, vault, open, session } = useDialogue();
	const { reading, subject, keywords, readingTarget } = thread;
	const [limit, setLimit] = useState(3);
	const article =
		reading?.article ??
		controller.shelf.byRef.get(refKey(readingTarget ?? subject));
	if (!article) return <p>{t("notice.missingSubject")}</p>;
	const ref = article.ref;
	const isPrimary = sameArticle(article, subject);
	const search = (value: string) =>
		void controller.read(ref, value, false, reading?.includeReferences);
	return (
		<div className="oa-stack">
			<div className="kb-box">
				<div className="kb-row">
					<b>{t(isPrimary ? "role.primary" : "additional")}</b>
					{article.row?.has_pdf && (
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={() => open(ref)}
						>
							<FileText />
							{t("openPdf")}
						</Button>
					)}
				</div>
				{!isPrimary && (
					<div className="kb-row">
						<h3>{ref.title}</h3>
						<button
							type="button"
							className="kb-link"
							onClick={() =>
								void controller.read(subject, thread.primaryKeywords)
							}
						>
							{t("toPrimary")}
						</button>
					</div>
				)}
				{!reading && !session.pending && <p>{t("runAgain")}</p>}
				<Identity article={article} />
				<button
					type="button"
					className="kb-link"
					onClick={() => void controller.follow(t("phrase.other"), "other")}
				>
					{t("range.other")}
				</button>
				<QueryLine
					placeholder={t("keywords")}
					action={t("findAgain")}
					value={keywords}
					empty
					onChange={(value) => controller.change({ keywords: value })}
					submit={() => search(keywords)}
				/>
				<div className="oa-line">
					<SensePicker input={keywords} />
					<button type="button" className="kb-link" onClick={() => search("")}>
						{t("beginning")}
					</button>
					{abstractOf(article) && (
						<button
							type="button"
							className="kb-link"
							onClick={() => void controller.read(ref, "", true)}
						>
							{t("openAbstract")}
						</button>
					)}
					{reading?.references && (
						<button
							type="button"
							className="kb-link"
							onClick={() =>
								void controller.read(
									ref,
									keywords,
									false,
									!reading.includeReferences,
								)
							}
						>
							{t(
								reading.includeReferences
									? "skipReferences"
									: "includeReferences",
								{ page: reading.references },
							)}
						</button>
					)}
				</div>
				{session.scope.personal && article.row?.has_pdf && (
					<ReaderMarks
						key={article.row.path}
						paperPath={joinVaultPath(vault, article.row.path)}
						open={(page, location) => open(ref, page, location)}
					/>
				)}
			</div>
			{reading && (
				<>
					{reading.terminology && <Terminology scan={reading.terminology} />}
					{reading.problem && (
						<p className="kb-warning">{t(reading.problem)}</p>
					)}
					{!!reading.unverified && (
						<p className="kb-warning">
							{t("oldMissing", { n: reading.unverified })}
						</p>
					)}
					{reading.missing.length > 0 && (
						<p className="kb-warning">
							{t("missing", { terms: reading.missing.join(" · ") })}
						</p>
					)}
					{reading.kind === "metadata" ? (
						<p className="kb-status">{t("nothingToQuote")}</p>
					) : (
						<>
							<p className="kb-status" role="status">
								{reading.kind === "abstract" && t("abstractOnly")}{" "}
								{reading.quotes.length
									? t("found", { n: reading.quotes.length })
									: t("noQuote")}
							</p>
							{reading.quotes.slice(0, limit).map((q) => (
								<Passage key={sourceKey(q.source)} item={q} thread={thread} />
							))}
							<More
								limit={limit}
								total={reading.quotes.length}
								grow={() => setLimit(limit + 5)}
							/>
						</>
					)}
				</>
			)}
			{!reading && !session.pending && <p>{t("refreshSource")}</p>}
		</div>
	);
}

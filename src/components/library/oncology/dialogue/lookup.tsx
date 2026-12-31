import {
	ArrowRight,
	FileSearch,
	LibraryBig,
	Network,
	NotebookPen,
} from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { libraryIntent } from "@/lib/paper/oncology/dialogue/library";
import { type Question, refKey } from "@/lib/paper/oncology/dialogue/notebook";
import { type Match, previewText } from "@/lib/paper/oncology/dialogue/recall";
import type { Result } from "@/lib/paper/oncology/dialogue/session";
import {
	type Article,
	papersWithMemos,
} from "@/lib/paper/oncology/dialogue/shelf";
import { additionalPapers } from "@/lib/paper/oncology/knowledge/connections";
import { usePaperDomain } from "../domain-context";
import { useLinks } from "../knowledge/common";
import { Monitor } from "../knowledge/monitor";
import { ReviewedClaims } from "./claims";
import {
	ConnectionNote,
	type SupplementMode,
	Supplements,
} from "./connections";
import { FileClues } from "./file-clues";
import { Overview } from "./overview";
import {
	Identity,
	Mine,
	More,
	QueryLine,
	useDialogue,
	useLabels,
} from "./shared";
import { SensePicker, senseName, useTerms } from "./terminology";

export function ScopeOptions({ thread = false }: { thread?: boolean }) {
	const { session, controller } = useDialogue();
	const t = useLabels();
	const keys = thread
		? (["expand", "ocr"] as const)
		: (["personal", "expand"] as const);
	return (
		<div className="oa-line kb-options">
			{keys.map((key) => (
				<label key={key}>
					<input
						type="checkbox"
						checked={session.scope[key]}
						onChange={(e) => controller.scope({ [key]: e.target.checked })}
					/>
					{t(key)}
				</label>
			))}
		</div>
	);
}

export function SavedQuestions({
	items,
	inline = false,
}: {
	items: Question[];
	inline?: boolean;
}) {
	const { controller, leave, session } = useDialogue();
	const t = useLabels();
	const [limit, setLimit] = useState(inline ? 2 : 5);
	if (!items.length || !session.scope.personal) return null;
	return (
		<div className="kb-list">
			{items.slice(0, limit).map((q) => {
				const linked = controller.shelf.byRef.has(refKey(q.subject));
				return (
					<button
						type="button"
						className="kb-history"
						key={q.id}
						onClick={() => leave(() => void controller.choose(q.subject, q))}
					>
						<div className="min-w-0 flex-1">
							<b>{previewText(q.text, [], 140)}</b>
							{!inline && (
								<span className="block">
									{previewText(q.subject.title, [], 104)}
								</span>
							)}
							<div className="kb-meta">
								{!linked && <span className="kb-warning">{t("unlinked")}</span>}
								<span>
									{q.asked ? t("askedOn", { day: q.asked }) : t("undated")}
								</span>
								<span>{t("updatedOn", { day: q.updated })}</span>
								<span>{t("sourceCount", { n: q.sources.length })}</span>
							</div>
						</div>
						<span className="kb-link">{t("resume")}</span>
						<ArrowRight size={14} />
					</button>
				);
			})}
			<More
				limit={limit}
				total={items.length}
				grow={() => setLimit(limit + 10)}
			/>
		</div>
	);
}

function Candidate({
	article,
	match,
	children,
}: {
	article: Article;
	match?: Match;
	children?: React.ReactNode;
}) {
	const { controller, session } = useDialogue();
	const { thread } = session;
	const t = useLabels();
	const { lead } = match ?? {};
	const terms = useTerms();
	const page =
		match?.question ??
		(article.questions.length === 1 ? article.questions[0] : undefined);
	const showNote = !thread && session.scope.personal;
	const extra = article.questions.filter((q) => q.id !== page?.id);
	return (
		<section className="oa-card kb-match">
			<div className="kb-row">
				<div className="min-w-0 flex-1">
					<h3>{article.ref.title}</h3>
					<Identity article={article} />
				</div>
				{thread ? (
					<Button
						size="sm"
						variant="outline"
						onClick={() =>
							void controller.read(article.ref, thread.related?.query ?? "")
						}
					>
						<FileSearch />
						{t("lookInside")}
					</Button>
				) : (
					<Button
						size="sm"
						variant="outline"
						onClick={() => void controller.choose(article.ref)}
					>
						{t("choose")}
						<ArrowRight />
					</Button>
				)}
			</div>
			{match?.possible && <div className="kb-warning">{terms("possible")}</div>}
			{lead && (
				<div className="kb-lead">
					<div className="kb-meta">
						<b>{t(`field.${lead.field}`)}</b>
						<span>{lead.words.slice(0, 6).join(" · ")}</span>
					</div>
					{lead.source && (
						<div className="kb-meta">
							{lead.source.ref.title} ·{" "}
							{lead.source.page
								? t("openPage", { page: lead.source.page })
								: t("abstract")}
						</div>
					)}
					{lead.field !== "memo" &&
						lead.field !== "title" &&
						lead.field !== "identifier" && (
							<div className="kb-preserve">
								{previewText(lead.text, lead.words, 220)}
							</div>
						)}
					{lead.field === "excerpt" && <p>{t("savedClue")}</p>}
					{lead.field === "quotation" && <p>{t("questionClue")}</p>}
				</div>
			)}
			{children}
			{showNote && (
				<>
					<Mine
						article={article}
						words={lead?.field === "memo" ? lead.words : []}
					/>
					{page && <SavedQuestions items={[page]} inline />}
					{extra.length > 0 && (
						<details>
							<summary>{t("hasQuestions", { n: extra.length })}</summary>
							<SavedQuestions items={extra} inline />
						</details>
					)}
				</>
			)}
		</section>
	);
}

function Scan({ data, articles }: { data: Result; articles: Article[] }) {
	const { session, controller } = useDialogue();
	const t = useLabels();
	const [limit, setLimit] = useState(5);
	const { scan } = data;
	if (
		!articles.some((p) => p.row?.has_pdf) ||
		!data.query ||
		!data.search.terms.literal.length
	)
		return null;
	return (
		<div className="kb-box kb-scan">
			<div className="oa-line">
				<b>{t("bodySearch")}</b>
				{(!scan || scan.scanned < scan.total) && (
					<Button
						type="button"
						size="sm"
						variant="outline"
						onClick={() => void controller.scan()}
					>
						<FileSearch />
						{t(scan ? "scanMore" : "scan")}
					</Button>
				)}
				<label>
					<input
						type="checkbox"
						checked={session.scope.ocr}
						onChange={(e) => controller.scope({ ocr: e.currentTarget.checked })}
					/>
					{t("ocr")}
				</label>
			</div>
			<p>{t("scanHint")}</p>
			{session.scope.ocr && <p>{t("ocrHint")}</p>}
			{scan && (
				<>
					<div role="status" className="kb-meta">
						{t("scanned", {
							n: scan.scanned,
							total: scan.total,
							hits: scan.results.length,
							failed: scan.failed,
							empty: scan.noText,
						})}
					</div>
					{scan.results.slice(0, limit).map((r) => (
						<Candidate key={refKey(r.article.ref)} article={r.article}>
							<div className="kb-lead">
								<b>
									PDF · {r.quotes[0].source.page}
									{r.quotes[0].source.ocr ? " · OCR" : ""}
								</b>
								<div className="kb-preserve">
									{previewText(r.quotes[0].source.quote, r.words)}
								</div>
								{!!r.otherWords.length && (
									<p>
										{t("alsoMatched", {
											words: r.otherWords.slice(0, 6).join(" · "),
										})}
									</p>
								)}
							</div>
						</Candidate>
					))}
					<More
						limit={limit}
						total={scan.results.length}
						grow={() => setLimit(limit + 5)}
					/>
				</>
			)}
		</div>
	);
}

function Browse({
	articles,
	notes = false,
}: {
	articles: Article[];
	notes?: boolean;
}) {
	const t = useLabels();
	const [limit, setLimit] = useState(5);
	const [open, setOpen] = useState(false);
	if (!articles.length) return null;
	return (
		<details
			className="kb-browse"
			onToggle={(e) => setOpen(e.currentTarget.open)}
		>
			<summary>
				{t(notes ? "browseNotes" : "browse", { n: articles.length })}
			</summary>
			{open && (
				<div className="oa-stack mt-2">
					{notes && <p>{t("noteOrder")}</p>}
					{articles.slice(0, limit).map((article) => (
						<Candidate key={refKey(article.ref)} article={article} />
					))}
					<More
						limit={limit}
						total={articles.length}
						grow={() => setLimit(limit + 10)}
					/>
				</div>
			)}
		</details>
	);
}

function Previous({ unmatched = false }: { unmatched?: boolean }) {
	const { controller, workspace } = useDialogue();
	const t = useLabels();
	const { articles } = controller.shelf;
	const memos = useMemo(() => papersWithMemos(articles), [articles]);
	const saved = workspace.notebook?.questions ?? [];
	if (!saved.length && !memos.length) return null;
	return (
		<section className="kb-section kb-previous">
			{unmatched && <p>{t("browseHint")}</p>}
			{saved.length > 0 &&
				(unmatched ? (
					<details className="kb-browse">
						<summary>{t("browseSaved", { n: saved.length })}</summary>
						<SavedQuestions items={saved} />
					</details>
				) : (
					<>
						<h3>
							<NotebookPen size={16} />
							{t("recent")}
						</h3>
						<SavedQuestions items={saved} />
					</>
				))}
			<Browse articles={memos} notes />
		</section>
	);
}

export function Results({
	data,
	articles,
}: {
	data: Result;
	articles: Article[];
}) {
	const { session } = useDialogue();
	const { search, query } = data;
	const reviewed =
		session.scope.personal && !session.thread ? data.reviewed : undefined;
	const t = useLabels();
	const [limit, setLimit] = useState(5);
	const hint = search.terms.hints;
	const links = new Map(data.connections?.items.map((i) => [i.rank, i]));
	const linkLabels = useLinks();
	const [mode, changeMode] = useState<SupplementMode>("preview");
	const additional = data.connections
		? additionalPapers(data.connections, limit)
		: undefined;
	const body = useRef<HTMLDivElement>(null);
	const [target, setTarget] = useState<number | "pairs">();
	useLayoutEffect(() => {
		if (target === "pairs") {
			const panel = body.current?.querySelector<HTMLElement>(
				":scope > .oa-supplement",
			);
			panel?.scrollIntoView({ block: "start" });
			panel?.focus({ preventScroll: true });
			setTarget(undefined);
		} else if (target && target <= limit) {
			const row =
				body.current?.querySelectorAll<HTMLElement>(":scope > .kb-match")[
					target - 1
				];
			row?.scrollIntoView({ block: "center" });
			row?.querySelector("button")?.focus({ preventScroll: true });
			setTarget(undefined);
		}
	}, [limit, target]);
	return (
		<div className="oa-stack" ref={body}>
			<div className="kb-result-head" role="status">
				{query && <span className="kb-me">{query}</span>}
				{query && (
					<div className="kb-row">
						<b>
							{t("matches", { n: search.hits.length, total: search.total })}
						</b>
						{hint.length > 0 && (
							<details>
								<summary>{t("expansion", { n: hint.length })}</summary>
								<div className="kb-meta">{hint.join(" · ")}</div>
							</details>
						)}
					</div>
				)}
				{search.terms.phrases.length > 0 && session.scope.expand && (
					<div className="kb-meta">
						{search.terms.phrases.map((p) => (
							<span key={p.sense.id}>
								{p.sense.short} · {senseName(p.sense)}
							</span>
						))}
					</div>
				)}
				{reviewed?.claims.length ? null : query && !search.hits.length ? (
					<p>{t(search.terms.literal.length ? "noMatch" : "needClue")}</p>
				) : query && search.personalQuery ? (
					<p>
						{search.recordCount
							? t("records", { n: search.recordCount })
							: t("noRecords")}
					</p>
				) : (
					!session.thread && (
						<p>{t(session.scope.personal ? "chooseHint" : "personalOff")}</p>
					)
				)}
			</div>
			{reviewed && <ReviewedClaims result={reviewed} />}
			{additional?.shortcut && (
				<div className="kb-row">
					<button
						type="button"
						className="kb-link"
						onClick={() => {
							changeMode("paired");
							setTarget("pairs");
						}}
					>
						{linkLabels("pairedLink", { n: additional.pairs.length })}
					</button>
				</div>
			)}
			{!session.thread &&
				session.scope.personal &&
				!search.hits.length &&
				!reviewed?.claims.length &&
				!data.unlinked?.length &&
				!data.scan?.results.length && (
					<Previous unmatched={search.terms.literal.length > 0} />
				)}
			<Scan data={data} articles={articles} />
			{search.hits.slice(0, limit).map((hit, i) => {
				const connection = links.get(i + 1);
				return (
					<Candidate
						key={refKey(hit.article.ref)}
						article={hit.article}
						match={hit}
					>
						{connection && <ConnectionNote item={connection} />}
					</Candidate>
				);
			})}
			{data.connections && additional && (
				<Supplements
					data={data.connections}
					additional={additional}
					mode={mode}
					changeMode={changeMode}
					reveal={(rank) => {
						setLimit(Math.max(limit, rank));
						setTarget(rank);
					}}
				/>
			)}
			<More
				limit={limit}
				total={search.hits.length}
				grow={() => setLimit(limit + 5)}
			/>
			<Browse articles={articles} />
		</div>
	);
}

export function Lookup() {
	const { domain } = usePaperDomain();
	const {
		controller,
		modelTopic,
		session,
		workspace,
		libraryTab,
		vault,
		library,
		today,
		busy,
	} = useDialogue();
	const t = useLabels();
	const { shelf } = controller;
	const { input, result, overview } = session;
	const idle = !result && !overview;
	const saved = workspace.notebook?.questions ?? [];
	return (
		<div className="oa-stack">
			<section className="kb-welcome">
				<h2>{t("welcome")}</h2>
				<p>{t("hint")}</p>
				<QueryLine
					value={input}
					onChange={(s) => controller.input(s)}
					placeholder={t("placeholder")}
					submit={() => void controller.ask(input, modelTopic)}
					action={t("search")}
				/>
				<div className="kb-actions">
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() =>
							void controller.ask({
								kind: "overview",
								input: t("overview.prompt"),
							})
						}
					>
						<LibraryBig />
						{t("overview.prompt")}
					</Button>
					{modelTopic && (
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() =>
								void controller.ask(libraryIntent(input, "model"), modelTopic)
							}
						>
							<Network />
							{t("overview.model")}
						</Button>
					)}
				</div>
				<div className="kb-row">
					<ScopeOptions />
					<SensePicker input={input} />
					{idle && (
						<button
							className="kb-link"
							type="button"
							onClick={() => controller.input(t(`examples.${domain.id}`))}
						>
							{t("tryExample")}
						</button>
					)}
				</div>
			</section>
			{overview && <Overview />}
			{session.scope.personal && idle && (
				<Monitor
					compact
					state={workspace}
					vault={vault}
					library={library}
					today={today}
					busy={busy}
					resume={(id, paper) => void controller.resumeQuestion(id, paper)}
					mark={(watch, item) => void controller.mark(watch, item)}
				/>
			)}
			{session.scope.personal && <FileClues />}
			{!overview && !shelf.articles.length && (
				<div className="kb-box">
					<p>{t("empty")}</p>
					<Button size="sm" variant="outline" onClick={libraryTab}>
						<LibraryBig />
						{t("goLibrary")}
					</Button>
				</div>
			)}
			{result && (
				<Results key={result.query} data={result} articles={shelf.articles} />
			)}
			{!!result?.unlinked?.length && session.scope.personal && (
				<section className="kb-section">
					<h3>{t("lost")}</h3>
					<p>{t("notice.missingSubject")}</p>
					<SavedQuestions items={result.unlinked} />
				</section>
			)}
			{idle && session.scope.personal && <Previous />}
			{idle && !!shelf.articles.length && <Browse articles={shelf.articles} />}
			{idle && (!session.scope.personal || !saved.length) && (
				<p className="kb-description">{t("nothingSaved")}</p>
			)}
		</div>
	);
}

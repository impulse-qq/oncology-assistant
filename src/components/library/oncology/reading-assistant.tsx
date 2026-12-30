import {
	ArrowLeft,
	BookOpen,
	Bot,
	FileText,
	Library,
	MessageCircleQuestion,
	Pin,
	Search,
	Settings2,
	Table2,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { matchesVault } from "@/lib/core/path";
import type { Profile } from "@/lib/paper/oncology/api";
import { type EvidenceEntry, normalize } from "@/lib/paper/oncology/evidence";
import {
	type Excerpt,
	type ReadingRef,
	readingScopeKey,
	resolveReadingScope,
} from "@/lib/paper/oncology/reader";
import { linked, type Paper } from "@/lib/paper/oncology/workspace";
import type { PaperLibraryRow } from "@/lib/paper/types";
import { joinVaultPath } from "@/lib/vault";
import { getVaultPath } from "@/lib/vault/store";
import { presentAgentComposer } from "@/lib/workspace/agent/composer-focus";
import { broadcastAgentAttachContext } from "@/lib/workspace/agent/context-attach";
import { EvidencePanel, type ReviewSession } from "./analysis";
import { LocalDictionary } from "./local-dictionary";
import { useReadingTarget } from "./reading-actions";

const tools = {
	evidence: Search,
	analysis: BookOpen,
	question: MessageCircleQuestion,
};
type Tool = keyof typeof tools;
type PaperFocus =
	| { view: Tool; query?: string }
	| { view: "excerpt"; selection: Excerpt }
	| {
			view: "source";
			sourceKey: string;
			paper: string;
			page: number;
			quote: string;
	  };

export type ReadingFocus =
	| PaperFocus
	| { view: "dialogue"; previous?: PaperFocus };

type Props = {
	container: HTMLDivElement | null;
	vault: string;
	today: string;
	focus: ReadingFocus;
	refs: ReadingRef[];
	workspacePapers: Paper[];
	library: PaperLibraryRow[];
	profile: Profile;
	busy: boolean;
	status: ReactNode;
	children: ReactNode;
	show: (focus: ReadingFocus, refs?: ReadingRef[]) => void;
	open: (p: Paper, page: number, quote: string) => void;
	append: (
		refs: ReadingRef[],
		key: string,
		entries: EvidenceEntry[],
	) => Promise<boolean>;
	compare: (refs: ReadingRef[]) => void;
	settings: () => void;
};

export function AttachToAgent({
	vault,
	papers,
	library,
}: Pick<Props, "vault" | "library"> & { papers: Paper[] }) {
	const { t } = useTranslation("oncology");
	const rows = papers.map((p) => linked(p, library));
	if (!rows.length || rows.some((r) => !r?.path)) return null;
	return (
		<Button
			size="sm"
			variant="outline"
			title={t("reader.agentHint")}
			onClick={() => {
				if (!matchesVault(getVaultPath(), vault)) return;
				broadcastAgentAttachContext(
					rows.flatMap((row) => (row ? [joinVaultPath(vault, row.path)] : [])),
				);
				presentAgentComposer();
			}}
		>
			<Bot />
			{t("reader.agent", { count: rows.length })}
		</Button>
	);
}

/** The right dock may be hidden or closed while the PDF changes. Its working
 * material stays in this vault owner; a different scope cannot reuse a preview. */
export function ReadingAssistant({
	container,
	vault,
	today,
	focus,
	refs,
	workspacePapers,
	library,
	profile,
	busy,
	status,
	show,
	open,
	append,
	compare,
	settings,
	children,
}: Props) {
	const { t } = useTranslation("oncology");
	const [search, cacheSearch] = useState<ReviewSession>();
	const [reading, cacheReading] = useState<ReviewSession>();
	const [question, cacheQuestion] = useState<ReviewSession>();
	const [excerpt, cacheExcerpt] = useState<ReviewSession>();
	const target = useReadingTarget();
	if (!container) return null;

	const papers = resolveReadingScope(refs, workspacePapers, library, today);
	const selected = focus.view === "excerpt" ? focus.selection : undefined;
	const text = normalize(selected?.text ?? "");
	const source =
		focus.view === "source"
			? papers?.find((p) => p.id === focus.paper)
			: undefined;
	const scopeKey = papers ? readingScopeKey(papers, library) : "";
	const save = (entries: EvidenceEntry[]) => append(refs, scopeKey, entries);
	const single = papers?.length === 1 ? papers[0] : undefined;
	const row = single && linked(single, library);
	const candidate =
		target && resolveReadingScope(target.refs, workspacePapers, library, today);
	const previous = focus.view === "dialogue" ? focus.previous : undefined;
	const offerSwitch =
		target &&
		candidate &&
		(selected ||
			!papers ||
			papers.length !== candidate.length ||
			candidate.some((p, i) => p.id !== papers[i].id));
	const query = "query" in focus ? focus.query : undefined;
	const contextKey = JSON.stringify([
		focus.view,
		scopeKey,
		selected,
		profile.base,
		profile.model,
	]);
	const pinned =
		selected &&
		single?.evidence?.some(
			(e) =>
				e.page === selected.page &&
				e.quote === text &&
				!e.claim &&
				e.libraryId === row?.id,
		);
	const review =
		focus.view === "evidence"
			? search
			: focus.view === "analysis"
				? reading
				: focus.view === "excerpt"
					? excerpt
					: question;
	// An explicit new query starts fresh. Switching tools without a new query
	// restores that tool's draft and results within the same source scope.
	const initial =
		review?.contextKey === contextKey &&
		(query === undefined || review.initialQuestion === query)
			? review
			: undefined;
	const submit =
		focus.view === "evidence"
			? cacheSearch
			: focus.view === "analysis"
				? cacheReading
				: focus.view === "excerpt"
					? cacheExcerpt
					: cacheQuestion;
	const actions =
		focus.view === "dialogue" ? (
			previous &&
			papers && (
				<button
					type="button"
					className="oa-switch-paper"
					title={papers.map((p) => p.title).join("\n")}
					onClick={() => show(previous)}
				>
					<ArrowLeft size={13} />
					{t("reader.resume", { count: papers.length })}
				</button>
			)
		) : (
			<div className="oa-line oa-assist-switch">
				{papers &&
					(Object.keys(tools) as Tool[]).map((key) => {
						const Icon = tools[key];
						return (
							<Button
								size="sm"
								variant="ghost"
								key={key}
								aria-pressed={focus.view === key}
								onClick={() => {
									if (key !== focus.view) show({ view: key });
								}}
							>
								<Icon />
								{t(`reader.${key}`)}
							</Button>
						);
					})}
				<Button
					size="sm"
					variant="ghost"
					onClick={() => show({ view: "dialogue" })}
				>
					<Library />
					{t("reader.all")}
				</Button>
			</div>
		);
	let content: ReactNode;
	if (focus.view === "dialogue") content = children;
	else if (!papers || (focus.view === "source" && scopeKey !== focus.sourceKey))
		content = <p className="oa-empty">{t("reader.changed")}</p>;
	else if (focus.view === "source") {
		content =
			source && linked(source, library)?.has_pdf ? (
				<>
					<div className="oa-line">
						<span className="oa-badge">PDF · {focus.page}</span>
						<h3>{source.title}</h3>
					</div>
					<blockquote className="oa-quote">{focus.quote}</blockquote>
					<div className="oa-line">
						<Button
							size="sm"
							onClick={() => open(source, focus.page, focus.quote)}
						>
							<FileText />
							{t("reader.openPage", { page: focus.page })}
						</Button>
						<Button
							size="sm"
							variant="outline"
							onClick={() => show({ view: "question" })}
						>
							{t("reader.askGroup", { count: papers.length })}
						</Button>
					</div>
				</>
			) : (
				<p className="oa-empty">{t("missingPdf")}</p>
			);
	} else if (
		selected &&
		(!single ||
			!row?.has_pdf ||
			row.id !== selected.libraryId ||
			row.path !== selected.path)
	)
		content = <p className="oa-empty">{t("selectionMissing")}</p>;
	else if (selected && (!text || text.length > 850 || selected.page < 1))
		content = <p className="oa-empty">{t("selectionLength")}</p>;
	else
		content = (
			<>
				{selected && single && (
					<section className="oa-card">
						<div className="oa-eyebrow">
							{t("reader.excerpt")} · PDF · {selected.page}
						</div>
						{selected.ocr && <p className="oa-status">{t("ocrHint")}</p>}
						<blockquote className="oa-quote">{text}</blockquote>
						<LocalDictionary key={text} text={text} />
						<div className="oa-line">
							<Button
								size="sm"
								disabled={busy || pinned}
								onClick={() =>
									void save([
										{
											paper: single.id,
											page: selected.page,
											quote: text,
											ocr: selected.ocr ? true : undefined,
										},
									])
								}
							>
								{t(pinned ? "saved" : "pin")}
							</Button>
							<Button
								size="sm"
								variant="outline"
								onClick={() => show({ view: "evidence", query: text })}
							>
								<Search />
								{t("reader.searchText")}
							</Button>
						</div>
					</section>
				)}
				{(!selected || text.length >= 8) && (
					<EvidencePanel
						key={query}
						contextKey={contextKey}
						vault={vault}
						initialQuestion={query ?? initial?.initialQuestion}
						questionOnly={focus.view === "question"}
						excerpt={
							selected && single
								? {
										paper: single.id,
										page: selected.page,
										ocr: selected.ocr ? true : undefined,
										text,
										id: "E1",
										expanded: false,
										counter: false,
									}
								: undefined
						}
						offline={focus.view === "evidence"}
						papers={papers}
						library={library}
						profile={profile}
						busy={busy}
						open={open}
						append={save}
						session={initial}
						cache={submit}
					/>
				)}
			</>
		);
	return createPortal(
		<aside
			className="oa-home oa-grid oa-assistant"
			aria-label={t("reader.assistant")}
		>
			<header className="oa-scope">
				<div className="oa-line">
					{papers && focus.view !== "dialogue" ? (
						<>
							<details className="min-w-0 flex-1">
								<summary>
									<Pin size={13} />
									<span className="truncate">
										{selected
											? t("reader.excerpt")
											: single
												? single.title
												: t("reader.fixed", { count: papers.length })}
									</span>
								</summary>
								<ol>
									{papers.map((p) => (
										<li key={p.id}>{p.title}</li>
									))}
								</ol>
							</details>
							{papers.length > 1 && (
								<Button
									size="icon-sm"
									variant="ghost"
									title={t("reader.returnTable")}
									aria-label={t("reader.returnTable")}
									onClick={() => compare(refs)}
								>
									<Table2 />
								</Button>
							)}
						</>
					) : (
						<span className="flex-1 font-medium">
							{t(focus.view === "dialogue" ? "dialogue" : "reader.assistant")}
						</span>
					)}
					<Button
						variant="ghost"
						size="icon-sm"
						title={t("settings")}
						aria-label={t("settings")}
						onClick={settings}
					>
						<Settings2 />
					</Button>
				</div>
				{offerSwitch && (
					<button
						type="button"
						className="oa-switch-paper"
						title={candidate.map((p) => p.title).join("\n")}
						onClick={() => {
							const view =
								focus.view === "analysis" || focus.view === "evidence"
									? focus.view
									: "question";
							show(
								{ view, query: initial?.question || undefined },
								target.refs,
							);
						}}
					>
						<ArrowLeft size={13} />
						{t(
							target.kind === "paper"
								? "reader.useCurrent"
								: target.kind === "comparison"
									? "reader.useCompared"
									: "reader.useSelection",
							{ count: candidate.length },
						)}
						{target.kind === "paper" && (
							<span className="truncate">{target.title}</span>
						)}
					</button>
				)}
				{actions}
				{papers && focus.view === "question" && (
					<AttachToAgent vault={vault} papers={papers} library={library} />
				)}
			</header>
			{status}
			<div className="oa-main agentero-scroll" key={contextKey}>
				{content}
			</div>
		</aside>,
		container,
	);
}

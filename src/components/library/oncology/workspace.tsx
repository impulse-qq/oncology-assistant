import { resolveResource } from "@tauri-apps/api/path";
import {
	BookMarked,
	BookOpenCheck,
	CalendarClock,
	ChartNoAxesCombined,
	ChevronRight,
	CircleHelp,
	FileText,
	Library,
	MessagesSquare,
	Microscope,
	Network,
	Radio,
	Settings2,
	Table2,
} from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useLibraryStore, useUiStore } from "@/hooks/use-app-stores";
import { errorText } from "@/lib/core/error";
import { matchesVault } from "@/lib/core/path";
import { enqueueLookup, importLocalPdf } from "@/lib/paper/import-actions";
import { libraryStore, refreshLibrary } from "@/lib/paper/library-store";
import {
	complete,
	exportText,
	readPages,
	searchFiles,
} from "@/lib/paper/oncology/api";
import { Dialogue } from "@/lib/paper/oncology/dialogue/controller";
import {
	type LibraryIntent,
	libraryIntent,
} from "@/lib/paper/oncology/dialogue/library";
import {
	type PaperRef,
	refKey,
	type Source,
} from "@/lib/paper/oncology/dialogue/notebook";
import { type EvidenceEntry, normalize } from "@/lib/paper/oncology/evidence";
import { restoreWorkspace } from "@/lib/paper/oncology/knowledge/restore";
import { disconnected } from "@/lib/paper/oncology/knowledge/sharing";
import { loadProfile } from "@/lib/paper/oncology/profile";
import {
	addEvidence,
	digest,
	fromLibrary,
	linked,
	matches,
	type Paper,
	paperForSelection,
	patchPaper,
	replayBatch,
	type Topic,
	type Workspace,
	weekly,
} from "@/lib/paper/oncology/workspace";
import { notifyError, notifyWarning } from "@/lib/platform/notify";
import { openExternalUrl } from "@/lib/platform/open-external";
import { setOncologyOpen as setOpen } from "@/lib/shell/ui-store";
import { joinVaultPath } from "@/lib/vault";
import { getVaultPath } from "@/lib/vault/store";
import { openPaper, openPath } from "@/lib/workspace/actions";
import { openOncologyExcerpt } from "@/lib/workspace/actions/citation-actions";
import { EvidencePanel, type ReviewSession } from "./analysis";
import { Comparison, type TrialSession } from "./comparison";
import { LibraryDialogue } from "./dialogue/library-dialogue";
import { feedback } from "./feedback";
import { ResearchDesk } from "./knowledge/desk";
import { LocalDictionary } from "./local-dictionary";
import { type Draft, PaperCard } from "./papers";
import type { MarkLocation } from "./reader-marks";
import { Settings } from "./settings";
import { useReadingWorkspace } from "./use-workspace";
import "./workspace.css";

const sections = {
	discover: Radio,
	queue: BookMarked,
	dialogue: MessagesSquare,
	research: Network,
	library: Library,
	review: CalendarClock,
	comparison: Table2,
	evidence: Microscope,
	analysis: ChartNoAxesCombined,
	digest: FileText,
	settings: Settings2,
	guide: CircleHelp,
};
type Tab = keyof typeof sections;
const walkthrough = [
	["library", "guideLibrary"],
	["dialogue", "guideDialogue"],
	["research", "guideResearch"],
	["evidence", "guideEvidence"],
	["review", "guideReview"],
	["discover", "guideDiscover"],
	["comparison", "guideCompare"],
	["analysis", "guideModel"],
	["settings", "guideBackup"],
] as const;

function QuickGuide({ go }: { go: (to: Tab) => void }) {
	const { t } = useTranslation("oncology");
	return (
		<div className="oa-stack">
			<h3>{t("guideStart")}</h3>
			{walkthrough.map(([target, text], i) => {
				const Icon = sections[target];
				return (
					<section key={target} className="oa-card">
						<div className="oa-line ml-auto">
							<span className="oa-badge">{i + 1}</span>
							<Button variant="outline" size="sm" onClick={() => go(target)}>
								<Icon size={15} />
								{t(target)}
								<ChevronRight size={14} />
							</Button>
						</div>
						<p>{t(text)}</p>
					</section>
				);
			})}
		</div>
	);
}
const examples = [
	'"non-small cell lung cancer" AND immunotherapy',
	'"breast cancer" AND randomized controlled trial[pt]',
	'"colorectal cancer" AND ctDNA',
];
const filters = ["all", "unread", "queue", "read"] as const;
const chunk = 25;

export function OncologyWorkspace({
	vault,
	launcher,
}: {
	vault: string;
	launcher: HTMLDivElement | null;
}) {
	const { t, i18n } = useTranslation("oncology");
	const zh = i18n.language.startsWith("zh");
	const {
		state,
		run,
		refresh,
		error,
		setError,
		busy,
		reload,
		cancel,
		searching,
		today,
		failures,
	} = useReadingWorkspace(vault);
	const library = useLibraryStore((s) => s.papers);
	const libraryBusy = useLibraryStore((s) => Boolean(s.ioBusy));
	const open = useUiStore((s) => s.oncologyOpen);
	const request = useUiStore((s) => s.oncologySelection);
	const selection =
		request && matchesVault(vault, request.vault) ? request : null;
	const [section, setTab] = useState<Tab>("discover");
	const target = useUiStore((s) => s.oncologyDialogue);
	const [dialogue] = useState(
		() =>
			new Dialogue({
				read: (path, ocr) => readPages(vault, path, ocr),
				files: (scope, phrase) => searchFiles(vault, scope, phrase),
				complete,
				commit: run,
				current: (rows) =>
					matchesVault(vault, getVaultPath()) &&
					libraryStore.getState().papers === rows,
				report: (err) => notifyError(feedback(errorText(err), t)),
			}),
	);
	const tab = selection ? "excerpt" : section;
	const [query, setQuery] = useState("");
	const [days, setDays] = useState(7);
	const [topic, setTopic] = useState("");
	const [batch, setBatch] = useState<Workspace["runs"][number]>();
	const [filter, setFilter] = useState("");
	const [stage, setStage] = useState<(typeof filters)[number]>("all");
	const [limit, setLimit] = useState(chunk);
	const [selected, setSelected] = useState<string[]>([]);
	const [searchSession, setSearchSession] = useState<ReviewSession>();
	const [readingSession, setReadingSession] = useState<ReviewSession>();
	const [trialSession, setTrialSession] = useState<TrialSession>();
	function select(ids: string[]) {
		setSearchSession(undefined);
		setReadingSession(undefined);
		setTrialSession(undefined);
		setSelected(ids);
	}
	const [message, setMessage] = useState("");
	const [profile, setProfile] = useState(loadProfile);
	const [service, setService] = useState(disconnected);
	const [resume, setResume] = useState<{
		id: string;
		paper?: PaperRef;
		consume: () => void;
	}>();
	const [dialogueQuery, setDialogueQuery] = useState<{
		intent: LibraryIntent;
		consume: () => void;
	}>();
	useLayoutEffect(() => {
		if (target && matchesVault(vault, target.vault)) {
			setResume(undefined);
			setDialogueQuery(
				target.query
					? {
							intent: libraryIntent(target.query.input, target.query.action),
							consume: () => setDialogueQuery(undefined),
						}
					: undefined,
			);
			setTab("dialogue");
			setOpen(true);
		}
	}, [target, vault]);
	const [modelSources, setModelSources] = useState<Source[]>();
	const [modelTopic, setModelTopic] = useState<string>();
	const [imports, setImports] = useState<Set<string>>(new Set());
	const [confirmRemove, setConfirmRemove] = useState("");
	const [drafts, setDrafts] = useState(new Map<string, Draft>());
	const issue = state?.topics.some((item) => failures.has(item.id));
	const papers = state?.papers || [];
	const source = selection
		? paperForSelection(papers, library, selection.path, today)
		: undefined;
	const text = normalize(selection?.text ?? "");
	const selectedRow = source && linked(source, library);
	const pinned = source?.evidence?.some(
		(e) =>
			e.page === selection?.page &&
			e.quote === text &&
			!e.claim &&
			e.libraryId === selectedRow?.id,
	);
	function saveSelection(entries: EvidenceEntry[]) {
		if (!source || !selectedRow?.has_pdf || !selection)
			return Promise.resolve(false);
		return run((s) => {
			const paper = paperForSelection(s.papers, library, selection.path, today);
			if (!paper || paper.id !== source.id)
				throw new Error(t("selectionMissing"));
			const evidence = entries.map((e) => ({
				page: selection.page,
				libraryId: selectedRow.id,
				quote: e.quote,
				ocr: selection.ocr ? (true as const) : undefined,
				claim: e.claim,
				saved: today,
				reviewed: false,
			}));
			return patchPaper(
				s,
				addEvidence(
					{ ...paper, stage: paper.stage === "new" ? "queue" : paper.stage },
					evidence,
				),
			);
		});
	}
	const chosen = selected.flatMap((id) => papers.filter((p) => p.id === id));
	// A cached result must never open a page from a replacement document or
	// carry an AI submission preview into the local-only retrieval panel.
	const contextKey = JSON.stringify([
		tab,
		...chosen.map((p) => {
			const row = linked(p, library);
			return [
				p.id,
				row?.id,
				row?.has_pdf,
				row?.path,
				tab === "comparison" ? p.summary || row?.abstract : undefined,
			];
		}),
	]);
	const session = tab === "evidence" ? searchSession : readingSession;
	const queue = papers.filter((p) => p.stage === "queue");
	const due = papers.filter((p) => p.due && p.due <= today);
	const counts: Partial<Record<Tab, number>> = {
		queue: queue.length,
		review: due.length,
		library: library.length,
	};
	function go(target: Tab, sources?: Source[], goal?: string) {
		setModelSources(sources);
		setModelTopic(goal);
		if (selection) setOpen(true);
		setTab(target);
		setFilter("");
		setLimit(chunk);
		setMessage("");
	}
	function openSource(p: Paper, page?: number, location?: MarkLocation) {
		const row = linked(p, library);
		if (!row) return;
		openRow(row.path, page, location);
	}
	function openRow(path: string, page?: number, location?: MarkLocation) {
		if (!matchesVault(vault, getVaultPath())) return;
		setOpen(false);
		if (page && location !== undefined)
			void openOncologyExcerpt(vault, path, page, location)
				.then((exact) => {
					if (exact === false && location !== null)
						notifyWarning(t("pageOnly"));
				})
				.catch(() => notifyWarning(t("pageOnly")));
		else openPaper(joinVaultPath(vault, path));
	}
	async function addTopic(subscribe: boolean) {
		const value = query.trim();
		if (!value || !state) return;
		const existing = state.topics.find(
			(s) => s.query === value && s.days === days,
		);
		const next: Topic = existing
			? { ...existing, enabled: subscribe || existing.enabled }
			: { id: crypto.randomUUID(), query: value, days, enabled: subscribe };
		if (!existing || next.enabled !== existing.enabled) {
			if (
				!(await run((s) => ({
					...s,
					topics: [next, ...s.topics.filter((t) => t.id !== next.id)],
				})))
			)
				return;
		}
		setTopic(next.id);
		setBatch(undefined);
		setFilter("");
		setStage("all");
		setLimit(chunk);
		await refresh(next);
	}
	async function importPaper(p: Paper) {
		const input = p.pmid ? `PMID:${p.pmid}` : p.doi;
		if (!input || imports.has(p.id)) return;
		setImports((current) => new Set([...current, p.id]));
		try {
			const queued = await enqueueLookup([input], { parentDir: "papers" });
			if (queued.jobIds.length) setMessage(t("queued"));
			await queued.settled;
			if (matchesVault(vault, getVaultPath())) await refreshLibrary();
		} catch (e) {
			setError(errorText(e));
		} finally {
			setImports((current) => {
				const next = new Set(current);
				next.delete(p.id);
				return next;
			});
		}
	}
	async function practice(scanned = false) {
		try {
			setError("");
			const filePath = await resolveResource(
				scanned
					? "practice/scanned-reading.pdf"
					: "practice/reading-practice.pdf",
			);
			if (!matchesVault(vault, getVaultPath())) return;
			setFilter("");
			await importLocalPdf({
				entries: [
					{ filePath, title: t(scanned ? "scanTitle" : "practiceTitle") },
				],
				parentDir: "papers",
				vaultPath: vault,
			});
		} catch (e) {
			setError(errorText(e));
		}
	}
	const list =
		tab === "discover" && batch
			? replayBatch(papers, batch.ids)
			: tab === "queue"
				? queue
				: tab === "review"
					? due
					: tab === "digest" && state
						? weekly(state, today)
						: papers;
	const search = filter.trim().toLowerCase();
	const results = list.filter(
		(p) =>
			(tab !== "discover" ||
				((batch || (topic ? p.topics.includes(topic) : !!p.pmid)) &&
					(stage === "all" ||
						p.stage === (stage === "unread" ? "new" : stage)))) &&
			[p.title, p.journal, p.doi, p.pmid].some((v) =>
				v?.toLowerCase().includes(search),
			),
	);
	const latest = batch ?? state?.runs.find((r) => !topic || r.topic === topic);
	const local =
		tab === "library"
			? library.filter((row) =>
					[row.title, row.pmid, row.doi, row.publication].some((v) =>
						v?.toLowerCase().includes(search),
					),
				)
			: [];
	const toggle = (id: string) => {
		if (selected.includes(id)) select(selected.filter((x) => x !== id));
		else if (selected.length >= 4) setError(t("max"));
		else select([...selected, id]);
	};
	const paperCard = (p: Paper) => (
		<PaperCard
			key={p.id}
			vault={vault}
			paper={p}
			selected={selected.includes(p.id)}
			library={library}
			papers={papers}
			draft={drafts.get(p.id)}
			setDraft={(value) =>
				setDrafts((current) => {
					const next = new Map(current);
					if (value) next.set(p.id, value);
					else next.delete(p.id);
					return next;
				})
			}
			onOpen={(page, location) => openSource(p, page, location)}
			onImport={() => void importPaper(p)}
			onSelect={() => toggle(p.id)}
			busy={busy || imports.has(p.id)}
			onPatch={async (changed) => {
				const ok = await run((s) => patchPaper(s, changed));
				if (ok && p.libraryId !== changed.libraryId) {
					setReadingSession(undefined);
					setSearchSession(undefined);
					setTrialSession(undefined);
				}
				return ok;
			}}
		/>
	);
	async function restore(next: Workspace) {
		const ok = await run((before) => restoreWorkspace(before, next));
		if (ok) {
			setDrafts(new Map());
			dialogue.clear("restored");
			setService(disconnected());
			setModelSources(undefined);
			setModelTopic(undefined);
			setDialogueQuery(undefined);
			setResume(undefined);
			select([]);
			setTopic("");
			setBatch(undefined);
			setStage("all");
			setMessage(t("saved"));
		}
		return ok;
	}
	return (
		<>
			{launcher &&
				createPortal(
					<button
						type="button"
						className="oa-launch"
						title={t("title")}
						onClick={() => setOpen(true)}
					>
						<BookOpenCheck size={16} />
						<span className="truncate">{t("launcher")}</span>
						{error || issue ? (
							<strong>!</strong>
						) : due.length ? (
							<strong>{due.length}</strong>
						) : (
							<ChevronRight className="ml-auto" size={14} />
						)}
					</button>,
					launcher,
				)}
			{open && (
				<main className="oa-home absolute inset-0">
					<div className="oa-head">
						<div>
							<h1 className="flex items-center gap-2 text-lg font-semibold">
								<BookOpenCheck size={20} />
								{t("title")}
							</h1>
							<p className="mt-1">{t("subtitle")}</p>
						</div>
						<div className="oa-line">
							<span>
								{t("today")}{" "}
								<b>{papers.filter((p) => p.found === today).length}</b>
							</span>
							<span>
								{t("due")} <b>{due.length}</b>
							</span>
						</div>
						<Button onClick={() => setOpen(false)}>
							<Library size={16} />
							{t("readerHome")}
						</Button>
					</div>
					<div className="oa-grid">
						<nav aria-label={t("title")}>
							{(Object.keys(sections) as Tab[]).map((key) => {
								const Icon = sections[key];
								return (
									<button
										type="button"
										key={key}
										aria-current={tab === key ? "page" : undefined}
										onClick={() => go(key)}
									>
										<Icon size={16} />
										<span>{t(key)}</span>
										{counts[key] !== undefined && <small>{counts[key]}</small>}
									</button>
								);
							})}
						</nav>
						<div className="flex min-h-0 min-w-0 flex-col">
							{(busy || searching || error || message) && (
								<div className="oa-line oa-status" role="status">
									<span className="flex-1">
										{busy
											? t("loading")
											: searching
												? `${t("loading")} PubMed · ${searching.query}`
												: error
													? feedback(error, t)
													: message}
									</span>
									{searching ? (
										<Button variant="ghost" size="sm" onClick={cancel}>
											{t("discardResult")}
										</Button>
									) : (
										<>
											{error && (
												<Button variant="outline" size="sm" onClick={reload}>
													{t("retry")}
												</Button>
											)}
											<Button
												variant="ghost"
												size="sm"
												onClick={() => {
													setError("");
													setMessage("");
												}}
											>
												{t("dismiss")}
											</Button>
										</>
									)}
								</div>
							)}
							{state && (
								<div key={tab} className="oa-main agentero-scroll">
									{tab === "research" && (
										<ResearchDesk
											resume={(id, paper) => {
												setResume({
													id,
													paper,
													consume: () => setResume(undefined),
												});
												go("dialogue");
											}}
											modelSources={modelSources}
											modelTopic={modelTopic}
											back={() => go("dialogue")}
											settings={() => go("settings")}
											openSource={(row, page, quote) => {
												if (library.includes(row))
													openRow(row.path, page, quote);
											}}
											service={service}
											setService={setService}
											state={state}
											busy={busy}
											run={run}
											library={library}
											vault={vault}
											today={today}
											profile={profile}
											current={() =>
												matchesVault(vault, getVaultPath()) &&
												libraryStore.getState().papers === library
											}
										/>
									)}
									{tab === "dialogue" && (
										<LibraryDialogue
											query={dialogueQuery}
											modelTopic={(topic) => go("research", undefined, topic)}
											resume={resume}
											modelSources={(sources) => go("research", sources)}
											service={service}
											controller={dialogue}
											vault={vault}
											workspace={state}
											busy={busy}
											library={library}
											today={today}
											profile={profile}
											zh={zh}
											settings={() => go("settings")}
											libraryTab={() => go("library")}
											openNote={(path) => {
												if (!matchesVault(vault, getVaultPath())) return;
												setOpen(false);
												openPath(joinVaultPath(vault, path));
											}}
											open={(ref, page, location) => {
												const live = dialogue.shelf.byRef.get(refKey(ref))?.row;
												if (live && library.includes(live))
													openRow(live.path, page, location);
											}}
										/>
									)}
									{selection &&
										(!source || !selectedRow?.has_pdf ? (
											<p className="oa-empty">{t("selectionMissing")}</p>
										) : !text || text.length > 850 || selection.page < 1 ? (
											<p className="oa-empty">{t("selectionLength")}</p>
										) : (
											<>
												<section className="oa-card mb-3">
													<div className="oa-eyebrow">
														{t("selectionAction")} · PDF · {selection.page}
													</div>
													{selection.ocr && (
														<p className="oa-status">{t("ocrHint")}</p>
													)}
													<h3>{source.title}</h3>
													<blockquote className="select-text border-l-2 pl-3 leading-relaxed">
														{text}
													</blockquote>
													<LocalDictionary key={text} text={text} />
													<div className="oa-line">
														<Button
															size="sm"
															disabled={busy || pinned}
															onClick={() =>
																void saveSelection([
																	{
																		paper: source.id,
																		page: selection.page,
																		quote: text,
																	},
																])
															}
														>
															{t(pinned ? "saved" : "pin")}
														</Button>
														<Button
															size="sm"
															variant="outline"
															onClick={() => setOpen(false)}
														>
															{t("returnReader")}
														</Button>
													</div>
												</section>
												{text.length >= 8 && (
													<EvidencePanel
														key={source.id}
														contextKey={source.id}
														vault={vault}
														excerpt={{
															paper: source.id,
															page: selection.page,
															ocr: selection.ocr || undefined,
															text,
															id: "E1",
															expanded: false,
															counter: false,
														}}
														offline={false}
														papers={[source]}
														library={library}
														profile={profile}
														busy={busy}
														report={setError}
														append={saveSelection}
														open={openSource}
													/>
												)}
											</>
										))}
									{tab === "discover" && (
										<>
											<section className="oa-card">
												<form
													onSubmit={(e) => {
														e.preventDefault();
														void addTopic(false);
													}}
													className="oa-line"
												>
													<input
														type="search"
														className="min-w-40 flex-1"
														aria-label={t("query")}
														placeholder={t("query")}
														maxLength={500}
														value={query}
														onChange={(e) => setQuery(e.target.value)}
													/>
													<select
														aria-label={t("days")}
														value={days}
														onChange={(e) => setDays(Number(e.target.value))}
													>
														{[1, 7, 14, 30, 90].map((n) => (
															<option key={n} value={n}>
																{n} {t("days")}
															</option>
														))}
													</select>
													<Button
														type="submit"
														variant="outline"
														disabled={busy || !!searching || !query.trim()}
													>
														{t("search")}
													</Button>
													<Button
														type="button"
														disabled={busy || !!searching || !query.trim()}
														onClick={() => void addTopic(true)}
													>
														{t("subscribe")}
													</Button>
												</form>
												<p>
													{t("subscribeHint")}{" "}
													<button
														type="button"
														className="cursor-pointer underline underline-offset-2"
														onClick={() =>
															openExternalUrl(
																"https://www.ncbi.nlm.nih.gov/home/about/policies/",
															)
														}
													>
														{t("ncbiNotice")}
													</button>
												</p>
												{!state.topics.length && (
													<>
														<p>{t("begin")}</p>
														{examples.map((item) => (
															<button
																key={item}
																type="button"
																className="oa-example"
																onClick={() => setQuery(item)}
															>
																{item}
															</button>
														))}
													</>
												)}
												{state.topics.map((item) => (
													<div key={item.id} className="oa-line border-t pt-2">
														<button
															type="button"
															className="min-w-0 flex-1 text-left"
															aria-pressed={topic === item.id}
															onClick={() => {
																setTopic(topic === item.id ? "" : item.id);
																setBatch(undefined);
																setQuery(item.query);
																setDays(item.days);
																setLimit(chunk);
																setStage("all");
																setFilter("");
															}}
														>
															<span className="block font-medium">
																{item.query}
															</span>
															<small>
																{item.days} {t("days")} · {item.last || "—"}{" "}
																{!item.enabled && ` · ${t("paused")}`}
															</small>
															{failures.has(item.id) && (
																<span
																	role="alert"
																	className="block text-xs text-destructive"
																>
																	{feedback(failures.get(item.id) || "", t)} ·{" "}
																	{t("retryPubmed")}
																</span>
															)}
														</button>
														<Button
															size="sm"
															variant="outline"
															disabled={busy || !!searching}
															onClick={() => {
																setTopic(item.id);
																setBatch(undefined);
																void refresh(item);
															}}
														>
															{t("refresh")}
														</Button>
														<Button
															size="sm"
															variant="ghost"
															disabled={busy || !!searching}
															onClick={() =>
																void run((s) => ({
																	...s,
																	topics: s.topics.map((x) =>
																		x.id === item.id
																			? { ...x, enabled: !x.enabled }
																			: x,
																	),
																}))
															}
														>
															{t(item.enabled ? "pause" : "resume")}
														</Button>
														{confirmRemove === item.id ? (
															<>
																<Button
																	size="sm"
																	variant="destructive"
																	disabled={busy || !!searching}
																	onClick={async () => {
																		if (
																			await run((s) => ({
																				...s,
																				topics: s.topics.filter(
																					(x) => x.id !== item.id,
																				),
																				papers: s.papers.map((p) => ({
																					...p,
																					topics: p.topics.filter(
																						(id) => id !== item.id,
																					),
																				})),
																			}))
																		) {
																			setConfirmRemove("");
																			setTopic("");
																			setBatch(undefined);
																		}
																	}}
																>
																	{t("remove")}?
																</Button>
																<Button
																	size="sm"
																	variant="ghost"
																	onClick={() => setConfirmRemove("")}
																>
																	{t("cancel")}
																</Button>
															</>
														) : (
															<Button
																size="sm"
																variant="ghost"
																onClick={() => setConfirmRemove(item.id)}
															>
																{t("remove")}
															</Button>
														)}
													</div>
												))}
												{latest && (
													<div className="oa-line text-xs">
														<span>
															EDAT {latest.start} – {latest.end}
														</span>
														<span>
															{t("found")} {latest.total} · {t("returned")}{" "}
															{latest.returned} · {t("added")} {latest.added}
														</span>
														{latest.returned < latest.total && (
															<strong>{t("partial")}</strong>
														)}
														{latest.warnings.map((w) => (
															<span key={w}>{w}</span>
														))}
													</div>
												)}
												{state.runs.length > 0 && (
													<details>
														<summary>{t("history")}</summary>
														<div className="mt-2 grid max-h-52 gap-1 overflow-y-auto">
															{state.runs.map((r, index) => (
																<div
																	key={r.topic + r.end + String(index)}
																	className="oa-line border-t py-2"
																>
																	<div className="min-w-0 flex-1 break-words">
																		<p>
																			{r.start} – {r.end} · {r.returned}/
																			{r.total} · {r.query}
																		</p>
																		<small>{r.translated}</small>
																	</div>
																	<Button
																		variant="outline"
																		size="sm"
																		onClick={(e) => {
																			setBatch(r);
																			setTopic("");
																			setFilter("");
																			setStage("all");
																			setLimit(chunk);
																			e.currentTarget
																				.closest("details")
																				?.removeAttribute("open");
																		}}
																	>
																		{t("replayBatch")}
																	</Button>
																</div>
															))}
														</div>
													</details>
												)}
											</section>
											<div className="oa-line">
												{batch && (
													<div className="w-full break-words text-sm">
														{t("batchHint")} · {batch.query}
													</div>
												)}
												{(topic || batch) && (
													<Button
														size="sm"
														variant="outline"
														onClick={() => {
															setTopic("");
															setBatch(undefined);
														}}
													>
														{t("all")} · PubMed
													</Button>
												)}
												{filters.map((f) => (
													<Button
														size="sm"
														key={f}
														variant={stage === f ? "default" : "ghost"}
														onClick={() => {
															setStage(f);
															setLimit(chunk);
														}}
													>
														{t(f)}
													</Button>
												))}
											</div>
										</>
									)}
									{["discover", "queue", "library", "review"].includes(tab) && (
										<input
											type="search"
											className="w-full"
											aria-label={t("filter")}
											placeholder={t("filter")}
											value={filter}
											onChange={(e) => {
												setFilter(e.target.value);
												setLimit(chunk);
											}}
										/>
									)}
									{tab === "library" && (
										<>
											<div className="oa-line">
												<p className="flex-1 text-muted-foreground">
													{t("pickLocal")}
												</p>
												<Button
													variant="outline"
													disabled={libraryBusy}
													onClick={() => void practice()}
												>
													{t("practice")}
												</Button>
												<Button
													variant="outline"
													disabled={libraryBusy}
													onClick={() => void practice(true)}
												>
													{t("scanPractice")}
												</Button>
												<Button
													disabled={libraryBusy}
													onClick={() => {
														setOpen(false);
														void importLocalPdf({ parentDir: "papers" });
													}}
												>
													{t("importPdf")}
												</Button>
											</div>
											{local.slice(0, limit).map((row) => {
												const tracked =
													papers.find((p) => p.libraryId === row.id) ??
													papers.find((p) => !p.libraryId && matches(p, row));
												if (tracked && linked(tracked, library)?.id === row.id)
													return paperCard(tracked);
												const p = fromLibrary(row, today);
												return (
													<article key={row.id} className="oa-paper">
														<h3 className="font-medium">
															{row.title || row.path}
														</h3>
														<div className="oa-line mt-2">
															<small>
																{row.has_pdf
																	? "PDF"
																	: row.abstract
																		? t("abstract")
																		: t("metadata")}
															</small>
															<Button
																size="sm"
																variant="outline"
																onClick={() => openSource(p)}
															>
																{t("open")}
															</Button>
															<Button
																size="sm"
																disabled={busy || !!tracked}
																onClick={async () => {
																	if (
																		(await run((s) => patchPaper(s, p))) &&
																		selected.length < 4
																	)
																		toggle(p.id);
																}}
															>
																{t("enqueue")}
															</Button>
														</div>
													</article>
												);
											})}
											{!local.length && (
												<p className="oa-empty">{t("noMatch")}</p>
											)}
										</>
									)}
									{["discover", "queue", "review"].includes(tab) && (
										<>
											{results.slice(0, limit).map(paperCard)}
											{!results.length && (
												<p className="oa-empty">
													{t(tab === "review" ? "noDue" : "empty")}
												</p>
											)}
										</>
									)}
									{["discover", "queue", "library", "review"].includes(tab) &&
										(tab === "library" ? local : results).length > limit && (
											<Button
												variant="outline"
												onClick={() => setLimit(limit + chunk)}
											>
												+ {chunk}
											</Button>
										)}
									{tab === "comparison" && (
										<Comparison
											key={contextKey}
											contextKey={contextKey}
											checks={
												trialSession?.contextKey === contextKey
													? trialSession.checks
													: undefined
											}
											cache={setTrialSession}
											vault={vault}
											papers={chosen}
											library={library}
											open={openSource}
											report={setError}
										/>
									)}
									{(tab === "analysis" || tab === "evidence") && (
										<EvidencePanel
											key={contextKey}
											contextKey={contextKey}
											session={
												session?.contextKey === contextKey ? session : undefined
											}
											cache={
												tab === "evidence"
													? setSearchSession
													: setReadingSession
											}
											vault={vault}
											offline={tab === "evidence"}
											papers={chosen}
											library={library}
											profile={profile}
											busy={busy}
											report={setError}
											open={openSource}
											append={(entries) =>
												run((s) => ({
													...s,
													papers: s.papers.map((p) =>
														addEvidence(
															p,
															entries
																.filter((entry) => entry.paper === p.id)
																.map(({ page, quote, claim, ocr }) => ({
																	page,
																	ocr,
																	libraryId:
																		page === null
																			? undefined
																			: linked(p, library)?.id,
																	quote,
																	claim,
																	saved: today,
																	reviewed: false,
																})),
														),
													),
												}))
											}
										/>
									)}
									{tab === "digest" && (
										<>
											<div className="oa-line">
												<p className="flex-1">{t("weeklyHint")}</p>
												<Button
													onClick={() =>
														void exportText(
															"reading-digest",
															"md",
															digest(state, today, zh),
														).catch((e) => setError(errorText(e)))
													}
												>
													{t("export")}
												</Button>
											</div>
											<div className="oa-line">
												<span className="oa-badge">
													{t("study")} · {list.length}
												</span>
												<span>
													{t("read")} ·{" "}
													{list.filter((p) => p.stage === "read").length}
												</span>
												<span>
													{t("savedRefs")} ·{" "}
													{list.reduce(
														(n, p) => n + (p.evidence?.length || 0),
														0,
													)}
												</span>
											</div>
											{list.slice(0, limit).map(paperCard)}
											{!list.length && (
												<p className="oa-empty">{t("weeklyEmpty")}</p>
											)}
											{list.length > limit && (
												<Button
													variant="outline"
													onClick={() => setLimit(limit + chunk)}
												>
													+ {chunk}
												</Button>
											)}
										</>
									)}
									{tab === "guide" && <QuickGuide go={go} />}
									{tab === "settings" && (
										<Settings
											profile={profile}
											setProfile={setProfile}
											state={state}
											restore={restore}
											report={setError}
											busy={busy || !!searching}
										/>
									)}
								</div>
							)}
							{!selection && tab !== "dialogue" && chosen.length > 0 && (
								<div className="oa-foot">
									<div className="oa-line">
										<span>
											{t("selected")} {chosen.length}/4
										</span>
										<Button
											variant="ghost"
											size="sm"
											onClick={() => select([])}
										>
											{t("clear")}
										</Button>
										<Button
											variant="outline"
											className="ml-auto"
											size="sm"
											onClick={() => go("evidence")}
										>
											{t("evidence")}
										</Button>
										{chosen.length > 1 && (
											<Button
												variant="outline"
												size="sm"
												onClick={() => go("comparison")}
											>
												{t("comparison")}
											</Button>
										)}
										<Button size="sm" onClick={() => go("analysis")}>
											{t("analysis")}
										</Button>
									</div>
									<div className="oa-line">
										{chosen.map((p) => (
											<button
												type="button"
												key={p.id}
												className="max-w-48 truncate text-xs"
												title={p.title}
												onClick={() => toggle(p.id)}
											>
												× {p.title}
											</button>
										))}
									</div>
								</div>
							)}
						</div>
					</div>
				</main>
			)}
		</>
	);
}

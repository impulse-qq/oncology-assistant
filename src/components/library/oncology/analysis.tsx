import {
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { ReadingModels } from "@/hooks/use-reading-models";
import { errorMessage, errorText } from "@/lib/core/error";
import { complete, material } from "@/lib/paper/oncology/api";
import {
	type Analysis,
	compactOmissions,
	type EvidenceEntry,
	focusedExcerpt,
	isQuoteLengthError,
	missingNamedTerms,
	type Passage,
	prompt,
	type ReadingMode,
	rank,
	readingPassages,
	type Segment,
	verify,
} from "@/lib/paper/oncology/evidence";
import { relatedTerms } from "@/lib/paper/oncology/related";
import { linked, type Paper, sourceLink } from "@/lib/paper/oncology/workspace";
import type { PaperLibraryRow } from "@/lib/paper/types";
import { notifyError } from "@/lib/platform/notify";
import { openExternalUrl } from "@/lib/platform/open-external";
import {
	canResumeReadingChat,
	resumeReadingChat,
	startReadingChat,
} from "@/lib/workspace/agent/reading-chat";
import { subscribeSidebarLayout } from "@/lib/workspace/sidebar-tabs";
import { usePaperDomain } from "./domain-context";
import { feedback } from "./feedback";
import { Findings } from "./findings";
import { PassagePicker } from "./passage-picker";
import { ReadingRecipient } from "./reading-recipient";

export type ReviewSession = {
	contextKey: string;
	initialQuestion?: string;
	unavailable: string[];
	question: string;
	pdf: boolean;
	includeOcr: boolean;
	hop: boolean;
	mode: ReadingMode;
	passages: Passage[];
	related?: { active: boolean; hits: Passage[] };
	omitted: string[];
	chat?: { scopeId: string; agentId: string; modelId?: string; zh: boolean };
	result: Analysis | null;
	kept: string[];
};

export function EvidencePanel({
	vault,
	contextKey,
	excerpt,
	initialQuestion,
	questionOnly,
	session,
	cache,
	offline,
	papers,
	library,
	models,
	append,
	open,
	busy,
}: {
	vault: string;
	contextKey: string;
	excerpt?: Passage;
	initialQuestion?: string;
	questionOnly?: boolean;
	session?: ReviewSession;
	cache?: (state: ReviewSession) => void;
	offline: boolean;
	papers: Paper[];
	library: PaperLibraryRow[];
	models: ReadingModels;
	append: (entries: EvidenceEntry[]) => Promise<boolean>;
	open: (p: Paper, page: number, quote: string) => void;
	busy: boolean;
}) {
	const { t, i18n } = useTranslation("oncology");
	const { domain, scope } = usePaperDomain();
	const { modes } = domain;
	const zh = i18n.language.startsWith("zh");
	const [notice, report] = useState("");
	const [unavailable, setUnavailable] = useState(session?.unavailable ?? []);
	const [question, setQuestion] = useState(
		session?.question ?? initialQuestion ?? "",
	);
	const [pdf, setPdf] = useState(session?.pdf ?? true);
	const [includeOcr, setIncludeOcr] = useState(session?.includeOcr ?? false);
	const [hop, setHop] = useState(session?.hop ?? false);
	const [mode, setMode] = useState<ReadingMode>(
		excerpt || questionOnly
			? "question"
			: (session?.mode ?? (papers.length > 1 ? "compare" : modes[0])),
	);
	const [passages, setPassages] = useState<Passage[]>(session?.passages ?? []);
	const [related, setRelated] = useState(session?.related);
	const hints = offline && !excerpt ? relatedTerms(question, domain.id) : [];
	const withHints = [question, ...hints].join(" ");
	const visible = offline && related?.active ? related.hits : passages;
	const focusQuery = offline && related?.active ? withHints : question;
	const [omitted, setOmitted] = useState(session?.omitted ?? []);
	const chosen = offline ? [] : passages.filter((s) => !omitted.includes(s.id));
	const compact = offline ? [] : compactOmissions(passages);
	const included = new Set(chosen.map((s) => s.paper)).size;
	const partial = included > 0 && included < papers.length;
	const enoughPapers = mode !== "compare" || included >= 2;
	const profile = mode === "question" ? models.question : models.reader;
	const viaAgent = profile && "agentId" in profile;
	const requestText =
		question.trim().slice(0, 1000) ||
		(viaAgent
			? t(
					mode === "compare"
						? `domains.${domain.id}.compare`
						: `templateHint.${mode}`,
				)
			: "");
	const preview = chosen.length
		? prompt(
				papers,
				chosen,
				mode,
				requestText,
				zh,
				viaAgent ? "chat" : "structured",
				domain.id,
			)
		: "";
	const absent =
		!excerpt && chosen.length ? missingNamedTerms(chosen, question, scope) : [];
	const [result, setResult] = useState<Analysis | null>(
		session?.result ?? null,
	);
	const [working, setWorking] = useState(false);
	const [chat, setChat] = useState(session?.chat);
	const chatId = useSyncExternalStore(subscribeSidebarLayout, () =>
		viaAgent &&
		chat &&
		chat.agentId === profile.agentId &&
		chat.modelId === profile.modelId &&
		chat.zh === zh &&
		canResumeReadingChat(vault, chat.scopeId)
			? chat.scopeId
			: null,
	);
	const canSend = Boolean(preview && enoughPapers && profile && !working);
	const [kept, setKept] = useState(session?.kept ?? []);
	const token = useRef(0);
	const mounted = useRef(true);
	const activeRequest = useRef<AbortController | null>(null);
	const statusRef = useRef<HTMLDivElement>(null);
	const resultRef = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		if (result) resultRef.current?.scrollIntoView({ block: "start" });
	}, [result]);
	useLayoutEffect(() => {
		if (preview && (working || notice))
			statusRef.current?.scrollIntoView({ block: "nearest" });
	}, [preview, working, notice]);
	function stopAnalysis() {
		activeRequest.current?.abort();
		activeRequest.current = null;
		token.current++;
		setWorking(false);
		report(t("stopHint"));
	}
	// A registry refresh can replace the descriptor without changing the
	// recipient. Keep that run and any feedback already shown for it.
	const recipient = viaAgent ? profile.agentId : profile;
	const modelId = viaAgent ? profile.modelId : undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: only reset on recipient or language changes.
	useLayoutEffect(() => {
		if (activeRequest.current) stopAnalysis();
		else if (!offline && passages.length) report("");
	}, [recipient, modelId, zh]);
	useEffect(() => {
		cache?.({
			contextKey,
			initialQuestion,
			unavailable,
			question,
			pdf,
			includeOcr,
			hop,
			mode,
			passages,
			related,
			omitted,
			chat,
			result,
			kept,
		});
	}, [
		cache,
		contextKey,
		initialQuestion,
		unavailable,
		question,
		pdf,
		includeOcr,
		hop,
		mode,
		passages,
		related,
		omitted,
		chat,
		result,
		kept,
	]);
	// A StrictMode effect replay may follow a fast click. Suspend callbacks
	// while detached, but only invalidate a preview on an actual edit or stop.
	useLayoutEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			activeRequest.current?.abort();
		};
	}, []);
	function isCurrent(id: number) {
		return mounted.current && token.current === id;
	}
	function clear() {
		setChat(undefined);
		activeRequest.current?.abort();
		activeRequest.current = null;
		report("");
		setUnavailable([]);
		token.current++;
		setWorking(false);
		setResult(null);
		setPassages([]);
		setRelated(undefined);
		setOmitted([]);
		setKept([]);
	}
	function omit(ids: string[]) {
		if (working) return;
		setChat(undefined);
		setOmitted(ids);
		setResult(null);
		setKept([]);
		report("");
	}
	function toggle(id: string) {
		omit(
			omitted.includes(id)
				? omitted.filter((other) => other !== id)
				: [...omitted, id],
		);
	}
	async function prepare(alsoRelated = false) {
		clear();
		if (excerpt) {
			setPassages([excerpt]);
			return;
		}
		if (!offline && mode === "compare" && papers.length < 2) {
			report(t("needTwo"));
			return;
		}
		const id = token.current;
		setWorking(true);
		try {
			const all: Segment[] = [];
			const missingPapers: string[] = [];
			for (const p of papers) {
				const parts = await material(vault, p, library, pdf, includeOcr);
				if (!isCurrent(id)) return;
				if (!parts.length) missingPapers.push(p.id);
				all.push(...parts);
			}
			setUnavailable(missingPapers);
			if (!all.length) return;
			const missing = missingNamedTerms(all, question, scope);
			if (missing.length) {
				report(t("missingTerms", { terms: missing.join(", ") }));
				return;
			}
			const hits = offline
				? rank(all, question, hop, 10, true, scope)
				: readingPassages(all, papers, mode, question, scope);
			// Keep both lists so a broader query cannot hide the original matches.
			// Expanded words never enter the identifier check or the model prompt.
			const extra =
				alsoRelated && hints.length
					? rank(all, withHints, hop, 10, true, scope)
					: [];
			if (!hits.length && !extra.length) {
				report(t("noHits"));
				return;
			}
			setPassages(hits);
			if (alsoRelated && hints.length)
				setRelated({ active: extra.length > 0, hits: extra });
		} catch (e) {
			if (isCurrent(id)) report(errorText(e));
		} finally {
			if (isCurrent(id)) setWorking(false);
		}
	}
	async function analyze() {
		if (!canSend || !profile || activeRequest.current) return;
		const request = new AbortController();
		activeRequest.current = request;
		const id = ++token.current;
		report("");
		setWorking(true);
		function fail(message: string) {
			report(message);
			notifyError(feedback(message, t));
		}
		try {
			if (viaAgent) {
				const { agentId, modelId, name: agentName } = profile;
				const scopeId = await startReadingChat(
					{ vault, agentId, agentName, modelId, prompt: preview },
					requestText,
					request.signal,
				);
				if (!isCurrent(id)) return;
				if (!scopeId) return fail(t("readingChatUnavailable"));
				setChat({ scopeId, agentId, modelId, zh });
				return;
			}
			setKept([]);
			setResult(null);
			const answer = await complete(profile, preview, request.signal);
			if (!isCurrent(id)) return;
			try {
				setResult(verify(answer, chosen));
			} catch (error) {
				fail(t(isQuoteLengthError(error) ? "badQuoteLength" : "badFormat"));
			}
		} catch (e) {
			if (isCurrent(id)) fail(errorMessage(e, t("modelUnavailable")));
		} finally {
			if (activeRequest.current === request) activeRequest.current = null;
			if (isCurrent(id)) setWorking(false);
		}
	}
	function reference(s: Passage, quote = s.text) {
		const paper = papers.find((p) => p.id === s.paper);
		if (!paper) return null;
		const href = sourceLink(paper);
		const page = s.page;
		return (
			<div className="oa-line">
				<span className="oa-badge">{s.id}</span>
				{s.ocr && (
					<span className="oa-badge" title={t("ocrHint")}>
						OCR
					</span>
				)}
				<span className="min-w-0 flex-1 text-xs">{paper.title}</span>
				{page !== null ? (
					<Button
						disabled={!linked(paper, library)?.has_pdf}
						variant="outline"
						size="sm"
						onClick={() => open(paper, page, quote)}
					>
						PDF · {page}
					</Button>
				) : href ? (
					<Button
						variant="outline"
						size="sm"
						onClick={() => openExternalUrl(href)}
					>
						{t("abstract")}
					</Button>
				) : (
					<span>{t("abstract")}</span>
				)}
			</div>
		);
	}
	if (!papers.length) return <p className="oa-empty">{t("pick")}</p>;
	const status = working ? (
		<div ref={statusRef} role="status" className="oa-line scroll-mb-6">
			<Spinner aria-hidden="true" />
			<span className="flex-1">{t("loading")}</span>
			<Button
				size="sm"
				variant="outline"
				onClick={preview ? stopAnalysis : clear}
			>
				{t("discardResult")}
			</Button>
		</div>
	) : notice ? (
		<div
			ref={statusRef}
			className="oa-line oa-status scroll-mb-3"
			role="status"
		>
			<span className="flex-1">{feedback(notice, t)}</span>
			<Button size="sm" variant="ghost" onClick={() => report("")}>
				{t("dismiss")}
			</Button>
		</div>
	) : null;
	return (
		<div className="oa-stack">
			<section className="oa-card">
				<p>
					{t(excerpt ? "selectionHint" : offline ? "localHint" : "previewHint")}
				</p>
				{!offline && !profile && !passages.length && (
					<ReadingRecipient
						target={null}
						useAgent={models.useAgent}
						loading={models.loading}
					/>
				)}
				<fieldset disabled={working} className="grid gap-3">
					{!offline && !excerpt && !questionOnly && (
						<fieldset className="grid gap-2">
							<legend className="mb-2 font-semibold">{t("mode")}</legend>
							<div className="oa-line">
								{modes.map((m) => (
									<Button
										key={m}
										size="sm"
										aria-pressed={m === mode}
										variant={m === mode ? "default" : "outline"}
										onClick={() => {
											if (m === mode) return;
											clear();
											setMode(m);
										}}
									>
										{t(m === "review" ? "reviewMode" : m)}
									</Button>
								))}
							</div>
							<p aria-live="polite">
								{t(
									mode === "compare"
										? `domains.${domain.id}.compare`
										: `templateHint.${mode}`,
								)}
							</p>
						</fieldset>
					)}
					<textarea
						rows={2}
						maxLength={1000}
						value={question}
						aria-label={t(offline ? "evidence" : "question")}
						placeholder={t(
							offline ? "reader.searchHint" : `domains.${domain.id}.ask`,
						)}
						onChange={(e) => {
							clear();
							setQuestion(e.target.value);
						}}
					/>
					<div className="oa-line">
						{!excerpt && (
							<label className="oa-line">
								<input
									type="checkbox"
									checked={pdf}
									onChange={(e) => {
										clear();
										setPdf(e.target.checked);
										if (!e.target.checked) setIncludeOcr(false);
									}}
								/>
								{t("pdf")}
							</label>
						)}
						{!excerpt && pdf && (
							<label className="oa-line" title={t("ocrHint")}>
								<input
									type="checkbox"
									checked={includeOcr}
									onChange={(e) => {
										clear();
										setIncludeOcr(e.target.checked);
									}}
								/>
								{t("includeOcr")}
							</label>
						)}
						{offline && (
							<label className="oa-line">
								<input
									type="checkbox"
									checked={hop}
									onChange={(e) => {
										clear();
										setHop(e.target.checked);
									}}
								/>
								{t("hop")}
							</label>
						)}
						<Button
							className="ml-auto"
							disabled={(offline || mode === "question") && !question.trim()}
							onClick={() => void prepare()}
						>
							{t(offline ? "retrieve" : "preview")}
						</Button>
					</div>
					{hints.length > 0 && (
						<div className="grid gap-2 border-t pt-2">
							<div className="oa-line">
								{related ? (
									<>
										<Button
											size="sm"
											variant={related.active ? "outline" : "default"}
											aria-pressed={!related.active}
											onClick={() => setRelated({ ...related, active: false })}
										>
											{t("originalSearch")} · {passages.length}
										</Button>
										<Button
											size="sm"
											variant={related.active ? "default" : "outline"}
											aria-pressed={related.active}
											onClick={() => setRelated({ ...related, active: true })}
										>
											{t("relatedSearch")} · {related.hits.length}
										</Button>
									</>
								) : (
									<Button
										size="sm"
										variant="outline"
										onClick={() => void prepare(true)}
									>
										{t("tryRelated")}
									</Button>
								)}
								<p>{t("relatedHint")}</p>
							</div>
							<div className="select-text text-xs leading-relaxed">
								{hints.join(" · ")}
							</div>
						</div>
					)}
				</fieldset>
				{!preview && status}
			</section>
			{unavailable.length > 0 && (
				<div className="oa-status" role="status">
					{papers
						.filter((p) => unavailable.includes(p.id))
						.map((p) => (
							<strong className="block" key={p.id}>
								{p.title}
							</strong>
						))}
					{t("missing")}
				</div>
			)}
			{related && !visible.length && (
				<p className="oa-status">{t("emptySearch")}</p>
			)}
			{includeOcr && <p className="oa-status">{t("ocrHint")}</p>}
			{pdf &&
				papers.map(
					(p) =>
						linked(p, library)?.has_pdf &&
						visible.some((s) => s.paper === p.id && s.page === null) && (
							<p key={p.id} className="oa-status">
								{p.title} · {t("abstractFallback")}
							</p>
						),
				)}
			{!offline && passages.length > 0 && (
				<section className="oa-card">
					<ReadingRecipient
						target={profile}
						useAgent={models.useAgent}
						loading={models.loading}
					/>
					{(passages.length > 1 || papers.length > 1) && (
						<fieldset disabled={working} className="grid gap-2">
							<legend className="mb-2 font-semibold">
								{t("selectedPassages", {
									chosen: chosen.length,
									total: passages.length,
								})}
							</legend>
							<div className="oa-line">
								{compact.length > 0 && (
									<Button
										size="sm"
										variant="outline"
										onClick={() => omit(compact)}
									>
										{t("firstThree")}
									</Button>
								)}
								<Button
									size="sm"
									variant="outline"
									disabled={omitted.length === 0}
									onClick={() => omit([])}
								>
									{t("allPassages")}
								</Button>
								<Button
									size="sm"
									variant="outline"
									disabled={!chosen.length}
									onClick={() => omit(passages.map((s) => s.id))}
								>
									{t("noPassages")}
								</Button>
							</div>
							<PassagePicker
								papers={papers}
								passages={passages}
								omitted={omitted}
								toggle={toggle}
							/>
							<small>{t(viaAgent ? "chatPassageHint" : "passageHint")}</small>
						</fieldset>
					)}
					{papers.length > 1 && (
						<div className="oa-coverage" data-partial={partial} role="status">
							<strong>
								{t("papersIncluded", { included, total: papers.length })}
							</strong>
							{partial && <p>{t("partialPapers")}</p>}
						</div>
					)}
					{!enoughPapers && <p className="oa-status">{t("compareMinimum")}</p>}
					{absent.length > 0 && (
						<p className="oa-status">
							{t("absentInPreview", { terms: absent.join(", ") })}
						</p>
					)}
					{preview && <p>{t(viaAgent ? "readingChatPrivacy" : "privacy")}</p>}
					{preview && (
						<details>
							<summary>
								{t("preview")} ({preview.length})
							</summary>
							<pre className="oa-pre">{preview}</pre>
						</details>
					)}
					{profile && (
						<Button
							className="h-auto min-h-8 whitespace-normal"
							disabled={!canSend}
							onClick={() =>
								chatId ? resumeReadingChat(vault, chatId) : void analyze()
							}
						>
							{chatId
								? t("resumeReadingChat")
								: partial && enoughPapers
									? t("sendPartial", { included, total: papers.length })
									: t("send")}
						</Button>
					)}
					{chatId && (
						<Button
							variant="outline"
							disabled={!canSend}
							onClick={() => void analyze()}
						>
							{t("newReadingChat")}
						</Button>
					)}
					{preview && status}
				</section>
			)}
			{result && (
				<div ref={resultRef} className="scroll-mt-3">
					<Findings
						result={result}
						papers={papers}
						library={library}
						selected={kept}
						onSelect={setKept}
						reference={reference}
						busy={busy}
						append={append}
						report={report}
					/>
				</div>
			)}
			{!excerpt &&
				visible.map((s) => {
					const quote = offline
						? focusedExcerpt(s, focusQuery, true, scope)
						: s.text;
					const start = s.text.indexOf(quote);
					const paper = papers.find((p) => p.id === s.paper);
					const libraryId =
						paper && s.page !== null ? linked(paper, library)?.id : undefined;
					const pinned = paper?.evidence?.some(
						(e) =>
							!e.claim &&
							e.quote === quote &&
							e.page === s.page &&
							e.libraryId === libraryId,
					);
					return (
						<article key={s.id} className="oa-card">
							{reference(s, quote)}
							<div className="oa-line">
								{!offline && (passages.length > 1 || papers.length > 1) && (
									<label className="oa-line">
										<input
											type="checkbox"
											checked={!omitted.includes(s.id)}
											disabled={working}
											onChange={() => toggle(s.id)}
										/>
										{t("includePassage", { id: s.id })}
									</label>
								)}
								{s.counter && <span className="oa-badge">{t("counter")}</span>}
								{s.expanded && (
									<span className="oa-badge">{t("expanded")}</span>
								)}
								{offline && (
									<Button
										disabled={busy || pinned}
										variant="outline"
										size="sm"
										onClick={() =>
											void append([
												{ paper: s.paper, page: s.page, quote, ocr: s.ocr },
											])
										}
									>
										{t(
											pinned
												? "saved"
												: quote === s.text
													? "pin"
													: "pinSentence",
										)}
									</Button>
								)}
							</div>
							<div className="select-text leading-relaxed">
								{quote === s.text ? (
									s.text
								) : (
									<>
										{s.text.slice(0, start)}
										<mark className="rounded-sm bg-amber-200 text-stone-950">
											{quote}
										</mark>
										{s.text.slice(start + quote.length)}
									</>
								)}
							</div>
						</article>
					);
				})}
		</div>
	);
}

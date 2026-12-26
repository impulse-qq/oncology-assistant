import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/core/error";
import {
	complete,
	exportText,
	material,
	type Profile,
} from "@/lib/paper/oncology/api";
import {
	type Analysis,
	compactOmissions,
	focusedExcerpt,
	missingNamedTerms,
	notes,
	type Passage,
	prompt,
	type ReadingMode,
	rank,
	readingPassages,
	type Segment,
	verify,
} from "@/lib/paper/oncology/evidence";
import { inlineText } from "@/lib/paper/oncology/markdown";
import { relatedTerms } from "@/lib/paper/oncology/related";
import { linked, type Paper, sourceLink } from "@/lib/paper/oncology/workspace";
import type { PaperLibraryRow } from "@/lib/paper/types";
import { openExternalUrl } from "@/lib/platform/open-external";

const modes = ["clinical", "basic", "review", "compare", "question"] as const;
export type Entry = Pick<Passage, "paper" | "page" | "ocr"> & {
	quote: string;
	claim?: string;
};
export type ReviewSession = {
	contextKey: string;
	question: string;
	pdf: boolean;
	includeOcr: boolean;
	hop: boolean;
	mode: ReadingMode;
	passages: Passage[];
	related?: { active: boolean; hits: Passage[] };
	omitted: string[];
	result: Analysis | null;
	saved: boolean;
};

export function EvidencePanel({
	vault,
	contextKey,
	excerpt,
	session,
	cache,
	offline,
	papers,
	library,
	profile,
	append,
	open,
	busy,
	report,
}: {
	vault: string;
	contextKey: string;
	excerpt?: Passage;
	session?: ReviewSession;
	cache?: (state: ReviewSession) => void;
	offline: boolean;
	papers: Paper[];
	library: PaperLibraryRow[];
	profile: Profile;
	append: (entries: Entry[]) => Promise<boolean>;
	open: (p: Paper, page: number, quote: string) => void;
	busy: boolean;
	report: (msg: string) => void;
}) {
	const { t, i18n } = useTranslation("oncology");
	const zh = i18n.language.startsWith("zh");
	const [question, setQuestion] = useState(session?.question ?? "");
	const [pdf, setPdf] = useState(session?.pdf ?? true);
	const [includeOcr, setIncludeOcr] = useState(session?.includeOcr ?? false);
	const [hop, setHop] = useState(session?.hop ?? false);
	const [mode, setMode] = useState<ReadingMode>(
		excerpt
			? "question"
			: (session?.mode ?? (papers.length > 1 ? "compare" : "clinical")),
	);
	const [passages, setPassages] = useState<Passage[]>(session?.passages ?? []);
	const [related, setRelated] = useState(session?.related);
	const hints = offline && !excerpt ? relatedTerms(question) : [];
	const withHints = [question, ...hints].join(" ");
	const visible = offline && related?.active ? related.hits : passages;
	const focusQuery = offline && related?.active ? withHints : question;
	const [omitted, setOmitted] = useState(session?.omitted ?? []);
	const chosen = offline ? [] : passages.filter((s) => !omitted.includes(s.id));
	const compact = offline ? [] : compactOmissions(passages);
	const preview = chosen.length
		? prompt(papers, chosen, mode, question, zh)
		: "";
	const enoughPapers =
		mode !== "compare" || new Set(chosen.map((s) => s.paper)).size >= 2;
	const absent =
		!excerpt && chosen.length ? missingNamedTerms(chosen, question) : [];
	const [result, setResult] = useState<Analysis | null>(
		session?.result ?? null,
	);
	const [working, setWorking] = useState(false);
	const [saved, setSaved] = useState(session?.saved ?? false);
	const token = useRef(0);
	useEffect(() => {
		cache?.({
			contextKey,
			question,
			pdf,
			includeOcr,
			hop,
			mode,
			passages,
			related,
			omitted,
			result,
			saved,
		});
	}, [
		cache,
		contextKey,
		question,
		pdf,
		includeOcr,
		hop,
		mode,
		passages,
		related,
		omitted,
		result,
		saved,
	]);
	useEffect(
		() => () => {
			token.current++;
		},
		[],
	);
	function clear() {
		token.current++;
		setWorking(false);
		setResult(null);
		setPassages([]);
		setRelated(undefined);
		setOmitted([]);
		setSaved(false);
	}
	function omit(ids: string[]) {
		if (working) return;
		setOmitted(ids);
		setResult(null);
		setSaved(false);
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
		report("");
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
			for (const p of papers) {
				const parts = await material(vault, p, library, pdf, includeOcr);
				if (token.current !== id) return;
				if (!parts.length) {
					report(`${p.title} · ${t("missing")}`);
					return;
				}
				all.push(...parts);
			}
			const missing = missingNamedTerms(all, question);
			if (missing.length) {
				report(t("missingTerms", { terms: missing.join(", ") }));
				return;
			}
			const hits = offline
				? rank(all, question, hop)
				: readingPassages(all, papers, mode, question);
			// Keep both lists so a broader query cannot hide the original matches.
			// Expanded words never enter the identifier check or the model prompt.
			const extra =
				alsoRelated && hints.length ? rank(all, withHints, hop) : [];
			if (!hits.length && !extra.length) {
				report(t("noHits"));
				return;
			}
			setPassages(hits);
			if (alsoRelated && hints.length)
				setRelated({ active: extra.length > 0, hits: extra });
		} catch (e) {
			if (token.current === id) report(errorText(e));
		} finally {
			if (token.current === id) setWorking(false);
		}
	}
	async function analyze() {
		if (!preview || !enoughPapers || working) return;
		if (!profile.base || !profile.model) {
			report(t("needModel"));
			return;
		}
		const id = ++token.current;
		report("");
		setWorking(true);
		setSaved(false);
		setResult(null);
		try {
			const answer = await complete(profile, preview);
			if (id !== token.current) return;
			try {
				setResult(verify(answer, chosen));
			} catch {
				report(t("badFormat"));
			}
		} catch (e) {
			if (id === token.current) report(errorText(e));
		} finally {
			if (id === token.current) setWorking(false);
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
	return (
		<div className="oa-stack">
			<section className="oa-card">
				<p>{t(excerpt ? "selectionHint" : "localHint")}</p>
				<fieldset disabled={working} className="grid gap-3">
					{!offline && !excerpt && (
						<div className="oa-line">
							{modes.map((m) => (
								<Button
									key={m}
									size="sm"
									variant={m === mode ? "default" : "outline"}
									onClick={() => {
										clear();
										setMode(m);
									}}
								>
									{t(m === "review" ? "reviewMode" : m)}
								</Button>
							))}
						</div>
					)}
					<textarea
						rows={2}
						maxLength={1000}
						value={question}
						aria-label={t("question")}
						placeholder={t("ask")}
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
				{working && (
					<div role="status" className="oa-line">
						{t("loading")}
						<Button
							size="sm"
							variant="outline"
							onClick={() => {
								if (preview) report(t("stopHint"));
								clear();
							}}
						>
							{t("discardResult")}
						</Button>
					</div>
				)}
			</section>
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
					<h3>
						{profile.model || t("needModel")} · {profile.base}
					</h3>
					{passages.length > 1 && (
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
							<div className="oa-line">
								{passages.map((s) => (
									<Button
										key={s.id}
										variant={omitted.includes(s.id) ? "outline" : "default"}
										size="sm"
										aria-pressed={!omitted.includes(s.id)}
										title={s.text.slice(0, 180)}
										onClick={() => toggle(s.id)}
									>
										{s.id}
									</Button>
								))}
							</div>
							<small>{t("passageHint")}</small>
						</fieldset>
					)}
					{!enoughPapers && <p className="oa-status">{t("compareMinimum")}</p>}
					{absent.length > 0 && (
						<p className="oa-status">
							{t("absentInPreview", { terms: absent.join(", ") })}
						</p>
					)}
					{preview && <p>{t("privacy")}</p>}
					{preview && (
						<details>
							<summary>
								{t("preview")} ({preview.length})
							</summary>
							<pre className="oa-pre">{preview}</pre>
						</details>
					)}
					<Button
						disabled={working || !preview || !enoughPapers}
						onClick={() => void analyze()}
					>
						{t("send")}
					</Button>
				</section>
			)}
			{result && (
				<section className="oa-card">
					<h3>{t("findings")}</h3>
					<p>{t("warning")}</p>
					{!result.accepted.length && <p>{t("noFinding")}</p>}
					{result.rejected > 0 && (
						<strong role="alert">
							{t("rejected")} · {result.rejected}
						</strong>
					)}
					{result.accepted.map((f) => (
						<div className="border-t pt-3" key={f.source + f.claim}>
							<strong>{f.claim}</strong>
							<blockquote className="my-2 select-text border-l-2 pl-3">
								{f.quote}
							</blockquote>
							{reference(f.passage, f.quote)}
						</div>
					))}
					{result.gaps.length > 0 && (
						<div>
							<strong>{t("gaps")}</strong>
							{result.gaps.map((g) => (
								<p key={g}>{g}</p>
							))}
						</div>
					)}
					{result.accepted.length > 0 && (
						<div className="oa-line">
							<Button
								disabled={saved || busy}
								onClick={async () => {
									if (
										await append(
											result.accepted.map((f) => ({
												paper: f.passage.paper,
												page: f.passage.page,
												ocr: f.passage.ocr,
												claim: f.claim,
												quote: f.quote,
											})),
										)
									)
										setSaved(true);
								}}
							>
								{t(saved ? "saved" : "append")}
							</Button>
							<Button
								variant="outline"
								onClick={() =>
									void exportText(
										"oncology-review",
										"md",
										[
											t("warning"),
											...papers
												.filter((p) => chosen.some((s) => s.paper === p.id))
												.map(
													(p) =>
														"## " +
														inlineText(p.title) +
														"\n" +
														sourceLink(p) +
														"\n" +
														notes(result, p, zh),
												),
											t("gaps"),
											...result.gaps.map(inlineText),
										].join("\n\n"),
									).catch((e) => report(errorText(e)))
								}
							>
								{t("export")}
							</Button>
						</div>
					)}
				</section>
			)}
			{!excerpt &&
				visible.map((s) => {
					const quote = offline ? focusedExcerpt(s, focusQuery) : s.text;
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
								{!offline && passages.length > 1 && (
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

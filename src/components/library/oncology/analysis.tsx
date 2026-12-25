import { useRef, useState } from "react";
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
	notes,
	type Passage,
	prompt,
	type ReadingMode,
	rank,
	readingPassages,
	type Segment,
	verify,
} from "@/lib/paper/oncology/evidence";
import { linked, type Paper, sourceLink } from "@/lib/paper/oncology/workspace";
import type { PaperLibraryRow } from "@/lib/paper/types";
import { openExternalUrl } from "@/lib/platform/open-external";

const modes = ["clinical", "basic", "review", "compare", "question"] as const;
export function EvidencePanel({
	vault,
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
	offline: boolean;
	papers: Paper[];
	library: PaperLibraryRow[];
	profile: Profile;
	append: (result: Analysis) => Promise<boolean>;
	open: (p: Paper, page: number) => void;
	busy: boolean;
	report: (msg: string) => void;
}) {
	const { t, i18n } = useTranslation("oncology");
	const zh = i18n.language.startsWith("zh");
	const [question, setQuestion] = useState("");
	const [pdf, setPdf] = useState(true);
	const [hop, setHop] = useState(true);
	const [mode, setMode] = useState<ReadingMode>(
		papers.length > 1 ? "compare" : "clinical",
	);
	const [passages, setPassages] = useState<Passage[]>([]);
	const [preview, setPreview] = useState("");
	const [result, setResult] = useState<Analysis | null>(null);
	const [working, setWorking] = useState(false);
	const [saved, setSaved] = useState(false);
	const token = useRef(0);
	function clear() {
		token.current++;
		setWorking(false);
		setResult(null);
		setPassages([]);
		setPreview("");
		setSaved(false);
	}
	async function prepare() {
		clear();
		report("");
		if (!offline && mode === "compare" && papers.length < 2) {
			report(t("needTwo"));
			return;
		}
		const id = token.current;
		setWorking(true);
		try {
			const all: Segment[] = [];
			for (const p of papers) {
				const parts = await material(vault, p, library, pdf);
				if (token.current !== id) return;
				if (!parts.length) {
					report(`${p.title} · ${t("missing")}`);
					return;
				}
				all.push(...parts);
			}
			const hits = offline
				? rank(all, question, hop)
				: readingPassages(all, papers, mode, question);
			if (!hits.length) {
				report(t("noHits"));
				return;
			}
			setPassages(hits);
			if (!offline) setPreview(prompt(papers, hits, mode, question, zh));
		} catch (e) {
			if (token.current === id) report(errorText(e));
		} finally {
			if (token.current === id) setWorking(false);
		}
	}
	async function analyze() {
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
				setResult(verify(answer, passages));
			} catch {
				report(t("badFormat"));
			}
		} catch (e) {
			if (id === token.current) report(errorText(e));
		} finally {
			if (id === token.current) setWorking(false);
		}
	}
	function reference(s: Passage) {
		const paper = papers.find((p) => p.id === s.paper);
		if (!paper) return null;
		const href = sourceLink(paper);
		const page = s.page;
		return (
			<div className="oa-line">
				<span className="oa-badge">{s.id}</span>
				<span className="min-w-0 flex-1 text-xs">{paper.title}</span>
				{page !== null && linked(paper, library) ? (
					<Button variant="outline" size="sm" onClick={() => open(paper, page)}>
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
				<p>{t("localHint")}</p>
				<fieldset disabled={working} className="grid gap-3">
					{!offline && (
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
						<label className="oa-line">
							<input
								type="checkbox"
								checked={pdf}
								onChange={(e) => {
									clear();
									setPdf(e.target.checked);
								}}
							/>
							{t("pdf")}
						</label>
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
				</fieldset>
				{working && (
					<div role="status" className="oa-line">
						{t("loading")}
						<Button size="sm" variant="outline" onClick={clear}>
							{t("cancel")}
						</Button>
					</div>
				)}
			</section>
			{preview && (
				<section className="oa-card">
					<h3>
						{profile.model || t("needModel")} · {profile.base}
					</h3>
					<p>{t("privacy")}</p>
					<details>
						<summary>
							{t("preview")} ({preview.length})
						</summary>
						<pre className="oa-pre">{preview}</pre>
					</details>
					<Button disabled={working} onClick={() => void analyze()}>
						{t("send")}
					</Button>
				</section>
			)}
			{result && (
				<section className="oa-card">
					<h3>{t("findings")}</h3>
					<p>{t("warning")}</p>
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
							{reference(f.passage)}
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
									if (await append(result)) setSaved(true);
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
											...papers.map(
												(p) =>
													"## " +
													p.title +
													"\n" +
													sourceLink(p) +
													"\n" +
													notes(result, p, zh),
											),
											t("gaps"),
											...result.gaps,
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
			{passages.map((s) => (
				<article key={s.id} className="oa-card">
					{reference(s)}
					<div className="oa-line">
						{s.counter && <span className="oa-badge">{t("counter")}</span>}
						{s.expanded && <span className="oa-badge">{t("expanded")}</span>}
					</div>
					<div className="select-text leading-relaxed">{s.text}</div>
				</article>
			))}
		</div>
	);
}

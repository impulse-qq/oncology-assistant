import { Bookmark, Check, ExternalLink, Search, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/core/error";
import { matchesVault } from "@/lib/core/path";
import { normalizeArxivId } from "@/lib/paper/arxiv";
import { enqueueLookup } from "@/lib/paper/import-actions";
import { refreshLibrary } from "@/lib/paper/library-store";
import {
	previewText,
	searchLibrary,
} from "@/lib/paper/oncology/dialogue/recall";
import { buildShelf } from "@/lib/paper/oncology/dialogue/shelf";
import { revise } from "@/lib/paper/oncology/knowledge/state";
import type { PaperLibraryRow } from "@/lib/paper/types";
import { notifyError, notifySuccess } from "@/lib/platform/notify";
import { openExternalUrl } from "@/lib/platform/open-external";
import { PLAZA_SOURCES } from "@/lib/plaza/sources";
import { getVaultPath } from "@/lib/vault/store";
import { openTab } from "@/lib/workspace/navigation";
import { usePaperDomain } from "./domain-context";
import type { WorkProps } from "./knowledge/common";

type Hit = { row: PaperLibraryRow; excerpt: string };
const chunk = 20;

export function LocalDiscovery({
	vault,
	library,
	state,
	busy,
	run,
	card,
	showLibrary,
	demo,
}: WorkProps & {
	vault: string;
	library: PaperLibraryRow[];
	card: (row: PaperLibraryRow) => ReactNode;
	showLibrary: () => void;
	demo: ReactNode;
}) {
	const { t } = useTranslation("oncology");
	const { domain, scope } = usePaperDomain();
	const [input, setInput] = useState("");
	const [query, search] = useState("");
	const [results, setResults] = useState<Hit[]>();
	const [limit, setLimit] = useState(chunk);
	const [importing, setImporting] = useState(false);
	const watches = state.research?.watches ?? [];
	const term = input.trim();
	const saved = watches.includes(term);
	const arxiv = normalizeArxivId(term);
	function find(value: string) {
		setInput(value);
		search(value.trim());
		setLimit(chunk);
	}
	useEffect(() => {
		if (!query) return;
		const controller = new AbortController();
		const { signal } = controller;
		setResults(undefined);
		const catalog = buildShelf(state, library).articles.filter((a) => a.row);
		void searchLibrary(
			catalog,
			query,
			{ ...scope, personal: false, expand: true },
			signal,
		)
			.then((result) => {
				if (!result || signal.aborted) return;
				setResults(
					result.hits.flatMap(({ article, lead }) =>
						article.row
							? [
									{
										row: article.row,
										excerpt:
											lead.field === "abstract"
												? previewText(lead.text, lead.words)
												: "",
									},
								]
							: [],
					),
				);
			})
			.catch((error) => {
				if (!signal.aborted) {
					setResults([]);
					notifyError(errorText(error));
				}
			});
		return () => controller.abort();
	}, [query, scope, state, library]);
	function watch(value: string, remove = false) {
		void run((s) =>
			revise(s, (d) => {
				const previous = d.watches ?? [];
				const next = previous.filter((item) => item !== value);
				return { ...d, watches: remove ? next : [value, ...next] };
			}),
		);
	}
	async function importArxiv(id: string) {
		if (!matchesVault(vault, getVaultPath())) return;
		setImporting(true);
		try {
			const queued = await enqueueLookup([`https://arxiv.org/abs/${id}`], {
				parentDir: "papers",
			});
			if (queued.jobIds.length) notifySuccess(t("queued"));
			await queued.settled;
			if (matchesVault(vault, getVaultPath())) await refreshLibrary();
		} catch (error) {
			notifyError(errorText(error));
		} finally {
			setImporting(false);
		}
	}
	return (
		<>
			<section className="oa-card">
				<h3>{t("domains.local")}</h3>
				<p>{t("domains.localHint")}</p>
				<form
					className="oa-line"
					onSubmit={(event) => {
						event.preventDefault();
						find(input);
					}}
				>
					<input
						type="search"
						maxLength={500}
						className="min-w-40 flex-1"
						value={input}
						aria-label={t("domains.query")}
						placeholder={t("domains.query")}
						onChange={(event) => setInput(event.target.value)}
					/>
					<Button type="submit" disabled={!term}>
						<Search />
						{t("domains.find")}
					</Button>
					<Button
						type="button"
						variant="outline"
						disabled={busy || !term || saved || watches.length >= 100}
						onClick={() => watch(term)}
					>
						{saved ? <Check /> : <Bookmark />}
						{t(saved ? "domains.saved" : "domains.watch")}
					</Button>
				</form>
				<div className="oa-line">
					{domain.examples.map((example) => (
						<Button
							size="sm"
							key={example}
							variant="ghost"
							onClick={() => find(example)}
						>
							{example}
						</Button>
					))}
				</div>
				{watches.length > 0 && (
					<div className="oa-line border-t pt-2">
						{watches.map((value) => (
							<span
								key={value}
								className="inline-flex max-w-full items-center rounded-md bg-muted"
							>
								<Button
									size="sm"
									variant="ghost"
									className="min-w-0"
									onClick={() => find(value)}
								>
									<span className="truncate">{value}</span>
								</Button>
								<Button
									size="icon-xs"
									variant="ghost"
									aria-label={`${t("remove")} ${value}`}
									disabled={busy}
									onClick={() => watch(value, true)}
								>
									<X />
								</Button>
							</span>
						))}
					</div>
				)}
			</section>
			<section className="oa-card">
				<h3>{t("domains.online")}</h3>
				<div className="oa-line">
					{arxiv ? (
						<Button
							disabled={importing}
							variant="outline"
							onClick={() => void importArxiv(arxiv)}
						>
							{t("domains.import", { id: arxiv })}
						</Button>
					) : (
						<Button
							size="sm"
							variant="outline"
							disabled={!term}
							onClick={() =>
								openExternalUrl(
									"https://arxiv.org/search/?searchtype=all&query=" +
										encodeURIComponent(term),
								)
							}
						>
							{t("domains.arxiv")}
							<ExternalLink />
						</Button>
					)}
					{PLAZA_SOURCES.filter(
						(source) =>
							source.id === "arxiv-rec" ||
							(domain.id === "ai-llm" && source.id === "huggingface"),
					).map((source) => (
						<Button
							key={source.id}
							size="sm"
							variant="outline"
							onClick={() => openTab(source.path)}
						>
							{source.label}
						</Button>
					))}
				</div>
				<p>{t("domains.onlineHint")}</p>
			</section>
			{query && (
				<p className="break-words" role="status">
					{results
						? t("domains.results", { count: results.length, query })
						: t("loading")}
				</p>
			)}
			{query &&
				results?.slice(0, limit).map(({ row, excerpt }) => (
					<div key={row.id}>
						{card(row)}
						{excerpt && (
							<p className="px-2 text-sm text-muted-foreground">{excerpt}</p>
						)}
					</div>
				))}
			{results && results.length > limit && (
				<Button variant="outline" onClick={() => setLimit(limit + chunk)}>
					+ {chunk}
				</Button>
			)}
			{!query && demo && (
				<section className="oa-card">
					<h3>{t("domains.try")}</h3>
					<p>{t("domains.demoHint")}</p>
					<div className="oa-line">
						{demo}
						<Button variant="ghost" onClick={showLibrary}>
							{t("library")}
						</Button>
					</div>
				</section>
			)}
			{(query || !demo) && (!library.length || !results?.length) && (
				<Button variant="outline" onClick={showLibrary}>
					{t("library")}
				</Button>
			)}
		</>
	);
}

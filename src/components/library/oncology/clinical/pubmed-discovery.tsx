import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
	type Paper,
	replayBatch,
	type Topic,
	type Workspace,
} from "@/lib/paper/oncology/workspace";
import { openExternalUrl } from "@/lib/platform/open-external";
import { usePaperDomain } from "../domain-context";
import { feedback } from "../feedback";
import type { WorkProps } from "../knowledge/common";

const filters = ["all", "unread", "queue", "read"] as const;
const chunk = 25;
export function PubmedDiscovery({
	state,
	busy,
	run,
	searching,
	refresh,
	failures,
	paperCard,
}: WorkProps & {
	searching: Topic | null;
	refresh: (topic: Topic) => Promise<void>;
	failures: ReadonlyMap<string, string>;
	paperCard: (p: Paper) => ReactNode;
}) {
	const { t } = useTranslation("oncology");
	const {
		domain: { examples },
	} = usePaperDomain();
	const papers = state.papers;
	const [confirmRemove, setConfirmRemove] = useState("");
	const [query, setQuery] = useState("");
	const [days, setDays] = useState(7);
	const [topic, setTopic] = useState("");
	const [batch, setBatch] = useState<Workspace["runs"][number]>();
	const [filter, setFilter] = useState("");
	const [stage, setStage] = useState<(typeof filters)[number]>("all");
	const [limit, setLimit] = useState(chunk);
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
	const list = batch ? replayBatch(papers, batch.ids) : papers;
	const search = filter.trim().toLowerCase();
	const results = list.filter(
		(p) =>
			(batch || (topic ? p.topics.includes(topic) : !!p.pmid)) &&
			(stage === "all" || p.stage === (stage === "unread" ? "new" : stage)) &&
			[p.title, p.journal, p.doi, p.pmid].some((v) =>
				v?.toLowerCase().includes(search),
			),
	);
	const latest = batch ?? state?.runs.find((r) => !topic || r.topic === topic);

	return (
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
							<span className="block font-medium">{item.query}</span>
							<small>
								{item.days} {t("days")} · {item.last || "—"}{" "}
								{!item.enabled && ` · ${t("paused")}`}
							</small>
							{failures.has(item.id) && (
								<span role="alert" className="block text-xs text-destructive">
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
										x.id === item.id ? { ...x, enabled: !x.enabled } : x,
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
												topics: s.topics.filter((x) => x.id !== item.id),
												papers: s.papers.map((p) => ({
													...p,
													topics: p.topics.filter((id) => id !== item.id),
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
							{t("found")} {latest.total} · {t("returned")} {latest.returned} ·{" "}
							{t("added")} {latest.added}
						</span>
						{latest.returned < latest.total && <strong>{t("partial")}</strong>}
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
											{r.start} – {r.end} · {r.returned}/{r.total} · {r.query}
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

			<input
				type="search"
				className="w-full"
				aria-label={t("filter")}
				placeholder={t("filter")}
				value={filter}
				onChange={(event) => {
					setFilter(event.target.value);
					setLimit(chunk);
				}}
			/>
			{results.slice(0, limit).map(paperCard)}
			{!results.length && <p className="oa-empty">{t("empty")}</p>}
			{results.length > limit && (
				<Button variant="outline" onClick={() => setLimit(limit + chunk)}>
					+ {chunk}
				</Button>
			)}
		</>
	);
}

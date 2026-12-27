import { BookOpenCheck, FileJson2, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { lookupIndexes, selectDirectory } from "@/lib/paper/oncology/api";
import { catalogDiff } from "@/lib/paper/oncology/knowledge/catalog-diff";
import {
	installCatalog,
	pmidSchema,
	type Snapshot,
	updateIndexes,
} from "@/lib/paper/oncology/knowledge/directory";
import { revise } from "@/lib/paper/oncology/knowledge/state";
import { notifyError } from "@/lib/platform/notify";
import { useLinks, type ViewProps } from "./common";

export function CatalogInfo({
	snapshot,
	historical = false,
}: {
	snapshot: Snapshot;
	historical?: boolean;
}) {
	const t = useLinks();
	const { directory: d, digest, signature } = snapshot;
	return (
		<div className="oa-stack">
			<b>{t("snapshot", { day: d.date_utc })}</b>
			<div>
				{t("count", {
					studies: d.studies.length,
					registry: d.registry.length,
					index: d.index.length,
				})}
			</div>
			{d.format === "trial-directory/example-v1" && <p>{t("researchOnly")}</p>}
			{signature ? (
				<p>
					{t(historical ? "priorSignature" : "signed")} · v
					{signature.manifest.release} · {signature.manifest.scope} ·{" "}
					{signature.manifest.license}
				</p>
			) : (
				<p>{t("unsigned")}</p>
			)}
			<details>
				<summary>{t("source")}</summary>
				<div>
					SHA-256 · <code>{digest}</code>
				</div>
				{[...d.sources.registry, d.sources.index].map((url) => (
					<p key={url}>{url}</p>
				))}
			</details>
		</div>
	);
}

export function CatalogPreview({
	snapshot,
	previous,
	shelf,
	state,
}: { snapshot: Snapshot; previous?: Snapshot } & Pick<
	ViewProps,
	"shelf" | "state"
>) {
	const t = useLinks();
	const diff = useMemo(
		() =>
			previous &&
			catalogDiff(previous, snapshot, shelf, state.notebook?.questions ?? []),
		[previous, snapshot, shelf, state.notebook?.questions],
	);
	const revoked =
		previous && snapshot.signature?.manifest.revoked.includes(previous.digest);
	return (
		<>
			<CatalogInfo snapshot={snapshot} />
			{revoked && <p role="status">{t("revoked")}</p>}
			{diff && (
				<div className="oa-stack">
					<b>
						{t("diff", { m: diff.studies, n: diff.added, r: diff.removed })}
					</b>
					{(!!diff.local || !!diff.questions.length) && (
						<details>
							<summary>
								{t("possible", { n: diff.local, m: diff.questions.length })}
							</summary>
							<p>{t("diffHint")}</p>
							{diff.examples.map((r) => (
								<div key={[r.study, r.pmid, r.role, r.added].join("/")}>
									{t(r.added ? "plus" : "minus")} · {r.study} · PMID {r.pmid} ·{" "}
									{r.role === "index" ? "PubMed" : r.role}
								</div>
							))}
							{diff.questions.slice(0, 12).map((q) => (
								<p key={q.id}>{q.text}</p>
							))}
						</details>
					)}
				</div>
			)}
		</>
	);
}
export function Directory({
	state,
	run,
	busy,
	today,
	shelf,
	current,
}: ViewProps) {
	const t = useLinks();
	const [pending, setPending] = useState<Snapshot>();
	const [removing, setRemoving] = useState(false);
	const [waiting, setWaiting] = useState(false);
	const [query, setQuery] = useState("");
	const [picked, select] = useState<string[]>([]);
	const [limit, setLimit] = useState(20);
	const [message, setMessage] = useState("");
	const active = useRef(false);
	useEffect(() => {
		active.current = true;
		return () => {
			active.current = false;
		};
	}, []);
	const activeCatalog = state.research?.catalog;
	const signed = activeCatalog?.signature;
	const historical =
		!!signed &&
		(!!state.research?.restored ||
			!state.research?.releases?.some(
				(r) =>
					r.authority === signed.authority &&
					r.manifest.sha256 === activeCatalog.digest,
			));
	const index = new Map(state.research?.indexes?.map((row) => [row.pmid, row]));
	const papers = new Map<string, string>();
	for (const a of shelf.articles) {
		const id = a.ref.pmid || a.paper?.pmid;
		if (id && pmidSchema.safeParse(id).success) papers.set(id, a.ref.title);
	}
	const entries = [...papers.entries()].filter(
		([id, title]) =>
			id.includes(query.trim()) ||
			title.toLowerCase().includes(query.toLowerCase().trim()),
	);

	async function perform(task: () => Promise<void>) {
		if (waiting || !current()) return;
		setMessage("");
		setWaiting(true);
		try {
			await task();
		} catch {
			if (active.current && current()) notifyError(t("error"));
		} finally {
			if (active.current) setWaiting(false);
		}
	}
	async function read() {
		setPending(undefined);
		const next = await selectDirectory();
		if (next && active.current && current()) {
			setPending(next);
			setRemoving(false);
		}
	}
	async function activate(catalog?: Snapshot) {
		const ok = await run((s) => revise(s, (d) => installCatalog(d, catalog)));
		if (ok) {
			setPending(undefined);
			setRemoving(false);
		}
	}
	async function queryPubMed() {
		const requested = picked.filter((id) => papers.has(id));
		if (!requested.length) return;
		const received = await lookupIndexes(requested);
		if (!active.current || !current()) return;
		const rows = received.filter((r) => requested.includes(r.pmid));
		if (!rows.length) throw Error("No index records");
		if (
			await run((s) =>
				revise(s, (d) => ({
					...d,
					indexes: updateIndexes(d.indexes, rows, today),
				})),
			)
		) {
			setMessage(
				t("queried", {
					n: rows.length,
					k: rows.filter((r) => r.ncts.length > 0).length,
				}),
			);
			select(requested.filter((p) => !rows.some((r) => r.pmid === p)));
		}
	}
	return (
		<fieldset disabled={busy || waiting} className="oa-stack">
			<section className="oa-card">
				<h3>
					<FileJson2 size={16} />
					{t("directory")}
				</h3>
				<p>{t("localHint")}</p>
				{activeCatalog ? (
					<>
						<span className="oa-badge self-start">{t("active")}</span>
						<CatalogInfo snapshot={activeCatalog} historical={historical} />
					</>
				) : (
					<p>{t("placeholder")}</p>
				)}
				<div className="oa-line">
					<Button
						variant="outline"
						size="sm"
						onClick={() => void perform(read)}
					>
						{t("local")}
					</Button>
					{activeCatalog && (
						<Button
							variant={removing ? "destructive" : "ghost"}
							size="sm"
							onClick={() =>
								removing ? void perform(() => activate()) : setRemoving(true)
							}
						>
							{t(removing ? "confirmRemove" : "remove")}
						</Button>
					)}
					{removing && (
						<Button
							variant="outline"
							size="sm"
							onClick={() => setRemoving(false)}
						>
							{t("cancel")}
						</Button>
					)}
				</div>
				{pending && (
					<div className="oa-term">
						<span>{t("candidate")}</span>
						<CatalogPreview
							snapshot={pending}
							previous={activeCatalog}
							state={state}
							shelf={shelf}
						/>
						<div className="oa-line">
							<Button
								size="sm"
								onClick={() => void perform(() => activate(pending))}
							>
								{t("apply")}
							</Button>
							<Button
								variant="outline"
								size="sm"
								onClick={() => setPending(undefined)}
							>
								{t("cancel")}
							</Button>
						</div>
					</div>
				)}
			</section>
			<section className="oa-card">
				<h3>
					<BookOpenCheck size={16} />
					{t("pmids")}
				</h3>
				<p>{t("pmidNote")}</p>
				<input
					type="search"
					aria-label={t("filter")}
					value={query}
					placeholder={t("filter")}
					onChange={(e) => {
						setQuery(e.target.value);
						setLimit(20);
					}}
				/>
				<div className="oa-line">
					<Button
						size="sm"
						disabled={!picked.length}
						onClick={() => void perform(queryPubMed)}
					>
						<RefreshCw size={15} />
						{t("refresh")}
					</Button>
					<b>{t("marked", { n: picked.length })}</b>
					{!!picked.length && (
						<Button size="sm" variant="ghost" onClick={() => select([])}>
							{t("cancel")}
						</Button>
					)}
				</div>
				{!!picked.length && <p>PMID · {picked.join(", ")}</p>}
				<div role="status">{message}</div>
				{entries.slice(0, limit).map(([id, title]) => {
					const seen = index.get(id);
					return (
						<label key={id} className="oa-pick">
							<input
								type="checkbox"
								checked={picked.includes(id)}
								disabled={!picked.includes(id) && picked.length >= 100}
								onChange={(e) =>
									select(
										e.target.checked
											? [...picked, id]
											: picked.filter((i) => i !== id),
									)
								}
							/>
							<span>
								{title}
								<small>
									PMID {id} ·{" "}
									{seen ? t("indexDay", { day: seen.day }) : t("missing")}{" "}
									{seen && (seen.ncts.join(" · ") || t("noMore"))}
								</small>
							</span>
						</label>
					);
				})}
				{entries.length > limit && (
					<Button
						size="sm"
						variant="outline"
						onClick={() => setLimit(limit + 20)}
					>
						{t("browse")}
					</Button>
				)}
			</section>
		</fieldset>
	);
}

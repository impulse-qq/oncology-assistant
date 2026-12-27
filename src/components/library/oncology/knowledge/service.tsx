import { CloudDownload, Network, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { readPages } from "@/lib/paper/oncology/api";
import { request } from "@/lib/paper/oncology/knowledge/client";
import { verifyRelations } from "@/lib/paper/oncology/knowledge/connections";
import {
	installCatalog,
	observeRelease,
	publishedSnapshot,
	type Snapshot,
} from "@/lib/paper/oncology/knowledge/directory";
import { lineage } from "@/lib/paper/oncology/knowledge/modeling/lineage";
import type { Relation } from "@/lib/paper/oncology/knowledge/relations";
import {
	acknowledge,
	address,
	applyFeed,
	configured,
	cursor,
	deliveries,
	disconnected,
	feedSchema,
	publicLink,
	queue,
	type Service,
	type Share,
	serviceKey,
	shareIntent,
	shareRequest,
} from "@/lib/paper/oncology/knowledge/sharing";
import { researchOf, revise } from "@/lib/paper/oncology/knowledge/state";
import { notifyError } from "@/lib/platform/notify";
import { useLinks, type ViewProps } from "./common";
import { CatalogPreview } from "./directory";
import { useRequest } from "./request";

function useTeam() {
	return useTranslation("oncology", { keyPrefix: "team" }).t;
}

function Preview({
	service,
	entry,
	link,
	needsOcr,
	confirm,
	cancel,
}: {
	service: Service;
	entry: Share;
	link?: Relation;
	needsOcr: boolean;
	confirm: (ocr: boolean) => void;
	cancel: () => void;
}) {
	const t = useTeam(),
		l = useLinks();
	const [ocr, allow] = useState(false);
	const op = shareRequest(entry, link);
	const body = op.kind === "publish" ? { ...op, expected: 0 } : op;
	const { kind, ...fields } = body;
	return (
		<div className="oa-connection oa-stack">
			<b>{t("sendTo", { url: address(service.base), id: service.library })}</b>
			<code>{JSON.stringify({ action: kind, ...fields })}</code>
			{needsOcr && (
				<label className="oa-line">
					<input
						type="checkbox"
						checked={ocr}
						onChange={(e) => allow(e.target.checked)}
					/>
					{l("allowOcr")}
				</label>
			)}
			<div className="oa-line">
				<Button
					size="sm"
					variant={kind === "publish" ? "default" : "destructive"}
					disabled={needsOcr && !ocr}
					onClick={() => confirm(ocr)}
				>
					{t(kind === "publish" ? "confirm" : "withdraw")}
				</Button>
				<Button size="sm" variant="outline" onClick={cancel}>
					{l("cancel")}
				</Button>
			</div>
		</div>
	);
}

function Outbox({
	desk,
	scope,
	invoke,
}: {
	desk: ViewProps;
	scope: string;
	invoke: ReturnType<typeof useRequest>["perform"];
}) {
	const { state, service, run, current, vault, shelf } = desk;
	const t = useTeam(),
		l = useLinks();
	const [filter, setFilter] = useState("");
	const [count, more] = useState(15);
	const [preview, show] = useState<Share>();
	const [head, setHead] = useState<number>();
	const data = researchOf(state);
	const { rows, completed, pending } = deliveries(data, scope, filter);
	const after = cursor(data, scope);
	const proof = useMemo(() => lineage(data), [data]);
	async function sync(signal: AbortSignal) {
		const raw = await request(
			vault,
			service,
			{ kind: "changes", after },
			signal,
		);
		const page = feedSchema.parse(raw);
		if (signal.aborted || !current()) return;
		if (await run((s) => revise(s, (d) => applyFeed(d, scope, after, page)))) {
			show(undefined);
			setHead(page.snapshot);
		}
	}
	async function send(
		link: Relation | undefined,
		entry: Share,
		signal: AbortSignal,
		ocr: boolean,
	) {
		if (entry.scope !== scope || !current()) return;
		const op = shareRequest(entry, link);
		if (entry.phase === "waiting") {
			if (!link) return;
			const valid = await verifyRelations(
				shelf,
				[link],
				(path, ocr) => readPages(vault, path, ocr),
				signal,
				ocr,
				data,
			);
			if (signal.aborted || !current()) return;
			if (!valid.has(link.id)) {
				notifyError(l("outdated", { n: 1 }));
				return;
			}
		}
		// A durable intent precedes the call. Retry uses the same event UUID.
		const saved = await run((s) => {
			if (s.research !== state.research) throw Error("Changed publication");
			return revise(s, (d) => queue(d, entry));
		});
		if (!saved || signal.aborted || !current()) return;
		show(undefined);
		const response = await request(vault, service, op, signal);
		if (!signal.aborted && current())
			await run((s) => revise(s, (d) => acknowledge(d, entry, response)));
	}
	return (
		<section className="oa-card">
			<div className="oa-line">
				<Button
					size="sm"
					variant="outline"
					onClick={() => void invoke(sync, t("error"))}
				>
					<RefreshCw size={15} />
					{t(head !== undefined && head > after ? "more" : "sync")}
				</Button>
				<small role="status">
					{t(head === after ? "synced" : "after", { seq: after })}
				</small>
			</div>
			<p>{t("ready")}</p>
			<p>{t("shareHint")}</p>
			{!!pending && <b>{t("queued", { n: pending })}</b>}
			<input
				type="search"
				placeholder={t("find")}
				aria-label={t("find")}
				value={filter}
				onChange={(e) => {
					setFilter(e.target.value);
					more(15);
					show(undefined);
				}}
			/>
			{!rows.length && <p>{filter ? l("empty") : t("none")}</p>}
			{rows.slice(0, count).map(({ link, s }) => {
				const shown =
					preview &&
					(s ? preview.id === s.id : preview.link === link?.id) &&
					(preview.phase !== "waiting" || (link && publicLink(link)));
				return (
					<article key={s?.id ?? link?.id} className="oa-term">
						<strong>{link?.from.title ?? t("orphan")}</strong>
						<div className="oa-line">
							{link && (
								<span>
									PMID {link.from.pmid} · {link.study} ·{" "}
									{link.role && l(`roles.${link.role}`)}
								</span>
							)}
							{s ? (
								<b className="oa-badge">{t(s.phase)}</b>
							) : (
								link &&
								completed.has(link.id) && <small>{t("withdrawn")}</small>
							)}
						</div>
						{s && (!link || s.phase === "checking") && (
							<small>
								{t("receipt")} · <code>{s.id}</code>
							</small>
						)}
						{shown && preview ? (
							<Preview
								key={preview.id}
								entry={preview}
								service={service}
								link={link}
								needsOcr={
									preview.phase === "waiting" &&
									!!link &&
									!!proof.evidence(link)?.some((source) => source.ocr)
								}
								confirm={(ocr) =>
									void invoke(
										(signal) => send(link, preview, signal, ocr),
										t("error"),
									)
								}
								cancel={() => show(undefined)}
							/>
						) : (
							<div className="oa-line">
								{link && (!s || s.phase === "waiting") && publicLink(link) && (
									<Button
										variant="outline"
										size="sm"
										onClick={() => show(s ?? shareIntent(scope, link))}
									>
										{t(s ? "retry" : "preview")}
									</Button>
								)}
								{s && (
									<Button
										size="sm"
										variant="ghost"
										onClick={() => show({ ...s, phase: "retract" })}
									>
										{t(s.phase === "retract" ? "retry" : "previewPull")}
									</Button>
								)}
							</div>
						)}
					</article>
				);
			})}
			{rows.length > count && (
				<Button variant="outline" size="sm" onClick={() => more(count + 15)}>
					{l("browse")}
				</Button>
			)}
		</section>
	);
}

export function KnowledgeService(desk: ViewProps) {
	const { state, busy, vault, service, setService, run, current } = desk;
	const t = useTeam(),
		l = useLinks();
	const { loading, perform, cancel } = useRequest(service);
	const [preview, show] = useState<{
		snapshot: Snapshot;
		previous?: Snapshot;
	}>();
	const [connection, setConnection] = useState<{
		value: Service;
		scope: string;
	}>();
	const scope = connection?.value === service ? connection.scope : undefined;
	useEffect(() => {
		let stop = false;
		if (configured(service))
			void serviceKey(service).then((scope) => {
				if (!stop) setConnection({ value: service, scope });
			});
		return () => {
			stop = true;
		};
	}, [service]);
	function update(key: keyof Service, value: string) {
		show(undefined);
		setConnection(undefined);
		setService({
			...service,
			...(key === "base"
				? { token: "", publisher: "" }
				: key === "library"
					? { token: "" }
					: {}),
			[key]: value,
		});
	}
	async function download(signal: AbortSignal) {
		show(undefined);
		const raw = await request(vault, service, { kind: "catalog" }, signal);
		const next = await publishedSnapshot(
			raw,
			service.publisher,
			state.research?.catalog,
		);
		if (signal.aborted || !current()) return;
		if (await run((s) => revise(s, (d) => observeRelease(d, next))))
			show({ snapshot: next, previous: state.research?.catalog });
	}
	async function install(snapshot: Snapshot) {
		if (
			await run((s) =>
				revise(s, (d) => ({
					...installCatalog(d, snapshot),
					restored: snapshot.signature ? undefined : d.restored,
				})),
			)
		)
			show(undefined);
	}
	return (
		<div className="oa-stack">
			{loading && (
				<Button
					variant="outline"
					className="self-start"
					size="sm"
					onClick={cancel}
				>
					{t("abort")}
				</Button>
			)}
			<fieldset className="oa-stack" disabled={busy || loading}>
				<section className="oa-card">
					<h3>
						<Network size={16} />
						{t("title")}
					</h3>
					<p>{t("session")}</p>
					<label>
						{t("url")}
						<input
							type="url"
							value={service.base}
							placeholder="https://"
							maxLength={2000}
							autoComplete="off"
							spellCheck={false}
							onChange={(e) => update("base", e.target.value)}
						/>
					</label>
					<div className="oa-line">
						<small>{t("urlHint")}</small>
						<Button
							size="sm"
							variant="ghost"
							onClick={() => {
								show(undefined);
								setConnection(undefined);
								setService(disconnected());
							}}
						>
							{t("clear")}
						</Button>
					</div>
				</section>
				<section className="oa-card">
					<h3>
						<CloudDownload size={16} />
						{l("directory")}
					</h3>
					<label>
						{t("key")}
						<input
							autoComplete="off"
							spellCheck={false}
							value={service.publisher}
							maxLength={512}
							onChange={(e) => update("publisher", e.target.value)}
						/>
					</label>
					<p>{t("signHint")}</p>
					<div className="oa-line">
						<Button
							variant="outline"
							size="sm"
							disabled={!address(service.base) || !service.publisher.trim()}
							onClick={() => void perform(download, t("badSign"))}
						>
							{t("sign")}
						</Button>
						{state.research?.catalog?.signature && (
							<small>
								{l("active")} · v
								{state.research.catalog.signature.manifest.release}
							</small>
						)}
					</div>
					{preview && (
						<div className="oa-term">
							<CatalogPreview {...preview} shelf={desk.shelf} state={state} />
							<div className="oa-line">
								<Button
									size="sm"
									onClick={() => void install(preview.snapshot)}
								>
									{l("apply")}
								</Button>
								<Button
									size="sm"
									variant="outline"
									onClick={() => show(undefined)}
								>
									{l("cancel")}
								</Button>
							</div>
						</div>
					)}
				</section>
				<section className="oa-card">
					<h3>{t("members")}</h3>
					<div className="oa-pair">
						<label>
							{t("library")}
							<input
								value={service.library}
								maxLength={40}
								spellCheck={false}
								autoComplete="off"
								onChange={(e) => update("library", e.target.value)}
							/>
						</label>
						<label>
							{t("token")}
							<input
								type="password"
								value={service.token}
								maxLength={130}
								autoComplete="off"
								onChange={(e) => update("token", e.target.value)}
							/>
						</label>
					</div>
					{(service.library || service.token) && !configured(service) && (
						<small>{t("invalid")}</small>
					)}
				</section>
				{scope && (
					<Outbox key={scope} desk={desk} scope={scope} invoke={perform} />
				)}
			</fieldset>
		</div>
	);
}

import { Users } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { readPages } from "@/lib/paper/oncology/api";
import { refKey } from "@/lib/paper/oncology/dialogue/notebook";
import type { Thread } from "@/lib/paper/oncology/dialogue/session";
import { request } from "@/lib/paper/oncology/knowledge/client";
import { pmid } from "@/lib/paper/oncology/knowledge/connections";
import { pmidSchema } from "@/lib/paper/oncology/knowledge/directory";
import { configured, serviceKey } from "@/lib/paper/oncology/knowledge/sharing";
import { researchOf } from "@/lib/paper/oncology/knowledge/state";
import {
	type TeamResults,
	teamResults,
} from "@/lib/paper/oncology/knowledge/team";
import { useLinks } from "../knowledge/common";
import { useRequest } from "../knowledge/request";
import { ConnectionNote } from "./connections";
import { Identity, More, useDialogue } from "./shared";

export function TeamSupplements({ thread }: { thread: Thread }) {
	const { controller, vault, workspace, service, session } = useDialogue();
	const { t } = useTranslation("oncology", { keyPrefix: "team" });
	const l = useLinks();
	const { related, subject } = thread;
	const { shelf } = controller;
	const { ocr } = session.scope;
	const article = shelf.byRef.get(refKey(subject));
	const id = article ? pmid(article) : "";
	const owner = useMemo(
		() => ({
			service,
			shelf,
			subject,
			workspace,
			ocr,
			search: related?.search,
		}),
		[service, shelf, subject, workspace, ocr, related?.search],
	);
	const [page, setPage] = useState<{
		result: TeamResults;
		owner: typeof owner;
	}>();
	const [limit, more] = useState(5);
	const { loading, perform, cancel } = useRequest(owner);
	if (
		!related ||
		!service ||
		!configured(service) ||
		!pmidSchema.safeParse(id).success
	)
		return null;
	const result = page?.owner === owner ? page.result : undefined;
	const { eligible, search } = related;
	const items = result?.connections.items ?? [];
	function lookup(previous?: TeamResults) {
		if (!service) return;
		setPage(undefined);
		if (!previous) more(5);
		void perform(async (signal) => {
			const data = await teamResults(
				{
					origin: subject,
					shelf,
					id,
					scope: await serviceKey(service),
					eligible,
					hits: search.hits,
					research: researchOf(workspace),
					read: (path, ocr) => readPages(vault, path, ocr),
					ocr,
				},
				signal,
				(op) => request(vault, service, op, signal),
				previous,
			);
			if (!signal.aborted) setPage({ result: data, owner });
		}, t("failed"));
	}
	return (
		<section className="kb-box oa-team">
			<div className="oa-line">
				<Button
					size="sm"
					variant="outline"
					onClick={() => (loading ? cancel() : lookup())}
				>
					<Users size={15} />
					{loading ? t("abort") : t("lookup", { pmid: id })}
				</Button>
				{result && (
					<b>{t("matches", { n: items.length, seq: result.snapshot })}</b>
				)}
			</div>
			<p>
				{t("info")} {result && t(result.backend)}
			</p>
			{result && result.connections.outdated > 0 && (
				<p>{l("outdated", { n: result.connections.outdated })}</p>
			)}
			{result && result.connections.ambiguous > 0 && (
				<p>{l("ambiguous", { n: result.connections.ambiguous })}</p>
			)}
			{items.slice(0, limit).map((item) => (
				<article key={refKey(item.article.ref)} className="oa-term">
					<strong>{item.article.ref.title}</strong>
					<Identity article={item.article} />
					<ConnectionNote item={item} />
					<div className="oa-line">
						<Button
							variant="outline"
							size="sm"
							onClick={() => void controller.read(item.article.ref, "")}
						>
							{l("see")}
						</Button>
						{item.rank && <span>{t("hit", { n: item.rank })}</span>}
					</div>
				</article>
			))}
			<More limit={limit} total={items.length} grow={() => more(limit + 5)} />
			{result?.next && (
				<Button size="sm" variant="outline" onClick={() => lookup(result)}>
					{t("part")}
				</Button>
			)}
		</section>
	);
}

import {
	ArrowRight,
	BookOpen,
	CircleAlert,
	ClipboardCheck,
	History,
	ListFilter,
	Radio,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { recalled, workload } from "@/lib/paper/oncology/knowledge/agenda";
import type { ViewProps } from "./common";
import { ReportPanel } from "./report";

type Props = {
	desk: ViewProps;
	open: (section: "unchecked" | "unresolved" | "team" | "monitor") => void;
};

export function Agenda({ desk, open }: Props) {
	const { state, back, resume, busy } = desk;
	const [sheet, preview] = useState<string>();
	const { t } = useTranslation("oncology", { keyPrefix: "agenda" });
	const tasks = useMemo(() => workload(state.research), [state.research]);
	const [expanded, show] = useState(false);
	const [query, search] = useState("");
	const [limit, more] = useState(5);
	const saved = state.notebook?.questions ?? [];
	const list = useMemo(
		() => recalled(saved, expanded ? query : ""),
		[expanded, saved, query],
	);
	const next = saved[0];
	const any =
		tasks.unchecked +
			tasks.withdrawals +
			tasks.receipts +
			tasks.unresolved +
			tasks.tracked.size >
		0;
	return (
		<section className="oa-card oa-agenda">
			<div className="oa-line">
				<h3>
					<BookOpen size={16} />
					{next ? t("title", { n: saved.length }) : t("start")}
				</h3>
				{next && (
					<Button
						variant="ghost"
						size="sm"
						className="ml-auto"
						aria-expanded={expanded}
						onClick={() => {
							show(!expanded);
							preview(undefined);
						}}
					>
						<ListFilter size={14} />
						{t(expanded ? "collapse" : "list")}
					</Button>
				)}
			</div>
			{any && (
				<div className="oa-line oa-agenda-actions">
					{tasks.withdrawals > 0 && (
						<Button size="sm" variant="outline" onClick={() => open("team")}>
							<CircleAlert size={14} />
							{t("withdrawals", { n: tasks.withdrawals })}
						</Button>
					)}
					{tasks.receipts > 0 && (
						<Button size="sm" variant="outline" onClick={() => open("team")}>
							{t("receipts", { n: tasks.receipts })}
						</Button>
					)}
					{tasks.unresolved > 0 && (
						<Button
							size="sm"
							variant="outline"
							onClick={() => open("unresolved")}
						>
							<History size={14} />
							{t("unresolved", { n: tasks.unresolved })}
						</Button>
					)}
					{tasks.unchecked > 0 && (
						<Button
							size="sm"
							variant="outline"
							onClick={() => open("unchecked")}
						>
							<ClipboardCheck size={14} />
							{t("unchecked", { n: tasks.unchecked })}
						</Button>
					)}
					{tasks.tracked.size > 0 && (
						<Button size="sm" variant="outline" onClick={() => open("monitor")}>
							<Radio size={14} />
							{t("tracked", { n: tasks.tracked.size })}
						</Button>
					)}
				</div>
			)}
			{!next && (
				<div className="oa-line">
					<p>{t("guide")}</p>
					{back && (
						<Button size="sm" variant="outline" onClick={back}>
							{t("chat")}
							<ArrowRight size={14} />
						</Button>
					)}
				</div>
			)}
			{expanded && (
				<input
					type="search"
					value={query}
					onChange={(e) => {
						preview(undefined);
						search(e.target.value);
						more(5);
					}}
					placeholder={t("filter")}
					aria-label={t("filter")}
				/>
			)}
			{expanded && !list.length && <p>{t("empty")}</p>}
			{list.slice(0, expanded ? limit : 1).map((q) => (
				<div key={q.id} className="oa-agenda-entry">
					<div>
						<div className="oa-line">
							<time dateTime={q.updated}>
								{t("updated", { day: q.updated })}
							</time>
							{q.subject.pmid && <small>PMID {q.subject.pmid}</small>}
							{tasks.tracked.has(q.id) && <small>{t("watch")}</small>}
						</div>
						<strong>{q.text}</strong>
						{q.next && <p>{t("next", { next: q.next })}</p>}
						<small>{q.subject.title}</small>
					</div>
					<div className="oa-line">
						{resume && (
							<Button size="sm" onClick={() => resume(q.id)} disabled={busy}>
								{t("resume")}
								<ArrowRight size={14} />
							</Button>
						)}
						<Button
							variant="outline"
							size="sm"
							aria-expanded={sheet === q.id}
							onClick={() => preview(sheet === q.id ? undefined : q.id)}
						>
							{t(sheet === q.id ? "closeReport" : "report")}
						</Button>
					</div>
					{sheet === q.id && <ReportPanel desk={desk} q={q} />}
				</div>
			))}
			{expanded && list.length > limit && (
				<Button size="sm" variant="ghost" onClick={() => more(limit + 10)}>
					{t("more")}
				</Button>
			)}
		</section>
	);
}

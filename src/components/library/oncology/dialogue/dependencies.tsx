import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Picked, Thread } from "@/lib/paper/oncology/dialogue/session";
import type { Relation } from "@/lib/paper/oncology/knowledge/relations";
import { studyLinks } from "@/lib/paper/oncology/knowledge/state";
import { applies } from "@/lib/paper/oncology/knowledge/tracking";
import { researchTime } from "@/lib/paper/oncology/workspace";
import { usePaperDomain } from "../domain-context";
import { useLinks } from "../knowledge/common";
import { Comparisons } from "../knowledge/comparison";
import { useMonitor } from "../knowledge/impact";
import { AnalysisFields } from "../knowledge/modeling/review";
import { useDialogue, useLabels } from "./shared";

export function WatchChoice({ thread }: { thread: Thread }) {
	const { controller } = useDialogue();
	const m = useMonitor();
	return (
		<div className="oa-stack">
			<label className="oa-pick">
				<input
					type="checkbox"
					checked={!!thread.watch}
					onChange={(e) => controller.watch(e.target.checked)}
				/>
				{m("watch")}
			</label>
			<small>{m("rule")}</small>
		</div>
	);
}

function Description({ link }: { link: Relation }) {
	const l = useLinks();
	return (
		<>
			<b>
				{l(`kind.${link.kind}`)} · {link.study}{" "}
				{link.role && l(`roles.${link.role}`)}
			</b>
			<div>
				{link.from.title}
				{link.to && ` → ${link.to.title}`}
			</div>
			{link.analysis && <AnalysisFields analysis={link.analysis} />}
			<small>
				<time dateTime={link.created}>{researchTime(link.created)}</time> ·{" "}
				{link.reason}
			</small>
			{link.retired && (
				<p className="kb-warning">
					{l("retired")} · {link.retired.reason}
				</p>
			)}
		</>
	);
}

export function History({ thread }: { thread: Thread }) {
	const { workspace } = useDialogue();
	const m = useMonitor(),
		t = useLabels();
	const rows = thread.tracking?.history;
	const [max, more] = useState(5);
	const l = useLinks();
	if (!rows?.length) return null;
	return (
		<details className="oa-impact">
			<summary>{m("prior", { n: rows.length })}</summary>
			<p>{m("priorHint")}</p>
			{rows
				.slice(-max)
				.reverse()
				.map((h) => (
					<section className="kb-advice" key={JSON.stringify([h.at, h.source])}>
						<time dateTime={h.at}>{researchTime(h.at)}</time> ·{" "}
						{t(`direction.${h.source.review}`)}
						<p>{h.claim}</p>
						<small>
							{h.source.ref.title} · {h.source.page ?? t("abstract")}
						</small>
						<blockquote>{h.source.quote}</blockquote>
						{h.required?.links.map((r) => {
							const link = studyLinks(workspace.research).find(
								(v) => v.id === r.id,
							);
							return (
								<div key={r.id}>
									{link ? <Description link={link} /> : m("unavailable")}
								</div>
							);
						})}
					</section>
				))}
			{rows.length > max && (
				<Button variant="outline" size="sm" onClick={() => more(max + 10)}>
					{l("browse")}
				</Button>
			)}
		</details>
	);
}

export function Dependencies({
	item,
	thread,
}: {
	item: Picked;
	thread: Thread;
}) {
	const { controller, workspace } = useDialogue();
	const m = useMonitor(),
		t = useLabels(),
		l = useLinks();
	const [choice, choose] = useState<{
		saved: Picked["required"];
		ids: string[];
	}>();
	const [query, filter] = useState("");
	const [limit, more] = useState(8);
	const bound = item.required?.links.map((r) => r.id) ?? [];
	const selected =
		choice && choice.saved === item.required ? choice.ids : bound;
	const changed =
		selected.length !== bound.length ||
		selected.some((id) => !bound.includes(id));
	const { domain } = usePaperDomain();
	if (!domain.clinical)
		return bound.length ? (
			<p className="kb-warning">{m("clinicalBasis")}</p>
		) : null;
	const all = studyLinks(workspace.research);
	const options = all.filter((link) =>
		applies(link, thread.subject, item.source),
	);
	if (!thread.draft.claim.trim() || (!options.length && !bound.length))
		return null;
	const visible = options.filter(
		(r) =>
			!selected.includes(r.id) &&
			[r.study, r.from.title, r.to?.title, r.reason]
				.join(" ")
				.toLowerCase()
				.includes(query.toLowerCase().trim()),
	);
	const required = selected
		.map((id) => all.find((r) => r.id === id))
		.filter((r): r is Relation => !!r);
	return (
		<div className="kb-dependency">
			{item.status === "current" && !changed && required.length >= 2 && (
				<Comparisons
					subject={thread.subject}
					related={item.source.ref}
					links={required}
				/>
			)}
			{item.status === "dependency" && (
				<div className="kb-warning">
					{m("historical")} · {t(`direction.${item.source.review}`)} ·{" "}
					{m("suspended")}
				</div>
			)}
			<details>
				<summary>
					{m("basis")} ·{" "}
					{bound.length ? m("requires", { n: bound.length }) : m("direct")}
				</summary>
				<p>{m("guidance")}</p>
				{options.length > 8 && (
					<input
						type="search"
						aria-label={m("search")}
						placeholder={m("search")}
						value={query}
						onChange={(e) => {
							filter(e.target.value);
							more(8);
						}}
					/>
				)}
				{required.length !== selected.length && (
					<p className="kb-warning">{m("unavailable")}</p>
				)}
				{[...required, ...visible.slice(0, limit)].map((r) => {
					const checked = selected.includes(r.id);
					return (
						<div className="kb-advice" key={r.id}>
							<label className="oa-pick">
								<input
									type="checkbox"
									checked={checked}
									disabled={!checked && selected.length >= 8}
									onChange={() =>
										choose({
											saved: item.required,
											ids: checked
												? selected.filter((id) => id !== r.id)
												: [...selected, r.id],
										})
									}
								/>
								<span>
									<Description link={r} />
								</span>
							</label>
							<details>
								<summary>{t("chosen", { n: r.evidence.length })}</summary>
								{r.evidence.map((s) => (
									<blockquote key={JSON.stringify(s)}>
										{s.ref.title} · {s.quote}
									</blockquote>
								))}
							</details>
						</div>
					);
				})}
				{visible.length > limit && (
					<Button variant="outline" size="sm" onClick={() => more(limit + 10)}>
						{l("browse")}
					</Button>
				)}
				<div className="oa-line">
					{selected.length > 0 && (
						<Button
							size="sm"
							variant="outline"
							disabled={
								!changed ||
								required.length !== selected.length ||
								required.some((r) => r.retired)
							}
							onClick={() => void controller.depend(item.source, selected)}
						>
							{m("apply")}
						</Button>
					)}
					{bound.length > 0 && (
						<Button
							size="sm"
							variant="outline"
							onClick={() => {
								choose(undefined);
								void controller.depend(item.source, []);
							}}
						>
							{m("clear")}
						</Button>
					)}
					{changed && (
						<Button size="sm" variant="ghost" onClick={() => choose(undefined)}>
							{l("cancel")}
						</Button>
					)}
				</div>
			</details>
		</div>
	);
}

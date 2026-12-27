import { GitFork } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { refKey } from "@/lib/paper/oncology/dialogue/notebook";
import {
	type Clue,
	type Connection,
	type Connections,
	registeredResult,
} from "@/lib/paper/oncology/knowledge/connections";
import { useLinks } from "../knowledge/common";
import { Comparisons } from "../knowledge/comparison";
import { Identity, More, useDialogue } from "./shared";

function Evidence({
	clues,
	side,
}: {
	clues: Clue[];
	side: "first" | "second";
}) {
	const t = useLinks();
	return (
		<div className="oa-line">
			<b>{t(side)}</b>
			{clues.map((c) => {
				const name = [
					t(`kind.${c.kind}`),
					c.role && t(`roles.${c.role}`),
					t(`origin.${c.origin}`),
					c.at,
				]
					.filter(Boolean)
					.join(" · ");
				return c.label ? (
					<details key={c.link ?? name}>
						<summary>{name}</summary>
						<p>{c.label}</p>
					</details>
				) : (
					<span className="oa-badge" key={c.link ?? name}>
						{name}
					</span>
				);
			})}
		</div>
	);
}

export function ConnectionNote({ item }: { item: Connection }) {
	const t = useLinks();
	const { workspace, session } = useDialogue();
	const ids = new Set(
		item.paths.flatMap((p) =>
			[...p.primary, ...p.other].map((c) => c.link).filter(Boolean),
		),
	);
	const primary = session.thread?.subject;
	return (
		<div className="oa-connection">
			<div className="kb-meta">
				<GitFork size={15} />
				<b>{t("why")}</b>
			</div>
			{item.direct.map((r) => (
				<div key={r.id}>
					<b>{t(`kind.${r.kind}`)}</b> · {r.reason}
				</div>
			))}
			{item.paths.map((p) => (
				<div key={p.study} className="oa-path">
					<strong>{p.study}</strong>
					<div>
						<Evidence clues={p.primary} side="first" />
						<Evidence clues={p.other} side="second" />
					</div>
				</div>
			))}
			{primary && ids.size > 0 && (
				<Comparisons
					subject={primary}
					related={item.article.ref}
					links={workspace.research?.links?.filter((r) => ids.has(r.id)) ?? []}
				/>
			)}
		</div>
	);
}

export function Supplements({
	data,
	visible,
	reveal,
}: {
	data: Connections;
	visible: number;
	reveal: (rank: number) => void;
}) {
	const t = useLinks();
	const { controller } = useDialogue();
	const [open, setOpen] = useState(false);
	const [only, setOnly] = useState(false);
	const [limit, setLimit] = useState(8);
	const extras = data.items.filter((i) => !i.rank || i.rank > visible);
	const shown = only ? extras.filter(registeredResult) : extras;
	const max = open || only ? limit : data.expand ? 2 : 0;
	return (
		<section className="kb-box oa-supplement">
			<div className="kb-row">
				<h3>
					<GitFork size={16} />
					{t("supplement")} · {extras.length}
				</h3>
				{(extras.length > (data.expand ? 2 : 0) || open) && (
					<Button
						variant="outline"
						size="sm"
						aria-expanded={open}
						onClick={() => {
							setOpen(!open);
							setOnly(false);
						}}
					>
						{t(open ? "less" : "more")}
					</Button>
				)}
			</div>
			<p>
				{t("oral")} {data.date && t("snapshot", { day: data.date })}
			</p>
			{data.outdated > 0 && (
				<p className="kb-warning">{t("outdated", { n: data.outdated })}</p>
			)}
			{data.ambiguous > 0 && (
				<p className="kb-warning">{t("ambiguous", { n: data.ambiguous })}</p>
			)}
			{data.partial && <p className="kb-warning">{t("partial")}</p>}
			{open && (
				<label>
					<input
						type="checkbox"
						checked={only}
						onChange={(e) => setOnly(e.target.checked)}
					/>
					{t("results")}
				</label>
			)}
			{(!data.items.length || (only && !shown.length)) && <p>{t("empty")}</p>}
			{shown.slice(0, max).map((item) => (
				<article className="oa-term" key={refKey(item.article.ref)}>
					<h4>{item.article.ref.title}</h4>
					<Identity article={item.article} />
					<ConnectionNote item={item} />
					<div className="oa-line">
						<Button
							size="sm"
							variant="outline"
							onClick={() => void controller.read(item.article.ref, "")}
						>
							{t("see")}
						</Button>
						{item.rank && (
							<button
								type="button"
								className="kb-link"
								onClick={() => item.rank && reveal(item.rank)}
							>
								{t("showHit", { rank: item.rank })}
							</button>
						)}
					</div>
				</article>
			))}
			{open && (
				<More
					total={shown.length}
					limit={limit}
					grow={() => setLimit(limit + 8)}
				/>
			)}
		</section>
	);
}

import { Merge } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { evidenceStatus } from "@/lib/paper/oncology/dialogue/sources";
import {
	type Concept,
	type FusionPair,
	fusionReview,
	mergeConcepts,
	separateConcepts,
	undoFusion,
} from "@/lib/paper/oncology/knowledge/modeling/fusion";
import type { ReviewSource } from "@/lib/paper/oncology/knowledge/modeling/review";
import { researchOf, revise } from "@/lib/paper/oncology/knowledge/state";
import { researchTime } from "@/lib/paper/oncology/workspace";
import { usePaperDomain } from "../../domain-context";
import { useLinks } from "../common";
import { SourceCheck } from "./review";
import { access, Label, type Panel, useModel } from "./shared";

type Props = {
	panel: Panel;
	show: (id: string, candidate: string) => void;
};
type Decision =
	| { action: "merge" | "separate"; pair: FusionPair }
	| { action: "undo"; id: string };
type Save = (decision: Decision, reason: string) => void;
type HistoryItem = ReturnType<typeof fusionReview>["history"][number];

function Original({ item, show }: Pick<Props, "show"> & { item: Concept }) {
	const t = useModel();
	return (
		<div className="oa-line">
			<strong>
				<Label record={item.record} c={item.candidate} />
			</strong>
			<Button
				size="sm"
				variant="outline"
				onClick={() => show(item.record.id, item.candidate.id)}
			>
				{t("original")}
			</Button>
		</div>
	);
}

function Note({
	value,
	edit,
}: {
	value: string;
	edit: (note: string) => void;
}) {
	const t = useModel();
	return (
		<label>
			{t("reason")}
			<textarea
				rows={2}
				maxLength={1000}
				value={value}
				onChange={(e) => edit(e.target.value)}
			/>
		</label>
	);
}

function Compare({
	panel,
	show,
	pair,
	save,
}: Props & { pair: FusionPair; save: Save }) {
	const t = useModel();
	const [checks, setChecks] = useState<
		Partial<Record<"left" | "right", ReviewSource>>
	>({});
	const [confirmed, confirm] = useState(false);
	const [reason, edit] = useState("");
	const sides = ["left", "right"] as const;
	const verified = sides.every((side) => {
		const row = checks[side];
		return (
			row &&
			row.source === pair[side].source &&
			evidenceStatus(row) === "current"
		);
	});
	const ready = verified && confirmed && !!reason.trim();
	return (
		<>
			<div className="oa-pair">
				{sides.map((side) => {
					const item = pair[side];
					const group = pair[`${side}Group`];
					return (
						<div className="oa-stack" key={side}>
							<Original item={item} show={show} />
							<SourceCheck
								panel={panel}
								source={item.source}
								span={item.row.span}
								check={checks[side]}
								set={(row) => {
									confirm(false);
									setChecks((old) => ({ ...old, [side]: row }));
								}}
							/>
							{group.length > 1 && (
								<details>
									<summary>
										{t("identity.group", { n: group.length - 1 })}
									</summary>
									{group.map((other) =>
										other.candidate.id === item.candidate.id ? null : (
											<div className="oa-term" key={other.candidate.id}>
												<Original item={other} show={show} />
												<small>{other.source.ref.title}</small>
												<blockquote>{other.row.span}</blockquote>
											</div>
										),
									)}
								</details>
							)}
						</div>
					);
				})}
			</div>
			<p className="oa-coverage" data-partial>
				{t("identity.caution")}
			</p>
			<label className="oa-pick">
				<input
					type="checkbox"
					disabled={!verified}
					checked={confirmed && verified}
					onChange={(e) => confirm(e.target.checked)}
				/>
				{t("identity.checked")}
			</label>
			<Note value={reason} edit={edit} />
			<div className="oa-line">
				{(["merge", "separate"] as const).map((action) => (
					<Button
						key={action}
						size="sm"
						variant={action === "merge" ? "default" : "outline"}
						disabled={!ready}
						onClick={() => save({ action, pair }, reason)}
					>
						{t(`identity.${action}`)}
					</Button>
				))}
			</div>
		</>
	);
}

function History({
	item: { fusion, left, right, active },
	show,
	save,
}: Pick<Props, "show"> & { item: HistoryItem; save: Save }) {
	const t = useModel();
	const [reason, edit] = useState("");
	return (
		<article className="oa-term">
			<div className="oa-line">
				<span className="oa-badge">
					{t(
						fusion.action === "merge"
							? "identity.merged"
							: "identity.separated",
					)}
				</span>
				<time dateTime={fusion.at}>{researchTime(fusion.at)}</time>
				{!active && !fusion.retired && <small>{t("identity.inactive")}</small>}
			</div>
			<div className="oa-pair">
				{([left, right] as const).map((entry, i) =>
					entry ? (
						<div key={entry.candidate.id}>
							<Original item={entry} show={show} />
							<small>{entry.source.ref.title}</small>
						</div>
					) : (
						<small key={i ? fusion.right : fusion.left}>
							{i ? fusion.right : fusion.left}
						</small>
					),
				)}
			</div>
			<p>{fusion.reason}</p>
			{fusion.retired ? (
				<p>
					{t("identity.undone")} · {researchTime(fusion.retired.at)} ·{" "}
					{fusion.retired.reason}
				</p>
			) : (
				<details>
					<summary>{t("identity.undo")}</summary>
					<div className="oa-stack mt-2">
						<Note value={reason} edit={edit} />
						<Button
							size="sm"
							variant="destructive"
							className="self-start"
							disabled={!reason.trim()}
							onClick={() => save({ action: "undo", id: fusion.id }, reason)}
						>
							{t("identity.undo")}
						</Button>
					</div>
				</details>
			)}
		</article>
	);
}

export function Fusion({ panel, show }: Props) {
	const t = useModel(),
		l = useLinks();
	const { perform, desk, ocr } = panel;
	const { library, state } = desk;
	const { domain } = usePaperDomain();
	const review = useMemo(() => fusionReview(researchOf(state)), [state]);
	const [mode, select] = useState<"suggestions" | "history">("suggestions");
	const [query, search] = useState("");
	const [limit, more] = useState(10);
	const [chosen, choose] = useState<{
		pair: FusionPair;
		library: typeof library;
		ocr: boolean;
	}>();
	const [notice, report] = useState<"merged" | "separated" | "undone">();
	const empty =
		mode === "history"
			? "identity.noHistory"
			: review.history.length
				? "identity.complete"
				: domain.clinical
					? "identity.empty"
					: "identity.noConcepts";
	const text = query.trim().toLowerCase();
	const rows = review[mode].filter(
		({ left, right }) =>
			!text ||
			[left, right].some(
				(item) =>
					item &&
					[item.row.name, item.row.alias, item.source.ref.title].some((v) =>
						v?.toLowerCase().includes(text),
					),
			),
	);
	const save: Save = (decision, reason) => {
		void perform(async (signal) => {
			if (!desk.current()) return;
			report(undefined);
			const data = researchOf(state);
			const { action } = decision;
			const next =
				action === "undo"
					? undoFusion(data, decision.id, reason)
					: await (action === "merge" ? mergeConcepts : separateConcepts)(
							access(desk, ocr, signal),
							data,
							decision.pair.left.candidate.id,
							decision.pair.right.candidate.id,
							reason,
						);
			if (signal.aborted || !desk.current()) return;
			const ok = await desk.run((s) => {
				if (s.research !== state.research || s.papers !== state.papers)
					throw Error("Workspace changed");
				return revise(s, () => next);
			});
			if (!ok || signal.aborted || !desk.current()) return;
			choose(undefined);
			report(
				action === "undo"
					? "undone"
					: action === "merge"
						? "merged"
						: "separated",
			);
		}, t("unavailable"));
	};
	return (
		<section className="oa-card">
			<h3>
				<Merge size={16} />
				{t("fusion")}
			</h3>
			<p>{t("identity.about")}</p>
			<div className="oa-line">
				{(["suggestions", "history"] as const).map((key) => (
					<Button
						key={key}
						size="sm"
						variant={key === mode ? "secondary" : "ghost"}
						aria-pressed={key === mode}
						onClick={() => {
							select(key);
							report(undefined);
							more(10);
						}}
					>
						{t(`identity.${key}`)} · {review[key].length}
					</Button>
				))}
			</div>
			{(review[mode].length > 0 || query) && (
				<input
					type="search"
					value={query}
					placeholder={t("identity.search")}
					aria-label={t("identity.search")}
					onChange={(e) => {
						search(e.target.value);
						more(10);
					}}
				/>
			)}
			{notice && <p role="status">{t(`identity.${notice}`)}</p>}
			{mode === "suggestions" && review.partial && (
				<p>{t("identity.partial")}</p>
			)}
			{!rows.length && <p>{t(text ? "identity.noMatches" : empty)}</p>}
			{rows.slice(0, limit).map((row) => {
				if ("fusion" in row)
					return (
						<History key={row.fusion.id} item={row} show={show} save={save} />
					);
				const { left, right } = row;
				const open =
					chosen?.pair === row &&
					chosen.library === library &&
					chosen.ocr === ocr;
				return (
					<article
						className="oa-term oa-review"
						key={left.candidate.id + right.candidate.id}
					>
						<div className="oa-line">
							<span className="oa-badge">{t(`identity.${row.match}`)}</span>
							<b>{t(`names.${left.row.type}`)}</b>
							<Button
								size="sm"
								variant="outline"
								aria-expanded={open}
								onClick={() => {
									report(undefined);
									choose(open ? undefined : { pair: row, library, ocr });
								}}
							>
								{open ? l("less") : t("identity.compare")}
							</Button>
						</div>
						{open ? (
							<Compare panel={panel} pair={row} show={show} save={save} />
						) : (
							<div className="oa-pair">
								{[left, right].map(({ candidate, row: concept, source }) => (
									<div key={candidate.id}>
										<b>
											{concept.name}
											{concept.alias && ` · ${concept.alias}`}
										</b>
										<p>{source.ref.title}</p>
									</div>
								))}
							</div>
						)}
					</article>
				);
			})}
			{rows.length > limit && (
				<Button variant="outline" size="sm" onClick={() => more(limit + 10)}>
					{l("browse")}
				</Button>
			)}
		</section>
	);
}

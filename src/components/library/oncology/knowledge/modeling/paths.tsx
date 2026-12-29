import { Network } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
	personalGraph,
	type Step,
	type Trace,
	trace,
} from "@/lib/paper/oncology/knowledge/modeling/query";
import { researchOf } from "@/lib/paper/oncology/knowledge/state";
import { useLinks } from "../common";
import { AnalysisFields } from "./review";
import { access, Label, type Panel, useModel } from "./shared";

type Open = (id: string, candidate: string) => void;
function Evidence({ step, show }: { step: Step; show: Open }) {
	const t = useModel(),
		l = useLinks();
	const { source, record, candidate, row } = step;
	return (
		<div className="oa-stack">
			<strong>
				<Label record={record} c={candidate} />
				{row.role && ` · ${l(`roles.${row.role}`)}`}
			</strong>
			{row.analysis && <AnalysisFields analysis={row.analysis} />}
			<blockquote>{row.span}</blockquote>
			<small>
				{source.ref.title} ·{" "}
				{source.page ? t("page", { n: source.page }) : t("abstract")}{" "}
				{source.ocr && "· OCR"}
			</small>
			<div className="oa-line">
				<Button
					size="sm"
					variant="outline"
					onClick={() => show(record.id, candidate.id)}
				>
					{t("original")}
				</Button>
				<span>{candidate.reviews[0].reason}</span>
			</div>
		</div>
	);
}
export function Paths({ panel, show }: { panel: Panel; show: Open }) {
	const t = useModel(),
		l = useLinks();
	const { desk, ocr, perform } = panel;
	const options = useMemo(
		() => personalGraph(researchOf(desk.state)).choices,
		[desk.state],
	);
	const [key, select] = useState("");
	const [search, filter] = useState("");
	const [limit, more] = useState(10);
	const [checked, view] = useState<{
		input: typeof options;
		library: typeof desk.library;
		ocr: boolean;
		data: Trace;
	}>();
	const matches = options.filter((n) =>
		[n.name, ...(n.aliases ?? []), n.origin, t(`names.${n.type}`)]
			.join(" ")
			.toLowerCase()
			.includes(search.trim().toLowerCase()),
	);
	const id = matches.find((m) => m.key === key)?.key ?? matches[0]?.key;
	const result =
		checked?.input === options &&
		checked.library === desk.library &&
		checked.ocr === ocr &&
		checked.data.root.key === id
			? checked.data
			: undefined;
	async function run(signal: AbortSignal) {
		if (!id || !desk.current()) return;
		view(undefined);
		const data = await trace(
			access(desk, ocr, signal),
			researchOf(desk.state),
			id,
		);
		if (!signal.aborted && desk.current()) {
			more(10);
			view({ input: options, library: desk.library, ocr, data });
		}
	}
	return (
		<section className="oa-card">
			<h3>
				<Network size={16} />
				{t("graph")}
			</h3>
			<p>{t("graphHelp")}</p>
			{!options.length ? (
				<p>{t("graphNone")}</p>
			) : (
				<>
					<input
						type="search"
						value={search}
						onChange={(e) => {
							filter(e.target.value);
							view(undefined);
						}}
						placeholder={t("filter")}
						aria-label={t("filter")}
					/>
					<label>
						{t("entity")} · {matches.length}
						<select
							value={id ?? ""}
							onChange={(e) => {
								select(e.target.value);
								view(undefined);
							}}
						>
							{matches.map((n) => (
								<option value={n.key} key={n.key}>
									{t(`names.${n.type}`)} · {n.name}
									{n.aliases?.length ? ` · ${n.aliases.join(" / ")}` : ""}
									{n.origin
										? ` · ${n.origin.slice(0, 95)} · ${n.key.slice(0, 8)}`
										: ""}
								</option>
							))}
						</select>
					</label>
					<div className="oa-line">
						<Button
							size="sm"
							disabled={!id}
							onClick={() => void perform(run, t("unavailable"))}
						>
							{t("trace")}
						</Button>
					</div>
				</>
			)}
			{result && (
				<>
					<p role="status">{t("pathCount", { n: result.paths.length })}</p>
					{result.partial && <p>{t("graphPartial")}</p>}
					{result.unchecked > 0 && (
						<p>{t("graphBlocked", { n: result.unchecked })}</p>
					)}
					{result.root.type === "Project" &&
						!result.paths.some(
							(p) => p.first.row.predicate === "PROJECT_STATUS",
						) && <p className="oa-connection">{t("projectUnknown")}</p>}
					{result.paths.slice(0, limit).map(({ first, next }) => (
						<section key={first.candidate.id} className="oa-term">
							<Evidence step={first} show={show} />
							{!!next.length && (
								<span>
									{t("graphFrom")} · {first.to.name}
								</span>
							)}
							{next.map((edge) => (
								<div className="oa-connection" key={edge.candidate.id}>
									<Evidence step={edge} show={show} />
								</div>
							))}
						</section>
					))}
					{result.paths.length > limit && (
						<Button
							variant="outline"
							size="sm"
							onClick={() => more(limit + 10)}
						>
							{l("browse")}
						</Button>
					)}
				</>
			)}
		</section>
	);
}

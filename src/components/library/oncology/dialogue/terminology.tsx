import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { refKey } from "@/lib/paper/oncology/dialogue/notebook";
import type { Context } from "@/lib/paper/oncology/dialogue/sources";
import {
	anchorKey,
	choices,
	currentChecks,
	fold,
	type Occurrence,
	type Sense,
	spellings,
	type TermCheck,
	type TermScan,
	vocabulary,
} from "@/lib/paper/oncology/knowledge/lexicon";
import { useDialogue } from "./shared";

export function useTerms() {
	return useTranslation("oncology", { keyPrefix: "terms" }).t;
}

export function senseName(s: Sense) {
	return [s.zh, s.en].filter(Boolean).join(" · ");
}

export function SensePicker({ input }: { input: string }) {
	const { session, controller, workspace } = useDialogue();
	const t = useTerms();
	const options = choices(
		input,
		vocabulary(workspace.research?.terms, workspace.research?.domain),
	);
	if (!session.scope.expand || !options.length) return null;
	const current = options.some((o) => o.id === session.scope.sense)
		? session.scope.sense
		: "";
	return (
		<label className="oa-line oa-meaning">
			{t("choose")}
			<select
				value={current}
				onChange={(e) =>
					controller.scope({ sense: e.target.value || undefined })
				}
			>
				<option value="">{t("raw")}</option>
				{options.map((o) => (
					<option key={o.id} value={o.id}>
						{o.short} · {senseName(o)}
					</option>
				))}
			</select>
		</label>
	);
}

function Use({
	item,
	n,
	senses,
	check,
	seeDefinition,
}: {
	item: Occurrence;
	n: number;
	senses: Sense[];
	check?: TermCheck;
	seeDefinition?: () => void;
}) {
	const t = useTerms();
	const { controller, open } = useDialogue();
	const { anchor: a, suggestion, definition } = item;
	const options = senses.filter((s) => s.short === a.short);
	const [choice, setChoice] = useState<string>();
	const [zh, setZh] = useState("");
	const active = options.find((s) => s.id === check?.sense?.id);
	const selected = choice ?? active?.id ?? suggestion?.id ?? "";
	const novel =
		!!definition &&
		!options.some((o) => spellings(o).includes(definition.toLowerCase()));
	return (
		<article className="oa-term">
			<div className="kb-row">
				<div className="kb-meta">
					<b>
						{a.short} · {t("location", { n })}
					</b>
					{a.page ? (
						<button
							type="button"
							className="kb-link"
							onClick={() => open(a.ref, a.page ?? undefined, null)}
						>
							{t("page", { page: a.page })}
							{a.ocr ? " · OCR" : ""}
						</button>
					) : (
						t("abstract")
					)}
					{t("offset", { n: a.start })}
				</div>
				{active ? (
					<span className="oa-badge">
						{t("reviewed")} · {senseName(active)}
					</span>
				) : (
					<span className="kb-warning">
						{check?.sense ? t("retired") : t("pending")}
					</span>
				)}
			</div>
			<div className="kb-preserve">
				…{a.before}
				<mark>{a.short}</mark>
				{a.after}…
			</div>
			<div className="kb-meta">
				{definition ? (
					<b>
						{t("definition")} · {definition}
					</b>
				) : (
					suggestion && (
						<b>
							{t("guess")} · {senseName(suggestion)}
						</b>
					)
				)}
				{seeDefinition && (
					<button type="button" className="kb-link" onClick={seeDefinition}>
						{t("showDef")}
					</button>
				)}
			</div>
			{!options.length && !definition && <p>{t("noDefinition")}</p>}
			{!!options.length && (
				<div className="oa-line">
					<select
						aria-label={t("manual")}
						value={selected}
						onChange={(e) => setChoice(e.target.value)}
					>
						<option value="">{t("manual")}</option>
						{options.map((s) => (
							<option key={s.id} value={s.id}>
								{senseName(s)}
							</option>
						))}
					</select>
					<Button
						size="sm"
						disabled={!selected || selected === active?.id}
						onClick={() => void controller.reviewWord(item, selected)}
					>
						{t("save")}
					</Button>
					{check?.sense && (
						<Button
							size="sm"
							variant="ghost"
							onClick={() => void controller.reviewWord(item, null)}
						>
							{t("uncheck")}
						</Button>
					)}
				</div>
			)}
			{novel && (
				<div className="oa-line">
					<input
						aria-label={t("zh")}
						placeholder={t("zh")}
						maxLength={80}
						value={zh}
						onChange={(e) => setZh(e.target.value)}
					/>
					<Button
						size="sm"
						variant="outline"
						onClick={() => void controller.reviewWord(item, null, zh.trim())}
					>
						{t("learn")}
					</Button>
				</div>
			)}
		</article>
	);
}

export function Terminology({ scan }: { scan: TermScan }) {
	const { workspace } = useDialogue();
	const t = useTerms();
	const [filter, setFilter] = useState("");
	const [only, setOnly] = useState(false);
	const [focus, setFocus] = useState<Occurrence>();
	const [limit, setLimit] = useState(5);
	const senses = vocabulary(
		workspace.research?.terms,
		workspace.research?.domain,
	);
	const active = new Set(senses.map((s) => s.id));
	const reviewed = currentChecks(workspace.research?.checks);
	const numbers = new Map<string, number>();
	const items = scan.items.map((item) => {
		const n = (numbers.get(item.anchor.short) ?? 0) + 1;
		numbers.set(item.anchor.short, n);
		const check = reviewed.get(anchorKey(item.anchor));
		return { item, n, check };
	});
	const selected = items.filter(({ item, check }) =>
		focus
			? item === focus
			: (!filter || item.anchor.short === filter) &&
				(!only || !check?.sense || !active.has(check.sense.id)),
	);
	const definitions = items.filter(({ item }) => item.definition);
	if (!items.length) return null;
	return (
		<details className="kb-box oa-terms">
			<summary>
				{t("scan", { defs: definitions.length, n: items.length })}
			</summary>
			<div className="oa-stack mt-3">
				<p>{t("explain")}</p>
				{scan.truncated && <p className="kb-warning">{t("truncated")}</p>}
				{focus ? (
					<button
						type="button"
						className="kb-link"
						onClick={() => setFocus(undefined)}
					>
						{t("focus")}
					</button>
				) : (
					<div className="oa-line">
						<select
							aria-label={t("short")}
							value={filter}
							onChange={(e) => {
								setFilter(e.target.value);
								setLimit(5);
							}}
						>
							<option value="">{t("all")}</option>
							{[...numbers.entries()]
								.sort(([a], [b]) => a.localeCompare(b))
								.map(([s, n]) => (
									<option value={s} key={s}>
										{s} · {n}
									</option>
								))}
						</select>
						<label>
							<input
								type="checkbox"
								checked={only}
								onChange={(e) => setOnly(e.target.checked)}
							/>
							{t("onlyPending")}
						</label>
					</div>
				)}
				{!selected.length && <p>{t("none")}</p>}
				{selected.slice(0, limit).map(({ item, n, check }) => {
					const def =
						!item.definition && item.suggestion
							? definitions.find(
									(d) => d.item.suggestion?.id === item.suggestion?.id,
								)?.item
							: undefined;
					return (
						<Use
							key={anchorKey(item.anchor) + check?.id}
							item={item}
							n={n}
							check={check}
							senses={senses}
							seeDefinition={def ? () => setFocus(def) : undefined}
						/>
					);
				})}
				{selected.length > limit && (
					<Button
						variant="outline"
						size="sm"
						onClick={() => setLimit(limit + 10)}
					>
						{t("more")} · {selected.length - limit}
					</Button>
				)}
			</div>
		</details>
	);
}

export function CheckedTerms({
	item,
	preview = false,
}: {
	item: Context;
	preview?: boolean;
}) {
	const { workspace } = useDialogue();
	const t = useTerms();
	const { offset, source } = item;
	if (offset === undefined || !workspace.research?.checks.length) return null;
	const quote = fold(source.quote);
	const senses = vocabulary(
		workspace.research.terms,
		workspace.research.domain,
	);
	const rows = [...currentChecks(workspace.research.checks).values()]
		.filter(({ anchor: a, sense }) => {
			const start = a.start - offset;
			return (
				sense &&
				senses.some((s) => s.id === sense.id) &&
				a.page === source.page &&
				a.ocr === source.ocr &&
				a.pageHash === source.pageHash &&
				refKey(a.ref) === refKey(source.ref) &&
				start >= 0 &&
				quote.startsWith(a.short, start)
			);
		})
		.sort((a, b) => a.anchor.start - b.anchor.start);
	if (!rows.length) return null;
	return (
		<div className="kb-meta">
			<b>{t(preview ? "localOnly" : "savedUse")}</b>
			{rows.map(
				({ id, anchor, sense }) =>
					sense && (
						<span key={id}>
							{anchor.short} · {t("offset", { n: anchor.start })} ·{" "}
							{senseName(sense)}
						</span>
					),
			)}
		</div>
	);
}

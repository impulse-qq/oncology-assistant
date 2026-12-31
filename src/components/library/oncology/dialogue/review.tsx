import {
	ArrowUpRight,
	CheckCheck,
	CircleX,
	RefreshCw,
	ShieldCheck,
} from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { type Answer, SYSTEM } from "@/lib/paper/oncology/dialogue/model";
import {
	MAX_MODEL_SOURCES,
	MAX_QUESTION,
	type Review,
	refKey,
	reviews,
	sourceKey,
} from "@/lib/paper/oncology/dialogue/notebook";
import {
	asksAboutMemory,
	currentTask,
	isLocationClue,
	type Picked,
	reviewGroups,
	reviewWarning,
	type Thread,
} from "@/lib/paper/oncology/dialogue/session";
import { readingAgentPrompt } from "@/lib/paper/oncology/reading-agent";
import { usePaperDomain } from "../domain-context";
import { useMonitor } from "../knowledge/impact";
import { ReadingRecipient } from "../reading-recipient";
import { AssociationForm } from "./association";
import { Dependencies } from "./dependencies";
import { ContextText, Location, Tag } from "./excerpts";
import { useDialogue, useLabels } from "./shared";
import { CheckedTerms } from "./terminology";

export function ClaimField({ thread }: { thread: Thread }) {
	const { controller } = useDialogue();
	const t = useLabels();
	return (
		<label className="kb-field">
			<b>{t("claim")}</b>
			<textarea
				rows={2}
				maxLength={MAX_QUESTION}
				value={thread.draft.claim}
				placeholder={t("claimExample")}
				onChange={(e) => controller.edit({ claim: e.currentTarget.value })}
			/>
			<span>{t("claimRule")}</span>
		</label>
	);
}

const byReview = [
	"supports",
	"refutes",
	"insufficient",
	"different",
	"pending",
] as const;

export function ReviewDigest({ thread }: { thread: Thread }) {
	const { controller, today } = useDialogue();
	const t = useLabels();
	if (
		!thread.draft.claim.trim() ||
		!thread.picked.length ||
		thread.picked.some((p) => p.status === "checking")
	)
		return null;
	const { groups, unavailable, conflicts } = reviewGroups(
		thread,
		controller.shelf,
		today,
	);
	return (
		<section className="kb-digest">
			<h3>{t("myReviews")}</h3>
			{(thread.panel === "later" ||
				thread.panel === "other" ||
				(thread.panel === "review" && thread.mode === "ask")) && (
				<div className="kb-preserve">
					<b>{t("claim")}</b> · {thread.draft.claim}
				</div>
			)}
			{groups.map(({ role, sources, counts }) => (
				<details key={role}>
					<summary>
						<b>{t(`role.${role}`)}</b>
						{byReview
							.filter((key) => counts[key] > 0)
							.map((key) => (
								<span key={key}>
									{t(`direction.${key}`)} {counts[key]}
								</span>
							))}
					</summary>
					{sources.map((source) => (
						<article key={sourceKey(source)} className="kb-advice">
							<div className="kb-row">
								<b>{t(`direction.${source.review}`)}</b>
								<Location source={source} />
							</div>
							<h4>{source.ref.title}</h4>
							<blockquote>{source.quote}</blockquote>
						</article>
					))}
				</details>
			))}
			{unavailable > 0 && (
				<p className="kb-warning">{t("skippedReviews", { n: unavailable })}</p>
			)}
			{conflicts && <p className="kb-warning">{t("mixedReviews")}</p>}
			{groups.length > 0 && <p>{t("reviewBasis")}</p>}
		</section>
	);
}

function Judge({ thread, item }: { thread: Thread; item: Picked }) {
	const { controller } = useDialogue();
	const t = useLabels();
	const { source } = item;
	const same = refKey(thread.subject) === refKey(source.ref);
	const confirmed = same || thread.confirmed.includes(sourceKey(source));
	const canReview = !!thread.draft.claim.trim() && item.status === "current";
	return (
		<div className="kb-judge">
			{!same && canReview && (
				<label>
					<input
						type="checkbox"
						checked={confirmed}
						onChange={(e) => controller.confirmSample(source, e.target.checked)}
					/>
					{t("sameSample")}
				</label>
			)}
			<label>
				{t("myCheck")}
				<select
					disabled={!canReview}
					value={item.status === "dependency" ? "pending" : source.review}
					onChange={(e) => controller.review(source, e.target.value as Review)}
				>
					{reviews.map((value) => (
						<option
							key={value}
							value={value}
							disabled={
								!confirmed && (value === "supports" || value === "refutes")
							}
						>
							{t(`direction.${value}`)}
						</option>
					))}
				</select>
			</label>
		</div>
	);
}

function Chosen({
	item,
	thread,
	review,
}: {
	item: Picked;
	thread: Thread;
	review: boolean;
}) {
	const { controller } = useDialogue();
	const t = useLabels();
	const { source, status } = item;
	const m = useMonitor();
	const lead = isLocationClue(item);
	const selected = thread.send.includes(sourceKey(source));
	const live = status === "current";
	return (
		<div className="kb-selected">
			<div className="kb-row">
				<Tag source={source} thread={thread} />
				<Button
					size="sm"
					variant="ghost"
					onClick={() => controller.select(item)}
				>
					<CircleX />
					{t("drop")}
				</Button>
			</div>
			<h4>{source.ref.title}</h4>
			<div className="oa-line">
				<Location source={source} active={live} />
				<span className={live ? "kb-meta" : "kb-warning"}>
					{t(`status.${status}`)}
				</span>
			</div>
			<blockquote>{source.quote}</blockquote>
			{item.status === "current" && <CheckedTerms item={item} />}
			<ContextText item={item} />
			{source.ocr && <p>{t("ocrHint")}</p>}
			{lead && source.review !== "pending" && (
				<div className="kb-meta">
					{m("historical")} · {t(`direction.${source.review}`)}
				</div>
			)}
			{(!lead || item.required) && <Dependencies thread={thread} item={item} />}
			{!lead &&
				(!!thread.draft.claim.trim() ||
					(review && thread.mode === "check")) && (
					<Judge item={item} thread={thread} />
				)}
			{review && (
				<label className="kb-choose-ai">
					<input
						type="checkbox"
						disabled={!live}
						checked={selected}
						onChange={() => controller.toggle(source)}
					/>
					{t("include")}
				</label>
			)}
		</div>
	);
}

export function Selected({
	thread,
	review = false,
}: {
	thread: Thread;
	review?: boolean;
}) {
	const { controller } = useDialogue();
	const t = useLabels();
	const { picked } = thread;
	return (
		<section className="kb-section">
			<div className="kb-row">
				<h3>
					<CheckCheck size={16} />
					{t("chosen", { n: picked.length })}
				</h3>
				{!!picked.length && (
					<Button
						size="sm"
						variant="ghost"
						onClick={() => void controller.recheck()}
					>
						<RefreshCw />
						{t("recheck")}
					</Button>
				)}
			</div>
			{!picked.length && <p>{t("nothingSelected")}</p>}
			<ReviewDigest thread={thread} />
			{picked.map((item) => (
				<Chosen
					key={sourceKey(item.source)}
					item={item}
					thread={thread}
					review={review}
				/>
			))}
		</section>
	);
}

function Preview({ thread }: { thread: Thread }) {
	const t = useLabels();
	const { t: o } = useTranslation("oncology");
	const { controller, profile, session, settings } = useDialogue();
	const ref = useRef<HTMLElement>(null);
	const { preview } = thread;
	useLayoutEffect(() => {
		if (preview) ref.current?.focus();
	}, [preview]);
	if (!preview) return null;
	const viaAgent = profile && "agentId" in profile;
	return (
		<section tabIndex={-1} ref={ref} className="kb-box kb-preview">
			<h3>
				<ShieldCheck size={16} />
				{t("previewTitle")}
			</h3>
			{profile ? (
				<ReadingRecipient target={profile} />
			) : (
				<b>{t("offlinePreview")}</b>
			)}
			<p>{t("sending", { n: preview.sources.length })}</p>
			{preview.task.mode === "check" &&
				preview.sources.some((s) => s.review === "different") && (
					<p className="kb-warning">{t("previewDifferent")}</p>
				)}
			{preview.missing.length > 0 && (
				<p className="kb-warning">
					{t("needs", { words: preview.missing.join(" · ") })}
				</p>
			)}
			{thread.picked
				.filter(
					(item) =>
						item.status === "current" &&
						preview.sources.some(
							(s) => sourceKey(s) === sourceKey(item.source),
						),
				)
				.map((item) => (
					<CheckedTerms preview key={sourceKey(item.source)} item={item} />
				))}
			{viaAgent && <p>{o("agentPrivacy")}</p>}
			<p>{t("dataNotice")}</p>
			<div className="kb-prompts agentero-scroll">
				{!viaAgent && (
					<>
						<b>{t("system")}</b>
						<pre>{SYSTEM}</pre>
					</>
				)}
				<b>{t("message")}</b>
				<pre>
					{viaAgent ? readingAgentPrompt(preview.input) : preview.input}
				</pre>
			</div>
			<div className="oa-line">
				<Button
					type="button"
					variant="outline"
					onClick={() => controller.cancelPreview()}
				>
					{t("backEdit")}
				</Button>
				{profile ? (
					<Button
						type="button"
						disabled={!!session.pending || preview.missing.length > 0}
						onClick={() => void controller.send()}
					>
						{t("send")}
						<ArrowUpRight />
					</Button>
				) : (
					<Button type="button" onClick={settings}>
						{t("configure")}
					</Button>
				)}
			</div>
		</section>
	);
}

function AIAnswer({ answer, thread }: { answer: Answer; thread: Thread }) {
	const { controller } = useDialogue();
	const t = useLabels();
	return (
		<div className="kb-answer">
			<div className="kb-me">{answer.request.task.text}</div>
			<h3>{t("response")}</h3>
			<p>{t("aiHint")}</p>
			{answer.rejected > 0 && (
				<p className="kb-warning">{t("badItems", { n: answer.rejected })}</p>
			)}
			{answer.items.map(({ id, source, suggestion }) => {
				const item = thread.picked.find(
					(p) => sourceKey(p.source) === sourceKey(source),
				);
				const warning =
					suggestion &&
					reviewWarning(thread, answer.request.task, item, suggestion.relation);
				return (
					<article className="kb-advice" key={id}>
						<div className="kb-row">
							<b>
								{id} · {source.ref.title}
							</b>
							<Location source={source} active={item?.status === "current"} />
						</div>
						<blockquote>{source.quote}</blockquote>
						{suggestion ? (
							<div>
								{warning && (
									<div className="kb-warning" role="status">
										{t(warning)}
									</div>
								)}
								<span className="kb-ai-label">
									{suggestion.relation === "observation"
										? t("direction.observation")
										: t("suggested", {
												value: t(`direction.${suggestion.relation}`),
											})}
								</span>
								{suggestion.reason && (
									<div className="kb-preserve">{suggestion.reason}</div>
								)}
							</div>
						) : (
							<span className="kb-warning">{t("missingItem")}</span>
						)}
						{item && answer.request.task.mode === "check" && (
							<Judge thread={thread} item={item} />
						)}
					</article>
				);
			})}
			<Button
				variant="outline"
				size="sm"
				onClick={() => void controller.follow(t("phrase.record"), "record")}
			>
				{t("record")}
			</Button>
		</div>
	);
}

export function ReviewPanel({ thread }: { thread: Thread }) {
	const { domain } = usePaperDomain();
	const t = useLabels();
	const { controller, profile, settings, workspace, modelSources } =
		useDialogue();
	const { t: model } = useTranslation("oncology", { keyPrefix: "modeling" });
	const eligible = thread.picked
		.filter((c) => c.status === "current")
		.map((c) => c.source);
	const configured = !!profile;
	const { ask, mode, draft, send, preview, answers } = thread;
	const local = thread.follow.trim() || thread.localQuestion;
	const last = thread.earlierOnly ? undefined : answers[0];
	const previous = last ? answers.slice(1) : answers;
	const result = useRef<HTMLElement>(null);
	useLayoutEffect(() => {
		if (last) result.current?.focus();
	}, [last]);
	return (
		<div className="oa-stack">
			<div className="kb-box">
				<div className="oa-line">
					{(["ask", "check"] as const).map((tab) => (
						<Button
							type="button"
							variant="outline"
							size="sm"
							key={tab}
							aria-pressed={tab === mode}
							onClick={() => controller.mode(tab)}
						>
							{t(tab)}
						</Button>
					))}
				</div>
				{mode === "check" ? (
					<ClaimField thread={thread} />
				) : (
					<>
						<label className="kb-field">
							<b>{t("questionForAI")}</b>
							<textarea
								rows={2}
								maxLength={MAX_QUESTION}
								placeholder={t("askExample")}
								value={ask}
								onChange={(e) =>
									controller.change({ ask: e.currentTarget.value })
								}
							/>
						</label>
						{(draft.text || local) && (
							<div className="oa-line">
								{draft.text && draft.text !== ask && (
									<button
										type="button"
										className="kb-link"
										onClick={() => controller.change({ ask: draft.text })}
									>
										{t("copyQuestion")}
									</button>
								)}
								{local && local !== draft.text && local !== ask && (
									<button
										type="button"
										className="kb-link"
										onClick={() => controller.change({ ask: local })}
									>
										{t("copyLocal")}
									</button>
								)}
							</div>
						)}
						{asksAboutMemory(ask) && (
							<p className="kb-warning">{t("personalPrompt")}</p>
						)}
					</>
				)}
				<p>{t("aiScope")}</p>
			</div>
			<Selected thread={thread} review />
			{modelSources && !!eligible.length && (
				<div className="oa-line">
					<Button
						size="sm"
						variant="outline"
						onClick={() => modelSources(eligible)}
					>
						{model("take")}
					</Button>
					<small>
						{eligible.length < thread.picked.length &&
							model("eligible", {
								n: eligible.length,
								total: thread.picked.length,
							})}{" "}
						{model("evidenceNote")}
					</small>
				</div>
			)}
			{domain.clinical && (
				<AssociationForm
					key={workspace.research?.links?.length ?? 0}
					thread={thread}
				/>
			)}
			{!preview && (
				<div className="kb-box">
					<div className="kb-row">
						<b>{t("forAI", { n: send.length, max: MAX_MODEL_SOURCES })}</b>
						<div className="oa-line">
							{!configured && (
								<Button variant="outline" size="sm" onClick={settings}>
									{t("configure")}
								</Button>
							)}
							<Button
								type="button"
								disabled={!send.length || !currentTask(thread).text.trim()}
								onClick={() => controller.preview()}
							>
								<ShieldCheck />
								{t("preview")}
							</Button>
						</div>
					</div>
					<p>{t(configured ? "private" : "withoutModel")}</p>
				</div>
			)}
			<Preview thread={thread} />
			{!!answers.length && (
				<section ref={result} tabIndex={-1} className="oa-stack">
					{last && <AIAnswer thread={thread} answer={last} />}
					{previous.length > 0 && (
						<details key={last ? "withAnswer" : "earlierOnly"}>
							<summary>{t("previous", { n: previous.length })}</summary>
							{previous.map((answer, i) => (
								<AIAnswer
									key={answer.request.input + String(i)}
									thread={thread}
									answer={answer}
								/>
							))}
						</details>
					)}
				</section>
			)}
		</div>
	);
}

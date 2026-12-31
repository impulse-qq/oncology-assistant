import { BookmarkPlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MAX_QUESTION, refKey } from "@/lib/paper/oncology/dialogue/notebook";
import {
	edited,
	isLocationClue,
	type Thread,
} from "@/lib/paper/oncology/dialogue/session";
import { usePaperDomain } from "../domain-context";
import { History, WatchChoice } from "./dependencies";
import { Results } from "./lookup";
import { ClaimField, ReviewDigest, Selected } from "./review";
import { QueryLine, useDialogue, useLabels } from "./shared";
import { TeamSupplements } from "./team";

function DateField({ thread }: { thread: Thread }) {
	const { today, controller } = useDialogue();
	const t = useLabels();
	const { asked } = thread.draft;
	return (
		<div>
			<div className="oa-line">
				<label>
					<b>{t("date")}</b>
					<input
						type="date"
						max={today}
						value={asked ?? ""}
						onChange={(e) =>
							controller.edit({ asked: e.target.value || undefined })
						}
					/>
				</label>
				<button
					type="button"
					className="kb-link"
					onClick={() => controller.edit({ asked: asked ? undefined : today })}
				>
					{t(asked ? "clearDate" : "useToday")}
				</button>
			</div>
			<p className={asked && asked > today ? "kb-warning" : ""}>
				{t(asked && asked > today ? "notice.badDate" : "dateHint")}
			</p>
		</div>
	);
}

export function RelatedPanel({ thread }: { thread: Thread }) {
	const { controller } = useDialogue();
	const { related } = thread;
	const { domain } = usePaperDomain();
	const anyTime = thread.panel === "other";
	const t = useLabels();
	return (
		<div className="oa-stack">
			<section className="kb-box">
				<div className="oa-line">
					{(["later", "other"] as const).map((key) => (
						<Button
							key={key}
							size="sm"
							variant="outline"
							aria-pressed={thread.panel === key}
							onClick={() => void controller.follow(t(`phrase.${key}`), key)}
						>
							{t(`range.${key}`)}
						</Button>
					))}
				</div>
				{!anyTime && <DateField thread={thread} />}
				<p>{t(anyTime ? "anyTime" : "dateRule")}</p>
				<QueryLine
					value={anyTime ? thread.otherQuery : thread.laterQuery}
					placeholder={t(anyTime ? "otherQuery" : "laterQuery")}
					onChange={(value) =>
						controller.change(
							anyTime ? { otherQuery: value } : { laterQuery: value },
						)
					}
					submit={() => void controller.findRelated()}
					action={t(anyTime ? "otherFind" : "laterFind")}
					empty
				/>
			</section>
			{related && related.kind === thread.panel && (
				<>
					<ReviewDigest thread={thread} />
					<div className="kb-box kb-coverage" role="status">
						{related.kind === "later" ? (
							<>
								<b>
									{t("laterCount", {
										day: thread.draft.asked,
										n: related.eligible.length,
									})}
								</b>
								<p>
									{t("excluded", {
										same: related.sameDay,
										unregistered: related.unregistered,
										earlier: related.earlier,
										unknown: related.unknown,
										copies: related.duplicate,
									})}
								</p>
								{!related.eligible.length ? (
									<p>{t("noLater")}</p>
								) : (
									<p>{t("laterHint")}</p>
								)}
							</>
						) : (
							<b>
								{t("otherCount", {
									n: related.eligible.length,
									copies: related.duplicate,
								})}
							</b>
						)}
					</div>
					{domain.clinical && !!related.eligible.length && (
						<TeamSupplements thread={thread} />
					)}
					{!!related.eligible.length && (
						<Results
							key={related.query}
							data={related}
							articles={related.eligible}
						/>
					)}
				</>
			)}
		</div>
	);
}

export function RecordPanel({ thread }: { thread: Thread }) {
	const { controller, busy, confirmRemove, session, today } = useDialogue();
	const t = useLabels();
	const { draft, origin, subject } = thread;
	const { text, asked, reflection, next } = draft;
	const article = controller.shelf.byRef.get(refKey(subject));
	const valid =
		!!text.trim() && (!asked || asked <= today) && !!(origin || article);
	const note = session.scope.personal && article?.paper?.memo?.trim();
	const query = thread.initial;
	const local = thread.follow.trim() || thread.localQuestion;
	const ask = thread.ask.trim();
	return (
		<div className="oa-stack">
			<section className="kb-box">
				<h3>{t(origin ? "editTitle" : "recordTitle")}</h3>
				<p>{t("saveNotice")}</p>
				{origin && <p>{t("replaces", { day: origin.updated })}</p>}
				<label className="kb-field">
					<b>{t("myQuestion")}</b>
					<textarea
						rows={3}
						maxLength={MAX_QUESTION}
						placeholder={t("questionExample")}
						value={text}
						onChange={(e) => controller.edit({ text: e.currentTarget.value })}
					/>
				</label>
				{!text && (query || note || local || ask) && (
					<div className="oa-line">
						{ask && (
							<button
								type="button"
								className="kb-link"
								onClick={() => controller.edit({ text: ask })}
							>
								{t("useAsk")}
							</button>
						)}
						{local && local !== ask && local !== query && (
							<button
								type="button"
								className="kb-link"
								onClick={() => controller.edit({ text: local })}
							>
								{t("copyLocal")}
							</button>
						)}
						{query && query !== ask && (
							<button
								type="button"
								className="kb-link"
								onClick={() => controller.edit({ text: query })}
							>
								{t("useQuery")}
							</button>
						)}
						{note && note.length <= MAX_QUESTION && (
							<button
								type="button"
								className="kb-link"
								onClick={() => controller.edit({ text: note })}
							>
								{t("useNote")}
							</button>
						)}
					</div>
				)}
				<DateField thread={thread} />
				<WatchChoice thread={thread} />
				<History thread={thread} />
				<ClaimField thread={thread} />
				<label className="kb-field">
					<b>{t("reflection")}</b>
					<textarea
						rows={3}
						maxLength={6000}
						value={reflection}
						placeholder={t("myFinding")}
						onChange={(e) =>
							controller.edit({ reflection: e.currentTarget.value })
						}
					/>
				</label>
				<label className="kb-field">
					<b>{t("next")}</b>
					<textarea
						rows={2}
						maxLength={MAX_QUESTION}
						value={next}
						placeholder={t("nextExample")}
						onChange={(e) => controller.edit({ next: e.currentTarget.value })}
					/>
				</label>
			</section>
			<Selected thread={thread} />
			{thread.picked.some(
				(p) => p.status !== "current" && !isLocationClue(p),
			) && <p className="kb-warning">{t("stale")}</p>}
			<div className="kb-row kb-save">
				<Button
					disabled={busy || !valid || !edited(thread)}
					onClick={() => void controller.save()}
				>
					<BookmarkPlus />
					{t(origin ? "update" : "save")}
				</Button>
				{origin && (
					<Button
						variant="destructive"
						size="sm"
						disabled={busy}
						onClick={confirmRemove}
					>
						<Trash2 />
						{t("delete")}
					</Button>
				)}
			</div>
		</div>
	);
}

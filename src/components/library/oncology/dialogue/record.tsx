import { BookmarkPlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MAX_QUESTION, refKey } from "@/lib/paper/oncology/dialogue/notebook";
import { edited, type Thread } from "@/lib/paper/oncology/dialogue/session";
import { Results } from "./lookup";
import { ClaimField, ReviewDigest, Selected } from "./review";
import { QueryLine, useDialogue, useLabels } from "./shared";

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

export function LaterPanel({ thread }: { thread: Thread }) {
	const { controller } = useDialogue();
	const { later } = thread;
	const t = useLabels();
	return (
		<div className="oa-stack">
			<section className="kb-box">
				<DateField thread={thread} />
				<p>{t("dateRule")}</p>
				<QueryLine
					value={thread.laterQuery}
					placeholder={t("laterQuery")}
					onChange={(value) => controller.change({ laterQuery: value })}
					submit={() => void controller.findLater()}
					action={t("laterFind")}
					empty
				/>
			</section>
			{later && (
				<>
					<ReviewDigest thread={thread} />
					<div className="kb-box" role="status">
						<b>
							{t("laterCount", {
								day: thread.draft.asked,
								n: later.eligible.length,
							})}
						</b>
						<p>
							{t("excluded", {
								same: later.sameDay,
								unregistered: later.unregistered,
								earlier: later.earlier,
								unknown: later.unknown,
								copies: later.duplicate,
							})}
						</p>
						{!later.eligible.length ? (
							<p>{t("noLater")}</p>
						) : (
							<p>{t("laterHint")}</p>
						)}
					</div>
					{!!later.eligible.length && (
						<Results key={later.query} data={later} articles={later.eligible} />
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
	const query = session.result?.query;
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
				{!text && (query || note) && (
					<div className="oa-line">
						{query && (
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
			{thread.picked.some((p) => p.status !== "current") && (
				<p className="kb-warning">{t("stale")}</p>
			)}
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

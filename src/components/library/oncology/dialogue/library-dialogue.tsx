import {
	BookmarkPlus,
	BookOpenText,
	CalendarSearch,
	CirclePlus,
	ListRestart,
	MessageSquareQuote,
	ShieldCheck,
	X,
} from "lucide-react";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { useStore } from "zustand";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { refKey } from "@/lib/paper/oncology/dialogue/notebook";
import { edited, type Thread } from "@/lib/paper/oncology/dialogue/session";
import { Reading } from "./excerpts";
import { FileResult } from "./file-clues";
import { Lookup, SavedQuestions, ScopeOptions } from "./lookup";
import { RecordPanel, RelatedPanel } from "./record";
import { ReviewDigest, ReviewPanel } from "./review";
import {
	DialogueContext,
	Mine,
	type Props,
	QueryLine,
	useDialogue,
	useLabels,
} from "./shared";
import "./dialogue.css";

function Subject({ thread }: { thread: Thread }) {
	const { controller, leave, session } = useDialogue();
	const t = useLabels();
	const article = controller.shelf.byRef.get(refKey(thread.subject));
	const { origin, draft } = thread;
	const more = article?.questions.filter((q) => q.id !== origin?.id) ?? [];
	const show = thread.panel === "subject";
	return (
		<section className="kb-subject">
			<div className="kb-row">
				<div className="kb-meta">
					<b>{t("discussing")}</b>
					{origin && <span>{t("updatedOn", { day: origin.updated })}</span>}
					{edited(thread) && <span>{t("unsaved")}</span>}
				</div>
				<button
					type="button"
					className="kb-link"
					onClick={() => leave(() => controller.back())}
				>
					<ListRestart size={15} />
					{t("change")}
				</button>
			</div>
			<h2>{thread.subject.title}</h2>
			{show && thread.clue && <FileResult item={thread.clue} />}
			{!article && (
				<div className="kb-warning">{t("notice.missingSubject")}</div>
			)}
			{article &&
				session.scope.personal &&
				(show ? (
					<Mine article={article} full />
				) : (
					article.paper?.memo.trim() && (
						<details>
							<summary>{t("memo")}</summary>
							<Mine article={article} full />
						</details>
					)
				))}
			{draft.text && (
				<div className="kb-personal">
					<div className="kb-meta">
						<b>{t("concern")}</b>
						{draft.asked ? t("askedOn", { day: draft.asked }) : t("undated")}
					</div>
					<div className="kb-preserve">{draft.text}</div>
					{show && draft.claim && (
						<div className="kb-preserve">
							<b>{t("claim")}</b> · {draft.claim}
						</div>
					)}
					{show && draft.reflection && (
						<div className="kb-preserve">
							<b>{t("reflection")}</b> · {draft.reflection}
						</div>
					)}
					{show && draft.next && (
						<div className="kb-preserve">
							<b>{t("next")}</b> · {draft.next}
						</div>
					)}
				</div>
			)}
			{show && <ReviewDigest thread={thread} />}
			{show && !!more.length && <SavedQuestions items={more} inline />}
			{!session.scope.personal && <small>{t("personalOff")}</small>}
		</section>
	);
}

const actions = {
	read: BookOpenText,
	later: CalendarSearch,
	review: MessageSquareQuote,
	record: BookmarkPlus,
};

function Conversation({ thread }: { thread: Thread }) {
	const { controller } = useDialogue();
	const t = useLabels();
	const { panel, lastTurn, picked } = thread;
	const primary = controller.shelf.byRef.has(refKey(thread.subject));
	return (
		<div className="oa-stack">
			{panel === "subject" && thread.initial && (
				<div className="kb-me">{thread.initial}</div>
			)}
			<Subject thread={thread} />
			<div className="kb-follow">
				<QueryLine
					value={thread.follow}
					placeholder={t("followHint")}
					onChange={(value) => controller.change({ follow: value })}
					action={t("continue")}
					submit={() => void controller.follow()}
				/>
				<div className="kb-actions">
					{(Object.keys(actions) as (keyof typeof actions)[]).map((key) => {
						const Icon = actions[key];
						return (
							<Button
								key={key}
								variant="outline"
								size="sm"
								type="button"
								aria-pressed={
									panel === key || (key === "later" && panel === "other")
								}
								disabled={!primary && key !== "record"}
								onClick={() => void controller.follow(t(`phrase.${key}`), key)}
							>
								<Icon />
								{t(`step.${key}`)}
								{key === "review" && !!picked.length && (
									<span>{picked.length}</span>
								)}
							</Button>
						);
					})}
				</div>
				{panel === "subject" ? (
					<p>{t("followRule")}</p>
				) : (
					(panel === "read" || panel === "later" || panel === "other") && (
						<ScopeOptions thread />
					)
				)}
			</div>
			{lastTurn && <div className="kb-me">{lastTurn.text}</div>}
			{panel === "read" && <Reading thread={thread} />}
			{(panel === "later" || panel === "other") && (
				<RelatedPanel thread={thread} />
			)}
			{panel === "record" && <RecordPanel thread={thread} />}
			{panel === "review" && <ReviewPanel thread={thread} />}
			{(panel === "read" || panel === "later" || panel === "other") &&
				picked.length > 0 && (
					<div className="kb-row kb-selection-bar">
						<b>{t("chosen", { n: picked.length })}</b>
						<div className="oa-line">
							<Button
								size="sm"
								onClick={() =>
									void controller.follow(t("phrase.review"), "review")
								}
							>
								{t("step.review")}
							</Button>
							<Button
								size="sm"
								variant="outline"
								onClick={() =>
									void controller.follow(t("phrase.record"), "record")
								}
							>
								{t("record")}
							</Button>
						</div>
					</div>
				)}
		</div>
	);
}

export function LibraryDialogue(props: Props) {
	const { controller, workspace, library, today, zh, profile } = props;
	const session = useStore(controller.store);
	const { thread, pending, notice } = session;
	const t = useLabels();
	const [confirm, setConfirm] = useState<{
		kind: "discard" | "delete";
		go: () => void;
	}>();
	const top = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		controller.attach({ state: workspace, library, today, zh, profile });
	}, [controller, workspace, library, today, zh, profile]);
	useLayoutEffect(() => () => controller.detach(), [controller]);
	const page =
		thread?.lastTurn ??
		thread?.subject ??
		session.result?.query ??
		session.overview ??
		"start";
	useLayoutEffect(() => {
		if (top.current && page)
			top.current.closest(".oa-main")?.scrollTo({ top: 0 });
	}, [page]);
	const results = !thread
		? session.result
		: thread.panel === thread.related?.kind
			? thread.related
			: undefined;
	const reading = thread?.panel === "read" ? thread.reading : undefined;
	useLayoutEffect(() => {
		if (!results && !reading) return;
		// Keep the query in view when it fits. Never scroll into the closed
		// "browse all" list when a search found nothing.
		let selector: string;
		if (reading) {
			selector = reading.quotes.length ? ".kb-passage" : ".kb-status";
		} else if (results?.scan) {
			selector = results.scan.results.length
				? ".kb-scan .kb-match"
				: ".kb-scan";
		} else if (results?.reviewed) {
			selector = ".kb-reviewed";
		} else if (results && "eligible" in results) {
			// Date eligibility and excluded studies matter before ranking.
			selector = ".kb-coverage";
		} else {
			selector = results?.search.hits.length
				? ".kb-result-head ~ .kb-match"
				: ".kb-result-head";
		}
		top.current?.querySelector(selector)?.scrollIntoView({ block: "nearest" });
	}, [results, reading]);

	const leave = useCallback(
		(go: () => void) => {
			if (
				thread &&
				(edited(thread) ||
					thread.answers.length ||
					thread.ask.trim() ||
					thread.follow.trim())
			)
				setConfirm({ kind: "discard", go });
			else go();
		},
		[thread],
	);
	const handled = useRef<Props["resume"]>(undefined);
	const submitted = useRef<Props["query"]>(undefined);
	const { query, modelTopic } = props;
	useEffect(() => {
		if (!query || pending || submitted.current === query) return;
		submitted.current = query;
		query.consume();
		leave(() => {
			controller.back();
			void controller.ask(query.intent, modelTopic);
		});
	}, [query, pending, leave, controller, modelTopic]);
	const jump = props.resume;
	useEffect(() => {
		if (!jump || pending || handled.current === jump) return;
		handled.current = jump;
		jump.consume();
		leave(() => void controller.resumeQuestion(jump.id, jump.paper));
	}, [jump, pending, leave, controller]);
	const confirmRemove = () =>
		setConfirm({ kind: "delete", go: () => void controller.remove() });
	return (
		<DialogueContext.Provider
			value={{ ...props, session, leave, confirmRemove }}
		>
			<div className="kb-root" ref={top}>
				<div className="kb-top kb-row">
					<div className="kb-meta">
						<ShieldCheck size={15} />
						<b>{t("local")}</b>
						<span>{t("privateHint")}</span>
					</div>
					<Button
						type="button"
						size="sm"
						variant="outline"
						disabled={!!pending}
						onClick={() => leave(() => controller.clear())}
					>
						<CirclePlus />
						{t("start")}
					</Button>
				</div>
				{(pending || notice) && (
					<div
						role="status"
						className="kb-feedback kb-row"
						data-saved={(!pending && notice === "savedQuestion") || undefined}
					>
						<span className="flex-1">
							{pending
								? t(`pending.${pending}`)
								: notice
									? t(`notice.${notice}`)
									: ""}
						</span>
						{pending && pending !== "writing" && (
							<Button
								variant="outline"
								size="sm"
								onClick={() => controller.cancel()}
							>
								{t("stop")}
							</Button>
						)}
						{!pending && (
							<Button
								type="button"
								size="icon-sm"
								variant="ghost"
								aria-label={t("dismissNotice")}
								onClick={() => controller.dismissNotice()}
							>
								<X />
							</Button>
						)}
					</div>
				)}
				<fieldset
					disabled={!!pending}
					className="min-w-0"
					aria-busy={!!pending}
				>
					{thread ? <Conversation thread={thread} /> : <Lookup />}
				</fieldset>
				<Dialog
					open={!!confirm}
					onOpenChange={(open) => {
						if (!open) setConfirm(undefined);
					}}
				>
					<DialogContent>
						<DialogHeader>
							<DialogTitle>
								{t(confirm?.kind === "delete" ? "delete" : "discard")}
							</DialogTitle>
							<DialogDescription>
								{t(confirm?.kind === "delete" ? "deleteHint" : "discardHint")}
							</DialogDescription>
						</DialogHeader>
						<DialogFooter>
							<Button variant="outline" onClick={() => setConfirm(undefined)}>
								{t("cancel")}
							</Button>
							<Button
								variant="destructive"
								onClick={() => {
									setConfirm(undefined);
									confirm?.go();
								}}
							>
								{t(
									confirm?.kind === "delete"
										? "confirmDelete"
										: "confirmDiscard",
								)}
							</Button>
						</DialogFooter>
					</DialogContent>
				</Dialog>
			</div>
		</DialogueContext.Provider>
	);
}

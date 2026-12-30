import type {
	ClueList_Serialize as ClueList,
	ClueScope,
	FileClue_Serialize as FileClue,
} from "@/generated/bindings";
import type { ClaimResult } from "../knowledge/claims.ts";
import type { Connections } from "../knowledge/connections.ts";
import type { Requirement, Tracking } from "../knowledge/tracking.ts";
import { matches } from "../workspace.ts";
import type { Answer, Request, Suggestion, Task } from "./model.ts";
import {
	MAX_MODEL_SOURCES,
	MAX_SOURCES,
	type PaperRef,
	type Question,
	type Review,
	refKey,
	type Source,
	sourceKey,
} from "./notebook.ts";
import type { Scope, Search } from "./recall.ts";
import {
	type Article,
	catalogDay,
	type laterPapers,
	type otherPapers,
	type Shelf,
} from "./shelf.ts";
import type { Context, evidenceStatus, PdfScan, Reading } from "./sources.ts";

export type Panel =
	| "subject"
	| "read"
	| "later"
	| "other"
	| "review"
	| "record";
export type Step = Exclude<Panel, "subject">;
export type Draft = Pick<
	Question,
	"text" | "asked" | "claim" | "reflection" | "next"
>;
export type Picked = Context & {
	status:
		| ReturnType<typeof evidenceStatus>
		| "checking"
		| "unchecked"
		| "ocrOff"
		| "dependency";
	required?: Requirement;
};
export function isLocationClue(item: Picked) {
	return item.status === "ambiguous" || item.status === "references";
}
export type Result = {
	reviewed?: ClaimResult;
	query: string;
	search: Search;
	scan?: PdfScan;
	unlinked?: Question[];
	connections?: Connections;
};
type Related = Result &
	(
		| ({ kind: "later" } & NonNullable<ReturnType<typeof laterPapers>>)
		| ({ kind: "other" } & ReturnType<typeof otherPapers>)
	);
export type Thread = {
	subject: PaperRef;
	origin?: Question;
	tracking?: Tracking;
	watch?: boolean;
	clue?: FileClue;
	draft: Draft;
	panel: Panel;
	follow: string;
	initial: string;
	localQuestion: string;
	keywords: string;
	laterQuery: string;
	otherQuery: string;
	lastTurn?: { panel: Step; text: string };
	readingTarget?: PaperRef;
	primaryKeywords: string;
	reading?: Reading;
	related?: Related;
	picked: Picked[];
	confirmed: string[];
	send: string[];
	mode: Task["mode"];
	ask: string;
	preview?: Request;
	answers: Answer[];
	earlierOnly?: boolean;
};
export type Pending =
	| "lookup"
	| "clues"
	| "scan"
	| "reading"
	| "checking"
	| "model"
	| "writing";
export type Notice =
	| "missingSubject"
	| "needDate"
	| "badDate"
	| "unverified"
	| "limit"
	| "modelLimit"
	| "badReply"
	| "changed"
	| "restored"
	| "linked"
	| "savedQuestion"
	| "removedQuestion"
	| "cancelled"
	| "updated"
	| "saveFailed"
	| "missingSelection"
	| "clueChanged"
	| "modelFailed"
	| "failed";
export type Session = {
	scope: Scope & { ocr: boolean };
	input: string;
	overview?: string;
	result?: Result;
	files?: { scope: ClueScope; phrase: string; result: ClueList };
	thread?: Thread;
	pending?: Pending;
	notice?: Notice;
};

export function start(): Session {
	return { input: "", scope: { personal: true, expand: true, ocr: false } };
}

const blank: Draft = { text: "", claim: "", reflection: "", next: "" };

export function begin(
	subject: PaperRef,
	query: string,
	saved?: Question,
	tracking?: Tracking,
): Thread {
	const { text, claim, asked, reflection, next } = saved ?? blank;
	const keywords = query || (saved?.text ?? subject.title).slice(0, 500);
	return {
		subject,
		origin: saved,
		tracking,
		watch: tracking?.watch ?? false,
		draft: { text, claim, asked, reflection, next },
		panel: "subject",
		follow: "",
		initial: query,
		localQuestion: query,
		keywords,
		primaryKeywords: keywords,
		otherQuery: query || (saved?.text ?? "").slice(0, 500),
		laterQuery: [query || saved?.text, subject.title]
			.filter(Boolean)
			.join(" ")
			.slice(0, 500),
		picked:
			saved?.sources.map((source, index) => ({
				required: tracking?.bindings.find((b) => b.index === index)
					?.requirement,
				source,
				context: "",
				status: "checking" as const,
			})) ?? [],
		confirmed:
			saved?.sources
				.filter((s) => s.review === "supports" || s.review === "refutes")
				.map(sourceKey) ?? [],
		send: [],
		mode: claim ? "check" : "ask",
		ask: "",
		answers: [],
	};
}

export function sourceRole(
	thread: Thread,
	ref: PaperRef,
	added?: string,
	today?: string,
) {
	if (refKey(ref) === refKey(thread.subject)) return "primary";
	if (
		thread.draft.asked &&
		!matches(thread.subject, ref) &&
		added &&
		today &&
		added > thread.draft.asked &&
		added <= today
	)
		return "later";
	return "other";
}

type Group = {
	role: ReturnType<typeof sourceRole>;
	sources: Source[];
	counts: Record<Review, number>;
};

/** The unit is a reader-checked passage, not an independent study or vote.
 * Rebuild groups from live registration dates and status every time. */
export function reviewGroups(thread: Thread, shelf: Shelf, today: string) {
	const groups: Group[] = (["primary", "later", "other"] as const).map(
		(role) => ({
			role,
			sources: [],
			counts: {
				pending: 0,
				supports: 0,
				refutes: 0,
				insufficient: 0,
				different: 0,
			},
		}),
	);
	let unavailable = 0;
	const primary = shelf.byRef.has(refKey(thread.subject));
	for (const { source, status } of thread.picked) {
		const article = shelf.byRef.get(refKey(source.ref));
		if (!primary || !article || status !== "current") {
			unavailable++;
			continue;
		}
		const added = article.row && catalogDay(article.row.added_at);
		const role = sourceRole(thread, source.ref, added, today);
		const group = groups.find((g) => g.role === role);
		if (!group) continue;
		group.sources.push(source);
		group.counts[source.review]++;
	}
	const conflicts =
		groups.some((g) => g.counts.supports > 0) &&
		groups.some((g) => g.counts.refutes > 0);
	return {
		groups: groups.filter((g) => g.sources.length),
		unavailable,
		conflicts,
	};
}

export function edited(thread: Thread) {
	const saved = thread.origin;
	const from = saved ?? blank;
	if (
		(["text", "claim", "reflection", "next", "asked"] as const).some(
			(k) => from[k] !== thread.draft[k],
		)
	)
		return true;
	if (
		!!thread.watch !== !!thread.tracking?.watch ||
		thread.picked.length !== (saved?.sources.length ?? 0)
	)
		return true;
	return thread.picked.some(({ source, required }, i) => {
		const old = saved?.sources[i];
		return (
			!old ||
			sourceKey(old) !== sourceKey(source) ||
			required !==
				thread.tracking?.bindings.find((b) => b.index === i)?.requirement ||
			old.review !== source.review
		);
	});
}

export function changeDraft(
	thread: Thread,
	values: Partial<Draft>,
): Partial<Thread> {
	const draft = { ...thread.draft, ...values };
	const reset = draft.claim !== thread.draft.claim;
	return {
		draft,
		preview: undefined,
		...(reset
			? {
					confirmed: [],
					picked: thread.picked.map((p) => ({
						...p,
						required: undefined,
						status: p.status === "dependency" ? ("current" as const) : p.status,
						source: { ...p.source, review: "pending" as const },
					})),
					answers: [],
				}
			: {}),
		...(draft.asked !== thread.draft.asked ? { related: undefined } : {}),
	};
}

export function questionSnapshot(thread: Thread, today: string): Question {
	return {
		id: thread.origin?.id ?? crypto.randomUUID(),
		subject: thread.subject,
		...thread.draft,
		updated: today,
		sources: thread.picked.map(({ source }) => source),
	};
}

export function selectQuote(
	thread: Thread,
	item: Context,
): Partial<Thread> | undefined {
	const key = sourceKey(item.source);
	const selected = thread.picked.some((p) => sourceKey(p.source) === key);
	if (!selected && thread.picked.length >= MAX_SOURCES) return;
	return {
		preview: undefined,
		answers: [],
		picked: selected
			? thread.picked.filter((p) => sourceKey(p.source) !== key)
			: [
					...thread.picked,
					{
						...item,
						status: item.inReferences
							? "references"
							: item.offset === undefined
								? "checking"
								: "current",
						source: { ...item.source, review: "pending" },
					},
				],
		send: thread.send.filter((k) => k !== key),
		confirmed: thread.confirmed.filter((k) => k !== key),
	};
}

export function toggleModel(
	thread: Thread,
	source: Source,
): Partial<Thread> | undefined {
	const key = sourceKey(source);
	const selected = thread.send.includes(key);
	if (
		!selected &&
		(thread.send.length >= MAX_MODEL_SOURCES ||
			!thread.picked.some(
				(p) => sourceKey(p.source) === key && p.status === "current",
			))
	)
		return;
	return {
		send: selected
			? thread.send.filter((k) => k !== key)
			: [...thread.send, key],
		preview: undefined,
	};
}

export function recordReview(thread: Thread, source: Source, review: Review) {
	const key = sourceKey(source);
	if (review !== "pending" && !thread.draft.claim.trim()) return;
	if (
		(review === "supports" || review === "refutes") &&
		refKey(source.ref) !== refKey(thread.subject) &&
		!thread.confirmed.includes(key)
	)
		return;
	return {
		...(review === "different"
			? { confirmed: thread.confirmed.filter((k) => k !== key) }
			: {}),
		picked: thread.picked.map((p) =>
			sourceKey(p.source) === key && p.status === "current"
				? { ...p, source: { ...p.source, review } }
				: p,
		),
		preview: undefined,
	};
}

export function currentTask(thread: Thread): Task {
	return {
		mode: thread.mode,
		text: thread.mode === "check" ? thread.draft.claim : thread.ask,
	};
}

export function chosenTexts(thread: Thread) {
	return thread.picked.flatMap(({ source, status }) =>
		status === "current" && thread.send.includes(sourceKey(source))
			? [source]
			: [],
	);
}

/** Compare against the reader's live review, never a request-time snapshot.
 * A free-form reading and an unavailable quote cannot settle a claim. */
export function reviewWarning(
	thread: Thread,
	task: Task,
	item: Picked | undefined,
	relation: Suggestion["relation"],
) {
	if (task.mode !== "check" || item?.status !== "current") return;
	const { source } = item;
	if (source.review === "different") return "differentScope";
	if (source.review !== "pending" && source.review !== relation)
		return "disagreement";
	if (
		refKey(thread.subject) !== refKey(source.ref) &&
		!thread.confirmed.includes(sourceKey(source))
	)
		return "checkScope";
}

// Short, explicit local actions. Free text otherwise searches the selected
// paper. No verb or prompt can confirm a write or a model request.
export function followUp(input: string): {
	action: Step | "query";
	query?: string;
} {
	const match =
		/^(问\s*AI|请\s*AI|ask (?:the )?(?:ai|model)|查原文|查后来入库|另查|查另一篇|find another paper|find later papers|search the text)\s*[:：]\s*(.+)$/i.exec(
			input,
		);
	if (match) {
		const prefix = match[1];
		const query = match[2].trim();
		if (/^(?:问|请|ask)/i.test(prefix)) return { action: "review", query };
		if (/后来|later/i.test(prefix)) return { action: "later", query };
		if (/另|another/i.test(prefix)) return { action: "other", query };
		return { action: "query", query };
	}
	const action = intent(input);
	return { action, query: action === "query" ? input : undefined };
}

export function asksAboutMemory(input: string) {
	return /(?:我.*(?:上次|当时|存疑|笔记|质疑)|我的.*(?:疑问|记录)|\b(?:my (?:notes?|question|doubts?)|why (?:did|was) i|what did i)\b)/i.test(
		input,
	);
}

export function intent(text: string): Step | "query" {
	const input = text.trim().replace(/[.。?？！!]+$/g, "");
	if (
		/留到下次|下次继续|保存.*(?:出处|疑问|认识|问题|记录|讨论)|记住.*(?:疑问|出处|问题)|^(?:保存|记下来|留给下次)$|\b(?:save|remember|keep)\b.*\b(?:this|question|next time|sources?)\b/i.test(
			input,
		)
	)
		return "record";
	if (
		/后来|之后入库|新入库|新增论文|后续文献|\b(?:added later|newer (?:papers?|studies)|since then|later (?:papers?|studies)|added since)\b/i.test(
			input,
		)
	)
		return "later";
	if (
		/再查一篇|跨篇查证|另查|查其他论文|查另一篇|查其它论文|\b(?:check|search|find|look at) (?:an? |the )?(?:other|another|second|different) (?:papers?|studies|study)\b/i.test(
			input,
		)
	)
		return "other";
	if (
		/问\s*AI|请\s*AI|核查命题|逐条核查|\b(?:ask (?:the )?(?:ai|model)|check (?:my|this) claim)\b/i.test(
			input,
		)
	)
		return "review";
	if (
		input.length <= 64 &&
		/(?:原文|原句|出处|正文|论文|作者)/.test(input) &&
		!input.replace(
			/这篇论文|打开|回到|帮我|查看|一下|什么|哪里|在哪|原文|原句|出处|正文|作者|论文|到底|究竟|当时|具体|怎么|如何|哪一页|依据|证据|这篇|[那它请我想看查找读核对是里说写讲了的呢吗呀啊有给\s]/g,
			"",
		)
	)
		return "read";
	if (
		/\b(?:what did (?:it|the paper|the authors?) (?:actually )?(?:say|report)|show (?:me )?(?:the )?(?:source|original|quote|text)|read the original)\b/i.test(
			input,
		)
	)
		return "read";
	return "query";
}

export function sameArticle(a: Article, b: PaperRef) {
	return refKey(a.ref) === refKey(b);
}

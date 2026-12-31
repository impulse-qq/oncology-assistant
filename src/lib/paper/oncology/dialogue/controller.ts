import { createStore } from "zustand/vanilla";
import type {
	ClueList_Serialize as ClueList,
	ClueScope,
	FileClue_Serialize as FileClue,
} from "@/generated/bindings";
import { domainOf, profile } from "../../domains.ts";
import type { PaperLibraryRow } from "../../types";
import type { ReadingTarget } from "../api";
import { lookupClaims } from "../knowledge/claims.ts";
import {
	connected,
	verifyConnections,
	verifyRelations,
} from "../knowledge/connections.ts";
import { unavailable } from "../knowledge/dependencies.ts";
import { choices, lexicon, type Occurrence } from "../knowledge/lexicon.ts";
import { verifyReviewSource } from "../knowledge/modeling/review.ts";
import { acknowledge, type Issue, type Watch } from "../knowledge/monitor.ts";
import {
	type Association,
	addRelation,
	relation,
} from "../knowledge/relations.ts";
import {
	addTerm,
	checkTerm,
	personalTerm,
	researchOf,
	revise,
	studyLinks,
} from "../knowledge/state.ts";
import {
	applies,
	bind,
	savedTracking,
	storeTracking,
	type Tracking,
	tracking,
} from "../knowledge/tracking.ts";
import type { Workspace } from "../workspace";
import { type LibraryIntent, libraryIntent } from "./library.ts";
import { decodeReply, prepareRequest, type Task } from "./model.ts";
import {
	forgetQuestion,
	type PaperRef,
	putQuestion,
	type Question,
	questionSchema,
	type Review,
	refKey,
	type Source,
	sourceKey,
} from "./notebook.ts";
import { searchLibrary } from "./recall.ts";
import {
	begin,
	changeDraft,
	chosenTexts,
	currentTask,
	type Draft,
	followUp,
	isLocationClue,
	type Notice,
	type Pending,
	type Picked,
	questionSnapshot,
	recordReview,
	type Session,
	type Step,
	selectQuote,
	start,
	type Thread,
	toggleModel,
} from "./session.ts";
import { buildShelf, laterPapers, otherPapers, type Shelf } from "./shelf.ts";
import {
	type Context,
	evidenceStatus,
	type Reader,
	readEvidence,
	scanDocuments,
	verifyAnchor,
	verifySources,
} from "./sources.ts";

type Environment = {
	state: Workspace;
	library: PaperLibraryRow[];
	today: string;
	profile: ReadingTarget | null;
	zh: boolean;
};
export type Ports = {
	read: Reader;
	files: (scope: ClueScope, phrase: string) => Promise<ClueList>;
	current: (rows: PaperLibraryRow[]) => boolean;
	complete: (
		profile: ReadingTarget,
		input: string,
		signal: AbortSignal,
	) => Promise<string>;
	commit: (change: (s: Workspace) => Workspace) => Promise<boolean>;
	report: (error: unknown) => void;
};
type Operation = (
	shelf: Shelf,
	env: Environment,
	signal: AbortSignal,
) => Promise<void>;

// No module-level session or Vault cache. The main reading window owns one
// instance and retains it when the user opens the reader to check a page.
export class Dialogue {
	readonly store = createStore<Session>(() => start());
	private ports: Ports;
	private env?: Environment;
	private active = false;
	private work?: AbortController;
	shelf: Shelf = { articles: [], byRef: new Map(), detached: [] };

	constructor(ports: Ports) {
		this.ports = ports;
	}

	get state() {
		return this.store.getState();
	}
	private set = (patch: Partial<Session>) => this.store.setState(patch);

	private modify(patch: Partial<Thread>, notice?: Notice) {
		const { thread } = this.state;
		if (thread) this.set({ thread: { ...thread, ...patch }, notice });
	}

	/** Reconcile live snapshots when returning from Settings or the reader.
	 * A library change invalidates search results, never the person's draft. */
	attach(env: Environment) {
		const prev = this.env;
		const returning = !this.active;
		this.active = true;
		this.env = env;
		const changed =
			prev?.library !== env.library ||
			prev?.state.papers !== env.state.papers ||
			prev?.state.notebook !== env.state.notebook ||
			prev.today !== env.today;
		const researched = prev?.state.research !== env.state.research;
		const switched =
			prev && domainOf(prev.state.research) !== domainOf(env.state.research);
		const languageChanged = prev?.zh !== env.zh;
		if (changed) this.shelf = buildShelf(env.state, env.library);
		if (switched) return this.clear();
		const { thread, pending } = this.state;
		if (pending === "writing") return;
		// Configuring a recipient in the Settings window does not edit the
		// question or excerpts. In-flight sends belong to the old recipient.
		if (pending === "model" && prev?.profile !== env.profile) this.cancel();
		if (changed || researched || languageChanged || returning) {
			this.cancel(false);
			if (changed || researched)
				this.set({ result: undefined, files: undefined });
			if (thread) {
				this.modify(
					{
						preview: undefined,
						...(changed
							? { reading: undefined, related: undefined, clue: undefined }
							: {}),
						...(researched ? { related: undefined } : {}),
						...(languageChanged ? { send: [] } : {}),
					},
					changed && !returning ? "updated" : undefined,
				);
				if (
					changed ||
					returning ||
					(researched && thread.picked.some((p) => p.required))
				)
					void this.checkSaved();
			}
		}
	}

	detach() {
		this.active = false;
		this.cancel(false);
		this.set({ files: undefined });
		if (this.state.thread) this.modify({ preview: undefined, clue: undefined });
	}

	clear(notice?: Notice) {
		if (this.state.pending === "writing") return;
		this.cancel(false);
		this.reset(notice);
	}

	private reset(notice?: Notice) {
		const { personal, expand } = this.state.scope;
		this.store.setState(
			{ ...start(), scope: { personal, expand, ocr: false }, notice },
			true,
		);
	}

	cancel(report = true) {
		if (this.state.pending === "writing") return;
		this.work?.abort();
		this.work = undefined;
		const { thread } = this.state;
		if (thread?.picked.some((p) => p.status === "checking")) {
			this.modify({
				picked: thread.picked.map((p) =>
					p.status === "checking" ? { ...p, status: "unchecked" } : p,
				),
				send: [],
				answers: [],
				preview: undefined,
			});
		}
		this.set({
			pending: undefined,
			...(report ? { notice: "cancelled" as const } : {}),
		});
	}

	private available(signal: AbortSignal) {
		return (
			this.active &&
			!signal.aborted &&
			!!this.env &&
			this.ports.current(this.env.library)
		);
	}

	private async run(kind: Pending, execute: Operation) {
		if (
			this.state.pending ||
			!this.active ||
			!this.env ||
			!this.ports.current(this.env.library)
		)
			return;
		const job = new AbortController();
		this.work = job;
		this.set({ pending: kind, notice: undefined });
		try {
			await execute(this.shelf, this.env, job.signal);
		} catch (error) {
			if (this.available(job.signal)) {
				this.ports.report(error);
				this.set({
					notice: this.state.pending === "model" ? "modelFailed" : "failed",
				});
			}
		} finally {
			if (this.work === job) {
				this.work = undefined;
				this.set({ pending: undefined });
			}
		}
	}

	private retrieval() {
		return {
			...this.state.scope,
			...lexicon(this.env?.state.research),
		};
	}
	input(value: string) {
		if (this.state.pending) return;
		const { scope } = this.state;
		const clear =
			scope.sense &&
			!choices(value, this.retrieval().senses).some(
				(s) => s.id === scope.sense,
			);
		this.set({
			input: value,
			notice: undefined,
			...(clear ? { scope: { ...scope, sense: undefined } } : {}),
		});
	}

	dismissNotice() {
		if (!this.state.pending) this.set({ notice: undefined });
	}

	scope(values: Partial<Session["scope"]>) {
		if (this.state.pending) return;
		const { scope, thread, result, input } = this.state;
		const next = { ...scope, ...values };
		if (!next.expand) next.sense = undefined;
		const catalog =
			scope.sense !== next.sense ||
			scope.personal !== next.personal ||
			scope.expand !== next.expand;
		const ocr = scope.ocr !== next.ocr;
		if (!catalog && !ocr) return;
		this.set({
			scope: next,
			...(!next.personal ? { files: undefined } : {}),
			result:
				!catalog && result
					? { ...result, scan: undefined, reviewed: undefined }
					: undefined,
			notice: undefined,
		});
		if (thread) {
			this.modify({
				reading: undefined,
				related:
					!catalog && thread.related
						? { ...thread.related, scan: undefined }
						: undefined,
				preview: undefined,
			});
			if (ocr) void this.checkSaved();
			else if (thread.panel === thread.related?.kind) void this.findRelated();
		} else if (
			(catalog || (ocr && result?.reviewed)) &&
			result?.query === input.trim()
		)
			void this.lookup();
	}

	ask(request: string | LibraryIntent, model?: (topic: string) => void) {
		if (this.state.pending || this.state.thread) return;
		const intent =
			typeof request === "string" ? libraryIntent(request) : request;
		if (intent.kind === "model") return model?.(intent.topic);
		if (!intent.input) return;
		this.input(intent.input);
		if (intent.kind === "overview") {
			this.set({ overview: intent.input, result: undefined, files: undefined });
			return;
		}
		return this.lookup();
	}

	lookup() {
		const { input } = this.state;
		const scope = this.retrieval();
		const query = input.trim();
		if (!query || this.state.thread) return;
		return this.run("lookup", async (shelf, env, signal) => {
			this.set({ files: undefined, overview: undefined });
			const search = await searchLibrary(shelf.articles, query, scope, signal);
			const unlinked =
				scope.personal && shelf.detached.length && search
					? (
							await searchLibrary(
								shelf.detached.map((item) => ({
									ref: item.subject,
									questions: [item],
								})),
								query,
								scope,
								signal,
							)
						)?.hits.flatMap((h) => h.article.questions)
					: undefined;
			if (!search || !this.available(signal)) return;
			// Keep ordinary hits usable if the source check fails or is cancelled.
			const result = { query, search, unlinked };
			this.set({ result });
			if (!scope.personal || !env.state.research?.extractions?.length) return;
			const reviewed = await lookupClaims(
				{ shelf, read: this.ports.read, ocr: scope.ocr, signal },
				env.state.research,
				query,
			);
			if (reviewed && this.available(signal))
				this.set({ result: { ...result, reviewed } });
		});
	}

	dismissFiles() {
		if (!this.state.pending) this.set({ files: undefined });
	}

	findFiles(scope: ClueScope, input: string) {
		const phrase = input.trim();
		if (
			this.state.thread ||
			!this.state.scope.personal ||
			!phrase ||
			phrase.length > 100
		)
			return;
		return this.run("clues", async (_, __, signal) => {
			this.set({ files: undefined });
			const result = await this.ports.files(scope, phrase);
			if (this.available(signal))
				this.set({ files: { scope, phrase, result } });
		});
	}

	// A file clue is never a Source. Check the live file before opening it
	// or associating its paper with this discussion. No path comes from text.
	followClue(item: FileClue, visit?: (ref?: PaperRef) => void) {
		const { files, scope, thread } = this.state;
		if (
			!files ||
			!scope.personal ||
			thread ||
			!files.result.hits.includes(item)
		)
			return;
		return this.run("clues", async (shelf, _, signal) => {
			const live = await this.ports.files(files.scope, files.phrase);
			if (!this.available(signal)) return;
			const match = live.hits.find(
				(h) =>
					h.path === item.path &&
					h.paperPath === item.paperPath &&
					h.line === item.line &&
					h.page === item.page &&
					h.snippet === item.snippet,
			);
			const article = item.paperPath
				? shelf.articles.find((a) => a.row?.path === item.paperPath)
				: undefined;
			if (
				!match ||
				(item.paperPath && !article) ||
				(item.page && !article?.row?.has_pdf)
			) {
				this.set({ files: { ...files, result: live }, notice: "clueChanged" });
				return;
			}
			if (visit) visit(article?.ref);
			else if (article) {
				const ref = article.ref;
				this.set({
					files: undefined,
					thread: { ...begin(ref, ""), clue: match },
				});
			}
		});
	}

	scan() {
		const { thread, scope, result } = this.state;
		const data = thread ? thread.related : result;
		if (!data?.query) return;
		return this.run("scan", async (shelf, _, signal) => {
			const scan = await scanDocuments(
				thread?.related?.eligible ?? shelf.articles,
				data.query,
				scope.expand,
				scope.ocr,
				this.ports.read,
				signal,
				data.scan,
				data.search.hits,
				this.retrieval(),
			);
			if (!scan || !this.available(signal)) return;
			if (thread?.related)
				this.modify({ related: { ...thread.related, scan } });
			else this.set({ result: { ...data, scan } });
		});
	}

	choose(subject: PaperRef, saved?: Question) {
		if (this.state.pending) return;
		const article = this.shelf.byRef.get(refKey(subject));
		if (!article && !saved) return;
		const thread = begin(
			subject,
			saved ? "" : (this.state.result?.query ?? ""),
			saved,
			saved &&
				this.env?.state.research?.tracking?.find((r) => r.id === saved.id),
		);
		this.set({ thread, notice: article ? undefined : "missingSubject" });
		return this.checkSaved();
	}

	async resumeQuestion(id: string, paper?: PaperRef) {
		const saved = this.env?.state.notebook?.questions.find((q) => q.id === id);
		if (!this.active || this.state.pending || !saved) return;
		await this.choose(saved.subject, saved);
		if (this.active && this.state.thread?.origin === saved && paper)
			return this.read(paper, "");
	}

	mark(watch: Watch, item: Issue) {
		return this.run("writing", async () => {
			const ok = await this.ports.commit((s) =>
				revise(s, (d) => acknowledge(d, watch, item.key, !item.read)),
			);
			if (!ok) this.set({ notice: "saveFailed" });
		});
	}

	back() {
		if (this.state.pending) return;
		this.set({ thread: undefined, notice: undefined });
	}

	change(
		values: Partial<
			Pick<Thread, "follow" | "ask" | "keywords" | "laterQuery" | "otherQuery">
		>,
	) {
		if (this.state.pending) return;
		this.modify({
			...values,
			preview: undefined,
			...(values.ask !== undefined ? { earlierOnly: true } : {}),
		});
	}

	edit(values: Partial<Draft>) {
		const { thread, pending } = this.state;
		if (!thread || pending) return;
		this.modify(changeDraft(thread, values));
	}

	async follow(input?: string, step?: Step) {
		const { thread, pending } = this.state;
		if (!thread || pending) return;
		const text = (input ?? thread.follow).trim();
		if (!text && !step) return;
		const { action, query } = step
			? { action: step, query: undefined }
			: followUp(text);
		const panel = action === "query" ? "read" : action;
		const ask = panel === "review" && query;
		this.modify({
			panel,
			lastTurn: { panel, text },
			// Keep text that hasn't been submitted when a shortcut was clicked.
			follow: step ? thread.follow : "",
			preview: undefined,
			...(query ? { localQuestion: query } : {}),
			...(ask ? { mode: "ask", earlierOnly: true, ask } : {}),
			...(panel === "other" && query ? { otherQuery: query } : {}),
			...(panel === "later" && query ? { laterQuery: query } : {}),
		});
		if (panel === "later" || panel === "other") return this.findRelated();
		if (panel === "read") {
			const current = thread.panel === "read" && thread.readingTarget;
			return this.read(
				current || thread.subject,
				action === "query"
					? (query ?? text)
					: current
						? thread.keywords
						: thread.primaryKeywords,
			);
		}
	}

	findRelated() {
		const { thread } = this.state;
		if (!thread || (thread.panel !== "later" && thread.panel !== "other"))
			return;
		const anyTime = thread.panel === "other";
		const query = (anyTime ? thread.otherQuery : thread.laterQuery).trim();
		const day = thread.draft.asked;
		if (!anyTime && !day)
			return this.modify({ related: undefined }, "needDate");
		return this.run("lookup", async (shelf, env, signal) => {
			this.modify({ related: undefined });
			if (!shelf.byRef.has(refKey(thread.subject)))
				return this.modify({}, "missingSubject");
			const dated =
				day && !anyTime
					? laterPapers(shelf, thread.subject, day, env.today)
					: undefined;
			if (!anyTime && !dated) return this.modify({}, "badDate");
			const set = dated
				? { kind: "later" as const, ...dated }
				: { kind: "other" as const, ...otherPapers(shelf, thread.subject) };
			const search = await searchLibrary(
				set.eligible,
				query,
				{ ...this.retrieval(), personal: false },
				signal,
			);
			if (!search || !this.available(signal)) return;
			const related = { ...set, search, query };
			this.modify({ related, reading: undefined });
			const records = researchOf(env.state);
			if (!profile(records.domain).clinical) return;
			const candidates = connected(
				shelf,
				records,
				thread.subject,
				set.eligible,
				search.hits,
			);
			const connections = await verifyConnections(
				shelf,
				records,
				candidates,
				this.ports.read,
				signal,
				this.state.scope.ocr,
			);
			if (this.available(signal))
				this.modify({ related: { ...related, connections } });
		});
	}

	read(
		ref: PaperRef,
		query: string,
		abstractOnly = false,
		includeReferences = false,
	) {
		const { thread } = this.state;
		if (!thread) return;
		const key = refKey(ref);
		const article = this.shelf.byRef.get(key);
		if (!article) return this.modify({ reading: undefined }, "missingSubject");
		return this.run("reading", async (_, __, signal) => {
			this.modify({
				keywords: query,
				readingTarget: ref,
				...(key === refKey(thread.subject) ? { primaryKeywords: query } : {}),
				reading: undefined,
				panel: "read",
				preview: undefined,
			});
			const reading = await readEvidence(
				article,
				query,
				{
					...this.retrieval(),
					abstractOnly,
					includeReferences,
					terminology: true,
				},
				this.ports.read,
			);
			if (this.available(signal)) this.modify({ reading });
		});
	}

	saveLink(draft: Association) {
		if (!profile(this.env?.state.research?.domain).clinical) return;
		const { thread, scope } = this.state;
		if (!thread) return;
		return this.run("checking", async (shelf, env, signal) => {
			const link = relation(draft);
			const available = new Set(
				thread.picked
					.filter((p) => p.status === "current")
					.map((p) => sourceKey(p.source)),
			);
			if (!link.evidence.every((s) => available.has(sourceKey(s))))
				return this.modify({}, "unverified");
			const valid = await verifyRelations(
				shelf,
				[link],
				this.ports.read,
				signal,
				scope.ocr,
			);
			if (!this.available(signal)) return;
			if (!valid.has(link.id)) return this.modify({}, "unverified");
			this.set({ pending: "writing" });
			const ok = await this.ports.commit((state) => {
				if (state !== env.state)
					throw Error("Workspace changed in another window");
				return revise(state, (data) => ({
					...data,
					links: addRelation(data.links, link),
				}));
			});
			this.modify(
				{ preview: undefined, related: undefined },
				ok ? "linked" : "saveFailed",
			);
		});
	}

	reviewWord(item: Occurrence, choice: string | null, translation?: string) {
		const { thread, scope } = this.state;
		if (
			!thread?.reading?.terminology?.items.includes(item) ||
			(item.anchor.ocr && !scope.ocr)
		)
			return;
		return this.run("checking", async (shelf, env, signal) => {
			const current = await verifyAnchor(shelf, item.anchor, this.ports.read);
			if (!this.available(signal)) return;
			if (!current) return this.modify({ reading: undefined }, "unverified");
			const newWord =
				translation !== undefined && item.definition
					? personalTerm(
							{
								en: item.definition,
								zh: translation,
								short: item.anchor.short,
							},
							item.anchor,
						)
					: undefined;
			this.set({ pending: "writing" });
			const ok = await this.ports.commit((state) => {
				if (state !== env.state)
					throw Error("Workspace changed in another window");
				return revise(state, (data) =>
					checkTerm(
						newWord ? addTerm(data, newWord) : data,
						item.anchor,
						newWord?.id ?? choice,
					),
				);
			});
			if (!ok) return this.set({ notice: "saveFailed" });
			this.set({ result: undefined });
			this.modify({ preview: undefined, related: undefined });
		});
	}

	select(item: Context) {
		const { thread, pending } = this.state;
		if (!thread || pending) return;
		const next = selectQuote(thread, item);
		this.modify(next ?? {}, next ? undefined : "limit");
		const changed = this.state.thread;
		// A manually selected phrase may also occur outside the displayed
		// context. Check only that selection against the complete page.
		if (
			changed &&
			next?.picked?.some(
				(p) =>
					p.status === "checking" &&
					sourceKey(p.source) === sourceKey(item.source),
			)
		)
			return this.run("checking", async (_, __, signal) => {
				await this.validate(changed, signal, [item.source], "keepLeads");
			});
	}

	watch(enabled: boolean) {
		if (!this.state.pending) this.modify({ watch: enabled });
	}

	// An explicit change of basis is a new decision for one excerpt.
	depend(source: Source, ids: string[]) {
		const { thread, scope } = this.state;
		const key = sourceKey(source);
		const passage = thread?.picked.find((p) => sourceKey(p.source) === key);
		if (!thread || !passage || ids.length > 8 || !thread.draft.claim.trim())
			return;
		return this.run("checking", async (shelf, env, signal) => {
			const data = researchOf(env.state);
			const selected = studyLinks(data).filter(
				(r) => ids.includes(r.id) && applies(r, thread.subject, source),
			);
			if (selected.length !== ids.length) return this.modify({}, "unverified");
			const required = ids.length
				? await bind(thread.subject, thread.draft.claim, source, selected)
				: undefined;
			const next: Thread = {
				...thread,
				picked: thread.picked.map((p) =>
					p === passage
						? { ...p, required, source: { ...p.source, review: "pending" } }
						: p,
				),
			};
			const hidden = await unavailable(
				shelf,
				data,
				this.ports.read,
				signal,
				scope.ocr,
				thread.subject,
				thread.draft.claim,
				[{ source, required }],
			);
			if (!this.available(signal)) return;
			if (hidden.size) return this.modify({}, "unverified");
			const target = next.picked.find((p) => sourceKey(p.source) === key);
			if (!target) return;
			const fresh =
				scope.ocr || !source.ocr
					? (
							await verifySources(
								shelf,
								[target.source],
								this.ports.read,
								signal,
							)
						)[0]
					: undefined;
			if (!this.available(signal)) return;
			const status = fresh ? evidenceStatus(fresh) : "ocrOff";
			if (status !== "current" && required)
				return this.modify({}, "unverified");
			this.modify({
				picked: next.picked.map((p) =>
					p === target ? { ...p, ...(fresh ?? { context: "" }), status } : p,
				),
				confirmed: thread.confirmed.filter((k) => k !== key),
				send: thread.send.filter((k) => k !== key),
				preview: undefined,
				answers: [],
			});
		});
	}

	review(source: Source, value: Review) {
		const { thread, pending } = this.state;
		if (!thread || pending) return;
		const patch = recordReview(thread, source, value);
		if (patch) this.modify(patch);
	}

	confirmSample(source: Source, checked: boolean) {
		const { thread, pending } = this.state;
		if (!thread || pending) return;
		const key = sourceKey(source);
		const item = thread.picked.find((p) => sourceKey(p.source) === key);
		if (item?.status !== "current" || !thread.draft.claim.trim()) return;
		this.modify({
			...(!checked || item.source.review === "different"
				? recordReview(thread, source, "pending")
				: {}),
			confirmed: checked
				? [...new Set([...thread.confirmed, key])]
				: thread.confirmed.filter((s) => s !== key),
			preview: undefined,
		});
	}

	mode(mode: Task["mode"]) {
		if (!this.state.pending && this.state.thread?.mode !== mode)
			this.modify({ mode, preview: undefined, earlierOnly: true });
	}

	toggle(source: Source) {
		const { thread, pending } = this.state;
		if (!thread || pending) return;
		const patch = toggleModel(thread, source);
		this.modify(patch ?? {}, patch ? undefined : "modelLimit");
	}

	private async validate(
		thread: Thread,
		signal: AbortSignal,
		subset?: Source[],
		mode: "evidence" | "keepLeads" = "evidence",
	) {
		const ocr = this.state.scope.ocr;
		const targets = subset ?? thread.picked.map((p) => p.source);
		const rows = await verifySources(
			this.shelf,
			targets.filter((s) => !s.ocr || ocr),
			this.ports.read,
			signal,
		);
		if (!this.available(signal)) return;
		const checked = new Map<string, Picked>(
			rows.map((p) => [
				sourceKey(p.source),
				{ ...p, status: evidenceStatus(p) },
			]),
		);
		for (const source of targets) {
			if (source.ocr && !ocr)
				checked.set(sourceKey(source), {
					source,
					status: "ocrOff",
					context: "",
				});
		}
		const blocked = await unavailable(
			this.shelf,
			researchOf(this.env?.state ?? {}),
			this.ports.read,
			signal,
			ocr,
			thread.subject,
			thread.draft.claim,
			thread.picked.filter((p) => checked.has(sourceKey(p.source))),
		);
		if (!this.available(signal)) return;
		const picked = thread.picked.map((p): Picked => {
			const id = sourceKey(p.source),
				row = checked.get(id);
			if (!row) return p;
			return {
				...row,
				required: p.required,
				status:
					row.status === "current" && blocked.has(id)
						? "dependency"
						: row.status,
			};
		});
		const current = new Set<string>();
		const leads = new Set<string>();
		for (const p of picked) {
			if (p.status === "current") current.add(sourceKey(p.source));
			else if (
				mode === "keepLeads" &&
				isLocationClue(p) &&
				p.source.review === "pending" &&
				!p.required
			)
				leads.add(sourceKey(p.source));
		}
		// Leads can be saved without a judgment. Model requests and review
		// summaries only use passages with a unique location in the text.
		const valid = targets.every(
			(s) => current.has(sourceKey(s)) || leads.has(sourceKey(s)),
		);
		this.modify(
			{
				picked,
				send: thread.send.filter((k) => current.has(k)),
				preview: undefined,
				...(!valid ? { answers: [], reading: undefined } : {}),
			},
			valid ? undefined : "unverified",
		);
		return { valid, picked };
	}

	private checkSaved() {
		const { thread } = this.state;
		if (!thread?.picked.length) return;
		return this.run("checking", async (_, __, signal) => {
			this.modify({
				picked: thread.picked.map((p) => ({
					...p,
					status: "checking",
					context: "",
				})),
			});
			await this.validate(thread, signal, undefined, "keepLeads");
		});
	}

	recheck() {
		return this.checkSaved();
	}

	open(
		source: Source,
		after: (ref: PaperRef, quote: string, page: number) => void,
		span?: string,
	) {
		if (!source.page || (source.ocr && !this.state.scope.ocr)) return;
		const page = source.page;
		return this.run("checking", async (shelf, _, signal) => {
			if (span) {
				const { result, scope } = this.state;
				if (
					!scope.personal ||
					!result?.reviewed?.claims.some(
						(c) => c.source === source && c.span === span,
					)
				)
					return;
				const checked = await verifyReviewSource(
					{ shelf, read: this.ports.read, ocr: scope.ocr, signal },
					source,
					span,
				);
				if (!this.available(signal)) return;
				if (checked.pageTarget && evidenceStatus(checked) === "current")
					after(source.ref, checked.pageTarget, page);
				else
					this.set({
						result: { ...result, reviewed: undefined },
						notice: "changed",
					});
				return;
			}
			const [entry] = await verifySources(
				shelf,
				[source],
				this.ports.read,
				signal,
			);
			if (!this.available(signal)) return;
			if (entry?.status === "current") after(source.ref, source.quote, page);
			else {
				const key = sourceKey(source);
				this.modify(
					{
						reading: undefined,
						preview: undefined,
						answers: [],
						picked: this.state.thread?.picked.map((p) =>
							sourceKey(p.source) === key
								? { ...entry, required: p.required }
								: p,
						),
						send: this.state.thread?.send.filter((k) => k !== key),
					},
					"changed",
				);
			}
		});
	}

	cancelPreview() {
		if (!this.state.pending) this.modify({ preview: undefined });
	}

	preview() {
		const { thread, pending } = this.state;
		if (
			!thread ||
			pending ||
			!this.active ||
			!this.env ||
			!this.ports.current(this.env.library)
		)
			return;
		if (!this.shelf.byRef.has(refKey(thread.subject)))
			return this.modify({ preview: undefined }, "missingSubject");
		const preview = prepareRequest(
			thread.subject,
			currentTask(thread),
			chosenTexts(thread),
			this.env.zh,
			this.retrieval(),
		);
		this.modify(
			{ preview, earlierOnly: true },
			preview ? undefined : "missingSelection",
		);
	}

	send() {
		const { thread } = this.state;
		const request = thread?.preview;
		if (!thread || !request || request.missing.length || !this.env?.profile)
			return;
		return this.run("checking", async (shelf, env, signal) => {
			this.modify({ preview: undefined });
			if (!shelf.byRef.has(refKey(thread.subject)))
				return this.modify({}, "missingSubject");
			const verified = await this.validate(thread, signal, request.sources);
			if (!verified?.valid || !this.available(signal)) return;
			const live = this.state.thread;
			if (
				!live ||
				!env.profile ||
				this.env?.profile !== env.profile ||
				this.env?.zh !== request.zh
			)
				return;
			const now = prepareRequest(
				live.subject,
				currentTask(live),
				chosenTexts(live),
				request.zh,
				this.retrieval(),
			);
			if (now?.input !== request.input || now.missing.length) return;
			// A confirmed request consumes its selection, including when the
			// service returns late or with an error. Never resend by default.
			this.modify({ send: [] });
			this.set({ pending: "model" });
			const raw = await this.ports.complete(env.profile, request.input, signal);
			if (!this.available(signal)) return;
			let answer: ReturnType<typeof decodeReply>;
			try {
				answer = decodeReply(request, raw);
			} catch {
				return this.modify({}, "badReply");
			}
			this.set({ pending: "checking" });
			const after = await this.validate(
				{ ...live, send: [] },
				signal,
				request.sources,
			);
			if (this.available(signal) && after?.valid)
				this.modify({
					answers: [answer, ...thread.answers].slice(0, 4),
					earlierOnly: false,
				});
		});
	}

	save() {
		const { thread } = this.state;
		if (thread?.panel !== "record") return;
		return this.run("checking", async (shelf, env, signal) => {
			if (!thread.origin && !shelf.byRef.has(refKey(thread.subject)))
				return this.modify({}, "missingSubject");
			const parsed = questionSchema.safeParse(
				questionSnapshot(thread, env.today),
			);
			if (!parsed.success) return this.modify({}, "saveFailed");
			const question = parsed.data;
			if (question.asked && question.asked > env.today)
				return this.modify({}, "badDate");
			// Old unavailable excerpts remain editable as historical records.
			// Never add a stale source or assign it a new review result.
			const required = thread.picked.filter(
				(p) =>
					p.status === "current" ||
					!!(
						p.required &&
						!thread.tracking?.bindings.some((b) => b.requirement === p.required)
					) ||
					!thread.origin?.sources.some(
						(s) =>
							sourceKey(s) === sourceKey(p.source) &&
							(s.review === p.source.review || p.source.review === "pending"),
					),
			);
			const verified = await this.validate(
				thread,
				signal,
				required.map((p) => p.source),
				"keepLeads",
			);
			if (!this.available(signal) || !verified?.valid) return;
			this.set({ pending: "writing" });
			let committed = question;
			let record: Tracking | undefined;
			const saved = await this.ports.commit((state) => {
				const previous = state.notebook?.questions.find(
					(q) => q.id === question.id,
				);
				// Marking an alert read in the research desk does not revise
				// the draft's claim or its supporting passages.
				const prior = state.research?.tracking?.find(
					(r) => r.id === question.id,
				);
				if (
					previous !== thread.origin ||
					state.research !== env.state.research ||
					prior?.history !== thread.tracking?.history ||
					prior?.bindings !== thread.tracking?.bindings ||
					prior?.watch !== thread.tracking?.watch
				)
					throw new Error("Workspace changed in another window");
				const notebook = putQuestion(state.notebook, question);
				committed = notebook.questions[0];
				const bindings = verified.picked.flatMap((p, index) =>
					p.required ? [{ index, requirement: p.required }] : [],
				);
				const next = savedTracking(
					prior ?? tracking(question.id),
					previous,
					committed,
					bindings,
					!!thread.watch,
				);
				if (
					!thread.tracking &&
					!next.watch &&
					!next.history.length &&
					!next.bindings.length
				)
					return { ...state, notebook };
				const records = storeTracking(state.research?.tracking, next);
				record = records.find((r) => r.id === question.id);
				return revise({ ...state, notebook }, (d) => ({
					...d,
					tracking: records,
				}));
			});
			if (!saved) return this.set({ notice: "saveFailed" });
			this.set({
				result: undefined,
				input: "",
				notice: "savedQuestion",
				thread: {
					...begin(committed.subject, "", committed, record),
					picked: verified.picked.map((p, index) => ({
						...p,
						required: record?.bindings.find((b) => b.index === index)
							?.requirement,
					})),
				},
			});
		});
	}

	remove() {
		const saved = this.state.thread?.origin;
		if (!saved) return;
		return this.run("writing", async () => {
			const ok = await this.ports.commit((state) => {
				if (state.notebook?.questions.find((q) => q.id === saved.id) !== saved)
					throw new Error("Workspace changed in another window");
				const next = {
					...state,
					notebook: forgetQuestion(state.notebook, saved.id),
				};
				if (!state.research?.tracking?.some((r) => r.id === saved.id))
					return next;
				return revise(next, (d) => ({
					...d,
					tracking: d.tracking?.filter((r) => r.id !== saved.id),
				}));
			});
			if (ok) this.reset("removedQuestion");
			else this.set({ notice: "saveFailed" });
		});
	}
}

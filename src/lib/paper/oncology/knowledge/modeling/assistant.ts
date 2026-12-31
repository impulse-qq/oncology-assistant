import { domainOf, profile } from "../../../domains.ts";
import { refKey, type Source } from "../../dialogue/notebook.ts";
import { fold, type Sense, spellings, vocabulary } from "../lexicon.ts";
import type { Research } from "../state.ts";
import { hasName, relevant, signature, studyIdentifiers } from "./catalog.ts";
import { accepted, currentPolicy, type Mode, type Run } from "./contract.ts";
import { personalGraph } from "./query.ts";
import { previousDecisions } from "./repeats.ts";
import { canApprove } from "./review.ts";
import {
	execute,
	existing,
	finish,
	type LibraryAccess,
	prepare,
	reserve,
} from "./workflow.ts";

export type Checkpoint = {
	next: "review" | "resolve" | "extract" | "graph" | "empty" | "inspect";
	aligned: string[];
	conflicts: string[];
	pending: number;
	held: number;
};

// A dictionary match explains possible readings in this selection. Even a
// single match must not silently become a new entity or an approved alias.
export function termHints(data: Research, sources: Source[]) {
	const groups = new Map<string, Sense[]>();
	const text = sources.map((s) => fold(s.quote)).join("\n");
	const lower = text.toLowerCase();
	for (const sense of vocabulary(data.terms, data.domain)) {
		if (
			!hasName(text, sense.short) &&
			!spellings(sense).some((word) => hasName(lower, word))
		)
			continue;
		const group = groups.get(sense.short) ?? [];
		group.push(sense);
		groups.set(sense.short, group);
	}
	return [...groups];
}

// Recompute after every vote. Identical approved symbols can be reused, but
// neither an alias nor a shared spelling grants an equivalence assertion.
export function checkpoint(
	data: Research,
	run: Run,
	decisions?: ReturnType<typeof previousDecisions>,
	batch = data.modelBatch?.runs.includes(run.id),
): Checkpoint {
	const state: Checkpoint = {
		next: "inspect",
		aligned: [],
		conflicts: [],
		pending: 0,
		held: 0,
	};
	if (
		run.closed ||
		!currentPolicy(run.plan, domainOf(data)) ||
		(run.status !== "complete" && run.status !== "empty")
	)
		return state;
	const prior = decisions ?? previousDecisions(data.extractions ?? []);
	const active = relevant(data, run.plan.sources);
	// In a library scan, a proposal in this paper needs a local decision.
	// A matching spelling in another paper cannot settle its identity.
	const paper =
		batch && run.plan.task === "catalog"
			? refKey(run.plan.sources[0].ref)
			: undefined;
	const local = new Set<string>();
	const known = new Map<string, Set<string>>();
	for (const { row, source } of active) {
		if (paper && refKey(source.ref) === paper) local.add(signature(row));
		const meanings = known.get(row.name) ?? new Set<string>();
		meanings.add(signature(row));
		known.set(row.name, meanings);
	}
	const registry = profile(data.domain).clinical
		? studyIdentifiers(run.plan.sources)
		: new Set<string>();
	for (const [name, meanings] of known) {
		if (
			meanings.size > 1 ||
			(registry.has(name) &&
				active.some(
					({ row }) =>
						row.name === name &&
						(row.kind !== "concept" || row.type !== "Study"),
				))
		)
			state.conflicts.push(name);
		else state.aligned.push(name);
	}
	for (const id of registry) if (!known.has(id)) state.aligned.push(id);
	const approved = new Set<string>();
	for (const c of run.candidates) {
		if (c.gate === "HOLD" || c.gate === "REJECT") state.held++;
		const vote = prior(run, c)?.prior ?? c;
		if (accepted(vote)) approved.add(vote.id);
		if (
			paper &&
			c.row.kind === "concept" &&
			known.has(c.row.name) &&
			!registry.has(c.row.name) &&
			!local.has(signature(c.row))
		) {
			if (canApprove(vote)) state.pending++;
			else if (!state.conflicts.includes(c.row.name))
				state.conflicts.push(c.row.name);
			continue;
		}
		if (
			canApprove(vote) &&
			(c.row.kind === "fact" || !known.get(c.row.name)?.has(signature(c.row)))
		)
			state.pending++;
	}
	if (state.conflicts.length) state.next = "resolve";
	else if (state.pending) state.next = "review";
	else if (run.plan.task === "facts") {
		const live =
			approved.size &&
			personalGraph(data).steps.some((step) => approved.has(step.candidate.id));
		state.next = live ? "graph" : "empty";
	} else state.next = state.aligned.length ? "extract" : "empty";
	return state;
}

export type Outcome = { data: Research; run: Run; reused: boolean };

// This path has no model endpoint or send capability. Both steps finish in
// memory before the caller saves once, so cancelling cannot strand a job.
export async function localStep(
	access: LibraryAccess,
	data: Research,
	sources: Source[],
	task: Mode,
): Promise<Outcome> {
	const preview = await prepare(access, data, task, sources, {
		engine: "rules",
	});
	access.signal.throwIfAborted();
	const old = existing(data, preview.run.key);
	if (old) return { data, run: old, reused: true };
	const reserved = reserve(data, preview.run);
	const result = await execute(access, reserved, preview);
	access.signal.throwIfAborted();
	const next = finish(reserved, preview.run, result);
	const run = existing(next, preview.run.key);
	if (!run) throw Error("Missing local run");
	return { data: next, run, reused: false };
}

export async function advanceModel(
	access: LibraryAccess,
	data: Research,
	selection: Source[] | Run,
): Promise<Outcome> {
	access.signal.throwIfAborted();
	if (
		!Array.isArray(selection) &&
		(selection.plan.task !== "catalog" ||
			!data.extractions?.includes(selection))
	)
		throw Error("Stale review");
	const draft = Array.isArray(selection)
		? await localStep(access, data, selection, "catalog")
		: { data, run: selection, reused: true };
	const step = checkpoint(draft.data, draft.run);
	if (step.next !== "extract") return draft;
	return localStep(access, draft.data, draft.run.plan.sources, "facts");
}

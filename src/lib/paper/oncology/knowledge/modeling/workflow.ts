import { domainOf, legacyDomain } from "../../../domains.ts";
import { cutsToken } from "../../boundaries.ts";
import {
	MAX_MODEL_SOURCES,
	type Source,
	sourceKey,
} from "../../dialogue/notebook.ts";
import type { Shelf } from "../../dialogue/shelf.ts";
import {
	evidenceStatus,
	type Reader,
	verifySources,
} from "../../dialogue/sources.ts";
import { digest } from "../directory.ts";
import { address } from "../sharing.ts";
import type { Research } from "../state.ts";
import { makePlan, packet, relevant } from "./catalog.ts";
import {
	type Engine,
	type Mode,
	type Plan,
	type Run,
	runSchema,
} from "./contract.ts";
import { screen, validate } from "./decide.ts";
import { prompt } from "./prompt.ts";
import { distinctRules } from "./repeats.ts";
import { rules } from "./rules.ts";

export type LibraryAccess = {
	shelf: Shelf;
	read: Reader;
	ocr: boolean;
	signal: AbortSignal;
};
export type Destination =
	| { engine: "rules" }
	| { engine: "direct"; base: string; model: string }
	| {
			engine: "worker";
			instruction: string;
			base: string;
			model: string;
			scope: string;
			revision: string;
	  };
export type Preview = { run: Run; input: string; destination: Destination };

function receiver(target: Destination) {
	if (target.engine === "rules") return "";
	const base = address(target.base);
	if (!base || !target.model.trim() || target.model.length > 200)
		throw Error("Missing model configuration");
	return JSON.stringify([
		base,
		target.model.trim(),
		target.engine === "direct" ? null : [target.scope, target.revision],
	]);
}

// D1. A digest is only a duplicate guard, never a substitute for access.
// Resolve current sources before looking at previous operations.
export async function checkPlan(
	access: LibraryAccess,
	data: Research,
	task: Mode,
	sources: Source[],
	prior?: Plan,
) {
	const { shelf, read, signal, ocr } = access;
	signal.throwIfAborted();
	if (
		!sources.length ||
		sources.length > MAX_MODEL_SOURCES ||
		sources.some((s) => s.ocr && !ocr)
	)
		throw Error("Select allowed evidence");
	const entries = task === "catalog" ? [] : relevant(data, sources);
	const plan = await makePlan(task, sources, entries, domainOf(data));
	if (prior && JSON.stringify(plan) !== JSON.stringify(prior))
		throw Error("Changed vocabulary or policy");
	const allowed = new Set(plan.bindings.map((b) => b.candidate));
	const origins = entries
		.filter((e) => allowed.has(e.candidate.id))
		.map((e) => e.source);
	if (origins.some((s) => s.ocr && !ocr)) throw Error("OCR review disabled");
	const checked = await verifySources(
		shelf,
		[...sources, ...origins],
		read,
		signal,
	);
	signal.throwIfAborted();
	if (
		checked.some((row) => row.status !== "current") ||
		checked
			.slice(sources.length)
			.some((c) => c.inReferences || c.offset === undefined)
	)
		throw Error("Changed input or catalog source");
	return { plan, checked: checked.slice(0, sources.length) };
}

export class SourceLocationError extends Error {
	readonly positions: number[];
	constructor(positions: number[]) {
		super("Select unique passages from the main text");
		this.positions = positions;
	}
}

export async function prepare(
	access: LibraryAccess,
	data: Research,
	task: Mode,
	sources: Source[],
	target: Destination,
): Promise<Preview> {
	if (target.engine === "worker" && domainOf(data) !== legacyDomain)
		throw Error("The connected worker supports only the oncology release");
	const provider = receiver(target);
	const { plan, checked } = await checkPlan(access, data, task, sources);
	// The saved-question and rerun entry points can contain historical
	// leads. Check them before preview and again immediately before sending.
	// Local rules may still explain why a lead was held for review.
	if (target.engine !== "rules") {
		const positions = checked.flatMap((row, i) => {
			const { quote } = row.source;
			const start = row.context.indexOf(quote);
			return evidenceStatus(row) === "current" &&
				start >= 0 &&
				!cutsToken(row.context, start, quote.length)
				? []
				: [i];
		});
		if (positions.length) throw new SourceLocationError(positions);
	}
	const body = packet(plan);
	const input =
		target.engine === "rules"
			? JSON.stringify(body)
			: target.engine === "worker"
				? target.instruction + JSON.stringify(body)
				: prompt(body);
	if (input.length > 48000) throw Error("Request too large");
	const fingerprint = await digest(input);
	const key = await digest(
		JSON.stringify([
			target.engine,
			provider,
			plan.sources.map(sourceKey),
			plan.bindings,
			plan.release,
			task,
			fingerprint,
		]),
	);
	const run = runSchema.parse({
		id: crypto.randomUUID(),
		created: new Date().toISOString(),
		plan,
		key,
		input: fingerprint,
		engine: target.engine,
		model: target.engine === "rules" ? "" : target.model.trim(),
		status: "reserved",
		remote:
			target.engine === "worker"
				? {
						scope: target.scope,
						policy: target.revision,
						id: crypto.randomUUID(),
					}
				: undefined,
		candidates: [],
	});
	return { run, input, destination: target };
}

export function existing(data: Research, key: string) {
	return data.extractions?.find((r) => r.key === key && !r.closed);
}
export function reserve(data: Research, run: Run): Research {
	if (
		domainOf(run.plan) !== domainOf(data) ||
		existing(data, run.key) ||
		run.status !== "reserved" ||
		run.closed ||
		data.extractions?.some((r) => r.id === run.id)
	)
		throw Error("Already attempted");
	return { ...data, extractions: [run, ...(data.extractions ?? [])] };
}

export function replaceRun(
	data: Research,
	id: string,
	edit: (value: Run) => Run,
): Research {
	const before = data.extractions?.find((r) => r.id === id);
	if (!before) throw Error("Run missing");
	const next = runSchema.parse(edit(before));
	if (next.id !== before.id || next.key !== before.key)
		throw Error("Changed run identity");
	return {
		...data,
		extractions: data.extractions?.map((r) => (r === before ? next : r)),
	};
}

export function closeAttempt(data: Research, id: string, reason: string) {
	return replaceRun(data, id, (r) => {
		if (r.closed || r.status === "complete" || r.status === "empty")
			throw Error("Completed run");
		return { ...r, closed: { at: new Date().toISOString(), reason } };
	});
}
export type Result = Pick<Run, "status" | "candidates">;
export function finish(data: Research, run: Run, response: Result) {
	return replaceRun(data, run.id, (r) => {
		if (r.key !== run.key || r.closed || r.status !== "reserved")
			throw Error("Stale response");
		return { ...r, ...response, completed: new Date().toISOString() };
	});
}

// A failure before a response arrives may still be billable. Record unknown
// separately and never reissue a request on component mount or app restart.
export async function resolve(
	access: LibraryAccess,
	data: Research,
	run: Run,
	raw: unknown,
): Promise<Result> {
	let checks: Awaited<ReturnType<typeof checkPlan>>;
	try {
		checks = await checkPlan(
			access,
			data,
			run.plan.task,
			run.plan.sources,
			run.plan,
		);
	} catch {
		return { status: "stale", candidates: [] };
	}
	try {
		const body = packet(checks.plan);
		const response = validate(
			body,
			typeof raw === "string" ? JSON.parse(raw) : raw,
		);
		const extracted = screen(body, response, checks.checked);
		const candidates =
			run.engine === "rules" ? distinctRules(run, extracted) : extracted;
		return { status: candidates.length ? "complete" : "empty", candidates };
	} catch {
		return { status: "quarantined", candidates: [] };
	}
}

type LocalEngine = Extract<Engine, "rules" | "direct">;
export async function execute(
	access: LibraryAccess,
	data: Research,
	preview: Preview,
	send?: (input: string, signal: AbortSignal) => Promise<string>,
): Promise<Result> {
	const { run, input, destination } = preview;
	const mode: LocalEngine | undefined =
		run.engine === "rules" || run.engine === "direct" ? run.engine : undefined;
	const runEngine = mode === "rules" ? () => rules(packet(run.plan)) : send;
	if (
		!mode ||
		!runEngine ||
		destination.engine !== mode ||
		(await digest(input)) !== run.input ||
		existing(data, run.key)?.id !== run.id
	)
		throw Error("Invalid attempt or changed input");
	const fresh = await prepare(
		access,
		data,
		run.plan.task,
		run.plan.sources,
		destination,
	);
	if (fresh.run.key !== run.key || fresh.input !== input)
		throw Error("Preview changed");
	access.signal.throwIfAborted();
	let raw: unknown;
	try {
		raw = await runEngine(input, access.signal);
	} catch {
		return {
			status: mode === "rules" ? "quarantined" : "unknown",
			candidates: [],
		};
	}
	return resolve(access, data, run, raw);
}

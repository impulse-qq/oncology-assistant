import { domainOf, shortLabel } from "../../../domains.ts";
import { cutsToken } from "../../boundaries.ts";
import { refKey, type Source, sourceKey } from "../../dialogue/notebook.ts";
import {
	type Checked,
	evidenceStatus,
	verifySources,
} from "../../dialogue/sources.ts";
import { addRelation, relation, withdraw } from "../relations.ts";
import {
	addTerm,
	personalTerm,
	type Research,
	withdrawTerm,
} from "../state.ts";
import { definitions, packet, signature } from "./catalog.ts";
import {
	accepted,
	type Candidate,
	currentPolicy,
	type Review,
	type Run,
	sourceAt,
} from "./contract.ts";
import { decide, validate } from "./decide.ts";
import { uses } from "./lineage.ts";
import { previousDecisions } from "./repeats.ts";
import { checkPlan, type LibraryAccess, replaceRun } from "./workflow.ts";

export type ReviewSource = Checked & { pageTarget: string | null };

// Confirm the passage and its proposed subspan in the same page read. Never
// navigate to matching words outside the actual passage the reviewer chose.
export async function verifyReviewSource(
	access: LibraryAccess,
	source: Source,
	span: string,
): Promise<ReviewSource> {
	access.signal.throwIfAborted();
	if (source.ocr && !access.ocr) throw Error("OCR text was not enabled");
	const pos = source.quote.indexOf(span);
	const focused =
		source.page !== null &&
		source.quote !== span &&
		pos >= 0 &&
		pos === source.quote.lastIndexOf(span) &&
		[...span.replace(/\s/g, "")].length >= 4;
	const [checked, detail] = await verifySources(
		access.shelf,
		focused ? [source, { ...source, quote: span }] : [source],
		access.read,
		access.signal,
	);
	access.signal.throwIfAborted();
	if (
		!source.page ||
		checked.status !== "current" ||
		checked.offset === undefined
	)
		return { ...checked, pageTarget: null };
	const exact =
		detail &&
		evidenceStatus(detail) === "current" &&
		!cutsToken(detail.context, detail.context.indexOf(span), span.length);
	return { ...checked, pageTarget: exact ? span : source.quote };
}

export type Vote = {
	action: Review["action"];
	reason: string;
	reviewed?: boolean;
	// Adding an English definition to bilingual search is a separate choice.
	translation?: string;
};
export function canIndex(c: Candidate) {
	const r = c.row;
	return (
		r.kind === "concept" &&
		shortLabel.safeParse(r.name).success &&
		!!r.alias &&
		r.alias.length >= 3 &&
		/[A-Za-z]/.test(r.alias)
	);
}
export function canApprove(c: Candidate) {
	return !c.reviews.length && (c.gate === "READY" || c.gate === "EXPERT");
}

export function summary(run: Run, c: Candidate) {
	const r = c.row;
	if (r.kind === "concept")
		return [r.name, r.alias].filter(Boolean).join(" · ");
	if (r.kind === "predicate") return r.name;
	const name = (id: string) =>
		run.plan.nodes.find((n) => n.id === id)?.name ?? id;
	const shape = run.plan.shapes.find((s) => s.id === r.predicate);
	return [name(r.subject), shape?.name ?? r.predicate, name(r.object)].join(
		" → ",
	);
}
export function effects(data: Research, c: Candidate) {
	const dependent =
		data.extractions?.filter((r) =>
			r.plan.bindings.some((b) => b.candidate === c.id),
		) ?? [];
	const related = dependent.flatMap((r) =>
		r.candidates.filter(
			(row) => accepted(row) && uses(r, row).some((b) => b.candidate === c.id),
		),
	);
	const links = [c, ...related].flatMap((c) => c.reviews[0]?.link ?? []);
	return { runs: dependent.length, decisions: related.length, links };
}

// Rebuild all ID/type checks and the gate from original sources at the
// point of approval. Do not trust a gate imported with a workspace backup.
async function recheck(
	access: LibraryAccess,
	data: Research,
	run: Run,
	c: Candidate,
) {
	const { plan, checked } = await checkPlan(
		access,
		data,
		run.plan.task,
		run.plan.sources,
		run.plan,
	);
	const p = packet(plan);
	validate(p, {
		version: 1,
		task: plan.task,
		release: plan.release,
		units: p.units.map((u) => ({
			id: u.id,
			complete: true,
			rows: run.candidates.filter((c) => c.unit === u.id).map((c) => c.row),
		})),
	});
	const i = p.units.findIndex((u) => u.id === c.unit);
	if (i < 0) throw Error("Missing unit");
	const decision = decide(p, p.units[i], c.row, checked[i]);
	if (
		c.gate !== decision.gate ||
		c.reason !== decision.reason ||
		decision.start === undefined ||
		c.start !== decision.start ||
		c.end !== decision.end
	)
		throw Error("Changed evidence");
}
function adopt(
	data: Research,
	run: Run,
	c: Candidate,
	v: Vote,
	review: Review,
) {
	const r = c.row,
		source = sourceAt(run.plan, c.unit);
	if (r.kind !== "fact") {
		if (
			definitions(data).some(
				(d) =>
					signature(d.row) === signature(r) &&
					sourceKey(d.source) === sourceKey(source),
			)
		)
			throw Error("Definition already approved here");
		if (v.translation !== undefined) {
			if (r.kind !== "concept" || !canIndex(c) || !r.alias)
				throw Error("Not an abbreviation");
			const term = personalTerm({
				short: r.name,
				en: r.alias,
				zh: v.translation,
			});
			const result = addTerm(data, term);
			if (result === data) throw Error("Term already exists");
			review.term = term.id;
			return result;
		}
		return data;
	}
	if (r.predicate === "MENTIONS" || r.predicate === "REPORTS") {
		const study = run.plan.nodes.find((n) => n.id === r.object)?.name;
		const association = relation({
			from: source.ref,
			kind: r.predicate,
			study,
			role: r.role,
			analysis: r.analysis,
			evidence: [source],
			candidate: c.id,
			reason: v.reason,
		});
		if (
			data.links?.some(
				(link) =>
					!link.retired &&
					link.kind === r.predicate &&
					link.study === study &&
					link.role === r.role &&
					refKey(link.from) === refKey(source.ref) &&
					link.evidence.some((e) => sourceKey(e) === sourceKey(source)),
			)
		)
			throw Error("This paper link already exists");
		review.link = association.id;
		return { ...data, links: addRelation(data.links, association) };
	}
	return data;
}

// D4 here has personal scope only. A private decision can never substitute
// for service authentication, expert adjudication or a publication event.
export async function reviewCandidate(
	access: LibraryAccess,
	data: Research,
	id: string,
	key: string,
	v: Vote,
) {
	const run = data.extractions?.find((r) => r.id === id);
	const candidate = run?.candidates.find((c) => c.id === key);
	if (
		!run ||
		!candidate ||
		run.closed ||
		run.status !== "complete" ||
		(v.action !== "retire" && !currentPolicy(run.plan, domainOf(data))) ||
		!v.reason.trim()
	)
		throw Error("Invalid review");
	const review: Review = {
		action: v.action,
		scope: "personal",
		at: new Date().toISOString(),
		reason: v.reason.trim(),
	};
	let next = data;
	if (v.action === "retire") {
		if (!accepted(candidate)) throw Error("Approval no longer active");
		const { term, link } = candidate.reviews[0];
		if (term && data.terms.some((t) => t.id === term && !t.withdrawn))
			next = withdrawTerm(next, term);
		const targets = new Set([
			...effects(data, candidate).links,
			...(link ? [link] : []),
		]);
		if (targets.size && next.links) {
			let links = next.links;
			for (const id of targets)
				if (links.some((r) => r.id === id && !r.retired))
					links = withdraw(links, id, v.reason);
			next = { ...next, links };
		}
	} else {
		if (
			candidate.reviews.length ||
			previousDecisions(data.extractions ?? [])(run, candidate)
		)
			throw Error("Candidate already reviewed");
		if (v.action === "approve") {
			if (
				!canApprove(candidate) ||
				!v.reviewed ||
				(run.engine === "worker" && !candidate.team?.approved)
			)
				throw Error("Manual review required");
			await recheck(access, data, run, candidate);
			next = adopt(next, run, candidate, v, review);
		}
	}
	access.signal.throwIfAborted();
	return replaceRun(next, id, (original) => ({
		...original,
		candidates: original.candidates.map((c) =>
			c.id === key ? { ...c, reviews: [...c.reviews, review] } : c,
		),
	}));
}

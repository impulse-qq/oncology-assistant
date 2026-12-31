import { profile } from "../../../domains.ts";
import { cutsToken } from "../../boundaries.ts";
import type { Checked } from "../../dialogue/sources.ts";
import { fold, partialAlias } from "../lexicon.ts";
import { studyId } from "../relations.ts";
import { hasName } from "./catalog.ts";
import {
	allowedDefinition,
	type Candidate,
	type Decision,
	type Fact,
	maxRows,
	type Node,
	type Packet,
	type Proposal,
	type Reason,
	type Reply,
	resultSchema,
	type Unit,
} from "./contract.ts";
import { relationsIn } from "./research-rules.ts";
import {
	background,
	evaluated,
	exclude,
	includes,
	missed,
	planned,
	reporting,
	sentences,
} from "./rules.ts";
import {
	conflict,
	countMatches,
	explicitStatus,
	tentative,
	uncertain,
} from "./scope.ts";

function typed(p: Packet, row: Fact, u: Unit) {
	const s = p.nodes.find((n) => n.id === row.subject);
	const o = p.nodes.find((n) => n.id === row.object);
	const shape = p.shapes.find((r) => r.id === row.predicate);
	return !!(
		shape &&
		s &&
		o &&
		s !== o &&
		shape.from === s.type &&
		shape.to === o.type &&
		(s.type !== "Report" || s.id === u.doc) &&
		(row.predicate === "REPORTS" ? row.role : !(row.role || row.analysis))
	);
}

// D2. Validate the complete response. Skipping failed units, dropping
// unknown keys, or simply trusting a claimed success could turn a partial
// result into an apparently complete review.
export function validate(p: Packet, raw: unknown) {
	const result = resultSchema.parse(raw);
	const domain = profile(p.domain);
	const types = new Set<string>([
		...domain.categories,
		"Report",
		...(domain.clinical ? ["Result", "Status"] : []),
	]);
	if (
		p.nodes.some((node) => !types.has(node.type)) ||
		new Set(p.nodes.map((n) => n.id)).size !== p.nodes.length ||
		new Set(p.shapes.map((r) => r.id)).size !== p.shapes.length ||
		p.shapes.some((shape) => {
			if (/^R\d+$/.test(shape.id))
				return !(
					domain.categories.some((type) => type === shape.from) &&
					domain.categories.some((type) => type === shape.to)
				);
			return !domain.relations.some(
				(s) =>
					s.id === shape.id &&
					s.from === shape.from &&
					s.to === shape.to &&
					s.name === shape.name,
			);
		})
	)
		throw Error("Symbols outside paper domain");
	const seen = new Set<string>();
	if (
		result.task !== p.task ||
		result.release !== p.release ||
		result.units.length !== p.units.length
	)
		throw Error("Wrong release or incomplete unit set");
	for (const u of p.units) {
		const parts = result.units.filter((r) => r.id === u.id);
		if (parts.length !== 1) throw Error("Missing or repeated unit");
		for (const row of parts[0].rows) {
			const key = JSON.stringify([u.id, row]);
			if (
				seen.has(key) ||
				seen.size >= maxRows ||
				(row.kind === "fact") !== (p.task === "facts") ||
				(row.kind === "fact"
					? !typed(p, row, u)
					: !allowedDefinition(row, p.domain))
			)
				throw Error("Out-of-scope row");
			seen.add(key);
		}
	}
	return result;
}

function inSentence(text: string, index: number, length: number) {
	return sentences(text).find(
		(s) => s.start <= index && index + length <= s.start + s.span.length,
	)?.span;
}

function uniqueTarget(p: Packet, text: string, n: Node) {
	return !p.nodes.some(
		(other) =>
			other.id !== n.id &&
			(other.name === n.name ||
				(other.type === n.type && hasName(text, other.name))),
	);
}

function grounded(row: Fact, span: string) {
	const a = row.analysis;
	if (!a) return true;
	if ((a.denominator !== undefined) !== !!a.unit) return false;
	if (a.denominator !== undefined && !countMatches(span, a.denominator, a.unit))
		return false;
	for (const value of Object.values(a)) {
		if (!value) continue;
		if (!hasName(span, String(value))) return false;
	}
	return true;
}
function classify(
	p: Packet,
	row: Fact,
	sentence: string,
): Pick<Decision, "gate" | "reason"> {
	const hold = (reason: Reason) => ({ gate: "HOLD" as const, reason });
	const subject = p.nodes.find((n) => n.id === row.subject),
		object = p.nodes.find((n) => n.id === row.object);
	if (!subject || !object) return hold("missingName");
	const shape = p.shapes.find((r) => r.id === row.predicate);
	if (!shape) return hold("historical");
	for (const node of [subject, object]) {
		if (
			node.type === "Report" ||
			node.type === "Result" ||
			node.type === "Status"
		)
			continue;
		if (!hasName(row.span, node.name)) return hold("missingName");
		if (row.predicate !== "MENTIONS" && !uniqueTarget(p, sentence, node))
			return hold("ambiguous");
	}
	if (row.predicate === "MENTIONS") {
		if (!studyId.safeParse(object.name).success) return hold("qualifiers");
		return { gate: "READY", reason: "identified" };
	}
	if (tentative.test(sentence)) return hold("indirect");
	if (conflict(p, row, subject.name, object.name, sentence))
		return hold("conflict");
	if (row.predicate === "EVALUATED" && exclude.test(sentence))
		return { gate: "REJECT", reason: "exclusion" };
	if (exclude.test(sentence)) return hold("exclusion");
	if (background.test(sentence)) return hold("background");
	if (planned.test(sentence)) return hold("planned");
	if (uncertain(sentence, row.predicate)) return hold("indirect");
	if (!grounded(row, row.span)) return hold("qualifiers");
	const domain = profile(p.domain);
	if (!domain.clinical && !/^R\d+$/.test(row.predicate)) {
		const linked = [...relationsIn(domain.id, row.span)].some(
			(r) =>
				r.id === row.predicate &&
				r.subject === subject.name &&
				r.object === object.name,
		);
		return linked ? { gate: "EXPERT", reason: "human" } : hold("indirect");
	}
	switch (row.predicate) {
		case "REPORTS":
			if (!studyId.safeParse(object.name).success) return hold("qualifiers");
			return reporting.test(row.span)
				? { gate: "EXPERT", reason: "report" }
				: hold("indirect");
		case "INCLUDES":
			return includes.test(row.span)
				? { gate: "READY", reason: "identified" }
				: hold("indirect");
		case "EVALUATED":
			return evaluated.test(row.span)
				? { gate: "READY", reason: "identified" }
				: hold("indirect");
		case "PRIMARY_RESULT":
			return missed.test(row.span)
				? { gate: "EXPERT", reason: "human" }
				: hold("indirect");
		case "PROJECT_STATUS":
			return explicitStatus(row.span, subject.name) && !missed.test(sentence)
				? { gate: "EXPERT", reason: "human" }
				: hold("indirect");
		default:
			return hasName(row.span, shape.name)
				? { gate: "EXPERT", reason: "custom" }
				: hold("indirect");
	}
}

// D3. The model can propose a literal span, never its location or stance.
// Check the entire containing sentence for omitted negatives. Offsets refer
// to the same folded UTF-16 page used by the terminology reader.
export function decide(
	p: Packet,
	u: Unit,
	row: Proposal,
	checked?: Checked,
): Decision {
	if (checked?.status !== "current" || checked.source.quote !== u.text)
		return { gate: "HOLD", reason: "unlocated" };
	const pos = u.text.indexOf(row.span);
	if (pos < 0) return { gate: "HOLD", reason: "unlocated" };
	if (checked.offset === undefined || pos !== u.text.lastIndexOf(row.span))
		return { gate: "HOLD", reason: "ambiguous" };
	const start = checked.offset + fold(u.text.slice(0, pos)).length;
	const range = { start, end: start + fold(row.span).length };
	const hold = (reason: Reason): Decision => ({
		...range,
		gate: "HOLD",
		reason,
	});
	if (checked.inReferences) return hold("background");
	const context = checked.context || u.text;
	const index = context.indexOf(u.text);
	if (index < 0) return hold("unlocated");
	if (cutsToken(context, index + pos, row.span.length))
		return hold("qualifiers");
	const whole = inSentence(context, index + pos, row.span.length);
	if (!whole) return hold("ambiguous");
	let decision: Decision;
	if (row.kind === "fact") decision = classify(p, row, whole);
	else {
		if (
			!hasName(row.span, row.name) ||
			(row.kind === "concept" &&
				row.alias &&
				(!hasName(row.span, row.alias) || row.alias === row.name))
		)
			return hold("missingName");
		if (row.kind === "concept" && row.alias && partialAlias(row.alias))
			return hold("qualifiers");
		if (
			row.kind === "concept" &&
			row.type === "Study" &&
			/^NCT/i.test(row.name) &&
			!/^NCT\d{8}$/.test(row.name)
		)
			return hold("qualifiers");
		decision = {
			gate: row.kind === "predicate" ? "EXPERT" : "READY",
			reason: row.kind === "predicate" ? "custom" : "definition",
		};
	}
	if (
		(decision.gate === "READY" || decision.gate === "EXPERT") &&
		checked.source.ocr
	)
		return { ...range, gate: "EXPERT", reason: "ocr" };
	return { ...range, ...decision };
}

export function screen(
	p: Packet,
	result: Reply,
	checked: Checked[],
): Candidate[] {
	return p.units.flatMap(
		(unit, i) =>
			result.units
				.find((part) => part.id === unit.id)
				?.rows.map((row) => ({
					id: crypto.randomUUID(),
					unit: unit.id,
					row,
					...decide(p, unit, row, checked[i]),
					reviews: [],
				})) ?? [],
	);
}

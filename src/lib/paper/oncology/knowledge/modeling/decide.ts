import type { Checked } from "../../dialogue/sources.ts";
import { fold } from "../lexicon.ts";
import { studyId } from "../relations.ts";
import { hasName } from "./catalog.ts";
import {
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
import {
	background,
	ended,
	evaluated,
	exclude,
	includes,
	missed,
	planned,
	reporting,
	sentences,
} from "./rules.ts";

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
				(row.kind === "fact" && !typed(p, row, u))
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
	for (const value of Object.values(a)) {
		if (!value) continue;
		if (!hasName(span, String(value))) return false;
	}
	return true;
}
const uncertain =
	/未确认|无证据|并非|否认|尚未|可能|疑似|假设|未证实|未终止|未被终止|否定|\b(?:may|might|uncertain|hypothes\w+|not confirmed|no evidence|not terminated|has not been|never|cannot|could|not yet|wasn't|isn't)\b/i;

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
	if (row.predicate === "EVALUATED") {
		const pairs = p.units
			.flatMap((u) => sentences(u.text))
			.map((s) => s.span)
			.filter(
				(text) => hasName(text, subject.name) && hasName(text, object.name),
			);
		const negative = pairs.some((text) => exclude.test(text));
		const positive = pairs.some(
			(text) =>
				evaluated.test(text) &&
				!exclude.test(text) &&
				!planned.test(text) &&
				!background.test(text),
		);
		if (positive && negative) return hold("conflict");
		if (exclude.test(sentence)) return { gate: "REJECT", reason: "exclusion" };
		if (negative) return hold("conflict");
	}
	if (exclude.test(sentence)) return hold("exclusion");
	if (background.test(sentence)) return hold("background");
	if (planned.test(sentence)) return hold("planned");
	if (uncertain.test(sentence)) return hold("indirect");
	if (!grounded(row, row.span)) return hold("qualifiers");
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
			return ended.test(row.span) && !missed.test(sentence)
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

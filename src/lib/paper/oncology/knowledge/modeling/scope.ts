import { domainIds, profile } from "../../../domains.ts";
import { hasName, markName } from "./catalog.ts";
import type { Fact, Packet } from "./contract.ts";
import {
	background,
	evaluated,
	exclude,
	missed,
	planned,
	sentences,
} from "./rules.ts";

// A question, conditional, denial or proposal is not an observation.
// Only the negative in the *asserted* missing-endpoint phrase is expected.
export const tentative =
	/[?？]|是否|能否|如果|假如|若|并非|否认|尚未|疑似|可能|假设|尚不清楚|不能|无法|未(?:确认|证实|证明|明确)|没有证据|无证据|不一定|据称|不代表|\b(?:if|whether|unless|may|might|possible|potentially|unknown|uncertain|unclear|hypothes\w+|unconfirmed|unverified|no evidence|cannot|could|not yet|not excluded)\b/i;
const denial =
	/并未|没有|不是|不含|未被|未能|未终止|未达到|未纳入|不包括|不包含|并不|\b(?:no|not|neither|nor|never|without|(?:is|are|was|were|did|does|do|has|have|had|ca|could|would|should)n['’]t)\b/i;
const researchDenial =
	/未(?:在|使用|采用|经过|评估|评测|测试|训练|执行|完成)|不(?:在|使用|采用|是|适用)/;
export function uncertain(text: string, predicate: string) {
	return (
		tentative.test(text) ||
		(researchPredicates.has(predicate) && researchDenial.test(text)) ||
		denial.test(
			predicate === "PRIMARY_RESULT" ? text.replace(missed, "") : text,
		)
	);
}

const met =
	/(?:达到|达成|满足)了?(?:预设(?:的)?)?(?:主要|首要|主)(?:研究)?终点|(?:主要|首要|主)终点.{0,5}已(?:达|满足)|\bmet (?:its |the |our )?(?:prespecified )?primary (?:end ?point|objective)\b|\bprimary end ?point was met\b/i;
const ongoing =
	/(?:未|没有|否认|尚未)(?:被|宣布|正式)?终止|仍在(?:进行|继续)|\b(?:not (?:been )?terminated|is ongoing|still active|continues)\b/i;
const absent =
	/不(?:包含|包括|纳入)|未(?:纳入|包含)|\b(?:not (?:include[ds]?|part of|in)|excluded)\b/i;

const researchPredicates = new Set(
	domainIds.flatMap((id) =>
		profile(id).clinical ? [] : profile(id).relations.map((r) => r.id),
	),
);
export function checksAllUnits(predicate: string) {
	if (researchPredicates.has(predicate)) return true;
	return ["PRIMARY_RESULT", "PROJECT_STATUS", "INCLUDES", "EVALUATED"].includes(
		predicate,
	);
}

// Conflicts in any selected unit must be resolved before a decision on
// that named pair. Do not infer status by aggregating study outcomes.
export function conflict(
	p: Packet,
	row: Fact,
	from: string,
	to: string,
	whole: string,
) {
	const pred = row.predicate;
	if (!checksAllUnits(pred)) return false;
	const paired =
		researchPredicates.has(pred) || pred === "EVALUATED" || pred === "INCLUDES";
	const relevant = p.units
		.flatMap((u) => sentences(u.text))
		.map((s) => s.span)
		.filter((text) => hasName(text, from) && (!paired || hasName(text, to)));
	if (researchPredicates.has(pred)) {
		return relevant.some(
			(text) => text !== whole && (exclude.test(text) || uncertain(text, pred)),
		);
	}
	if (pred === "PRIMARY_RESULT")
		return relevant.some((text) => !missed.test(text) && met.test(text));
	if (pred === "PROJECT_STATUS")
		return relevant.some((text) => ongoing.test(text));
	if (pred === "INCLUDES") return relevant.some((text) => absent.test(text));
	const negative =
		exclude.test(whole) || relevant.some((text) => exclude.test(text));
	const positive = relevant.some(
		(text) =>
			evaluated.test(text) &&
			!exclude.test(text) &&
			!planned.test(text) &&
			!background.test(text) &&
			!uncertain(text, pred),
	);
	return negative && (positive || !exclude.test(whole));
}

// Bind termination to the explicitly named project. In "Project P-17's
// trial ST-102 was terminated", "terminated" modifies the trial.
export function explicitStatus(span: string, name: string) {
	const s = markName(span, name);
	return /(?:项目\s*\uE000|\uE000\s*项目)\s*(?:已(?:经)?(?:正式)?终止|宣布终止)|(?:终止了|已终止)\s*项目\s*\uE000|(?:\b(?:project|program)\s+\uE000|\uE000\s+(?:project|program))\s+(?:was|has been)\s+(?:officially )?terminated\b/i.test(
		s,
	);
}

// A matching number elsewhere in the sentence could be a time interval,
// a decimal suffix or a different denominator. Require a local count.
export function countMatches(text: string, n: number, unit: string) {
	const phrase = markName(text, unit);
	for (const m of phrase.matchAll(/[0-9]+/g)) {
		if (m[0] !== String(n)) continue;
		const left = phrase.slice(0, m.index);
		if (/[\w.+–−-]$|[0-9][,，]\s*$|[<>≤≥~≈] *$/.test(left)) continue;
		const right = phrase.slice(m.index + m[0].length);
		if (
			/^\s*(?:(?:eligible|enrolled|evaluable|treated|randomi[sz]ed|assessable|participating)\s+|[名例位份个只人]\s*)?\uE000/i.test(
				right,
			)
		)
			return true;
		if (
			/\uE000\s*\(?\s*n\s*=\s*$/i.test(left) &&
			!/^(?:[0-9a-z%]|[.,，][0-9])/i.test(right)
		)
			return true;
	}
	return false;
}

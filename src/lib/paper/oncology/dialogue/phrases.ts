import { contains } from "../boundaries.ts";

export { contains };

import { searchable } from "../evidence.ts";
import {
	choices,
	cueIn,
	isBuiltin,
	type LexicalScope,
	type Sense,
	sensesOf,
	shortForms,
	spellings,
} from "../knowledge/lexicon.ts";

export type { LexicalScope };
export type Phrase = {
	sense: Sense;
	forms: string[];
	cues: boolean;
	unique?: boolean;
};
export type PhrasePlan = { phrases: Phrase[]; raw: string[] };

// Keep multi-word terms intact and separate clues from direct spellings.
// Bare ambiguous abbreviations stay literal until the reader chooses a sense.
export function phrasePlan(
	input: string,
	expand: boolean,
	scope: LexicalScope,
) {
	const senses = sensesOf(scope);
	const ambiguous = (sense: Sense) =>
		!isBuiltin(sense) ||
		senses.some((s) => s.short === sense.short && s.id !== sense.id);
	const possible = choices(input, senses);
	const selected = expand
		? possible.find((s) => s.id === scope.sense)
		: undefined;
	const raw = [
		...new Set(
			possible
				.filter((s) => s.short !== selected?.short && ambiguous(s))
				.map((s) => s.short),
		),
	];
	let rest = searchable(input);
	const phrases: Phrase[] = [];
	const direct = new Set<string>();
	// A longer controlled expression owns the span (risk ratio vs hazard ratio).
	const entries = senses
		.map((sense) => ({ sense, forms: spellings(sense) }))
		.map((item) => ({
			...item,
			matched: item.forms
				.filter((f) => contains(rest, f))
				.sort((a, b) => b.length - a.length),
		}))
		.filter((item) => item.sense === selected || item.matched.length)
		.sort((a, b) => (b.matched[0]?.length ?? 0) - (a.matched[0]?.length ?? 0));
	for (const { sense, forms, matched } of entries) {
		const choice = sense === selected;
		const explicit = matched.filter((f) => contains(rest, f));
		if (!choice && !explicit.length) continue;
		// Generic vocabulary in a longer natural-language query retains the
		// existing broad search behavior unless it is explicitly disambiguated.
		if (!choice && !ambiguous(sense) && !explicit.includes(rest.trim()))
			continue;
		for (const f of explicit) {
			direct.add(f);
			rest = rest.replaceAll(f, " ");
		}
		if (choice) {
			const short = sense.short.toLowerCase();
			rest = rest.replace(new RegExp(`\\b${short}\\b`, "g"), " ");
			direct.add(short);
		}
		phrases.push({
			sense,
			forms: expand ? forms : explicit,
			cues: expand,
			unique: expand && !ambiguous(sense),
		});
		if (phrases.length >= 12) break;
	}
	return { phrases, raw, direct: [...direct], rest, selected };
}

export function phraseMatch(text: string, plan: PhrasePlan) {
	const value = searchable(text);
	const exact = plan.phrases.flatMap((p) =>
		p.forms.filter((f) => contains(value, f)),
	);
	const short = plan.phrases
		.filter(
			(p) =>
				p.cues &&
				(cueIn(text, p.sense.id) ||
					(p.unique && choices(text, [p.sense]).length > 0)),
		)
		.map((p) => p.sense.short.toLowerCase());
	const raw = plan.raw.length
		? shortForms(text)
				.filter((m) => plan.raw.includes(m[0]))
				.map((m) => m[0].toLowerCase())
		: [];
	return {
		exact,
		short,
		raw,
		possible: !!short.length && !exact.length,
		allowed:
			(!plan.raw.length || raw.length > 0) &&
			(!plan.phrases.length || exact.length > 0 || short.length > 0),
	};
}

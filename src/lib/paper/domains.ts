import { z } from "zod";
import aiOntology from "../../../domains/ai-llm/ontology.json" with {
	type: "json",
};
import aiReading from "../../../domains/ai-llm/reading.json" with {
	type: "json",
};
import aiTerms from "../../../domains/ai-llm/terminology.json" with {
	type: "json",
};
import commonOntology from "../../../domains/common/ontology.json" with {
	type: "json",
};
import commonReading from "../../../domains/common/reading.json" with {
	type: "json",
};
import commonTerms from "../../../domains/common/terminology.json" with {
	type: "json",
};
import oncologyOntology from "../../../domains/oncology/ontology.json" with {
	type: "json",
};
import oncologyReading from "../../../domains/oncology/reading.json" with {
	type: "json",
};
import oncologyTerms from "../../../domains/oncology/terminology.json" with {
	type: "json",
};
import pharmaOntology from "../../../domains/pharmaceutical/ontology.json" with {
	type: "json",
};
import pharmaReading from "../../../domains/pharmaceutical/reading.json" with {
	type: "json",
};
import pharmaTerms from "../../../domains/pharmaceutical/terminology.json" with {
	type: "json",
};

// Bundled and validated at startup. A backup can select an ID, never supply
// prompts, patterns, executable modules, service URLs or credentials.
export const domainIds = [
	"common",
	"pharmaceutical",
	"oncology",
	"ai-llm",
] as const;
export const domainSchema = z.enum(domainIds);
export type DomainId = z.infer<typeof domainSchema>;
export const legacyDomain: DomainId = "oncology";
export const domainOf = (data?: { domain?: DomainId }) =>
	data?.domain ?? legacyDomain;

const mode = z.enum([
	"general",
	"clinical",
	"basic",
	"llm",
	"reproduction",
	"review",
	"compare",
	"question",
]);
export type ReadingMode = z.infer<typeof mode>;
export const categories = [
	"Project",
	"Study",
	"Intervention",
	"Endpoint",
	"Population",
	"Term",
	"Method",
	"Dataset",
	"Metric",
	"Task",
	"Model",
	"Benchmark",
] as const;
export const category = z.enum(categories);
export const nodeType = z.enum([...categories, "Report", "Result", "Status"]);
export const shortLabel = z
	.string()
	.trim()
	.min(2)
	.max(24)
	.regex(/^(?=.*[A-Z])[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*$/);
const literal = z.string().min(1);
const pair = z.tuple([literal, literal]);
const terminology = z.strictObject({
	glossary: z.record(literal, literal),
	aliases: z.array(pair),
	related: z.array(pair),
	names: z.record(literal, z.array(literal)),
	identifiers: z.array(literal),
	identifierPatterns: z.array(literal).optional(),
	senses: z.array(z.tuple([literal, shortLabel, literal, literal])),
	cues: z.array(z.tuple([shortLabel, literal, literal])),
});
export type ComparisonField =
	| keyof typeof commonReading.fields
	| keyof typeof pharmaReading.fields
	| keyof typeof aiReading.fields;
const reading = z.strictObject({
	clinical: z.boolean(),
	digest: z.strictObject({ zh: literal, en: literal }),
	modes: z.array(mode).min(1),
	examples: z.array(literal),
	focus: z.partialRecord(mode, literal),
	keywords: literal,
	guard: literal,
	fields: z.record(literal, literal),
	prefer: z.record(literal, literal),
});
const ontology = z.strictObject({
	policy: literal,
	edition: literal,
	example: literal,
	categories: z.array(category).min(1),
	queryHints: z.record(literal, literal),
	relations: z.array(
		z.strictObject({
			id: z.string().regex(/^[A-Z][A-Z_]+$/),
			from: nodeType,
			to: nodeType,
			name: literal,
			patterns: z.array(literal).optional(),
		}),
	),
});

function build(
	id: DomainId,
	layers: unknown[],
	options: unknown,
	model: unknown,
) {
	const terms = layers.map((layer) => terminology.parse(layer));
	const config = reading.parse(options);
	const schema = ontology.parse(model);
	const senses = terms.flatMap((t) =>
		t.senses.map(([key, short, zh, en]) => ({
			id: `${schema.edition}/${key}`,
			short,
			zh,
			en,
		})),
	);
	const cues = terms.flatMap((t) =>
		t.cues.map(([short, key, pattern]) => ({
			short,
			id: `${schema.edition}/${key}`,
			pattern: new RegExp(pattern, "i"),
		})),
	);
	if (
		new Set(senses.map((s) => s.id)).size !== senses.length ||
		cues.some(
			(c) => !senses.some((s) => s.short === c.short && s.id === c.id),
		) ||
		new Set(config.modes).size !== config.modes.length ||
		config.modes.some((m) => !config.focus[m]) ||
		Object.keys(config.prefer).some(
			(key) => !Object.hasOwn(config.fields, key),
		) ||
		new Set(schema.categories).size !== schema.categories.length ||
		Object.keys(schema.queryHints).some(
			(id) => !schema.relations.some((r) => r.id === id),
		) ||
		new Set(schema.relations.map((r) => r.id)).size !== schema.relations.length
	)
		throw Error(`Invalid paper domain ${id}`);
	const fields = Object.keys(config.fields) as ComparisonField[];
	const queryHints = Object.entries(schema.queryHints).map(([id, pattern]) => ({
		id,
		test: new RegExp(pattern, "iu"),
	}));
	const tests = new Map(
		fields.map((field) => [field, new RegExp(config.fields[field], "i")]),
	);
	const preferred = new Map(
		Object.entries(config.prefer).map(([key, pattern]) => [
			key,
			new RegExp(pattern, "i"),
		]),
	);
	const names: Record<string, string[]> = {};
	const glossary: Record<string, string> = {};
	for (const layer of terms) {
		Object.assign(names, layer.names);
		Object.assign(glossary, layer.glossary);
	}
	return {
		id,
		...config,
		...schema,
		queryHints,
		senses,
		cues,
		fields,
		tests,
		preferred,
		names,
		glossary,
		identifiers: new Set(terms.flatMap((t) => t.identifiers)),
		identifierPatterns: terms
			.flatMap((t) => t.identifierPatterns ?? [])
			.map((pattern) => new RegExp(`^(?:${pattern})$`, "i")),
		aliases: terms.flatMap((t) => t.aliases),
		related: terms.flatMap((t) =>
			t.related.map(([keys, value]) => ({
				keys: keys.toLowerCase().split("|"),
				terms: value.split(" "),
			})),
		),
	};
}

// Terminology is additive. Ordered comparison fields and relationship
// signatures are a complete set for each discipline, never a loose union.
const profiles = {
	common: build("common", [commonTerms], commonReading, commonOntology),
	pharmaceutical: build(
		"pharmaceutical",
		[commonTerms, pharmaTerms],
		pharmaReading,
		pharmaOntology,
	),
	oncology: build(
		"oncology",
		[commonTerms, pharmaTerms, oncologyTerms],
		{
			...pharmaReading,
			...oncologyReading,
			focus: { ...pharmaReading.focus, ...oncologyReading.focus },
		},
		{ ...pharmaOntology, ...oncologyOntology },
	),
	"ai-llm": build(
		"ai-llm",
		[commonTerms, aiTerms],
		{
			...commonReading,
			...aiReading,
			focus: { ...commonReading.focus, ...aiReading.focus },
		},
		aiOntology,
	),
} satisfies Record<DomainId, ReturnType<typeof build>>;
export type PaperDomain = ReturnType<typeof build>;
export function profile(id: DomainId = legacyDomain): PaperDomain {
	return profiles[id];
}

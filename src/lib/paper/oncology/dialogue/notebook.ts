import { z } from "zod";

// These are checks against a live catalog entry, never paths to open directly.
const identity = {
	id: z.string().min(1).max(4096),
	title: z.string().min(1).max(32768),
	pmid: z.string().max(128).nullable(),
	doi: z.string().max(2048).nullable(),
};
export const paperRef = z.discriminatedUnion("kind", [
	z
		.object({
			kind: z.literal("local"),
			...identity,
			path: z
				.string()
				.min(1)
				.max(4096)
				.refine(
					(path) =>
						!path.includes("\0") &&
						!/^[a-z]:/i.test(path) &&
						path
							.split(/[\\/]/)
							.every((part) => part && part !== "." && part !== ".."),
				),
			added: z.string().max(128),
		})
		.strict(),
	z.object({ kind: z.literal("tracked"), ...identity }).strict(),
]);
export type PaperRef = z.infer<typeof paperRef>;

export const reviews = [
	"pending",
	"supports",
	"refutes",
	"insufficient",
	"different",
] as const;
export type Review = (typeof reviews)[number];
export const MAX_SOURCES = 8;
export const MAX_MODEL_SOURCES = 4;
export const MAX_QUESTION = 2000;

export const sourceSchema = z
	.object({
		ref: paperRef,
		page: z.number().int().positive().nullable(),
		ocr: z.literal(true).optional(),
		quote: z.string().trim().min(4).max(850),
		pageHash: z.string().regex(/^[a-f0-9]{64}$/),
		review: z.enum(reviews),
	})
	.strict()
	.refine((s) => s.page !== null || !s.ocr);
export type Source = z.infer<typeof sourceSchema>;

export function refKey(ref: PaperRef) {
	return JSON.stringify([
		ref.kind,
		ref.id,
		ref.kind === "local" ? ref.path : null,
		ref.kind === "local" ? ref.added : null,
		ref.title,
		ref.pmid,
		ref.doi,
	]);
}
export function sourceKey(s: Source) {
	return JSON.stringify([refKey(s.ref), s.page, !!s.ocr, s.quote, s.pageHash]);
}

const day = z.iso.date();
export const questionSchema = z
	.object({
		id: z.uuid(),
		subject: paperRef,
		text: z.string().trim().min(1).max(MAX_QUESTION),
		asked: day.optional(),
		claim: z.string().trim().max(MAX_QUESTION),
		reflection: z.string().trim().max(6000),
		next: z.string().trim().max(MAX_QUESTION),
		updated: day,
		sources: z.array(sourceSchema).max(MAX_SOURCES),
	})
	.strict()
	.refine(
		(q) =>
			new Set(q.sources.map(sourceKey)).size === q.sources.length &&
			q.sources.every((s) => q.claim || s.review === "pending"),
	);
export type Question = z.infer<typeof questionSchema>;

const edit = z.object({ paper: z.string().min(1).max(512), day }).strict();
export const notebookSchema = z
	.object({
		questions: z.array(questionSchema).max(5000),
		memoEdits: z.array(edit).max(10000),
	})
	.strict()
	.refine(
		(book) =>
			new Set(book.questions.map((q) => q.id)).size === book.questions.length &&
			new Set(book.memoEdits.map((e) => e.paper)).size ===
				book.memoEdits.length,
	);
export type Notebook = z.infer<typeof notebookSchema>;

// Last edit is a hint for the reader. It never becomes an implicit cutoff.
export function noteEdited(
	book: Notebook | undefined,
	paper: string,
	day?: string,
): Notebook {
	const memoEdits = (book?.memoEdits ?? []).filter((e) => e.paper !== paper);
	if (day) memoEdits.push({ paper, day });
	return { questions: book?.questions ?? [], memoEdits };
}

export function putQuestion(
	book: Notebook | undefined,
	question: Question,
): Notebook {
	const item = questionSchema.parse(question);
	return {
		questions: [
			item,
			...(book?.questions ?? []).filter((q) => q.id !== item.id),
		],
		memoEdits: book?.memoEdits ?? [],
	};
}

export function forgetQuestion(book: Notebook, id: string): Notebook {
	return { ...book, questions: book.questions.filter((q) => q.id !== id) };
}

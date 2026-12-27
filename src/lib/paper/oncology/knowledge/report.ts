import type { TFunction } from "i18next";
import {
	type PaperRef,
	type Question,
	refKey,
	type Source,
	sourceKey,
} from "../dialogue/notebook.ts";
import type { Shelf } from "../dialogue/shelf.ts";
import { type Reader, verifySources } from "../dialogue/sources.ts";
import { inlineText } from "../markdown.ts";
import { unavailable } from "./dependencies.ts";
import { lineage } from "./modeling/lineage.ts";
import type { Analysis } from "./relations.ts";
import type { Research } from "./state.ts";
import { linkSignature, tracking } from "./tracking.ts";

export type ReportOptions = {
	pages: boolean;
	ocr: boolean;
	quotes: boolean;
	notes: boolean;
	history: boolean;
};
export type ReportStatus =
	| "current"
	| "missing"
	| "changed"
	| "ambiguous"
	| "dependency"
	| "unchecked"
	| "subject"
	| "references";
export const historyLimit = 20;

// Recheck an explicit single-question export against this vault. No relation
// reaches the report by graph expansion, title similarity or model output.
export async function buildReport(
	shelf: Shelf,
	data: Research,
	q: Question,
	o: ReportOptions,
	read: Reader,
	signal: AbortSignal,
) {
	signal.throwIfAborted();
	const record = tracking(q.id, data.tracking);
	const links = new Map(data.links?.map((r) => [r.id, r]));
	const ocr = o.pages && o.ocr;
	const canRead = (s: Source) =>
		s.page === null || (o.pages && (!s.ocr || ocr));
	const reader: Reader = o.pages ? read : async () => [];
	const items = q.sources.map((source, index) => ({
		source,
		required: record.bindings.find((r) => r.index === index)?.requirement,
	}));
	const checked = await verifySources(
		shelf,
		q.sources.filter(canRead),
		reader,
		signal,
	);
	signal.throwIfAborted();
	const invalid = await unavailable(
		shelf,
		data,
		reader,
		signal,
		ocr,
		q.subject,
		q.claim,
		items,
	);
	signal.throwIfAborted();
	const origin = shelf.byRef.has(refKey(q.subject));
	const proof = lineage(data);
	const passages = await Promise.all(
		items.map(async ({ source, required }) => {
			const check = checked.find(
				(c) => sourceKey(c.source) === sourceKey(source),
			);
			const basis = await Promise.all(
				(required?.links ?? []).map(async (ref) => {
					const link = links.get(ref.id);
					if (!link)
						return {
							stamp: ref.stamp,
							state: "missing" as const,
							link: undefined,
						};
					const state: "retired" | "changed" | "unchecked" | "recorded" =
						link.retired
							? "retired"
							: ref.stamp !== (await linkSignature(link))
								? "changed"
								: proof.evidence(link)?.some((s) => !canRead(s))
									? "unchecked"
									: "recorded";
					return { stamp: ref.stamp, link, state } as const;
				}),
			);
			const status = (): ReportStatus => {
				if (!origin) return "subject";
				if (!check) return "unchecked";
				if (check.status !== "current") return check.status;
				if (check.inReferences) return "references";
				if (check.offset === undefined) return "ambiguous";
				if (invalid.has(sourceKey(source))) return "dependency";
				return "current";
			};
			return { source, status: status(), basis };
		}),
	);
	signal.throwIfAborted();
	const verified = passages.filter(
		(r) => r.status === "current" && r.source.review !== "pending",
	);
	return {
		q,
		options: o,
		origin,
		passages,
		at: new Date().toISOString(),
		verified: verified.length,
		conflict:
			verified.some((p) => p.source.review === "supports") &&
			verified.some((p) => p.source.review === "refutes"),
		history: o.history ? record.history.slice(-historyLimit).reverse() : [],
		archived: record.history.length,
	};
}
export type Report = Awaited<ReturnType<typeof buildReport>>;

export function reportMarkdown(r: Report, t: TFunction<"oncology">) {
	const { q, options: o } = r;
	const out: string[] = [];
	const cite = (paper: PaperRef) =>
		[
			inlineText(paper.title),
			paper.pmid && `PMID ${inlineText(paper.pmid)}`,
			paper.doi && `DOI ${inlineText(paper.doi)}`,
		]
			.filter(Boolean)
			.join(" · ");
	const field = (title: string, value: string) => {
		if (value) out.push(`**${title}** · ${value}`);
	};
	function location(s: Source) {
		out.push(cite(s.ref));
		const where =
			s.page === null ? t("abstract") : t("modeling.page", { n: s.page });
		out.push(
			[where, s.ocr ? "OCR" : "", "SHA-256", s.pageHash]
				.filter(Boolean)
				.join(" · "),
		);
		if (o.quotes) out.push(`> ${inlineText(s.quote)}`);
	}
	out.push(`# ${t("sheet.title")}`, r.at, t("sheet.note"));
	field(t("sheet.question"), inlineText(q.text));
	field(t("kb.date"), q.asked || t("sheet.undated"));
	field(t("sheet.start"), cite(q.subject));
	if (!r.origin) out.push(t("sheet.status.subject"));
	field(t("kb.claim"), inlineText(q.claim));
	if (o.notes) {
		field(t("kb.reflection"), inlineText(q.reflection));
		field(t("kb.next"), inlineText(q.next));
	}
	out.push(
		`## ${t("sheet.sources")}`,
		t("sheet.coverage", { n: r.verified, m: r.passages.length }),
	);
	if (r.conflict) out.push(t("sheet.conflict"));
	for (const [i, p] of r.passages.entries()) {
		const { source: s, status, basis } = p;
		out.push(`### ${i + 1} · ${t(`sheet.status.${status}`)}`);
		location(s);
		if (status === "current")
			field(t("kb.myCheck"), t(`kb.direction.${s.review}`));
		else if (o.history)
			field(t("monitor.historical"), t(`kb.direction.${s.review}`));
		if (basis.length) out.push(`**${t("monitor.basis")}**`);
		for (const row of basis) {
			const link = row.link;
			const desc = [t(`sheet.link.${row.state}`)];
			if (link) {
				desc.push(t(`links.kind.${link.kind}`));
				if (link.study) desc.push(inlineText(link.study));
				if (link.role) desc.push(t(`links.roles.${link.role}`));
				if (link.retired) desc.push(link.retired.at);
			}
			out.push(`- ${desc.join(" · ")} · SHA-256 ${row.stamp}`);
			if (link && o.notes) {
				if (link.analysis && row.state === "recorded" && status === "current") {
					const labels = Object.entries(link.analysis)
						.filter(([, v]) => !!v)
						.map(([k, v]) =>
							[
								t(`links.analysisField.${k as keyof Analysis}`),
								inlineText(String(v)),
							].join(" "),
						);
					if (labels.length) out.push(labels.join(" · "));
				}
				out.push(inlineText(link.retired?.reason ?? link.reason));
			}
		}
	}
	if (o.history && r.history.length) {
		out.push(
			`## ${t("monitor.historical")}`,
			t("sheet.archived", { n: r.history.length, m: r.archived }),
		);
		for (const h of r.history) {
			out.push(`### ${h.at} · ${t(`kb.direction.${h.source.review}`)}`);
			field(t("kb.claim"), inlineText(h.claim));
			location(h.source);
			for (const item of h.required?.links ?? [])
				out.push(`- ${t("monitor.basis")} · SHA-256 ${item.stamp}`);
		}
	}
	return `${out.join("\n\n")}\n`;
}
